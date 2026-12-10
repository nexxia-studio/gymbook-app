-- GYM-114 — Protéger l'historique financier contre la suppression d'un compte.
--
-- profiles.id → auth.users est ON DELETE CASCADE (inchangé). Les 9 FK ci-dessous, qui portent
-- l'historique comptable et légal d'un membre, passent de CASCADE à RESTRICT : un deleteUser
-- (console, script) sur un membre qui a un historique est désormais REFUSÉ (23503) au lieu
-- d'effacer ses paiements, réservations, crédits, abonnements, pénalités, consentements.
-- La suppression de compte passe par delete-account (neutralisation, jamais de deleteUser).
--
-- Restent CASCADE (confort, sans valeur comptable) : user_devices, favorites, notifications,
-- member_gyms, mollie_oauth_states, medical_notes.member_id, profiles.id → auth.users.
-- Les FK déjà en NO ACTION ne sont pas touchées.
--
-- Définitions lues en prod (fcjupgvmjkqztxtwymdb) et en staging le 10/12/2026 : identiques,
-- toutes « FOREIGN KEY (<col>) REFERENCES profiles(id) ON DELETE CASCADE », sans ON UPDATE
-- ni DEFERRABLE. Seul ON DELETE change ; nom, colonne et cible sont conservés.
--
-- Idempotente : une contrainte déjà en RESTRICT est ignorée. Toute autre différence avec le
-- déployé lu (cible, colonne, ON UPDATE, MATCH, DEFERRABLE) fait échouer la migration ENTIÈRE
-- (bloc DO atomique). Contrôle sur pg_constraint, indépendant du search_path.
--
-- Verrous : les 10 tables (profiles + les 9) sont verrouillées ACCESS EXCLUSIVE EN UNE FOIS, en
-- tête, dans un ordre fixe : une seule attente bornée par lock_timeout 5 s (pas 9 × 5 s avec
-- profiles déjà bloquée), pas de deadlock en cours de boucle. statement_timeout 30 s borne les
-- 9 revalidations. Réglages LOCAUX à la transaction : statement_timeout par SET LOCAL avant le
-- bloc (il ne s'applique qu'aux instructions qui démarrent après), lock_timeout par
-- set_config(..., true) dans le bloc (relu à chaque attente de verrou). Hors transaction,
-- SET LOCAL n'a aucun effet : rien ne fuit vers les migrations suivantes.
-- En cas d'attente ou de dépassement : échec, rien n'est changé, à relancer. Prod en heure creuse.
-- Banc : supabase/tests/gym114_fk_restrict.sql.

SET LOCAL statement_timeout = '30s';

DO $$
DECLARE
  r record;
  c record;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  LOCK TABLE public.profiles, public.payments, public.bookings, public.member_credits,
             public.member_subscriptions, public.credit_adjustments, public.penalties,
             public.mollie_customers, public.consent_history, public.gdpr_requests
    IN ACCESS EXCLUSIVE MODE;

  FOR r IN
    SELECT * FROM (VALUES
      ('payments',             'payments_member_id_fkey',             'member_id'),
      ('bookings',             'bookings_member_id_fkey',             'member_id'),
      ('member_credits',       'member_credits_member_id_fkey',       'member_id'),
      ('member_subscriptions', 'member_subscriptions_member_id_fkey', 'member_id'),
      ('credit_adjustments',   'credit_adjustments_member_id_fkey',   'member_id'),
      ('penalties',            'penalties_member_id_fkey',            'member_id'),
      ('mollie_customers',     'mollie_customers_member_id_fkey',     'member_id'),
      ('consent_history',      'consent_history_user_id_fkey',        'user_id'),
      ('gdpr_requests',        'gdpr_requests_user_id_fkey',          'user_id')
    ) AS t(tbl, con, col)
  LOOP
    -- Contrôle sur le CATALOGUE (pas sur le texte de pg_get_constraintdef, qui dépend du
    -- search_path) : FK simple, colonne attendue → public.profiles(id), ON UPDATE NO ACTION,
    -- MATCH SIMPLE, non différable.
    SELECT con.confdeltype, con.confupdtype, con.confmatchtype, con.condeferrable,
           con.confrelid = 'public.profiles'::regclass
             AND con.conkey  = ARRAY[(SELECT attnum FROM pg_attribute
                                       WHERE attrelid = con.conrelid AND attname = r.col)]
             AND con.confkey = ARRAY[(SELECT attnum FROM pg_attribute
                                       WHERE attrelid = 'public.profiles'::regclass AND attname = 'id')]
             AS shape_ok
      INTO c
      FROM pg_constraint con
     WHERE con.conrelid = format('public.%I', r.tbl)::regclass
       AND con.conname = r.con
       AND con.contype = 'f';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'GYM-114 : contrainte %.% absente', r.tbl, r.con;
    END IF;

    IF NOT coalesce(c.shape_ok AND c.confupdtype = 'a' AND c.confmatchtype = 's' AND NOT c.condeferrable
                    AND c.confdeltype IN ('c', 'r'), false) THEN
      RAISE EXCEPTION 'GYM-114 : %.% a une définition inattendue (ondelete %, onupdate %, match %, deferrable %)',
        r.tbl, r.con, c.confdeltype, c.confupdtype, c.confmatchtype, c.condeferrable;
    END IF;

    IF c.confdeltype = 'r' THEN
      RAISE NOTICE 'GYM-114 : %.% déjà en RESTRICT, ignorée', r.tbl, r.con;
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.tbl, r.con);
    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.profiles(id) ON DELETE RESTRICT',
      r.tbl, r.con, r.col);
  END LOOP;
END $$;
