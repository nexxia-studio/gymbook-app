-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-411, LOT L1 — LE DROIT GÉRANT VIENT DE gym_staff, SANS RIEN CHANGER DE VISIBLE    ║
-- ║  BEGIN … ROLLBACK sur staging. Rien ne persiste. CE N'EST PAS UN DÉPLOIEMENT.         ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
-- Ne se lance pas seul : passer par le lanceur, qui ouvre la transaction et la termine par
-- ROLLBACK.
--     supabase/tests/gym411_l1_run.sh                     # migrations déjà appliquées
--     supabase/tests/gym411_l1_run.sh --avec-migrations   # migrations du lot jouées dans la
--                                                         # transaction (avant déploiement)
--
-- Rouge sans les migrations 20261215100000 / 20261215110000, vert avec. `ok` doit être vrai
-- partout. Les comptes et salles neufs naissent et meurent dans la transaction.
--
-- Ce qui est prouvé (spec-l1.md, critères d'acceptation) :
--   catalogue   table, RLS, CHECK, unicité de la ligne active, garde (ni DELETE ni
--               dé-révocation), ACL de gym_staff et de is_gym_admin()
--   remplissage requête de contrôle profils gym_admin ↔ gym_staff = 0 écart
--   parité      is_gym_admin() nouvelle = ancienne définition, pour CHAQUE profil du staging
--   Nico        admin-clone voit les mêmes lignes de sa salle (relevé `avant` si présent)
--   lecture     is_gym_admin() lit gym_staff sur la salle active ; super admin hors table
--   miroir      création de salle, invitation, retrait d'accès, suppression, changement de
--               salle par le service
--   coexistence gym_staff + member_gyms pour la même salle
--   F3          écriture et lecture bornées à la salle active ; grants anon retirés
--
-- ⛔ STAGING UNIQUEMENT : identifiants du staging en dur. Garde en tête.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.nexxia_gyms WHERE id = '11111111-1111-1111-1111-111111111111')
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = 'ceb2bd7f-5d5b-4a19-b774-89a728d8f924') THEN
    RAISE EXCEPTION 'GYM-411 : banc réservé au STAGING (Studio Test / admin-multi introuvables)';
  END IF;
END $$;

CREATE TEMP TABLE IF NOT EXISTS releve (n serial, cas text, attendu text, obtenu text, ok boolean);

-- Joue p_sql en tant que p_uid (rôle authenticated + claims, comme PostgREST).
-- Rend « OK <résultat> » ou « ERR <sqlstate> <hint> <message> ».
CREATE OR REPLACE FUNCTION pg_temp.en_tant_que(p_uid uuid, p_sql text) RETURNS text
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

-- Joue p_sql en tant que postgres (service), même format de retour.
CREATE OR REPLACE FUNCTION pg_temp.essai(p_sql text) RETURNS text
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

CREATE OR REPLACE FUNCTION pg_temp.note(p_cas text, p_attendu text, p_obtenu text) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO releve (cas, attendu, obtenu, ok)
  VALUES (p_cas, p_attendu, coalesce(p_obtenu, '<null>'), coalesce(p_obtenu, '<null>') LIKE p_attendu || '%');
$$;

-- Requête de contrôle de la recette (docs/recettes/gym-411-l1.md), à l'identique.
CREATE OR REPLACE FUNCTION pg_temp.ecarts() RETURNS text
LANGUAGE sql AS $$
  WITH p AS (SELECT id AS user_id, gym_id FROM public.profiles
              WHERE role = 'gym_admin' AND deleted_at IS NULL AND gym_id IS NOT NULL),
       s AS (SELECT user_id, gym_id FROM public.gym_staff WHERE revoked_at IS NULL AND role = 'admin'),
       e AS (SELECT 'manque' AS sens, * FROM (SELECT * FROM p EXCEPT SELECT * FROM s) a
             UNION ALL
             SELECT 'en_trop', * FROM (SELECT * FROM s EXCEPT SELECT * FROM p) b)
  SELECT count(*)::text FROM e;
$$;

DO $$
DECLARE
  c_multi  constant uuid := 'ceb2bd7f-5d5b-4a19-b774-89a728d8f924';  -- admin-multi, gérant Studio Test
  c_clone  constant uuid := 'beb4ab19-f932-4399-8d33-3981b8a3aec0';  -- admin-clone, gérant Dopamine (« Nico »)
  c_r1     constant uuid := '76f757d6-e97f-4899-ab58-6cda8bf0ee3b';  -- r1, membre Dopamine
  c_cockpit constant uuid := '00697076-de2c-4239-b213-1a6884e2fe1c'; -- super admin, sans salle
  c_supp   constant uuid := 'acce2957-387a-4c48-b6e0-51678c6be3f1';  -- gérant supprimé (Studio Test)
  c_studio constant uuid := '11111111-1111-1111-1111-111111111111';  -- Studio Test Staging
  c_dopa   constant uuid := 'a0000000-0000-0000-0000-0000000005ba';  -- Dopamine (Staging Clone)
  c_yoga   constant uuid := '96294d6f-9b91-4e65-803c-a610547d0aaa';  -- Studio Yoga Test 1
  v_neuf   uuid := gen_random_uuid();
  v_invite uuid := gen_random_uuid();
  v_auteur uuid := gen_random_uuid();
  v_gym    uuid;
  v_txt    text;
  v_n      int;
  r        record;
  v_act_dopa uuid; v_act_studio uuid; v_plan_dopa uuid; v_plan_studio uuid;
  v_coach_dopa uuid; v_coach_studio uuid; v_site_dopa uuid; v_site_studio uuid;
BEGIN
  -- ══ CATALOGUE ═══════════════════════════════════════════════════════════════════════
  PERFORM pg_temp.note('gym_staff existe', 'oui', CASE WHEN to_regclass('public.gym_staff') IS NOT NULL THEN 'oui' ELSE 'absente' END);
  SELECT relrowsecurity::text INTO v_txt FROM pg_class WHERE oid = 'public.gym_staff'::regclass;
  PERFORM pg_temp.note('gym_staff : RLS activée', 'true', v_txt);

  SELECT string_agg(column_name, ',' ORDER BY column_name) INTO v_txt
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'gym_staff';
  PERFORM pg_temp.note('gym_staff : colonnes', 'created_at,created_by,gym_id,id,revoked_at,revoked_by,role,user_id', v_txt);

  SELECT string_agg(p, ',' ORDER BY p) INTO v_txt FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
   WHERE has_table_privilege('anon', 'public.gym_staff', p);
  PERFORM pg_temp.note('ACL : anon sans aucun droit sur gym_staff', 'aucun', coalesce(v_txt, 'aucun'));
  SELECT string_agg(p, ',' ORDER BY p) INTO v_txt FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
   WHERE has_table_privilege('authenticated', 'public.gym_staff', p);
  PERFORM pg_temp.note('ACL : authenticated SELECT seul sur gym_staff', 'SELECT', v_txt);
  SELECT string_agg(p, ',' ORDER BY p) INTO v_txt FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
   WHERE has_table_privilege('service_role', 'public.gym_staff', p);
  PERFORM pg_temp.note('ACL : service_role SELECT seul en L1 (le miroir écrit)', 'SELECT', v_txt);

  SELECT p.prosecdef::text || ' ' || array_to_string(p.proconfig, ',') || ' ' || pg_get_function_result(p.oid)
         || ' [' || pg_get_function_identity_arguments(p.oid) || ']'
    INTO v_txt FROM pg_proc p WHERE p.oid = 'public.is_gym_admin()'::regprocedure;
  PERFORM pg_temp.note('is_gym_admin() : signature et DEFINER inchangés', 'true search_path=public boolean []', v_txt);
  SELECT string_agg(g, ',' ORDER BY g) INTO v_txt FROM unnest(ARRAY['anon','authenticated','service_role']) g
   WHERE has_function_privilege(g, 'public.is_gym_admin()', 'EXECUTE');
  PERFORM pg_temp.note('is_gym_admin() : EXECUTE inchangé', 'anon,authenticated,service_role', v_txt);

  -- ══ REMPLISSAGE ═════════════════════════════════════════════════════════════════════
  PERFORM pg_temp.note('contrôle profils gym_admin ↔ gym_staff : 0 écart', '0', pg_temp.ecarts());
  SELECT count(*)::text INTO v_txt FROM public.gym_staff WHERE user_id = c_supp;
  PERFORM pg_temp.note('gérant supprimé : aucune ligne gym_staff', '0', v_txt);
  SELECT count(*)::text INTO v_txt FROM public.gym_staff WHERE user_id = c_cockpit;
  PERFORM pg_temp.note('super admin : hors gym_staff', '0', v_txt);
  SELECT gym_id::text || ' ' || role || ' ' || (revoked_at IS NULL)::text INTO v_txt
    FROM public.gym_staff WHERE user_id = c_clone;
  PERFORM pg_temp.note('admin-clone : ligne admin active sur Dopamine', c_dopa::text || ' admin true', v_txt);

  -- ══ PARITÉ : chaque profil du staging ═══════════════════════════════════════════════
  v_n := 0; v_txt := NULL;
  FOR r IN SELECT p.id, (p.role IN ('gym_admin', 'super_admin')) AS ancien
             FROM public.profiles p WHERE p.deleted_at IS NULL LOOP
    IF pg_temp.en_tant_que(r.id, 'select public.is_gym_admin()::text') <> 'OK ' || r.ancien::text THEN
      v_n := v_n + 1; v_txt := coalesce(v_txt || ',', '') || r.id::text;
    END IF;
  END LOOP;
  PERFORM pg_temp.note('parité is_gym_admin() ancienne ↔ nouvelle, tous profils actifs', '0', v_n::text || coalesce(' ' || v_txt, ''));
  FOR r IN SELECT p.id FROM public.profiles p WHERE p.deleted_at IS NOT NULL AND p.role = 'gym_admin' LOOP
    PERFORM pg_temp.note('parité : gérant supprimé → NULL (comme avant)', 'OK |',
      pg_temp.en_tant_que(r.id, 'select public.is_gym_admin()::text') || '|');
  END LOOP;
  PERFORM pg_temp.note('parité : sans profil → NULL (comme avant)', 'OK |',
    pg_temp.en_tant_que(gen_random_uuid(), 'select public.is_gym_admin()::text') || '|');

  -- ══ NICO (admin-clone) : mêmes lignes visibles ═══════════════════════════════════════
  FOR r IN SELECT t FROM unnest(ARRAY['bookings','payments','member_subscriptions','gym_plans','time_slots','profiles']) t LOOP
    EXECUTE format('select count(*)::text from public.%I where gym_id = %L', r.t, c_dopa) INTO v_txt;
    IF to_regclass('pg_temp.avant') IS NOT NULL THEN
      SELECT a.n::text INTO v_txt FROM avant a WHERE a.t = r.t;
    END IF;
    PERFORM pg_temp.note('admin-clone voit ' || r.t || ' de Dopamine (= avant)', 'OK ' || v_txt,
      pg_temp.en_tant_que(c_clone, format('select count(*)::text from public.%I where gym_id = %L', r.t, c_dopa)));
  END LOOP;
  PERFORM pg_temp.note('admin-clone : UPDATE d''une formule de sa salle (policy is_gym_admin)', 'OK 1',
    pg_temp.en_tant_que(c_clone, format(
      'with u as (update public.gym_plans set name = name where id = (select id from public.gym_plans where gym_id = %L limit 1) returning 1) select count(*)::text from u', c_dopa)));
  PERFORM pg_temp.note('r1 (membre) : UPDATE d''une formule → 0 ligne', 'OK 0',
    pg_temp.en_tant_que(c_r1, format(
      'with u as (update public.gym_plans set name = name where gym_id = %L returning 1) select count(*)::text from u', c_dopa)));

  -- ══ LECTURE : is_gym_admin() suit gym_staff et la salle active ═══════════════════════
  PERFORM pg_temp.note('super admin sans ligne : passe-droit', 'OK true',
    pg_temp.en_tant_que(c_cockpit, 'select public.is_gym_admin()::text'));
  -- r1 reçoit une ligne gym_staff sur une AUTRE salle que sa salle active : rien.
  INSERT INTO public.gym_staff (user_id, gym_id, role) VALUES (c_r1, c_studio, 'admin');
  PERFORM pg_temp.note('ligne gym_staff hors salle active : pas gérant', 'OK false',
    pg_temp.en_tant_que(c_r1, 'select public.is_gym_admin()::text'));
  -- puis sur sa salle active : gérant (la table décide, pas profiles.role).
  INSERT INTO public.gym_staff (user_id, gym_id, role) VALUES (c_r1, c_dopa, 'admin');
  PERFORM pg_temp.note('ligne gym_staff sur la salle active : gérant', 'OK true',
    pg_temp.en_tant_que(c_r1, 'select public.is_gym_admin()::text'));
  UPDATE public.gym_staff SET revoked_at = now() WHERE user_id = c_r1 AND revoked_at IS NULL;
  PERFORM pg_temp.note('ligne révoquée : plus gérant', 'OK false',
    pg_temp.en_tant_que(c_r1, 'select public.is_gym_admin()::text'));

  -- ══ GARDES DE LA TABLE ══════════════════════════════════════════════════════════════
  PERFORM pg_temp.note('CHECK rôle : coach refusé (GYM-176 plus tard)', 'ERR 23514',
    pg_temp.essai(format('insert into public.gym_staff (user_id, gym_id, role) values (%L, %L, ''coach'') returning 1', c_r1, c_yoga)));
  PERFORM pg_temp.note('une seule ligne active par (user, salle)', 'ERR 23505',
    pg_temp.essai(format('insert into public.gym_staff (user_id, gym_id, role) values (%L, %L, ''admin'') returning 1', c_clone, c_dopa)));
  PERFORM pg_temp.note('DELETE refusé (historique)', 'ERR 42501',
    pg_temp.essai(format('with d as (delete from public.gym_staff where user_id = %L returning 1) select count(*)::text from d', c_r1)));
  PERFORM pg_temp.note('dé-révocation refusée', 'ERR 42501',
    pg_temp.essai(format('with u as (update public.gym_staff set revoked_at = null where user_id = %L and gym_id = %L returning 1) select count(*)::text from u', c_r1, c_dopa)));
  PERFORM pg_temp.note('changement de user_id refusé', 'ERR 42501',
    pg_temp.essai(format('with u as (update public.gym_staff set user_id = %L where user_id = %L and gym_id = %L returning 1) select count(*)::text from u', c_multi, c_clone, c_dopa)));
  PERFORM pg_temp.note('INSERT d''une ligne déjà révoquée refusé', 'ERR 42501',
    pg_temp.essai(format('insert into public.gym_staff (user_id, gym_id, role, revoked_at) values (%L, %L, ''admin'', now()) returning 1', c_r1, c_yoga)));
  PERFORM pg_temp.note('INSERT : created_at forcé à now()', 'OK true',
    pg_temp.essai(format('with i as (insert into public.gym_staff (user_id, gym_id, role, created_at) values (%L, %L, ''admin'', ''2020-01-01'') returning created_at) select (created_at = now())::text from i', c_cockpit, c_yoga)));
  UPDATE public.gym_staff SET revoked_at = now() WHERE user_id = c_cockpit AND gym_id = c_yoga AND revoked_at IS NULL;
  PERFORM pg_temp.note('TRUNCATE refusé (historique)', 'ERR 42501',
    pg_temp.essai('truncate public.gym_staff'));
  PERFORM pg_temp.note('nouvelle ligne active après révocation : permise', 'OK 1',
    pg_temp.essai(format('with i as (insert into public.gym_staff (user_id, gym_id, role) values (%L, %L, ''admin'') returning 1) select count(*)::text from i', c_r1, c_dopa)));
  UPDATE public.gym_staff SET revoked_at = now() WHERE user_id = c_r1 AND revoked_at IS NULL;

  -- ══ RLS DE gym_staff ═════════════════════════════════════════════════════════════════
  PERFORM pg_temp.note('admin-multi voit l''équipe de Studio Test seulement', 'OK 0',
    pg_temp.en_tant_que(c_multi, format('select count(*)::text from public.gym_staff where gym_id <> %L', c_studio)));
  PERFORM pg_temp.note('admin-multi voit toute l''équipe de Studio Test (historique compris)',
    'OK ' || (SELECT count(*) FROM public.gym_staff WHERE gym_id = c_studio)::text,
    pg_temp.en_tant_que(c_multi, format('select count(*)::text from public.gym_staff where gym_id = %L', c_studio)));
  PERFORM pg_temp.note('r1 voit ses propres lignes (historique)', 'OK 3',
    pg_temp.en_tant_que(c_r1, 'select count(*)::text from public.gym_staff'));
  PERFORM pg_temp.note('r1 ne voit pas la ligne de son gérant', 'OK 0',
    pg_temp.en_tant_que(c_r1, format('select count(*)::text from public.gym_staff where user_id = %L', c_clone)));
  PERFORM pg_temp.note('super admin voit toutes les lignes', 'OK ' || (SELECT count(*) FROM public.gym_staff)::text,
    pg_temp.en_tant_que(c_cockpit, 'select count(*)::text from public.gym_staff'));
  PERFORM pg_temp.note('authenticated : INSERT refusé', 'ERR 42501',
    pg_temp.en_tant_que(c_clone, format('insert into public.gym_staff (user_id, gym_id, role) values (%L, %L, ''admin'') returning 1', c_r1, c_dopa)));
  PERFORM pg_temp.note('authenticated : UPDATE refusé', 'ERR 42501',
    pg_temp.en_tant_que(c_clone, 'with u as (update public.gym_staff set revoked_at = now() returning 1) select count(*)::text from u'));

  -- Auteur supprimé : created_by / revoked_by passent à NULL (FK SET NULL) malgré la garde.
  INSERT INTO auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES (v_auteur, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'monie.ant+gym411c@gmail.com', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());
  INSERT INTO public.profiles (id, role, email) VALUES (v_auteur, 'member', 'monie.ant+gym411c@gmail.com') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.gym_staff (user_id, gym_id, role, created_by) VALUES (c_r1, c_yoga, 'admin', v_auteur);
  UPDATE public.gym_staff SET revoked_at = now(), revoked_by = v_auteur WHERE user_id = c_r1 AND gym_id = c_yoga AND revoked_at IS NULL;
  PERFORM pg_temp.note('auteur sans historique : suppression du compte permise', 'OK 1',
    pg_temp.essai(format('with d as (delete from auth.users where id = %L returning 1) select count(*)::text from d', v_auteur)));
  SELECT coalesce(created_by::text, 'null') || ' ' || coalesce(revoked_by::text, 'null') || ' ' || (revoked_at IS NOT NULL)::text
    INTO v_txt FROM public.gym_staff WHERE user_id = c_r1 AND gym_id = c_yoga;
  PERFORM pg_temp.note('auteur supprimé : created_by et revoked_by à NULL, ligne conservée', 'null null true', v_txt);

  -- ══ MIROIR : écrivains de profiles ══════════════════════════════════════════════════
  -- Création de salle (create_gym_self_serve), compte neuf.
  INSERT INTO auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES (v_neuf, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'monie.ant+gym411@gmail.com', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());
  INSERT INTO public.profiles (id, role, email) VALUES (v_neuf, 'member', 'monie.ant+gym411@gmail.com') ON CONFLICT (id) DO NOTHING;
  PERFORM pg_temp.note('compte neuf : create_gym_self_serve', 'OK {',
    pg_temp.en_tant_que(v_neuf, 'select public.create_gym_self_serve(''GYM411 Banc'')::text'));
  SELECT gym_id INTO v_gym FROM public.profiles WHERE id = v_neuf;
  SELECT (gym_id = v_gym)::text || ' ' || (created_by = v_neuf)::text || ' ' || (revoked_at IS NULL)::text INTO v_txt
    FROM public.gym_staff WHERE user_id = v_neuf;
  PERFORM pg_temp.note('création de salle : ligne gym_staff active, created_by = créateur', 'true true true', v_txt);
  PERFORM pg_temp.note('création de salle : gérant de SA salle', 'OK true',
    pg_temp.en_tant_que(v_neuf, 'select public.is_gym_admin()::text'));
  -- Compte neuf, sans autre historique : seule la ligne gym_staff retient sa suppression.
  PERFORM pg_temp.note('gérant : suppression du compte refusée par gym_staff (RESTRICT)',
    'ERR 23503 update or delete on table "profiles" violates foreign key constraint "gym_staff_user_id_fkey"',
    pg_temp.essai(format('with d as (delete from auth.users where id = %L returning 1) select count(*)::text from d', v_neuf)));
  -- Coexistence : gérant ET membre de la même salle.
  SELECT count(*)::text INTO v_txt FROM public.member_gyms WHERE member_id = v_neuf AND gym_id = v_gym;
  PERFORM pg_temp.note('coexistence : créateur aussi dans member_gyms de sa salle', '1', v_txt);
  SELECT count(*)::text INTO v_txt FROM public.gym_staff s JOIN public.member_gyms m
      ON m.member_id = s.user_id AND m.gym_id = s.gym_id
   WHERE s.user_id IN (c_clone, c_multi) AND s.revoked_at IS NULL;
  PERFORM pg_temp.note('coexistence : admin-clone et admin-multi gérants ET membres de leur salle', '2', v_txt);

  -- Invitation (invite-team-member → attach_profile_to_gym), compte neuf.
  INSERT INTO auth.users (id, instance_id, aud, role, email, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES (v_invite, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'monie.ant+gym411b@gmail.com', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());
  INSERT INTO public.profiles (id, role, email) VALUES (v_invite, 'member', 'monie.ant+gym411b@gmail.com') ON CONFLICT (id) DO NOTHING;
  PERFORM public.attach_profile_to_gym(v_invite, c_studio, 'gym_admin');
  SELECT count(*)::text INTO v_txt FROM public.gym_staff WHERE user_id = v_invite AND gym_id = c_studio AND revoked_at IS NULL;
  PERFORM pg_temp.note('invitation : ligne gym_staff active sur Studio Test', '1', v_txt);
  PERFORM pg_temp.note('invitation : contrôle 0 écart', '0', pg_temp.ecarts());
  -- Rejouer l'invitation (idempotence) : pas de doublon, pas d'erreur.
  PERFORM public.attach_profile_to_gym(v_invite, c_studio, 'gym_admin');
  SELECT count(*)::text INTO v_txt FROM public.gym_staff WHERE user_id = v_invite;
  PERFORM pg_temp.note('invitation rejouée : toujours une seule ligne', '1', v_txt);
  -- Coexistence : nouvelle adhésion d'un gérant à SA salle, sans conflit.
  PERFORM pg_temp.note('coexistence : member_gyms du gérant invité existe', 'OK 1',
    pg_temp.essai(format('select count(*)::text from public.member_gyms where member_id = %L and gym_id = %L', v_invite, c_studio)));
  -- Un gérant actif reçoit une (nouvelle) adhésion à SA salle : aucun conflit avec gym_staff.
  DELETE FROM public.member_gyms WHERE member_id = v_invite AND gym_id = c_studio;
  PERFORM pg_temp.note('coexistence : nouvelle adhésion d''un gérant actif à sa salle', 'OK 1',
    pg_temp.essai(format('with i as (insert into public.member_gyms (member_id, gym_id) values (%L, %L) returning 1) select count(*)::text from i', v_invite, c_studio)));
  SELECT count(*)::text INTO v_txt FROM public.gym_staff WHERE user_id = v_invite AND gym_id = c_studio AND revoked_at IS NULL;
  PERFORM pg_temp.note('coexistence : sa ligne gym_staff reste active', '1', v_txt);

  -- Retrait d'accès (team-access : role → member), en service.
  UPDATE public.profiles SET role = 'member' WHERE id = v_invite;
  SELECT (revoked_at IS NOT NULL)::text || ' ' || coalesce(revoked_by::text, 'null') INTO v_txt
    FROM public.gym_staff WHERE user_id = v_invite;
  PERFORM pg_temp.note('retrait d''accès : ligne révoquée, pas effacée (service → revoked_by null)', 'true null', v_txt);
  PERFORM pg_temp.note('retrait d''accès : plus gérant', 'OK false',
    pg_temp.en_tant_que(v_invite, 'select public.is_gym_admin()::text'));
  PERFORM pg_temp.note('retrait d''accès : contrôle 0 écart', '0', pg_temp.ecarts());
  -- Ré-invitation : nouvelle ligne, l'ancienne reste.
  PERFORM public.attach_profile_to_gym(v_invite, c_studio, 'gym_admin');
  SELECT count(*)::text || ' ' || count(*) FILTER (WHERE revoked_at IS NULL)::text INTO v_txt
    FROM public.gym_staff WHERE user_id = v_invite;
  PERFORM pg_temp.note('ré-invitation : 2 lignes dont 1 active', '2 1', v_txt);

  -- Suppression de compte (delete-account : deleted_at), en service.
  UPDATE public.profiles SET deleted_at = now() WHERE id = v_invite;
  SELECT count(*) FILTER (WHERE revoked_at IS NULL)::text INTO v_txt FROM public.gym_staff WHERE user_id = v_invite;
  PERFORM pg_temp.note('suppression de compte : plus aucune ligne active', '0', v_txt);
  PERFORM pg_temp.note('suppression de compte : contrôle 0 écart', '0', pg_temp.ecarts());

  -- Retrait d'accès joué PAR un gérant authentifié (trace revoked_by), via SQL direct :
  -- impossible, role est hors du GRANT UPDATE. On le vérifie.
  PERFORM pg_temp.note('gérant : PATCH profiles.role refusé (GYM-203, inchangé)', 'ERR 42501',
    pg_temp.en_tant_que(c_multi, format('with u as (update public.profiles set role = ''member'' where id = %L returning 1) select count(*)::text from u', v_neuf)));

  -- Changement de salle d'un gérant par le service (seul chemin, GYM-409).
  INSERT INTO public.member_gyms (member_id, gym_id) VALUES (c_multi, c_yoga) ON CONFLICT DO NOTHING;
  UPDATE public.profiles SET gym_id = c_yoga WHERE id = c_multi;
  SELECT string_agg(gym_id::text || ':' || (revoked_at IS NULL)::text, ',' ORDER BY created_at) INTO v_txt
    FROM public.gym_staff WHERE user_id = c_multi;
  PERFORM pg_temp.note('service : gérant changé de salle → ancienne révoquée, nouvelle active',
    c_studio::text || ':false,' || c_yoga::text || ':true', v_txt);
  PERFORM pg_temp.note('changement de salle : contrôle 0 écart', '0', pg_temp.ecarts());
  UPDATE public.profiles SET gym_id = c_studio WHERE id = c_multi;

  -- Une écriture qui ne touche ni rôle, ni salle, ni suppression : aucune ligne nouvelle.
  SELECT count(*) INTO v_n FROM public.gym_staff;
  UPDATE public.profiles SET first_name = first_name WHERE id = c_clone;
  UPDATE public.profiles SET role = role WHERE id = c_clone;
  PERFORM pg_temp.note('écriture neutre : gym_staff inchangé', v_n::text, (SELECT count(*)::text FROM public.gym_staff));
  -- Audit : un gérant révoqué dans gym_staff seul ne se réactive pas par un PATCH neutre de
  -- sa salle (gym_id écrivable par authenticated). Puis on le rétablit pour la suite.
  UPDATE public.gym_staff SET revoked_at = now() WHERE user_id = c_clone AND revoked_at IS NULL;
  PERFORM pg_temp.note('gérant révoqué : PATCH gym_id = même salle accepté', 'OK 1',
    pg_temp.en_tant_que(c_clone, 'with u as (update public.profiles set gym_id = gym_id where id = auth.uid() returning 1) select count(*)::text from u'));
  PERFORM pg_temp.note('gérant révoqué : le PATCH neutre ne rend pas l''accès', 'OK false',
    pg_temp.en_tant_que(c_clone, 'select public.is_gym_admin()::text'));
  INSERT INTO public.gym_staff (user_id, gym_id, role) VALUES (c_clone, c_dopa, 'admin');
  PERFORM pg_temp.note('admin-clone rétabli : contrôle 0 écart', '0', pg_temp.ecarts());

  -- ══ F3 ═══════════════════════════════════════════════════════════════════════════════
  SELECT id INTO v_act_dopa   FROM public.activities WHERE gym_id = c_dopa   ORDER BY id LIMIT 1;
  SELECT id INTO v_act_studio FROM public.activities WHERE gym_id = c_studio ORDER BY id LIMIT 1;
  SELECT id INTO v_plan_dopa   FROM public.gym_plans WHERE gym_id = c_dopa   ORDER BY id LIMIT 1;
  SELECT id INTO v_plan_studio FROM public.gym_plans WHERE gym_id = c_studio ORDER BY id LIMIT 1;
  SELECT id INTO v_coach_dopa   FROM public.coaches WHERE gym_id = c_dopa   ORDER BY id LIMIT 1;
  SELECT id INTO v_coach_studio FROM public.coaches WHERE gym_id = c_studio ORDER BY id LIMIT 1;
  INSERT INTO public.gym_sites (gym_id, name, slug, address, city) VALUES (c_dopa, 'Banc 411', 'banc-411-dopa', 'rue', 'Neupré') RETURNING id INTO v_site_dopa;
  INSERT INTO public.gym_sites (gym_id, name, slug, address, city) VALUES (c_studio, 'Banc 411', 'banc-411-studio', 'rue', 'Liège') RETURNING id INTO v_site_studio;
  -- Une ligne Dopamine de chaque table, posée par le service.
  INSERT INTO public.activity_translations (activity_id, language, name) VALUES (v_act_dopa, 'nl', 'Banc');
  INSERT INTO public.gym_plan_translations (plan_id, language, name) VALUES (v_plan_dopa, 'nl', 'Banc');
  INSERT INTO public.coach_sites (coach_id, site_id) VALUES (v_coach_dopa, v_site_dopa);

  -- admin-multi (Studio Test) contre Dopamine : tout refusé.
  PERFORM pg_temp.note('F3 activity_translations : INSERT autre salle refusé', 'ERR 42501',
    pg_temp.en_tant_que(c_multi, format('insert into public.activity_translations (activity_id, language, name) values (%L, ''en'', ''x'') returning 1', v_act_dopa)));
  PERFORM pg_temp.note('F3 activity_translations : UPDATE autre salle → 0', 'OK 0',
    pg_temp.en_tant_que(c_multi, format('with u as (update public.activity_translations set name = ''pirate'' where activity_id = %L returning 1) select count(*)::text from u', v_act_dopa)));
  PERFORM pg_temp.note('F3 activity_translations : DELETE autre salle → 0', 'OK 0',
    pg_temp.en_tant_que(c_multi, format('with d as (delete from public.activity_translations where activity_id = %L returning 1) select count(*)::text from d', v_act_dopa)));
  PERFORM pg_temp.note('F3 activity_translations : SELECT autre salle → 0', 'OK 0',
    pg_temp.en_tant_que(c_multi, format('select count(*)::text from public.activity_translations where activity_id = %L', v_act_dopa)));
  PERFORM pg_temp.note('F3 activity_translations : déplacer sa ligne vers une autre salle refusé', 'ERR 42501',
    pg_temp.en_tant_que(c_clone, format('with u as (update public.activity_translations set activity_id = %L where activity_id = %L returning 1) select count(*)::text from u', v_act_studio, v_act_dopa)));

  PERFORM pg_temp.note('F3 gym_plan_translations : INSERT autre salle refusé', 'ERR 42501',
    pg_temp.en_tant_que(c_multi, format('insert into public.gym_plan_translations (plan_id, language, name) values (%L, ''en'', ''x'') returning 1', v_plan_dopa)));
  PERFORM pg_temp.note('F3 gym_plan_translations : UPDATE autre salle → 0', 'OK 0',
    pg_temp.en_tant_que(c_multi, format('with u as (update public.gym_plan_translations set name = ''pirate'' where plan_id = %L returning 1) select count(*)::text from u', v_plan_dopa)));
  PERFORM pg_temp.note('F3 gym_plan_translations : DELETE autre salle → 0', 'OK 0',
    pg_temp.en_tant_que(c_multi, format('with d as (delete from public.gym_plan_translations where plan_id = %L returning 1) select count(*)::text from d', v_plan_dopa)));
  PERFORM pg_temp.note('F3 gym_plan_translations : SELECT autre salle → 0', 'OK 0',
    pg_temp.en_tant_que(c_multi, format('select count(*)::text from public.gym_plan_translations where plan_id = %L', v_plan_dopa)));
  PERFORM pg_temp.note('F3 gym_plan_translations : déplacer sa ligne vers une autre salle refusé', 'ERR 42501',
    pg_temp.en_tant_que(c_clone, format('with u as (update public.gym_plan_translations set plan_id = %L where plan_id = %L returning 1) select count(*)::text from u', v_plan_studio, v_plan_dopa)));

  PERFORM pg_temp.note('F3 coach_sites : INSERT autre salle refusé', 'ERR 42501',
    pg_temp.en_tant_que(c_multi, format('insert into public.coach_sites (coach_id, site_id) values (%L, %L) returning 1', v_coach_dopa, v_site_dopa)));
  PERFORM pg_temp.note('F3 coach_sites : coach à soi + site d''une autre salle refusé', 'ERR 42501',
    pg_temp.en_tant_que(c_multi, format('insert into public.coach_sites (coach_id, site_id) values (%L, %L) returning 1', v_coach_studio, v_site_dopa)));
  PERFORM pg_temp.note('F3 coach_sites : DELETE autre salle → 0', 'OK 0',
    pg_temp.en_tant_que(c_multi, format('with d as (delete from public.coach_sites where coach_id = %L returning 1) select count(*)::text from d', v_coach_dopa)));
  PERFORM pg_temp.note('F3 coach_sites : SELECT autre salle → 0', 'OK 0',
    pg_temp.en_tant_que(c_multi, format('select count(*)::text from public.coach_sites where coach_id = %L', v_coach_dopa)));
  PERFORM pg_temp.note('F3 coach_sites : UPDATE autre salle → 0', 'OK 0',
    pg_temp.en_tant_que(c_multi, format('with u as (update public.coach_sites set site_id = site_id where coach_id = %L returning 1) select count(*)::text from u', v_coach_dopa)));
  PERFORM pg_temp.note('F3 coach_sites : déplacer sa ligne vers un site d''une autre salle refusé', 'ERR 42501',
    pg_temp.en_tant_que(c_clone, format('with u as (update public.coach_sites set site_id = %L where coach_id = %L returning 1) select count(*)::text from u', v_site_studio, v_coach_dopa)));
  PERFORM pg_temp.note('F3 coach_sites : UPDATE sa salle', 'OK 1',
    pg_temp.en_tant_que(c_clone, format('with u as (update public.coach_sites set site_id = site_id where coach_id = %L returning 1) select count(*)::text from u', v_coach_dopa)));

  -- Chez lui : permis (non-régression).
  PERFORM pg_temp.note('F3 activity_translations : INSERT sa salle', 'OK 1',
    pg_temp.en_tant_que(c_multi, format('insert into public.activity_translations (activity_id, language, name) values (%L, ''en'', ''ok'') returning 1', v_act_studio)));
  PERFORM pg_temp.note('F3 activity_translations : UPDATE sa salle', 'OK 1',
    pg_temp.en_tant_que(c_multi, format('with u as (update public.activity_translations set name = ''ok2'' where activity_id = %L returning 1) select count(*)::text from u', v_act_studio)));
  PERFORM pg_temp.note('F3 activity_translations : DELETE sa salle', 'OK 1',
    pg_temp.en_tant_que(c_multi, format('with d as (delete from public.activity_translations where activity_id = %L returning 1) select count(*)::text from d', v_act_studio)));
  PERFORM pg_temp.note('F3 gym_plan_translations : INSERT sa salle', 'OK 1',
    pg_temp.en_tant_que(c_multi, format('insert into public.gym_plan_translations (plan_id, language, name) values (%L, ''en'', ''ok'') returning 1', v_plan_studio)));
  PERFORM pg_temp.note('F3 gym_plan_translations : UPDATE sa salle', 'OK 1',
    pg_temp.en_tant_que(c_multi, format('with u as (update public.gym_plan_translations set name = ''ok2'' where plan_id = %L returning 1) select count(*)::text from u', v_plan_studio)));
  PERFORM pg_temp.note('F3 gym_plan_translations : DELETE sa salle', 'OK 1',
    pg_temp.en_tant_que(c_multi, format('with d as (delete from public.gym_plan_translations where plan_id = %L returning 1) select count(*)::text from d', v_plan_studio)));
  PERFORM pg_temp.note('F3 coach_sites : INSERT sa salle', 'OK 1',
    pg_temp.en_tant_que(c_multi, format('insert into public.coach_sites (coach_id, site_id) values (%L, %L) returning 1', v_coach_studio, v_site_studio)));
  PERFORM pg_temp.note('F3 coach_sites : DELETE sa salle', 'OK 1',
    pg_temp.en_tant_que(c_multi, format('with d as (delete from public.coach_sites where coach_id = %L returning 1) select count(*)::text from d', v_coach_studio)));
  PERFORM pg_temp.note('F3 admin-clone lit les traductions de SA salle', 'OK 1',
    pg_temp.en_tant_que(c_clone, format('select count(*)::text from public.activity_translations where activity_id = %L', v_act_dopa)));

  -- Membre : lecture oui (sa salle), écriture non.
  PERFORM pg_temp.note('F3 r1 (membre) lit les traductions de sa salle', 'OK 1',
    pg_temp.en_tant_que(c_r1, format('select count(*)::text from public.gym_plan_translations where plan_id = %L', v_plan_dopa)));
  PERFORM pg_temp.note('F3 r1 (membre) : INSERT refusé', 'ERR 42501',
    pg_temp.en_tant_que(c_r1, format('insert into public.gym_plan_translations (plan_id, language, name) values (%L, ''en'', ''x'') returning 1', v_plan_dopa)));
  PERFORM pg_temp.note('F3 r1 (membre) : UPDATE → 0', 'OK 0',
    pg_temp.en_tant_que(c_r1, format('with u as (update public.gym_plan_translations set name = ''x'' where plan_id = %L returning 1) select count(*)::text from u', v_plan_dopa)));
  -- Super admin : borné comme sur les 25 autres tables (pas de salle active).
  PERFORM pg_temp.note('F3 super admin sans salle : INSERT refusé', 'ERR 42501',
    pg_temp.en_tant_que(c_cockpit, format('insert into public.activity_translations (activity_id, language, name) values (%L, ''de'', ''x'') returning 1', v_act_dopa)));

  -- Grants F3.
  SELECT string_agg(t || ':' || p, ',' ORDER BY t, p) INTO v_txt
    FROM unnest(ARRAY['activity_translations','gym_plan_translations','coach_sites']) t,
         unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
   WHERE has_table_privilege('anon', 'public.' || t, p);
  PERFORM pg_temp.note('F3 ACL : anon sans écriture ni TRUNCATE', 'aucun', coalesce(v_txt, 'aucun'));
  SELECT string_agg(t || ':' || p, ',' ORDER BY t, p) INTO v_txt
    FROM unnest(ARRAY['activity_translations','gym_plan_translations','coach_sites']) t,
         unnest(ARRAY['TRUNCATE','REFERENCES','TRIGGER']) p
   WHERE has_table_privilege('authenticated', 'public.' || t, p);
  PERFORM pg_temp.note('F3 ACL : authenticated sans TRUNCATE/REFERENCES/TRIGGER', 'aucun', coalesce(v_txt, 'aucun'));
  SELECT count(*)::text INTO v_txt FROM pg_policies
   WHERE tablename IN ('activity_translations','gym_plan_translations','coach_sites') AND cmd = 'ALL';
  PERFORM pg_temp.note('F3 : plus aucune policy FOR ALL', '0', v_txt);
  SELECT count(*)::text INTO v_txt FROM pg_policies
   WHERE (qual || coalesce(with_check, '')) ~ 'is_gym_admin' AND (qual || coalesce(with_check, '')) !~ 'get_my_gym_id';
  PERFORM pg_temp.note('plus aucune policy is_gym_admin() sans salle', '0', v_txt);
END $$;

SELECT n, ok, cas, attendu, obtenu FROM releve ORDER BY n;
