-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-114 — L'HISTORIQUE FINANCIER SURVIT À LA SUPPRESSION D'UN COMPTE                  ║
-- ║  BEGIN … ROLLBACK sur staging. Rien ne persiste. CE N'EST PAS UN DÉPLOIEMENT.         ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
--     psql "$STAGING_URL" -v ON_ERROR_STOP=1 -f supabase/tests/gym114_fk_restrict.sql
--   ou
--     supabase db query --linked -o table -f supabase/tests/gym114_fk_restrict.sql
--
-- Rouge avant 20261210100000_gym114_fk_restrict.sql, vert après. `ok` doit être vrai partout.
--
-- ─────────────────────────────────────────────────────────────────────────────────────
-- CE QUI EST PROUVÉ
-- ─────────────────────────────────────────────────────────────────────────────────────
--   catalogue  les 9 FK passent en ON DELETE RESTRICT (reste de la définition identique),
--              les 6 CASCADE de confort et profiles.id → auth.users restent CASCADE,
--              les FK NO ACTION vers profiles sont inchangées.
--   par table  un compte NEUF par table protégée, avec UNE seule ligne d'historique dans
--              cette table et rien ailleurs : DELETE auth.users REFUSÉ (23503), la ligne et
--              le profil sont toujours là. Pour payments, DELETE profiles aussi refusé.
--   existant   un membre staging réel avec paiements et réservations : DELETE refusé.
--   vierge     un compte NEUF sans historique (appareil, favori, adhésion) : DELETE auth.users
--              passe, appareil, favori, adhésion et profil partent avec.
--
-- ⚠️ Tous les comptes neufs naissent et meurent dans la transaction : aucun ménage.

BEGIN;

CREATE TEMP TABLE releve (n serial, cas text, attendu text, obtenu text, ok boolean);

-- Joue p_sql dans une sous-transaction, rend « OK <résultat> » ou « ERR <sqlstate> <message> ».
CREATE FUNCTION pg_temp.essai(p_sql text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_res text; v_state text; v_msg text;
BEGIN
  BEGIN
    EXECUTE p_sql INTO v_res;
    v_res := 'OK ' || coalesce(v_res, '');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    v_res := 'ERR ' || v_state || ' ' || v_msg;
  END;
  RETURN v_res;
END $$;

CREATE FUNCTION pg_temp.note(p_cas text, p_attendu text, p_obtenu text) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO releve (cas, attendu, obtenu, ok)
  VALUES (p_cas, p_attendu, p_obtenu, p_obtenu LIKE p_attendu || '%');
$$;

-- Compte neuf rattaché à Studio Test (handle_new_user crée profil + adhésion).
CREATE FUNCTION pg_temp.compte(p_tag text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  VALUES (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'gym114-banc-' || p_tag || '-' || left(v_id::text, 8) || '@example.invalid',
          jsonb_build_object('gym_id', '11111111-1111-1111-1111-111111111111'), now(), now());
  RETURN v_id;
END $$;

CREATE FUNCTION pg_temp.del_user(p_id uuid) RETURNS text
LANGUAGE sql AS $$
  SELECT pg_temp.essai(format(
    'with d as (delete from auth.users where id = %L returning 1) select count(*)::text from d', p_id));
$$;

DO $$
DECLARE
  c_studio constant uuid := '11111111-1111-1111-1111-111111111111';  -- Studio Test Staging
  c_admin  constant uuid := 'ceb2bd7f-5d5b-4a19-b774-89a728d8f924';  -- monie.ant+admin-multi (auteur d'ajustement)
  c_restrict constant text[] := ARRAY[
    'bookings_member_id_fkey', 'consent_history_user_id_fkey', 'credit_adjustments_member_id_fkey',
    'gdpr_requests_user_id_fkey', 'member_credits_member_id_fkey', 'member_subscriptions_member_id_fkey',
    'mollie_customers_member_id_fkey', 'payments_member_id_fkey', 'penalties_member_id_fkey'];
  c_cascade constant text[] := ARRAY[
    'favorites_member_id_fkey', 'medical_notes_member_id_fkey', 'member_gyms_member_id_fkey',
    'mollie_oauth_states_gym_admin_id_fkey', 'notifications_member_id_fkey', 'profiles_id_fkey',
    'user_devices_user_id_fkey'];
  c_noaction constant text :=
    'audit_logs_actor_id_fkey,coaches_profile_id_fkey,credit_adjustments_granted_by_fkey,'
    'gym_admin_actions_admin_id_fkey,gym_admin_actions_target_id_fkey,'
    'gym_communication_recipients_member_id_fkey,gym_communications_created_by_fkey,'
    'gym_transactions_member_id_fkey,impersonation_logs_super_admin_id_fkey,'
    'impersonation_logs_target_user_id_fkey,login_attempts_user_id_fkey,'
    'medical_notes_encrypted_by_fkey,medical_notes_reviewed_by_fkey,'
    'mollie_connections_gym_admin_id_fkey,subscriptions_member_id_fkey,'
    'super_admin_proxy_actions_super_admin_id_fkey,super_admin_proxy_actions_target_admin_id_fkey';
  v_slot uuid; v_activity uuid; v_id uuid; v_txt text; v_n int; r record;
BEGIN
  -- ── CATALOGUE ──────────────────────────────────────────────────────────────────────
  FOR r IN SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
            WHERE conname = ANY (c_restrict) AND contype = 'f' ORDER BY conname LOOP
    PERFORM pg_temp.note('catalogue : ' || r.conname, 'RESTRICT', CASE
      WHEN r.def = format('FOREIGN KEY (%s) REFERENCES profiles(id) ON DELETE RESTRICT',
                          CASE WHEN r.conname LIKE '%user_id%' THEN 'user_id' ELSE 'member_id' END)
      THEN 'RESTRICT' ELSE r.def END);
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_constraint WHERE conname = ANY (c_restrict) AND contype = 'f';
  PERFORM pg_temp.note('catalogue : les 9 contraintes existent', '9', v_n::text);

  SELECT string_agg(conname, ',' ORDER BY conname) INTO v_txt FROM pg_constraint
   WHERE conname = ANY (c_cascade) AND contype = 'f' AND confdeltype = 'c';
  PERFORM pg_temp.note('catalogue : CASCADE de confort inchangées', array_to_string(c_cascade, ','), coalesce(v_txt, ''));

  SELECT string_agg(conname, ',' ORDER BY conname) INTO v_txt FROM pg_constraint
   WHERE contype = 'f' AND confrelid = 'public.profiles'::regclass AND confdeltype = 'a';
  PERFORM pg_temp.note('catalogue : NO ACTION inchangées', c_noaction, coalesce(v_txt, ''));

  -- ── PAR TABLE : une seule ligne d'historique, DELETE auth.users refusé ──────────────
  SELECT id INTO v_slot FROM public.time_slots WHERE gym_id = c_studio LIMIT 1;
  SELECT id INTO v_activity FROM public.activities WHERE gym_id = c_studio LIMIT 1;

  v_id := pg_temp.compte('payments');
  INSERT INTO public.payments (gym_id, member_id, plan_id, plan_name, amount, status)
  VALUES (c_studio, v_id, 'gym114', 'Banc GYM-114', 0, 'paid');
  PERFORM pg_temp.note('payments : DELETE auth.users', 'ERR 23503', pg_temp.del_user(v_id));
  PERFORM pg_temp.note('payments : DELETE profiles', 'ERR 23503', pg_temp.essai(format(
    'with d as (delete from public.profiles where id = %L returning 1) select count(*)::text from d', v_id)));
  SELECT count(*) INTO v_n FROM public.payments WHERE member_id = v_id;
  PERFORM pg_temp.note('payments : paiement conservé', '1', v_n::text);
  SELECT count(*) INTO v_n FROM public.profiles WHERE id = v_id;
  PERFORM pg_temp.note('payments : profil conservé', '1', v_n::text);

  v_id := pg_temp.compte('bookings');
  INSERT INTO public.bookings (gym_id, slot_id, member_id, status) VALUES (c_studio, v_slot, v_id, 'cancelled');
  PERFORM pg_temp.note('bookings : DELETE auth.users', 'ERR 23503', pg_temp.del_user(v_id));
  SELECT count(*) INTO v_n FROM public.bookings WHERE member_id = v_id;
  PERFORM pg_temp.note('bookings : réservation conservée', '1', v_n::text);

  v_id := pg_temp.compte('credits');
  INSERT INTO public.member_credits (gym_id, member_id) VALUES (c_studio, v_id);
  PERFORM pg_temp.note('member_credits : DELETE auth.users', 'ERR 23503', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('subs');
  INSERT INTO public.member_subscriptions (gym_id, member_id, starts_at, status) VALUES (c_studio, v_id, now(), 'expired');
  PERFORM pg_temp.note('member_subscriptions : DELETE auth.users', 'ERR 23503', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('adjust');
  INSERT INTO public.credit_adjustments (gym_id, member_id, delta, applied_delta, reason, granted_by)
  VALUES (c_studio, v_id, 1, 1, 'Banc GYM-114', c_admin);
  PERFORM pg_temp.note('credit_adjustments : DELETE auth.users', 'ERR 23503', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('penalty');
  INSERT INTO public.penalties (gym_id, member_id, type) VALUES (c_studio, v_id, 'warning');
  PERFORM pg_temp.note('penalties : DELETE auth.users', 'ERR 23503', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('mollie');
  INSERT INTO public.mollie_customers (gym_id, member_id, mollie_customer_id) VALUES (c_studio, v_id, 'cst_gym114banc');
  PERFORM pg_temp.note('mollie_customers : DELETE auth.users', 'ERR 23503', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('consent');
  INSERT INTO public.consent_history (user_id, consent_type, version, granted) VALUES (v_id, 'terms', 'gym114', true);
  PERFORM pg_temp.note('consent_history : DELETE auth.users', 'ERR 23503', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('gdpr');
  INSERT INTO public.gdpr_requests (user_id, request_type) VALUES (v_id, 'export');
  PERFORM pg_temp.note('gdpr_requests : DELETE auth.users', 'ERR 23503', pg_temp.del_user(v_id));

  -- ── EXISTANT : membre staging réel avec paiements et réservations ───────────────────
  SELECT p.member_id INTO v_id FROM public.payments p
   WHERE EXISTS (SELECT 1 FROM public.bookings b WHERE b.member_id = p.member_id)
   GROUP BY p.member_id ORDER BY count(*) DESC LIMIT 1;
  PERFORM pg_temp.note('existant : membre avec paiements et réservations trouvé', 't', (v_id IS NOT NULL)::text);
  PERFORM pg_temp.note('existant : DELETE auth.users', 'ERR 23503', pg_temp.del_user(v_id));
  PERFORM pg_temp.note('existant : DELETE profiles', 'ERR 23503', pg_temp.essai(format(
    'with d as (delete from public.profiles where id = %L returning 1) select count(*)::text from d', v_id)));

  -- ── VIERGE : appareil, favori, adhésion partent avec le compte ──────────────────────
  v_id := pg_temp.compte('vierge');
  INSERT INTO public.user_devices (user_id, push_token, device_type, push_provider)
  VALUES (v_id, 'ExponentPushToken[gym114banc]', 'ios', 'expo');
  INSERT INTO public.favorites (gym_id, member_id, activity_id, day_of_week, local_time)
  VALUES (c_studio, v_id, v_activity, 1, '18:00');
  SELECT (SELECT count(*) FROM public.user_devices WHERE user_id = v_id)
       + (SELECT count(*) FROM public.favorites WHERE member_id = v_id)
       + (SELECT count(*) FROM public.member_gyms WHERE member_id = v_id) INTO v_n;
  PERFORM pg_temp.note('vierge : appareil + favori + adhésion avant', '3', v_n::text);
  PERFORM pg_temp.note('vierge : DELETE auth.users', 'OK 1', pg_temp.del_user(v_id));
  SELECT (SELECT count(*) FROM public.user_devices WHERE user_id = v_id)
       + (SELECT count(*) FROM public.favorites WHERE member_id = v_id)
       + (SELECT count(*) FROM public.member_gyms WHERE member_id = v_id)
       + (SELECT count(*) FROM public.profiles WHERE id = v_id) INTO v_n;
  PERFORM pg_temp.note('vierge : tout est parti (profil compris)', '0', v_n::text);
END $$;

SELECT n, ok, cas, attendu, obtenu FROM releve ORDER BY n;

ROLLBACK;
