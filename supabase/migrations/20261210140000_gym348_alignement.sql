-- GYM-348 / GYM-361 — Alignement prod ↔ staging. IDEMPOTENTE, jouable sur les deux bases.
--
-- État déployé lu le 10/12 des deux côtés avant écriture (scripts/drift-check). Chaque bloc ne
-- touche que ce qui diffère : sur une base déjà alignée, il ne fait rien.
-- Règle : on n'élargit JAMAIS un accès en prod. Les seules écritures prod de cette migration
-- RESTREIGNENT (droits member_gyms, PUBLIC sur public_gym_schedule, limite gym-assets) ou
-- AJOUTENT une contrainte déjà respectée (toutes les salles prod sont à 30 jours).
-- Contrôle : supabase/tests/gym348_alignement.sql (lecture seule) puis scripts/drift-check.

-- ─── 1. Bucket avatars + ses 4 policies (manquent en staging), à l'identique de la prod ───
-- Utilisé par apps/mobile/app/profile/edit.tsx (upload sous `<user.id>/…`) et
-- delete-account (purge du dossier). Public, sans limite : comme la prod.
INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                 AND policyname = 'Avatar public read') THEN
    CREATE POLICY "Avatar public read" ON storage.objects
      FOR SELECT TO public
      USING (bucket_id = 'avatars');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                 AND policyname = 'Avatar owner upload') THEN
    CREATE POLICY "Avatar owner upload" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'avatars' AND (auth.uid())::text = (storage.foldername(name))[1]);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                 AND policyname = 'Avatar owner update') THEN
    CREATE POLICY "Avatar owner update" ON storage.objects
      FOR UPDATE TO authenticated
      USING (bucket_id = 'avatars' AND (auth.uid())::text = (storage.foldername(name))[1]);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                 AND policyname = 'Avatar owner delete') THEN
    CREATE POLICY "Avatar owner delete" ON storage.objects
      FOR DELETE TO authenticated
      USING (bucket_id = 'avatars' AND (auth.uid())::text = (storage.foldername(name))[1]);
  END IF;
END $$;

-- ─── 2. nexxia_subscriptions_plan_check : la liste de la prod (free, starter, pro, premium) ───
-- Le staging avait encore 'pro_plus'. Aucune ligne ne l'utilise (lu le 10/12 : table vide des
-- deux côtés) ; la garde ci-dessous arrête la migration si ce n'est plus vrai.
DO $$
DECLARE
  v_def text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.nexxia_subscriptions
             WHERE plan NOT IN ('free', 'starter', 'pro', 'premium')) THEN
    RAISE EXCEPTION 'GYM-348 : une formule Nexxia hors liste existe, alignement arrêté';
  END IF;
  SELECT pg_get_constraintdef(oid) INTO v_def FROM pg_constraint
   WHERE conrelid = 'public.nexxia_subscriptions'::regclass
     AND conname = 'nexxia_subscriptions_plan_check';
  IF v_def IS NULL OR v_def LIKE '%pro_plus%' OR v_def NOT LIKE '%premium%' THEN
    ALTER TABLE public.nexxia_subscriptions DROP CONSTRAINT IF EXISTS nexxia_subscriptions_plan_check;
    ALTER TABLE public.nexxia_subscriptions ADD CONSTRAINT nexxia_subscriptions_plan_check
      CHECK (plan IN ('free', 'starter', 'pro', 'premium'));
  END IF;
END $$;

-- ─── 3. nexxia_gyms_booking_horizon_check (1 à 366) : n'existait qu'en staging ───
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = 'public.nexxia_gyms'::regclass
                   AND conname = 'nexxia_gyms_booking_horizon_check') THEN
    IF EXISTS (SELECT 1 FROM public.nexxia_gyms
               WHERE booking_horizon_days IS NOT NULL
                 AND booking_horizon_days NOT BETWEEN 1 AND 366) THEN
      RAISE EXCEPTION 'GYM-348 : une salle a un horizon hors 1..366, alignement arrêté';
    END IF;
    ALTER TABLE public.nexxia_gyms ADD CONSTRAINT nexxia_gyms_booking_horizon_check
      CHECK (booking_horizon_days >= 1 AND booking_horizon_days <= 366);
  END IF;
END $$;

-- ─── 4. Bucket gym-assets : 2 Mo + images matricielles des deux côtés, aucune écriture client ───
-- Aucun code du dépôt n'y écrit ni ne le lit (dashboard, mobile, functions : seul gym-media sert
-- aux médias de salle). Il ne sert qu'au logo Dopamine posé à la main (nexxia_gyms.logo_url,
-- URL publique) : la lecture d'un bucket public par URL ne passe pas par une policy.
-- Pas de SVG : un SVG public servi depuis le domaine Supabase peut porter du script.
-- Policies staging retirées, y compris la lecture `lecture_publique_gym_assets` : elle n'existe
-- pas en prod et ne servait qu'à LISTER le bucket (anon compris), inutile pour l'URL publique.
UPDATE storage.buckets
   SET file_size_limit = 2097152,
       allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']
 WHERE id = 'gym-assets'
   AND (file_size_limit IS DISTINCT FROM 2097152
        OR allowed_mime_types IS DISTINCT FROM ARRAY['image/png', 'image/jpeg', 'image/webp']);

DROP POLICY IF EXISTS gym_admin_ecrit_ses_assets ON storage.objects;
DROP POLICY IF EXISTS gym_admin_remplace_ses_assets ON storage.objects;
DROP POLICY IF EXISTS gym_admin_supprime_ses_assets ON storage.objects;
DROP POLICY IF EXISTS lecture_publique_gym_assets ON storage.objects;

-- ─── 5. Droits des tables member_gyms, oauth_states, rate_limits ───
-- member_gyms : le client ne fait que LIRE ses adhésions (policy SELECT authenticated ; le
--   trigger invoker enforce_gym_id_immutable la lit aussi). Les écritures passent par
--   service_role (admin-create-member) ou des fonctions SECURITY DEFINER.
-- oauth_states : lue et écrite par mollie-connect-oauth en service_role, purgée par pg_cron.
-- rate_limits : écrite par les RPC SECURITY DEFINER (join_gym, essai), jamais par le client.
-- Les policies « Accès interdit » restent ; les droits disparaissent en plus.
REVOKE ALL ON TABLE public.member_gyms FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.member_gyms TO authenticated;
REVOKE ALL ON TABLE public.oauth_states FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.rate_limits FROM PUBLIC, anon, authenticated;

-- ─── 6. public_gym_schedule : plus d'EXECUTE pour PUBLIC (anon et authenticated gardés) ───
REVOKE EXECUTE ON FUNCTION public.public_gym_schedule(text, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_gym_schedule(text, timestamptz, timestamptz) TO anon, authenticated;
