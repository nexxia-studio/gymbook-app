-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-414 + GYM-415 — CONTRÔLE DU CATALOGUE, LECTURE SEULE. JOUABLE EN PROD ET STAGING. ║
-- ║  Aucune écriture. SELECT sur pg_policies et storage.buckets uniquement.                ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
--     supabase db query --linked -o table -f supabase/tests/gym414_avatars.sql
--
-- `ok` doit être vrai sur toutes les lignes après 20261210160000_gym414_avatars.

WITH pol AS (
  SELECT policyname, cmd, roles::text AS roles,
         regexp_replace(coalesce(qual, '') || '|' || coalesce(with_check, ''), '\s+', '', 'g') AS expr
    FROM pg_policies
   WHERE schemaname = 'storage' AND tablename = 'objects'
     AND (coalesce(qual, '') || coalesce(with_check, '')) ILIKE '%avatars%'
),
owner_expr AS (
  SELECT '(bucket_id=''avatars''::text)AND((auth.uid())::text=(storage.foldername(name))[1])' AS e
),
b AS (SELECT * FROM storage.buckets WHERE id = 'avatars'),
releve AS (
  SELECT 1 AS n, '« Avatar public read » supprimée' AS cas, '0' AS attendu,
         (SELECT count(*) FROM pol WHERE policyname = 'Avatar public read')::text AS obtenu
  UNION ALL
  SELECT 2, 'aucune policy avatars ouverte à public ou anon', '0',
         (SELECT count(*) FROM pol WHERE roles <> '{authenticated}')::text
  UNION ALL
  SELECT 3, 'toutes les policies avatars cloisonnées au dossier auth.uid()', '4',
         (SELECT count(*) FROM pol, owner_expr o
           WHERE pol.expr IN ('(' || o.e || ')|', '|(' || o.e || ')'))::text
  UNION ALL
  SELECT 4, 'une policy par verbe', 'DELETE,INSERT,SELECT,UPDATE',
         (SELECT string_agg(cmd, ',' ORDER BY cmd) FROM pol)
  UNION ALL
  SELECT 5, 'bucket toujours public (URL publiques servies)', 'true',
         (SELECT public::text FROM b)
  UNION ALL
  SELECT 6, 'file_size_limit 5 Mio', '5242880',
         (SELECT file_size_limit::text FROM b)
  UNION ALL
  SELECT 7, 'allowed_mime_types png, jpeg, webp (pas de SVG)', 'image/jpeg,image/png,image/webp',
         (SELECT string_agg(m, ',' ORDER BY m) FROM b, unnest(b.allowed_mime_types) m)
  UNION ALL
  -- Liste blanche des policies de LECTURE sur storage.objects, tous rôles, comparées par nom,
  -- rôles et expression normalisée. Toute autre (ex. `TO authenticated USING (true)`, ou
  -- `bucket_id = 'x' OR true`) rouvrirait le listing d'avatars sans citer « avatars » : rouge.
  -- gym_media_lecture_publique : logos et visuels des salles, publics par conception (GYM-305).
  SELECT 8, 'policies de lecture storage.objects = liste blanche exacte', '',
         coalesce((SELECT string_agg(policyname || ' ' || cmd || ' ' || roles::text, ', ' ORDER BY policyname)
                     FROM pg_policies p
                    WHERE schemaname = 'storage' AND tablename = 'objects'
                      AND cmd IN ('SELECT', 'ALL')
                      AND (policyname, roles::text, permissive,
                           regexp_replace(coalesce(qual, ''), '\s+', '', 'g'))
                          NOT IN (SELECT * FROM (VALUES
                            ('Avatar owner read', '{authenticated}', 'PERMISSIVE',
                             '((bucket_id=''avatars''::text)AND((auth.uid())::text=(storage.foldername(name))[1]))'),
                            ('gym_media_lecture_publique', '{public}', 'PERMISSIVE',
                             '(bucket_id=''gym-media''::text)')) AS w(n, r, pm, q))), '')
)
SELECT n, attendu IS NOT DISTINCT FROM obtenu AS ok, cas, attendu, obtenu FROM releve ORDER BY n;
