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
-- Idempotente : une contrainte déjà en RESTRICT est ignorée. Toute définition différente de
-- celle lue (CASCADE attendu) fait échouer la migration ENTIÈRE (bloc DO atomique).
-- Banc : supabase/tests/gym114_fk_restrict.sql.

SET lock_timeout = '5s';

DO $$
DECLARE
  r record;
  v_def text;
  v_expected text;
BEGIN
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
    SELECT pg_get_constraintdef(c.oid) INTO v_def
      FROM pg_constraint c
     WHERE c.conrelid = format('public.%I', r.tbl)::regclass
       AND c.conname = r.con
       AND c.contype = 'f';

    IF v_def IS NULL THEN
      RAISE EXCEPTION 'GYM-114 : contrainte %.% absente', r.tbl, r.con;
    END IF;

    IF v_def = format('FOREIGN KEY (%s) REFERENCES profiles(id) ON DELETE RESTRICT', r.col) THEN
      RAISE NOTICE 'GYM-114 : %.% déjà en RESTRICT, ignorée', r.tbl, r.con;
      CONTINUE;
    END IF;

    v_expected := format('FOREIGN KEY (%s) REFERENCES profiles(id) ON DELETE CASCADE', r.col);
    IF v_def <> v_expected THEN
      RAISE EXCEPTION 'GYM-114 : %.% a une définition inattendue : %', r.tbl, r.con, v_def;
    END IF;

    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.tbl, r.con);
    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.profiles(id) ON DELETE RESTRICT',
      r.tbl, r.con, r.col);
  END LOOP;
END $$;

RESET lock_timeout;
