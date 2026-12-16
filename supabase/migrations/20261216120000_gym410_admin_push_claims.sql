-- GYM-410 [security] — un double clic du gérant n'envoie plus deux messages au membre.
--
-- `admin-send-push` revendique chaque envoi (gérant, membre, corps) AVANT d'appeler notifier.
-- Un message identique du même gérant au même membre dans les 30 s est refusé (rendu au
-- dashboard comme un succès « déjà envoyé »).
--
-- Pourquoi une table et pas une lecture de `notifications` : notifier pousse AVANT d'écrire
-- la ligne de la boîte. Deux requêtes d'un double clic liraient toutes deux « rien de
-- récent ». Ici la vérification et l'écriture se font sous un verrou consultatif, dans une
-- seule transaction : la seconde requête attend la première, puis voit sa revendication.
--
-- Accès : service_role seulement (la fonction Edge). Aucune policy : anon et authenticated
-- n'ont rien à lire ni écrire ici. Pas de FK vers profiles : lignes éphémères (purgées au
-- bout d'un jour), elles ne doivent pas gêner la suppression d'un compte (GYM-114).
--
-- Retour arrière (nouvelle migration) :
--   DROP FUNCTION public.claim_admin_push(uuid, uuid, uuid, text);
--   DROP TABLE public.admin_push_claims;
--   (puis redéployer l'ancienne admin-send-push, qui ne les appelle pas)

CREATE TABLE public.admin_push_claims (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id     uuid        NOT NULL REFERENCES public.nexxia_gyms(id) ON DELETE CASCADE,
  sender_id  uuid        NOT NULL,
  member_id  uuid        NOT NULL,
  body_hash  text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_push_claims ENABLE ROW LEVEL SECURITY;

CREATE INDEX admin_push_claims_key_idx ON public.admin_push_claims (sender_id, gym_id, member_id, body_hash, created_at);
CREATE INDEX admin_push_claims_gym_id_idx ON public.admin_push_claims (gym_id);
CREATE INDEX admin_push_claims_created_at_idx ON public.admin_push_claims (created_at);

-- Les DEFAULT PRIVILEGES de Supabase accordent tout à anon et authenticated : retrait explicite.
REVOKE ALL ON TABLE public.admin_push_claims FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.admin_push_claims TO service_role;

-- Rend l'id de la revendication, ou NULL si un message identique (même gérant, même salle,
-- même membre, même corps) est revendiqué depuis moins de 30 s. Fenêtre fixe, non réglable par l'appelant.
CREATE FUNCTION public.claim_admin_push(
  p_sender_id uuid,
  p_gym_id    uuid,
  p_member_id uuid,
  p_body      text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hash text := md5(p_body);
  v_now  timestamptz;
  v_id   uuid;
BEGIN
  IF p_sender_id IS NULL OR p_gym_id IS NULL OR p_member_id IS NULL OR p_body IS NULL THEN
    RAISE EXCEPTION 'claim_admin_push: argument manquant' USING ERRCODE = '22004';
  END IF;

  -- Sérialise les envois identiques : la seconde requête attend la fin de la première.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('claim_admin_push:' || p_sender_id || ':' || p_gym_id || ':' || p_member_id || ':' || v_hash, 0)
  );
  -- Lu APRÈS le verrou (now() daterait le début de la transaction, avant l'attente).
  v_now := clock_timestamp();

  IF EXISTS (
    SELECT 1 FROM admin_push_claims
     WHERE sender_id = p_sender_id
       AND gym_id = p_gym_id
       AND member_id = p_member_id
       AND body_hash = v_hash
       AND created_at > v_now - interval '30 seconds'
  ) THEN
    RETURN NULL;
  END IF;

  -- Ménage au fil de l'eau : pas de cron pour une table de quelques lignes par jour.
  DELETE FROM admin_push_claims WHERE created_at < v_now - interval '1 day';

  INSERT INTO admin_push_claims (gym_id, sender_id, member_id, body_hash, created_at)
  VALUES (p_gym_id, p_sender_id, p_member_id, v_hash, v_now)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_admin_push(uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.claim_admin_push(uuid, uuid, uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.claim_admin_push(uuid, uuid, uuid, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_admin_push(uuid, uuid, uuid, text) TO service_role;
