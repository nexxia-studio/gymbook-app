-- GYM-414 + GYM-415 — Bucket `avatars` : plus de listing public, limites de taille et de type.
--
-- Avant (lu en prod et en staging le 10/12, identiques) :
--   « Avatar public read » FOR SELECT TO public USING (bucket_id = 'avatars')
--   → n'importe qui, avec la clé anon, liste tout le bucket (identifiants des membres, photos),
--     toutes salles confondues. Bucket public, sans file_size_limit ni allowed_mime_types.
--
-- Pourquoi RESTREINDRE la lecture au propriétaire plutôt que la supprimer :
--   - l'affichage (mobile ProfileHeader, dashboard membres/planning) passe par l'URL publique
--     stockée dans profiles.avatar_url : un bucket public la sert SANS policy ;
--   - delete-account liste et purge le dossier avec le client service_role : RLS contournée ;
--   - MAIS apps/mobile/app/profile/edit.tsx envoie avec `upsert: true`. Storage exécute alors
--     un INSERT … ON CONFLICT DO UPDATE … RETURNING sur storage.objects, qui exige une policy
--     SELECT sur la ligne (doc Supabase Storage : upsert = INSERT + SELECT + UPDATE).
--     Sans policy SELECT, l'envoi de photo casserait pour les builds déjà publiés.
--   → lecture par l'API limitée au dossier du membre (`<auth.uid()>/…`) : anon ne voit rien,
--     un membre ne voit que ses propres fichiers.
--
-- GYM-415 : 54 fichiers en prod, tous image/jpeg, max 957 933 octets (p95 875 740), mesuré le
-- 10/12 en lecture seule. L'app recadre en carré, qualité 0.8, sans redimensionner : la taille
-- dépend de l'appareil photo. Limite à 5 Mio (≈ 5× le max observé). Types : png, jpeg, webp
-- (pas de SVG, pas de HEIC : l'app n'en a jamais envoyé).
--
-- Rien d'autre n'est touché : les policies INSERT / UPDATE / DELETE propriétaire restent telles quelles.
-- Contrôle : supabase/tests/gym414_avatars.sql (lecture seule, jouable en prod).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'avatars') THEN
    RAISE EXCEPTION 'GYM-414 : bucket avatars absent, migration arrêtée';
  END IF;
END $$;

-- ─── 1. GYM-414 : lecture par l'API réservée au propriétaire ───
DROP POLICY IF EXISTS "Avatar public read" ON storage.objects;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                 AND policyname = 'Avatar owner read') THEN
    CREATE POLICY "Avatar owner read" ON storage.objects
      FOR SELECT TO authenticated
      USING (bucket_id = 'avatars' AND (auth.uid())::text = (storage.foldername(name))[1]);
  END IF;
END $$;

-- ─── 2. GYM-415 : taille et types ───
UPDATE storage.buckets
   SET file_size_limit    = 5242880,
       allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']
 WHERE id = 'avatars';
