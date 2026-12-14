-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-114 — CONTRÔLE DU CATALOGUE, LECTURE SEULE. JOUABLE EN PROD ET EN STAGING.        ║
-- ║  Aucune écriture, aucun compte créé, aucun DELETE. Un seul SELECT sur pg_constraint.   ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
--     supabase db query --linked -o table -f supabase/tests/gym114_fk_restrict_catalogue.sql
--
-- Le banc complet (comptes neufs, DELETE tentés) est gym114_fk_restrict.sql : STAGING UNIQUEMENT.
-- Ici : `ok` doit être vrai sur les 4 lignes après la migration 20261210100000_gym114_fk_restrict.

WITH attendu AS (
  SELECT * FROM (VALUES
    ('payments_member_id_fkey', 'member_id'), ('bookings_member_id_fkey', 'member_id'),
    ('member_credits_member_id_fkey', 'member_id'), ('member_subscriptions_member_id_fkey', 'member_id'),
    ('credit_adjustments_member_id_fkey', 'member_id'), ('penalties_member_id_fkey', 'member_id'),
    ('mollie_customers_member_id_fkey', 'member_id'), ('consent_history_user_id_fkey', 'user_id'),
    ('gdpr_requests_user_id_fkey', 'user_id')
  ) AS t(con, col)
),
fk AS (
  SELECT con.conname, con.confdeltype, con.confupdtype, con.confmatchtype, con.condeferrable,
         con.confrelid = 'public.profiles'::regclass AS vers_profiles,
         (SELECT attname FROM pg_attribute WHERE attrelid = con.conrelid AND attnum = con.conkey[1]) AS col,
         cardinality(con.conkey) AS nb_col
    FROM pg_constraint con
   WHERE con.contype = 'f'
     AND con.confrelid IN ('public.profiles'::regclass, 'auth.users'::regclass)
     AND con.connamespace = 'public'::regnamespace
),
releve AS (
  SELECT 1 AS n, 'les 9 FK de l''historique en RESTRICT (forme inchangée)' AS cas, '9' AS attendu,
         (SELECT count(*) FROM fk JOIN attendu a ON a.con = fk.conname
           WHERE fk.confdeltype = 'r' AND fk.confupdtype = 'a' AND fk.confmatchtype = 's'
             AND NOT fk.condeferrable AND fk.vers_profiles AND fk.col = a.col AND fk.nb_col = 1)::text AS obtenu
  UNION ALL
  SELECT 2, 'CASCADE de confort inchangées',
         'favorites_member_id_fkey,medical_notes_member_id_fkey,member_gyms_member_id_fkey,'
         'mollie_oauth_states_gym_admin_id_fkey,notifications_member_id_fkey,profiles_id_fkey,'
         'user_devices_user_id_fkey',
         (SELECT string_agg(conname, ',' ORDER BY conname) FROM fk WHERE confdeltype = 'c')
  UNION ALL
  SELECT 3, 'NO ACTION inchangées', '17',
         (SELECT count(*) FROM fk WHERE confdeltype = 'a' AND vers_profiles)::text
  UNION ALL
  SELECT 4, 'aucune autre FK RESTRICT vers profiles', '9',
         (SELECT count(*) FROM fk WHERE confdeltype = 'r')::text
)
SELECT n, attendu = obtenu AS ok, cas, attendu, obtenu FROM releve ORDER BY n;
