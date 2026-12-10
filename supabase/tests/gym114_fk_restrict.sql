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
--   par table  chaque refus doit nommer SA contrainte (pas seulement 23503).
--              Un compte NEUF par table protégée, avec UNE seule ligne d'historique dans
--              cette table et rien ailleurs : DELETE auth.users REFUSÉ (23503), la ligne et
--              le profil sont toujours là. Pour payments, DELETE profiles aussi refusé.
--   existant   un membre staging réel avec paiements et réservations, qu'aucune FK NO ACTION ne
--              protège déjà : DELETE refusé PAR UNE DES 9 FK RESTRICT (le nom est vérifié).
--              Choisi dynamiquement (le plus de paiements parmi les non protégés). Au 10/12 sur
--              staging, le seul candidat est le compte neutralisé monie.ant+gym114.
--   vierge     un compte NEUF sans historique (appareil, favori, adhésion) : DELETE auth.users
--              passe, appareil, favori, adhésion et profil partent avec.
--
-- ⚠️ Tous les comptes neufs naissent et meurent dans la transaction : aucun ménage.
-- ⛔ STAGING UNIQUEMENT : identifiants du staging en dur, et DELETE tenté sur un vrai membre.
--    Un garde au début refuse de tourner ailleurs. En prod : gym114_fk_restrict_catalogue.sql.

BEGIN;

-- Garde : refuse de tourner hors staging (salle Studio Test et gérant admin-multi absents en prod).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.nexxia_gyms WHERE id = '11111111-1111-1111-1111-111111111111')
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = 'ceb2bd7f-5d5b-4a19-b774-89a728d8f924') THEN
    RAISE EXCEPTION 'GYM-114 : banc réservé au STAGING (Studio Test / admin-multi introuvables)';
  END IF;
END $$;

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
  v_slot uuid; v_activity uuid; v_id uuid; v_txt text; v_sql text; v_n int; r record;
BEGIN
  -- ── CATALOGUE ──────────────────────────────────────────────────────────────────────
  -- Lu sur pg_constraint (indépendant du search_path) : seul ON DELETE doit avoir changé.
  FOR r IN SELECT con.conname, con.confdeltype, con.confupdtype, con.confmatchtype, con.condeferrable,
                  con.confrelid = 'public.profiles'::regclass
                    AND con.confkey = ARRAY[(SELECT attnum FROM pg_attribute
                                              WHERE attrelid = 'public.profiles'::regclass AND attname = 'id')]
                    AND con.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = con.conrelid
                       AND attname = CASE WHEN con.conname LIKE '%user\_id\_fkey' THEN 'user_id' ELSE 'member_id' END)]
                    AS shape_ok
             FROM pg_constraint con
            WHERE con.conname = ANY (c_restrict) AND con.contype = 'f' ORDER BY con.conname LOOP
    PERFORM pg_temp.note('catalogue : ' || r.conname, 'RESTRICT', CASE
      WHEN coalesce(r.shape_ok AND r.confupdtype = 'a' AND r.confmatchtype = 's' AND NOT r.condeferrable, false)
       AND r.confdeltype = 'r' THEN 'RESTRICT'
      ELSE format('ondelete %s onupdate %s match %s deferrable %s forme %s',
                  r.confdeltype, r.confupdtype, r.confmatchtype, r.condeferrable, r.shape_ok) END);
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_constraint WHERE conname = ANY (c_restrict) AND contype = 'f';
  PERFORM pg_temp.note('catalogue : les 9 contraintes existent', '9', v_n::text);

  SELECT string_agg(conname, ',' ORDER BY conname) INTO v_txt FROM pg_constraint
   WHERE conname = ANY (c_cascade) AND contype = 'f' AND confdeltype = 'c';
  PERFORM pg_temp.note('catalogue : CASCADE de confort inchangées', 'identiques',
    CASE WHEN v_txt = array_to_string(c_cascade, ',') THEN 'identiques' ELSE coalesce(v_txt, '') END);

  SELECT string_agg(conname, ',' ORDER BY conname) INTO v_txt FROM pg_constraint
   WHERE contype = 'f' AND confrelid = 'public.profiles'::regclass AND confdeltype = 'a';
  PERFORM pg_temp.note('catalogue : NO ACTION inchangées (égalité stricte)', 'identiques',
    CASE WHEN v_txt = c_noaction THEN 'identiques' ELSE coalesce(v_txt, '') END);

  -- ── PAR TABLE : une seule ligne d'historique, DELETE auth.users refusé ──────────────
  SELECT id INTO v_slot FROM public.time_slots WHERE gym_id = c_studio LIMIT 1;
  SELECT id INTO v_activity FROM public.activities WHERE gym_id = c_studio LIMIT 1;

  v_id := pg_temp.compte('payments');
  INSERT INTO public.payments (gym_id, member_id, plan_id, plan_name, amount, status)
  VALUES (c_studio, v_id, 'gym114', 'Banc GYM-114', 0, 'paid');
  PERFORM pg_temp.note('payments : DELETE auth.users', 'ERR 23503 %"payments_member_id_fkey"', pg_temp.del_user(v_id));
  PERFORM pg_temp.note('payments : DELETE profiles', 'ERR 23503 %"payments_member_id_fkey"', pg_temp.essai(format(
    'with d as (delete from public.profiles where id = %L returning 1) select count(*)::text from d', v_id)));
  SELECT count(*) INTO v_n FROM public.payments WHERE member_id = v_id;
  PERFORM pg_temp.note('payments : paiement conservé', '1', v_n::text);
  SELECT count(*) INTO v_n FROM public.profiles WHERE id = v_id;
  PERFORM pg_temp.note('payments : profil conservé', '1', v_n::text);

  v_id := pg_temp.compte('bookings');
  INSERT INTO public.bookings (gym_id, slot_id, member_id, status) VALUES (c_studio, v_slot, v_id, 'cancelled');
  PERFORM pg_temp.note('bookings : DELETE auth.users', 'ERR 23503 %"bookings_member_id_fkey"', pg_temp.del_user(v_id));
  SELECT count(*) INTO v_n FROM public.bookings WHERE member_id = v_id;
  PERFORM pg_temp.note('bookings : réservation conservée', '1', v_n::text);

  v_id := pg_temp.compte('credits');
  INSERT INTO public.member_credits (gym_id, member_id) VALUES (c_studio, v_id);
  PERFORM pg_temp.note('member_credits : DELETE auth.users', 'ERR 23503 %"member_credits_member_id_fkey"', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('subs');
  INSERT INTO public.member_subscriptions (gym_id, member_id, starts_at, status) VALUES (c_studio, v_id, now(), 'expired');
  PERFORM pg_temp.note('member_subscriptions : DELETE auth.users', 'ERR 23503 %"member_subscriptions_member_id_fkey"', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('adjust');
  INSERT INTO public.credit_adjustments (gym_id, member_id, delta, applied_delta, reason, granted_by)
  VALUES (c_studio, v_id, 1, 1, 'Banc GYM-114', c_admin);
  PERFORM pg_temp.note('credit_adjustments : DELETE auth.users', 'ERR 23503 %"credit_adjustments_member_id_fkey"', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('penalty');
  INSERT INTO public.penalties (gym_id, member_id, type) VALUES (c_studio, v_id, 'warning');
  PERFORM pg_temp.note('penalties : DELETE auth.users', 'ERR 23503 %"penalties_member_id_fkey"', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('mollie');
  INSERT INTO public.mollie_customers (gym_id, member_id, mollie_customer_id) VALUES (c_studio, v_id, 'cst_gym114banc');
  PERFORM pg_temp.note('mollie_customers : DELETE auth.users', 'ERR 23503 %"mollie_customers_member_id_fkey"', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('consent');
  INSERT INTO public.consent_history (user_id, consent_type, version, granted) VALUES (v_id, 'terms', 'gym114', true);
  PERFORM pg_temp.note('consent_history : DELETE auth.users', 'ERR 23503 %"consent_history_user_id_fkey"', pg_temp.del_user(v_id));

  v_id := pg_temp.compte('gdpr');
  INSERT INTO public.gdpr_requests (user_id, request_type) VALUES (v_id, 'export');
  PERFORM pg_temp.note('gdpr_requests : DELETE auth.users', 'ERR 23503 %"gdpr_requests_user_id_fkey"', pg_temp.del_user(v_id));

  -- ── EXISTANT : membre staging réel, paiements + réservations, qu'AUCUNE FK NO ACTION ne
  --    protège déjà. Le refus doit venir d'une des 9 contraintes RESTRICT, sinon le cas ne
  --    prouverait rien (les membres payants sont presque tous bloqués par hasard, cf. GYM-114).
  v_sql := 'select p.member_id from public.payments p where exists '
        || '(select 1 from public.bookings b where b.member_id = p.member_id)';
  FOR r IN SELECT con.conrelid::regclass::text AS tbl, a.attname AS col
             FROM pg_constraint con
             JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
            WHERE con.contype = 'f' AND con.confrelid = 'public.profiles'::regclass AND con.confdeltype = 'a' LOOP
    v_sql := v_sql || format(' and not exists (select 1 from %s x where x.%I = p.member_id)', r.tbl, r.col);
  END LOOP;
  EXECUTE v_sql || ' group by p.member_id order by count(*) desc limit 1' INTO v_id;
  PERFORM pg_temp.note('existant : membre payant sans protection NO ACTION trouvé', 'true', (v_id IS NOT NULL)::text);
  v_txt := pg_temp.del_user(v_id);
  PERFORM pg_temp.note('existant : DELETE auth.users refusé par une FK RESTRICT', 'RESTRICT', CASE
    WHEN v_txt ~ ('^ERR 23503 .*"(' || array_to_string(c_restrict, '|') || ')"') THEN 'RESTRICT' ELSE v_txt END);
  v_txt := pg_temp.essai(format(
    'with d as (delete from public.profiles where id = %L returning 1) select count(*)::text from d', v_id));
  PERFORM pg_temp.note('existant : DELETE profiles refusé par une FK RESTRICT', 'RESTRICT', CASE
    WHEN v_txt ~ ('^ERR 23503 .*"(' || array_to_string(c_restrict, '|') || ')"') THEN 'RESTRICT' ELSE v_txt END);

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
