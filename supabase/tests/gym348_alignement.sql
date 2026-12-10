-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-348 — CONTRÔLE DU CATALOGUE APRÈS ALIGNEMENT. LECTURE SEULE, PROD ET STAGING.      ║
-- ║  Aucune écriture : des SELECT sur les catalogues, rien d'autre.                         ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
--     supabase db query --linked -o table -f supabase/tests/gym348_alignement.sql
--
-- Après la migration 20261210140000_gym348_alignement : `ok` vrai sur toutes les lignes.

SELECT controle, ok FROM (VALUES
  -- Bucket avatars, à l'identique de la prod : public, sans limite.
  ('bucket avatars public',
   EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'avatars' AND public
           AND file_size_limit IS NULL AND allowed_mime_types IS NULL)),
  ('avatars : 4 policies',
   (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname IN ('Avatar public read', 'Avatar owner upload',
                         'Avatar owner update', 'Avatar owner delete')) = 4),
  ('avatars : écriture limitée au dossier du membre',
   (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname IN ('Avatar owner upload', 'Avatar owner update', 'Avatar owner delete')
      AND roles = '{authenticated}'
      AND coalesce(qual, with_check) LIKE '%auth.uid()%storage.foldername(name))[1]%') = 3),

  -- Formules Nexxia : la liste de la prod.
  ('plan_check = free, starter, pro, premium',
   (SELECT pg_get_constraintdef(oid) FROM pg_constraint
     WHERE conname = 'nexxia_subscriptions_plan_check')
   = 'CHECK ((plan = ANY (ARRAY[''free''::text, ''starter''::text, ''pro''::text, ''premium''::text])))'),

  -- Horizon de réservation borné des deux côtés.
  ('booking_horizon_check 1..366',
   (SELECT pg_get_constraintdef(oid) FROM pg_constraint
     WHERE conname = 'nexxia_gyms_booking_horizon_check')
   = 'CHECK (((booking_horizon_days >= 1) AND (booking_horizon_days <= 366)))'),

  -- gym-assets : 2 Mo, images matricielles, aucune policy (lecture par l'URL publique).
  ('gym-assets : 2 Mo, png/jpeg/webp',
   EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'gym-assets' AND public
           AND file_size_limit = 2097152
           AND allowed_mime_types::text[] @> ARRAY['image/png','image/jpeg','image/webp']
           AND array_length(allowed_mime_types, 1) = 3)),
  ('gym-assets : aucune policy',
   NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage'
               AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%gym-assets%')),

  -- Droits des tables : member_gyms en lecture pour authenticated, rien d'autre.
  ('member_gyms : authenticated = SELECT seul',
   has_table_privilege('authenticated', 'public.member_gyms', 'SELECT')
   AND NOT has_table_privilege('authenticated', 'public.member_gyms',
         'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')),
  ('member_gyms : anon sans droit',
   NOT has_table_privilege('anon', 'public.member_gyms',
         'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')),
  ('oauth_states : anon/authenticated sans droit',
   NOT has_table_privilege('anon', 'public.oauth_states',
         'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
   AND NOT has_table_privilege('authenticated', 'public.oauth_states',
         'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')),
  ('rate_limits : anon/authenticated sans droit',
   NOT has_table_privilege('anon', 'public.rate_limits',
         'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
   AND NOT has_table_privilege('authenticated', 'public.rate_limits',
         'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')),
  ('service_role garde ses droits',
   has_table_privilege('service_role', 'public.oauth_states', 'SELECT, INSERT, DELETE')
   AND has_table_privilege('service_role', 'public.rate_limits', 'SELECT, INSERT, UPDATE')
   AND has_table_privilege('service_role', 'public.member_gyms', 'SELECT, INSERT, DELETE')),

  -- public_gym_schedule : anon et authenticated, plus PUBLIC.
  ('public_gym_schedule : pas de PUBLIC',
   NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) x
               WHERE p.proname = 'public_gym_schedule' AND x.grantee = 0)),
  ('public_gym_schedule : anon et authenticated',
   has_function_privilege('anon',
     'public.public_gym_schedule(text, timestamptz, timestamptz)', 'EXECUTE')
   AND has_function_privilege('authenticated',
     'public.public_gym_schedule(text, timestamptz, timestamptz)', 'EXECUTE'))
) AS t(controle, ok);
