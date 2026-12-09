-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-409, ÉTAPE 0 — UN GÉRANT NE QUITTE PAS SA SALLE                                   ║
-- ║  BEGIN … ROLLBACK sur staging. Rien ne persiste. CE N'EST PAS UN DÉPLOIEMENT.         ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
--     psql "$STAGING_URL" -v ON_ERROR_STOP=1 -f supabase/tests/gym409_confinement.sql
--   ou
--     supabase db query --linked -o table -f supabase/tests/gym409_confinement.sql
--
-- Chaque appel est joué EN TANT QUE l'utilisateur (role authenticated + request.jwt.claims),
-- comme le ferait PostgREST. Le relevé final liste attendu / obtenu ; `ok` doit être vrai
-- partout.
--
-- ─────────────────────────────────────────────────────────────────────────────────────
-- LES TROIS POPULATIONS
-- ─────────────────────────────────────────────────────────────────────────────────────
--   admin-multi  gérant de Studio Test, membre des trois salles → TOUT changement de salle
--                REFUSÉ (bascule, PATCH, adhésion). Le PATCH d'une autre colonne passe.
--   r1           membre simple → adhésion self-serve, bascule aller-retour et PATCH vers une
--                salle où il est membre PASSENT (non-régression). PATCH vers une salle
--                étrangère toujours refusé (GYM-338, inchangé).
--   gym409       compte NEUF créé dans la transaction → la chaîne d'attaque complète :
--                create_gym_self_serve OK, puis join_gym_self_serve('dopamine-staging')
--                REFUSÉ, et aucune adhésion créée à Dopamine.
--   + service    une écriture d'administration (postgres) reste libre.
--
-- ⚠️ Le compte gym409 et sa salle naissent et meurent dans la transaction : aucun ménage.
-- Les identifiants ci-dessous sont ceux du STAGING (docs/staging-comptes.md).

BEGIN;

CREATE TEMP TABLE releve (n serial, cas text, attendu text, obtenu text, ok boolean);

-- Joue p_sql en tant que p_uid, rend « OK <résultat> » ou « ERR <sqlstate> <hint> <message> ».
CREATE FUNCTION pg_temp.en_tant_que(p_uid uuid, p_sql text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_res text; v_state text; v_hint text; v_msg text;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  BEGIN
    EXECUTE p_sql INTO v_res;
    v_res := 'OK ' || coalesce(v_res, '');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_hint = PG_EXCEPTION_HINT, v_msg = MESSAGE_TEXT;
    v_res := 'ERR ' || v_state || ' ' || coalesce(v_hint, '') || ' ' || v_msg;
  END;
  PERFORM set_config('role', 'none', true);
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v_res;
END $$;

CREATE FUNCTION pg_temp.note(p_cas text, p_attendu text, p_obtenu text) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO releve (cas, attendu, obtenu, ok)
  VALUES (p_cas, p_attendu, p_obtenu, p_obtenu LIKE p_attendu || '%');
$$;

DO $$
DECLARE
  c_admin  constant uuid := 'ceb2bd7f-5d5b-4a19-b774-89a728d8f924';  -- monie.ant+admin-multi
  c_r1     constant uuid := '76f757d6-e97f-4899-ab58-6cda8bf0ee3b';  -- monie.ant+r1
  c_studio constant uuid := '11111111-1111-1111-1111-111111111111';  -- Studio Test Staging
  c_dopa   constant uuid := 'a0000000-0000-0000-0000-0000000005ba';  -- Dopamine (Staging Clone)
  c_yoga   constant uuid := '96294d6f-9b91-4e65-803c-a610547d0aaa';  -- Studio Yoga Test 1
  v_neuf   uuid := gen_random_uuid();
  v_txt    text;
BEGIN
  -- ── GÉRANT MULTI-SALLES ─────────────────────────────────────────────────────────────
  PERFORM pg_temp.note('admin-multi : switch_active_gym → Yoga (membre)', 'ERR PT403 GYM_ADMIN_GYM_LOCKED',
    pg_temp.en_tant_que(c_admin, format('select public.switch_active_gym(%L)::text', c_yoga)));
  PERFORM pg_temp.note('admin-multi : switch_active_gym → Dopamine (membre)', 'ERR PT403 GYM_ADMIN_GYM_LOCKED',
    pg_temp.en_tant_que(c_admin, format('select public.switch_active_gym(%L)::text', c_dopa)));
  PERFORM pg_temp.note('admin-multi : PATCH profiles.gym_id → Yoga', 'ERR 42501 GYM_ADMIN_GYM_LOCKED',
    pg_temp.en_tant_que(c_admin, format(
      'with u as (update public.profiles set gym_id = %L where id = auth.uid() returning 1) select count(*)::text from u', c_yoga)));
  PERFORM pg_temp.note('admin-multi : PATCH profiles.gym_id → NULL', 'ERR 42501 GYM_ADMIN_GYM_LOCKED',
    pg_temp.en_tant_que(c_admin,
      'with u as (update public.profiles set gym_id = null where id = auth.uid() returning 1) select count(*)::text from u'));
  PERFORM pg_temp.note('admin-multi : join_gym_self_serve(studio-yoga-test-1)', 'ERR PT403 GYM_ADMIN_GYM_LOCKED',
    pg_temp.en_tant_que(c_admin, 'select public.join_gym_self_serve(''studio-yoga-test-1'')::text'));
  PERFORM pg_temp.note('admin-multi : join_gym_self_serve(dopamine-staging)', 'ERR PT403 GYM_ADMIN_GYM_LOCKED',
    pg_temp.en_tant_que(c_admin, 'select public.join_gym_self_serve(''dopamine-staging'')::text'));
  PERFORM pg_temp.note('admin-multi : PATCH first_name (autre colonne)', 'OK 1',
    pg_temp.en_tant_que(c_admin,
      'with u as (update public.profiles set first_name = first_name where id = auth.uid() returning 1) select count(*)::text from u'));
  SELECT gym_id::text INTO v_txt FROM public.profiles WHERE id = c_admin;
  PERFORM pg_temp.note('admin-multi : salle active inchangée', c_studio::text, v_txt);

  -- ── MEMBRE (non-régression) ─────────────────────────────────────────────────────────
  PERFORM pg_temp.note('r1 : join_gym_self_serve(studio-yoga-test-1)', 'OK {',
    pg_temp.en_tant_que(c_r1, 'select public.join_gym_self_serve(''studio-yoga-test-1'')::text'));
  PERFORM pg_temp.note('r1 : switch_active_gym → Yoga', 'OK {"gym_id"',
    pg_temp.en_tant_que(c_r1, format('select public.switch_active_gym(%L)::text', c_yoga)));
  PERFORM pg_temp.note('r1 : switch_active_gym → Dopamine (retour)', 'OK {"gym_id"',
    pg_temp.en_tant_que(c_r1, format('select public.switch_active_gym(%L)::text', c_dopa)));
  PERFORM pg_temp.note('r1 : PATCH gym_id → Yoga (membre)', 'OK 1',
    pg_temp.en_tant_que(c_r1, format(
      'with u as (update public.profiles set gym_id = %L where id = auth.uid() returning 1) select count(*)::text from u', c_yoga)));
  PERFORM pg_temp.note('r1 : PATCH gym_id → Studio Test (non membre)', 'ERR 42501',
    pg_temp.en_tant_que(c_r1, format(
      'with u as (update public.profiles set gym_id = %L where id = auth.uid() returning 1) select count(*)::text from u', c_studio)));

  -- ── CHAÎNE D'ATTAQUE COMPLÈTE, COMPTE NEUF ──────────────────────────────────────────
  INSERT INTO auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES (v_neuf, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'monie.ant+gym409@gmail.com', now(),
          '{"provider":"email","providers":["email"]}', '{}', now(), now());
  INSERT INTO public.profiles (id, role, email) VALUES (v_neuf, 'member', 'monie.ant+gym409@gmail.com') ON CONFLICT (id) DO NOTHING;
  SELECT coalesce(gym_id::text, 'NULL') || ' ' || role INTO v_txt FROM public.profiles WHERE id = v_neuf;
  PERFORM pg_temp.note('gym409 : profil neuf, sans salle', 'NULL member', v_txt);

  PERFORM pg_temp.note('gym409 : create_gym_self_serve', 'OK {',
    pg_temp.en_tant_que(v_neuf, 'select public.create_gym_self_serve(''GYM409 Banc'')::text'));
  PERFORM pg_temp.note('gym409 : join_gym_self_serve(dopamine-staging)', 'ERR PT403 GYM_ADMIN_GYM_LOCKED',
    pg_temp.en_tant_que(v_neuf, 'select public.join_gym_self_serve(''dopamine-staging'')::text'));
  PERFORM pg_temp.note('gym409 : switch_active_gym → Dopamine', 'ERR PT403 GYM_ADMIN_GYM_LOCKED',
    pg_temp.en_tant_que(v_neuf, format('select public.switch_active_gym(%L)::text', c_dopa)));
  PERFORM pg_temp.note('gym409 : PATCH gym_id → Dopamine', 'ERR 42501 GYM_ADMIN_GYM_LOCKED',
    pg_temp.en_tant_que(v_neuf, format(
      'with u as (update public.profiles set gym_id = %L where id = auth.uid() returning 1) select count(*)::text from u', c_dopa)));
  PERFORM pg_temp.note('gym409 : claim_app_gym(Dopamine) reste un no-op', 'OK {"status": "already_attached"}',
    pg_temp.en_tant_que(v_neuf, format('select public.claim_app_gym(%L)::text', c_dopa)));
  SELECT count(*)::text INTO v_txt FROM public.member_gyms WHERE member_id = v_neuf AND gym_id = c_dopa;
  PERFORM pg_temp.note('gym409 : aucune adhésion à Dopamine', '0', v_txt);
  SELECT g.slug INTO v_txt FROM public.profiles p JOIN public.nexxia_gyms g ON g.id = p.gym_id WHERE p.id = v_neuf;
  PERFORM pg_temp.note('gym409 : reste dans SA salle', 'gym409-banc', v_txt);

  -- ── claim_app_gym : la garde elle-même (profil gérant ANORMAL, sans salle) ──────────
  -- Un gérant a toujours une salle ; on la lui retire par postgres pour atteindre la garde.
  UPDATE public.profiles SET gym_id = NULL WHERE id = v_neuf;
  PERFORM pg_temp.note('gym409 sans salle : claim_app_gym(Dopamine)', 'ERR PT403 GYM_ADMIN_GYM_LOCKED',
    pg_temp.en_tant_que(v_neuf, format('select public.claim_app_gym(%L)::text', c_dopa)));
  SELECT coalesce(gym_id::text, 'NULL') || ' ' || (SELECT count(*) FROM public.member_gyms
           WHERE member_id = v_neuf AND gym_id = c_dopa)::text
    INTO v_txt FROM public.profiles WHERE id = v_neuf;
  PERFORM pg_temp.note('gym409 sans salle : ni salle active ni adhésion Dopamine', 'NULL 0', v_txt);

  -- ── Le verrou (GYM-409b) ────────────────────────────────────────────────────────────
  -- La course create ∥ join ne se rejoue pas dans une seule session ; on vérifie que les
  -- trois gardes lisent bien le rôle SOUS VERROU (relecture du déployé).
  SELECT string_agg(proname, ',' ORDER BY proname) INTO v_txt FROM pg_proc
   WHERE pronamespace = 'public'::regnamespace
     AND proname IN ('switch_active_gym', 'join_gym_self_serve', 'claim_app_gym')
     AND pg_get_functiondef(oid) ~ 'WHERE id = v_uid\s+FOR UPDATE;\s+IF v_role = ''gym_admin''';
  PERFORM pg_temp.note('déployé : rôle lu FOR UPDATE dans les 3 gardes',
    'claim_app_gym,join_gym_self_serve,switch_active_gym', coalesce(v_txt, ''));

  -- ── GYM-409c : un gérant SUPPRIMÉ EN DOUCEUR reste confiné ──────────────────────────
  UPDATE public.profiles SET deleted_at = now() WHERE id = c_admin;
  PERFORM pg_temp.note('admin-multi supprimé : switch_active_gym → Yoga', 'ERR PT403 GYM_ADMIN_GYM_LOCKED',
    pg_temp.en_tant_que(c_admin, format('select public.switch_active_gym(%L)::text', c_yoga)));
  UPDATE public.profiles SET deleted_at = NULL WHERE id = c_admin;

  -- ── ACL : anon n'exécute aucune des trois RPC ──────────────────────────────────────
  SELECT string_agg(f, ',' ORDER BY f) INTO v_txt FROM unnest(ARRAY[
    'public.switch_active_gym(uuid)', 'public.join_gym_self_serve(text)', 'public.claim_app_gym(uuid)']) f
   WHERE has_function_privilege('anon', f, 'EXECUTE');
  PERFORM pg_temp.note('ACL : anon sans EXECUTE sur les 3 RPC', 'aucune', coalesce(v_txt, 'aucune'));

  -- ── SERVICE : l'administration reste libre ──────────────────────────────────────────
  UPDATE public.profiles SET gym_id = c_yoga WHERE id = c_admin;
  SELECT gym_id::text INTO v_txt FROM public.profiles WHERE id = c_admin;
  PERFORM pg_temp.note('postgres : UPDATE gym_id d''un gérant', c_yoga::text, v_txt);
END $$;

SELECT n, ok, cas, attendu, obtenu FROM releve ORDER BY n;

ROLLBACK;
