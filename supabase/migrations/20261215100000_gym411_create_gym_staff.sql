-- GYM-411, lot L1 — Le droit gérant vient d'une table explicite `gym_staff`.
--
-- Spec : docs/features/gym-411/spec-l1.md · Banc : supabase/tests/gym411_l1_gym_staff.sql
-- Aucun changement visible : `is_gym_admin()` garde sa signature, ses grants et ses valeurs
-- (parité prouvée profil par profil sur le staging). Les 25 policies
-- `gym_id = get_my_gym_id() AND is_gym_admin()` ne sont pas touchées.
--
-- Déployé lu le 14/12/2026 (prod en lecture seule, staging) : identique des deux côtés.
--   is_gym_admin()  : SELECT role IN ('gym_admin','super_admin') FROM profiles
--                     WHERE id = auth.uid() AND deleted_at IS NULL;
--                     SQL STABLE SECURITY DEFINER, search_path=public,
--                     EXECUTE PUBLIC, anon, authenticated, service_role.
--   Données : prod 7 gym_admin actifs (tous avec salle), staging 2 actifs + 2 supprimés.
--
-- Contenu, dans UNE transaction (is_gym_admin() ne lit jamais une table vide) :
--   1. table gym_staff, CHECK, index, RLS, policy SELECT, grants minimaux ;
--   2. garde : pas de DELETE ni TRUNCATE, seule transition permise = la révocation ;
--   3. miroir profiles → gym_staff (trigger), double source jusqu'au lot L4 ;
--   4. remplissage depuis les gym_admin actuels non supprimés, avec salle ;
--   5. contrôle 0 écart, sinon la migration échoue entière ;
--   6. is_gym_admin() lue depuis gym_staff sur la salle active, OU is_super_admin().
--
-- Verrou : profiles en SHARE ROW EXCLUSIVE pendant la migration (aucune écriture de profil
-- ne peut se glisser entre le remplissage et la pose du miroir). Attente bornée à 5 s :
-- en cas d'échec, rien n'est changé, à relancer.
--
-- Retour arrière (nouvelle migration) :
--   CREATE OR REPLACE FUNCTION public.is_gym_admin() RETURNS boolean LANGUAGE sql STABLE
--     SECURITY DEFINER SET search_path TO 'public' AS $f$
--     SELECT role IN ('gym_admin', 'super_admin') FROM profiles
--     WHERE id = auth.uid() AND deleted_at IS NULL; $f$;
--   DROP TRIGGER trg_sync_gym_staff_insert ON public.profiles;
--   DROP TRIGGER trg_sync_gym_staff_update ON public.profiles;
--   (la table peut rester, inerte)

-- Même modèle que GYM-114 : statement_timeout par SET LOCAL avant le bloc, lock_timeout par
-- set_config(..., true) dans le bloc. Réglages locaux à la transaction de la migration.
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;
END $$;

-- ── 1. Table ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.gym_staff (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- RESTRICT : l'historique d'équipe ne disparaît pas avec un compte (même logique que GYM-114).
  user_id     uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  gym_id      uuid        NOT NULL REFERENCES public.nexxia_gyms(id) ON DELETE RESTRICT,
  -- 'coach' viendra avec GYM-176, par une migration dédiée qui élargit ce CHECK.
  role        text        NOT NULL CONSTRAINT gym_staff_role_check CHECK (role IN ('admin')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- Auteur : métadonnée, ne bloque pas une suppression. NULL = service ou remplissage.
  created_by  uuid        REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_at  timestamptz,
  revoked_by  uuid        REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT gym_staff_revoked_by_requires_revoked_at CHECK (revoked_by IS NULL OR revoked_at IS NOT NULL),
  CONSTRAINT gym_staff_revoked_after_created CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

COMMENT ON TABLE public.gym_staff IS
  'GYM-411 : qui administre quelle salle. Une ligne n''est jamais supprimée : elle est révoquée '
  '(revoked_at). Une seule ligne active par (user_id, gym_id). Lots L1-L3 : tenue en miroir de '
  'profiles.role par trg_sync_gym_staff_insert / _update.';

-- Une seule ligne active par (user, salle).
CREATE UNIQUE INDEX gym_staff_one_active_uidx ON public.gym_staff (user_id, gym_id) WHERE revoked_at IS NULL;
-- Index des clés étrangères.
CREATE INDEX gym_staff_user_id_idx    ON public.gym_staff (user_id);
CREATE INDEX gym_staff_gym_id_idx     ON public.gym_staff (gym_id);
CREATE INDEX gym_staff_created_by_idx ON public.gym_staff (created_by);
CREATE INDEX gym_staff_revoked_by_idx ON public.gym_staff (revoked_by);

ALTER TABLE public.gym_staff ENABLE ROW LEVEL SECURITY;

-- Lecture : ses propres lignes (historique compris), l'équipe de sa salle active s'il en est
-- gérant, tout pour le super admin. Aucune policy d'écriture : le client n'écrit jamais ici.
CREATE POLICY gym_staff_select ON public.gym_staff
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (gym_id = (SELECT public.get_my_gym_id()) AND (SELECT public.is_gym_admin()))
    OR (SELECT public.is_super_admin())
  );

-- Grants minimaux. Les DEFAULT PRIVILEGES accordent tout à anon / authenticated : on les nomme.
REVOKE ALL ON public.gym_staff FROM PUBLIC;
REVOKE ALL ON public.gym_staff FROM anon;
REVOKE ALL ON public.gym_staff FROM authenticated;
REVOKE ALL ON public.gym_staff FROM service_role;
GRANT SELECT ON public.gym_staff TO authenticated;
-- service_role : lecture seule en L1. Pendant la double source, seul le miroir (DEFINER) écrit :
-- une ligne posée à la main ferait diverger gym_staff de profiles.role, que lisent encore le
-- dashboard, la garde GYM-409 et les Edge Functions. L'écriture service viendra avec L2.
GRANT SELECT ON public.gym_staff TO service_role;

-- ── 2. Garde : historique conservé ───────────────────────────────────────────────────────
CREATE FUNCTION public.gym_staff_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Une ligne naît active et datée du moment : pas d'historique inventé.
    IF NEW.revoked_at IS NOT NULL OR NEW.revoked_by IS NOT NULL THEN
      RAISE EXCEPTION 'gym_staff : une ligne naît active'
        USING ERRCODE = '42501', HINT = 'GYM_STAFF_BORN_ACTIVE';
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;

  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'gym_staff : une ligne ne se supprime pas, elle se révoque (revoked_at)'
      USING ERRCODE = '42501', HINT = 'GYM_STAFF_NO_DELETE';
  END IF;

  -- UPDATE. Identité de la ligne immuable. created_by ne peut que passer à NULL
  -- (ON DELETE SET NULL de la clé étrangère).
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.gym_id IS DISTINCT FROM OLD.gym_id
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (NEW.created_by IS DISTINCT FROM OLD.created_by AND NEW.created_by IS NOT NULL) THEN
    RAISE EXCEPTION 'gym_staff : seule la révocation modifie une ligne'
      USING ERRCODE = '42501', HINT = 'GYM_STAFF_IMMUTABLE';
  END IF;

  -- Déjà révoquée : définitive. Seul revoked_by peut passer à NULL (clé étrangère).
  IF OLD.revoked_at IS NOT NULL
     AND (NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
          OR (NEW.revoked_by IS DISTINCT FROM OLD.revoked_by AND NEW.revoked_by IS NOT NULL)) THEN
    RAISE EXCEPTION 'gym_staff : une révocation est définitive, créer une nouvelle ligne'
      USING ERRCODE = '42501', HINT = 'GYM_STAFF_REVOKED';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.gym_staff_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gym_staff_guard() FROM anon;
REVOKE ALL ON FUNCTION public.gym_staff_guard() FROM authenticated;

CREATE TRIGGER trg_gym_staff_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.gym_staff
  FOR EACH ROW EXECUTE FUNCTION public.gym_staff_guard();
CREATE TRIGGER trg_gym_staff_no_truncate
  BEFORE TRUNCATE ON public.gym_staff
  FOR EACH STATEMENT EXECUTE FUNCTION public.gym_staff_guard();

-- ── 3. Miroir profiles → gym_staff (double source, lots L1 à L3) ─────────────────────────
-- Règle : une ligne admin active sur (profil, salle active) SI ET SEULEMENT SI
-- profiles.role = 'gym_admin', deleted_at IS NULL, gym_id IS NOT NULL.
-- Couvre tous les écrivains de profiles : create_gym_self_serve, attach_profile_to_gym
-- (invite-team-member), team-access (retrait), delete-account, service / SQL d'administration.
-- Auteur = auth.uid() s'il a un profil, sinon NULL (appels service_role) : L2 écrira l'auteur réel.
-- ⚠️ Miroir strict : une ligne admin active sur une autre salle que la salle active est
-- révoquée au prochain CHANGEMENT du rôle, de la salle ou de la suppression. À revoir en L3.
CREATE FUNCTION public.sync_gym_staff_from_profile() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_target uuid := CASE WHEN NEW.role = 'gym_admin' AND NEW.deleted_at IS NULL THEN NEW.gym_id END;
  v_actor  uuid := (SELECT p.id FROM public.profiles p WHERE p.id = auth.uid());
BEGIN
  -- greatest() : une ligne créée par une transaction plus récente que celle-ci (now() = début
  -- de transaction) ne doit pas faire échouer la révocation sur gym_staff_revoked_after_created.
  UPDATE public.gym_staff
     SET revoked_at = greatest(now(), created_at), revoked_by = v_actor
   WHERE user_id = NEW.id
     AND role = 'admin'
     AND revoked_at IS NULL
     AND gym_id IS DISTINCT FROM v_target;

  IF v_target IS NOT NULL THEN
    INSERT INTO public.gym_staff (user_id, gym_id, role, created_by)
    VALUES (NEW.id, v_target, 'admin', v_actor)
    ON CONFLICT (user_id, gym_id) WHERE revoked_at IS NULL DO NOTHING;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_gym_staff_from_profile() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_gym_staff_from_profile() FROM anon;
REVOKE ALL ON FUNCTION public.sync_gym_staff_from_profile() FROM authenticated;

-- UPDATE : seulement sur un VRAI changement. Sinon un PATCH profiles.gym_id = même valeur
-- (colonne écrivable par authenticated, GYM-203) relancerait le miroir et recréerait la ligne
-- d'un gérant révoqué dans gym_staff seul. Jusqu'en L4, on révoque par profiles.role.
CREATE TRIGGER trg_sync_gym_staff_insert
  AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_gym_staff_from_profile();
CREATE TRIGGER trg_sync_gym_staff_update
  AFTER UPDATE OF role, gym_id, deleted_at ON public.profiles
  FOR EACH ROW
  WHEN (OLD.role IS DISTINCT FROM NEW.role
        OR OLD.gym_id IS DISTINCT FROM NEW.gym_id
        OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at)
  EXECUTE FUNCTION public.sync_gym_staff_from_profile();

-- ── 4. Remplissage ───────────────────────────────────────────────────────────────────────
-- Rien pour les supprimés en douceur, rien pour le super admin (hors table, passe-droit).
INSERT INTO public.gym_staff (user_id, gym_id, role, created_by)
SELECT p.id, p.gym_id, 'admin', NULL
  FROM public.profiles p
 WHERE p.role = 'gym_admin' AND p.deleted_at IS NULL AND p.gym_id IS NOT NULL;

-- ── 5. Contrôle : 0 écart, sinon échec de toute la migration ─────────────────────────────
DO $$
DECLARE
  v_ecarts integer;
BEGIN
  WITH p AS (SELECT id AS user_id, gym_id FROM public.profiles
              WHERE role = 'gym_admin' AND deleted_at IS NULL AND gym_id IS NOT NULL),
       s AS (SELECT user_id, gym_id FROM public.gym_staff WHERE revoked_at IS NULL AND role = 'admin')
  SELECT count(*) INTO v_ecarts FROM (
    (SELECT * FROM p EXCEPT SELECT * FROM s)
    UNION ALL
    (SELECT * FROM s EXCEPT SELECT * FROM p)
  ) e;
  IF v_ecarts <> 0 THEN
    RAISE EXCEPTION 'GYM-411 : % écart(s) profils gym_admin ↔ gym_staff après remplissage', v_ecarts;
  END IF;
END $$;

-- ── 6. is_gym_admin() depuis gym_staff ───────────────────────────────────────────────────
-- Même signature, même DEFINER et search_path ; CREATE OR REPLACE conserve les grants.
-- Valeurs : NULL sans profil actif (comme avant), vrai pour le super admin (passe-droit),
-- sinon vrai ssi une ligne admin active lie l'appelant à sa salle ACTIVE.
CREATE OR REPLACE FUNCTION public.is_gym_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public.is_super_admin() OR EXISTS (
    SELECT 1
      FROM public.gym_staff s
      JOIN public.profiles p ON p.id = s.user_id
     WHERE s.user_id = auth.uid()
       AND s.gym_id = p.gym_id
       AND s.role = 'admin'
       AND s.revoked_at IS NULL
       AND p.deleted_at IS NULL
  );
$function$;
