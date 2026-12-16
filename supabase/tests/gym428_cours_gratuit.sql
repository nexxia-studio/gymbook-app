-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-428 — COURS GRATUIT (activities.is_free)                                        ║
-- ║  BANC TRANSACTIONNEL : BEGIN … ROLLBACK. Rien ne persiste. JAMAIS SUR LA PROD.        ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
-- Une section par tâche du plan (docs/features/gym-428-cours-gratuit/plan.md) :
--   section 1 = tâche 1 (colonne is_free), section 2 = tâche 2 (create_booking_atomic) ; les
--   sections suivantes sont ajoutées avec les tâches 3 et 4 (promote_waitlist_atomic,
--   mark_attendance_atomic).
-- Chaque cas = une ligne de `r` (VERT / ROUGE). Aucun RAISE ne sort du banc pour un rouge.
--
-- RÈGLE POUR LES SECTIONS SUIVANTES :
--   · créneaux locaux à chaque CAS ; état du membre posé par le cas lui-même, JUSTE avant
--     l'appel (abonnements expirés, crédits supprimés puis posés si besoin, suspended_until
--     et noshow_count remis à neutre, réservations futures confirmées de la salle annulées
--     pour ne pas fausser le plafond) ;
--   · un MÊME membre est réutilisé d'un cas à l'autre (la salle de staging n'a que 3 membres
--     actifs) : c'est sûr parce que chaque cas remet son membre à neutre avant d'agir et que
--     chaque cas a son propre créneau (aucune collision sur (member, slot)) ;
--   · chaque cas isolé dans son propre sous-bloc BEGIN … EXCEPTION WHEN OTHERS (ROUGE avec
--     SQLSTATE et SQLERRM). Aucun VERT ne doit pouvoir venir d'une exception de préparation :
--     un verdict VERT compare le texte obtenu à un texte attendu précis ;
--   · tout appel à un objet que la migration crée passe par EXECUTE (SQL dynamique) ;
--   · tout rôle usurpé (set_config 'role' et 'request.jwt.claims') est rétabli après le cas,
--     même en cas d'exception ;
--   · pas de CREATE FUNCTION, même temporaire ; aucune donnée insérée dans une autre salle.
--
-- COMMENT LE JOUER (staging buovgpokubrkejunmauq UNIQUEMENT, JAMAIS la prod) :
--   Exception à .claude/rules/tests.md validée par le cockpit pour ce lot : jeu sur le
--   staging, via le MCP Supabase, en transaction ouverte par BEGIN et terminée par ROLLBACK
--   (aucun COMMIT), données limitées à la salle a0000000-0000-0000-0000-0000000005ba.
--   1. Avant fusion : remplacer la ligne `-- @@MIGRATIONS@@` par le contenu des migrations
--      GYM-428 (elles sont rejouées DANS la transaction, rien ne persiste).
--   2. Après fusion et application des migrations : jouer le fichier tel quel.
--   3. Après chaque jeu : vérifier que rien n'a persisté (colonne, signatures, données).
--
-- Fixtures : salle « Dopamine (Staging Clone) », max_active_bookings figé à 3 dans la
-- transaction. Une activité gratuite et une payante naissent dans la transaction (`fx`).
-- requires_coach = false : pas de coach à désigner. Trois membres actifs de la salle :
-- m_a, m_b, m_c. is_gym_admin() déployé lit gym_staff (role 'admin', revoked_at NULL), plus
-- profiles.role.

BEGIN;

-- @@MIGRATIONS@@

CREATE TEMP TABLE r (n int, cas text, attendu text, obtenu text, verdict text) ON COMMIT DROP;
CREATE TEMP TABLE fx (cle text PRIMARY KEY, id uuid) ON COMMIT DROP;

-- ═══ FIXTURES ═══════════════════════════════════════════════════════════════════════════
DO $fx$
DECLARE
  c_gym constant uuid := 'a0000000-0000-0000-0000-0000000005ba'; -- Dopamine (Staging Clone)
  v_act_free uuid;
  v_act_paid uuid;
  v_slot_free uuid;
  v_slot_paid uuid;
  v_membres uuid[];
  v_has_free boolean;
  v_cles text[] := ARRAY['m_a', 'm_b', 'm_c'];
  i int;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  SELECT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'activities'
                    AND column_name = 'is_free') INTO v_has_free;

  -- Plafond de réservations à venir figé (la section « plafond » s'appuie sur 3).
  UPDATE public.nexxia_gyms SET max_active_bookings = 3 WHERE id = c_gym;

  -- Activité payante (slug unique par salle : UNIQUE (gym_id, slug)).
  INSERT INTO public.activities (gym_id, name, slug, duration_min, default_capacity, requires_coach)
  VALUES (c_gym, 'GYM428 payant', 'gym428-payant', 60, 8, false)
  RETURNING id INTO v_act_paid;

  INSERT INTO public.activities (gym_id, name, slug, duration_min, default_capacity, requires_coach)
  VALUES (c_gym, 'GYM428 gratuit', 'gym428-gratuit', 60, 8, false)
  RETURNING id INTO v_act_free;

  -- Posée par le postgres du banc (le seul à écrire is_free ici). Sans la colonne : la
  -- activité « gratuite » reste payante, les sections suivantes rougiront d'elles-mêmes.
  IF v_has_free THEN
    EXECUTE 'UPDATE public.activities SET is_free = true WHERE id = $1' USING v_act_free;
  END IF;

  INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
  VALUES (c_gym, v_act_free, now() + interval '5 days', now() + interval '5 days 1 hour', 8, 'scheduled')
  RETURNING id INTO v_slot_free;
  INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
  VALUES (c_gym, v_act_paid, now() + interval '6 days', now() + interval '6 days 1 hour', 8, 'scheduled')
  RETURNING id INTO v_slot_paid;

  INSERT INTO fx (cle, id) VALUES
    ('gym', c_gym), ('act_free', v_act_free), ('act_paid', v_act_paid),
    ('slot_free', v_slot_free), ('slot_paid', v_slot_paid);

  -- Membres : actifs, de la salle, rôle member, distincts, ordre déterministe. Trois suffisent.
  SELECT array_agg(m ORDER BY m) INTO v_membres FROM (
    SELECT DISTINCT mg.member_id AS m
      FROM public.member_gyms mg JOIN public.profiles p ON p.id = mg.member_id
     WHERE mg.gym_id = c_gym AND p.role = 'member'
       AND p.gym_id = c_gym AND p.deleted_at IS NULL
     ORDER BY mg.member_id LIMIT 3) q;

  IF coalesce(array_length(v_membres, 1), 0) < 3 THEN
    INSERT INTO fx (cle, id) VALUES ('manque_membres', NULL);
  ELSE
    FOR i IN 1..3 LOOP
      INSERT INTO fx (cle, id) VALUES (v_cles[i], v_membres[i]);
    END LOOP;
  END IF;
END $fx$;

-- ═══ SECTION 1 — TÂCHE 1 : activities.is_free ═══════════════════════════════════════════
DO $s1$
DECLARE
  c_gym       uuid := (SELECT id FROM fx WHERE cle = 'gym');
  m_a         uuid := (SELECT id FROM fx WHERE cle = 'm_a');
  v_manque    boolean := EXISTS (SELECT 1 FROM fx WHERE cle = 'manque_membres');
  v_act_paid  uuid := (SELECT id FROM fx WHERE cle = 'act_paid');
  v_adm       uuid;
  v_adm_gym   uuid;
  v_autre_gym uuid;
  v_existe    boolean;
  v_nullable  text;
  v_defaut    text;
  v_type      text;
  v_obtenu    text;
  v_phase     text;
  v_maj       bigint;
  v_vu        bigint;
  v_apres     text;
  v_gym_apres uuid;
  v_act3      uuid;
  v_act_g     uuid;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  SELECT data_type, is_nullable, column_default
    INTO v_type, v_nullable, v_defaut
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'activities' AND column_name = 'is_free';
  v_existe := FOUND;

  -- 11 la colonne existe (boolean)
  INSERT INTO r VALUES (11, 'la colonne activities.is_free existe (boolean)', 'boolean',
    coalesce(v_type, 'absente'), CASE WHEN v_type = 'boolean' THEN 'VERT' ELSE 'ROUGE' END);

  -- 12 NOT NULL
  INSERT INTO r VALUES (12, 'is_free est NOT NULL', 'NO',
    coalesce(v_nullable, 'absente'), CASE WHEN v_nullable = 'NO' THEN 'VERT' ELSE 'ROUGE' END);

  -- 13 défaut false
  INSERT INTO r VALUES (13, 'is_free a pour défaut false', 'false',
    coalesce(v_defaut, 'aucun'), CASE WHEN v_defaut = 'false' THEN 'VERT' ELSE 'ROUGE' END);

  -- 14 une activité insérée sans préciser is_free vaut false
  BEGIN
    INSERT INTO public.activities (gym_id, name, slug, duration_min, default_capacity, requires_coach)
    VALUES (c_gym, 'GYM428 défaut', 'gym428-defaut', 60, 8, false)
    RETURNING id INTO v_act3;
    EXECUTE 'SELECT is_free::text FROM public.activities WHERE id = $1' INTO v_obtenu USING v_act3;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (14, 'une activité insérée sans is_free vaut false', 'false',
    coalesce(v_obtenu, 'null'), CASE WHEN v_obtenu = 'false' THEN 'VERT' ELSE 'ROUGE' END);

  -- 15 un membre voit l'activité mais ne peut pas passer is_free à true.
  -- VERT seulement pour « 0 ligne modifiée » ou « refus 42501 » (droit refusé) ET is_free relu false.
  v_obtenu := NULL; v_apres := NULL; v_phase := 'préparation';
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    IF NOT v_existe THEN RAISE EXCEPTION 'colonne absente'; END IF;
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', m_a, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    v_phase := 'refus';
    SELECT count(*) INTO v_vu FROM public.activities WHERE id = v_act_paid;
    IF v_vu <> 1 THEN
      v_obtenu := 'membre ne voit pas l''activité';
    ELSE
      EXECUTE 'UPDATE public.activities SET is_free = true WHERE id = $1' USING v_act_paid;
      GET DIAGNOSTICS v_maj = ROW_COUNT;
      v_obtenu := v_maj || ' ligne modifiée';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := v_phase || ' ' || SQLSTATE || ' ' || SQLERRM;
  END;
  PERFORM set_config('role', 'none', true);          -- retour au rôle du banc, toujours
  PERFORM set_config('request.jwt.claims', '', true);
  IF v_existe THEN
    EXECUTE 'SELECT is_free::text FROM public.activities WHERE id = $1' INTO v_apres USING v_act_paid;
  END IF;
  v_obtenu := coalesce(v_obtenu, 'rien') || ' ; is_free après = ' || coalesce(v_apres, 'colonne absente');
  INSERT INTO r VALUES (15, 'un membre voit l''activité mais ne peut pas passer is_free à true',
    '0 ligne modifiée (ou refus 42501) ; is_free après = false', v_obtenu,
    CASE WHEN v_obtenu = '0 ligne modifiée ; is_free après = false'
              OR (v_obtenu LIKE 'refus 42501 %' AND v_obtenu LIKE '%is_free après = false')
         THEN 'VERT' ELSE 'ROUGE' END);

  -- 16 un gérant d'une AUTRE salle ne peut pas passer is_free à true
  v_obtenu := NULL; v_apres := NULL; v_phase := 'préparation'; v_adm := NULL;
  BEGIN
    IF NOT v_existe THEN RAISE EXCEPTION 'colonne absente'; END IF;
    SELECT s.user_id, p.gym_id INTO v_adm, v_adm_gym
      FROM public.gym_staff s JOIN public.profiles p ON p.id = s.user_id
     WHERE s.role = 'admin' AND s.revoked_at IS NULL AND p.deleted_at IS NULL
       AND p.gym_id = s.gym_id AND s.gym_id <> c_gym
     ORDER BY s.user_id LIMIT 1;
    IF v_adm IS NULL THEN RAISE EXCEPTION 'aucun gérant d''une autre salle'; END IF;
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    v_phase := 'refus';
    IF NOT coalesce(public.is_gym_admin(), false) THEN
      v_obtenu := 'le gérant choisi n''est pas admin';
    ELSE
      EXECUTE 'UPDATE public.activities SET is_free = true WHERE id = $1' USING v_act_paid;
      GET DIAGNOSTICS v_maj = ROW_COUNT;
      v_obtenu := v_maj || ' ligne modifiée';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := v_phase || ' ' || SQLSTATE || ' ' || SQLERRM;
  END;
  PERFORM set_config('role', 'none', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF v_existe THEN
    EXECUTE 'SELECT is_free::text FROM public.activities WHERE id = $1' INTO v_apres USING v_act_paid;
  END IF;
  v_obtenu := coalesce(v_obtenu, 'rien') || ' ; is_free après = ' || coalesce(v_apres, 'colonne absente');
  INSERT INTO r VALUES (16, 'un gérant d''une autre salle ne peut pas passer is_free à true',
    '0 ligne modifiée (ou refus 42501) ; is_free après = false', v_obtenu,
    CASE WHEN v_obtenu = '0 ligne modifiée ; is_free après = false'
              OR (v_obtenu LIKE 'refus 42501 %' AND v_obtenu LIKE '%is_free après = false')
         THEN 'VERT' ELSE 'ROUGE' END);

  -- Activité dédiée aux cas 17 et 18 (act_paid reste payante pour la section 2).
  BEGIN
    INSERT INTO public.activities (gym_id, name, slug, duration_min, default_capacity, requires_coach)
    VALUES (c_gym, 'GYM428 gérant', 'gym428-gerant', 60, 8, false)
    RETURNING id INTO v_act_g;
  EXCEPTION WHEN OTHERS THEN
    v_act_g := NULL;
  END;

  -- 17 le gérant de la salle passe is_free à true : 1 ligne
  v_obtenu := NULL; v_apres := NULL; v_phase := 'préparation'; v_adm := NULL;
  BEGIN
    IF NOT v_existe THEN RAISE EXCEPTION 'colonne absente'; END IF;
    IF v_act_g IS NULL THEN RAISE EXCEPTION 'activité de test absente'; END IF;
    SELECT s.user_id, p.gym_id INTO v_adm, v_adm_gym
      FROM public.gym_staff s JOIN public.profiles p ON p.id = s.user_id
     WHERE s.role = 'admin' AND s.revoked_at IS NULL AND p.deleted_at IS NULL
       AND p.gym_id = s.gym_id AND s.gym_id = c_gym
     ORDER BY s.user_id LIMIT 1;
    IF v_adm IS NULL THEN RAISE EXCEPTION 'aucun gérant de la salle'; END IF;
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    v_phase := 'refus';
    IF NOT coalesce(public.is_gym_admin(), false) THEN
      v_obtenu := 'le gérant choisi n''est pas admin';
    ELSE
      EXECUTE 'UPDATE public.activities SET is_free = true WHERE id = $1' USING v_act_g;
      GET DIAGNOSTICS v_maj = ROW_COUNT;
      v_obtenu := v_maj || ' ligne modifiée';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := v_phase || ' ' || SQLSTATE || ' ' || SQLERRM;
  END;
  PERFORM set_config('role', 'none', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF v_existe AND v_act_g IS NOT NULL THEN
    EXECUTE 'SELECT is_free::text FROM public.activities WHERE id = $1' INTO v_apres USING v_act_g;
    EXECUTE 'UPDATE public.activities SET is_free = false WHERE id = $1' USING v_act_g;  -- remise à neutre
  END IF;
  v_obtenu := coalesce(v_obtenu, 'rien') || ' ; is_free après = ' || coalesce(v_apres, 'indisponible');
  INSERT INTO r VALUES (17, 'le gérant de la salle peut passer is_free à true',
    '1 ligne modifiée ; is_free après = true', v_obtenu,
    CASE WHEN v_obtenu = '1 ligne modifiée ; is_free après = true' THEN 'VERT' ELSE 'ROUGE' END);

  -- 18 le gérant de la salle ne peut pas déplacer l'activité vers une autre salle
  v_obtenu := NULL; v_apres := NULL; v_phase := 'préparation'; v_adm := NULL; v_autre_gym := NULL;
  BEGIN
    IF NOT v_existe THEN RAISE EXCEPTION 'colonne absente'; END IF;
    IF v_act_g IS NULL THEN RAISE EXCEPTION 'activité de test absente'; END IF;
    SELECT s.user_id, p.gym_id INTO v_adm, v_adm_gym
      FROM public.gym_staff s JOIN public.profiles p ON p.id = s.user_id
     WHERE s.role = 'admin' AND s.revoked_at IS NULL AND p.deleted_at IS NULL
       AND p.gym_id = s.gym_id AND s.gym_id <> c_gym
     ORDER BY s.user_id LIMIT 1;
    v_autre_gym := v_adm_gym;
    IF v_autre_gym IS NULL THEN RAISE EXCEPTION 'aucune autre salle avec gérant'; END IF;
    SELECT s.user_id, p.gym_id INTO v_adm, v_adm_gym
      FROM public.gym_staff s JOIN public.profiles p ON p.id = s.user_id
     WHERE s.role = 'admin' AND s.revoked_at IS NULL AND p.deleted_at IS NULL
       AND p.gym_id = s.gym_id AND s.gym_id = c_gym
     ORDER BY s.user_id LIMIT 1;
    IF v_adm IS NULL THEN RAISE EXCEPTION 'aucun gérant de la salle'; END IF;
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    v_phase := 'refus';
    IF NOT coalesce(public.is_gym_admin(), false) THEN
      v_obtenu := 'le gérant choisi n''est pas admin';
    ELSE
      EXECUTE 'UPDATE public.activities SET gym_id = $2, is_free = true WHERE id = $1' USING v_act_g, v_autre_gym;
      GET DIAGNOSTICS v_maj = ROW_COUNT;
      v_obtenu := v_maj || ' ligne modifiée';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := v_phase || ' ' || SQLSTATE || ' ' || SQLERRM;
  END;
  PERFORM set_config('role', 'none', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF v_act_g IS NOT NULL THEN
    SELECT gym_id INTO v_gym_apres FROM public.activities WHERE id = v_act_g;
  END IF;
  v_obtenu := coalesce(v_obtenu, 'rien') || ' ; gym_id ' ||
    CASE WHEN v_gym_apres = c_gym THEN 'inchangé' ELSE coalesce(v_gym_apres::text, 'indisponible') END;
  INSERT INTO r VALUES (18, 'le gérant ne peut pas déplacer une activité vers une autre salle',
    '0 ligne modifiée (ou refus 42501) ; gym_id inchangé', v_obtenu,
    CASE WHEN v_obtenu = '0 ligne modifiée ; gym_id inchangé'
              OR (v_obtenu LIKE 'refus 42501 %' AND v_obtenu LIKE '%gym_id inchangé')
         THEN 'VERT' ELSE 'ROUGE' END);

  -- 19 le rôle anon ne peut pas modifier is_free
  v_obtenu := NULL; v_apres := NULL; v_phase := 'préparation';
  BEGIN
    IF NOT v_existe THEN RAISE EXCEPTION 'colonne absente'; END IF;
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('role', 'anon', true);
    v_phase := 'refus';
    EXECUTE 'UPDATE public.activities SET is_free = true WHERE id = $1' USING v_act_paid;
    GET DIAGNOSTICS v_maj = ROW_COUNT;
    v_obtenu := v_maj || ' ligne modifiée';
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := v_phase || ' ' || SQLSTATE || ' ' || SQLERRM;
  END;
  PERFORM set_config('role', 'none', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF v_existe THEN
    EXECUTE 'SELECT is_free::text FROM public.activities WHERE id = $1' INTO v_apres USING v_act_paid;
  END IF;
  v_obtenu := coalesce(v_obtenu, 'rien') || ' ; is_free après = ' || coalesce(v_apres, 'colonne absente');
  INSERT INTO r VALUES (19, 'le rôle anon ne peut pas modifier is_free',
    '0 ligne modifiée (ou refus 42501) ; is_free après = false', v_obtenu,
    CASE WHEN v_obtenu = '0 ligne modifiée ; is_free après = false'
              OR (v_obtenu LIKE 'refus 42501 %' AND v_obtenu LIKE '%is_free après = false')
         THEN 'VERT' ELSE 'ROUGE' END);
END $s1$;

-- ═══ SECTION 2 — TÂCHE 2 : create_booking_atomic (cours gratuit) ════════════════════════
-- Appels directs de la RPC (rôle du banc = postgres). Un créneau dédié par cas ; l'état du
-- membre est posé par le cas juste avant l'appel.
DO $s2$
DECLARE
  c_gym     uuid := (SELECT id FROM fx WHERE cle = 'gym');
  v_act_f   uuid := (SELECT id FROM fx WHERE cle = 'act_free');
  v_act_p   uuid := (SELECT id FROM fx WHERE cle = 'act_paid');
  v_manque  boolean := EXISTS (SELECT 1 FROM fx WHERE cle = 'manque_membres');
  m_a       uuid := (SELECT id FROM fx WHERE cle = 'm_a');
  m_b       uuid := (SELECT id FROM fx WHERE cle = 'm_b');
  m_c       uuid := (SELECT id FROM fx WHERE cle = 'm_c');
  v_slot    uuid;
  v_res     jsonb;
  v_res_f   jsonb;
  v_res_p   jsonb;
  v_credit  uuid;
  v_bk      uuid;
  v_status  text;
  v_deb     uuid;
  v_nb      bigint;
  v_avant   int;
  v_apres   int;
  v_obtenu  text;
  v_att     text;
  v_role    text;
  i         int;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  -- 21 gratuit, membre sans abonnement ni crédit : confirmé, rien de débité
  v_att := 'confirmed ; debited_credit_id NULL';
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_a AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_a;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_a AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '11 days', now() + interval '11 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    v_res_f := public.create_booking_atomic(p_member_id => m_a, p_slot_id => v_slot, p_gym_id => c_gym, p_has_subscription => false);
    SELECT debited_credit_id INTO v_deb FROM public.bookings WHERE id = (v_res_f->>'booking_id')::uuid;
    v_obtenu := (v_res_f->>'status') || ' ; debited_credit_id ' || coalesce(v_deb::text, 'NULL');
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (21, 'gratuit, membre sans abonnement ni crédit : confirmé, rien de débité',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 22 gratuit, membre avec crédits : solde inchangé
  v_att := 'confirmed ; credits_used 0 -> 0';
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_b AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_b;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_b AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, m_b, 2, 0, now() + interval '30 days') RETURNING id INTO v_credit;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '12 days', now() + interval '12 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    SELECT credits_used INTO v_avant FROM public.member_credits WHERE id = v_credit;
    v_res := public.create_booking_atomic(p_member_id => m_b, p_slot_id => v_slot, p_gym_id => c_gym, p_has_subscription => false);
    SELECT credits_used INTO v_apres FROM public.member_credits WHERE id = v_credit;
    v_obtenu := (v_res->>'status') || ' ; credits_used ' || v_avant || ' -> ' || v_apres;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (22, 'gratuit, membre avec crédits : solde inchangé',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 23 gratuit, réactivation : debited_credit_id remis à NULL, solde inchangé
  v_att := 'confirmed ; debited_credit_id NULL ; credits_used 1';
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_c AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_c AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_c;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_c AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, m_c, 1, 1, now() + interval '30 days') RETURNING id INTO v_credit;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '13 days', now() + interval '13 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, debited_credit_id, cancelled_at, is_late_cancel)
    VALUES (m_c, v_slot, c_gym, 'cancelled', m_c::text || '-' || v_slot::text, v_credit, now(), true)
    RETURNING id INTO v_bk;
    v_res := public.create_booking_atomic(p_member_id => m_c, p_slot_id => v_slot, p_gym_id => c_gym,
                                          p_has_subscription => false, p_existing_booking_id => v_bk);
    SELECT status, debited_credit_id INTO v_status, v_deb FROM public.bookings WHERE id = v_bk;
    SELECT credits_used INTO v_apres FROM public.member_credits WHERE id = v_credit;
    v_obtenu := v_status || ' ; debited_credit_id ' || coalesce(v_deb::text, 'NULL') || ' ; credits_used ' || v_apres;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (23, 'gratuit, réactivation : debited_credit_id remis à NULL, solde inchangé',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 24 p_expect_free sur un cours payant : not_free, aucune écriture
  v_att := 'not_free ; lignes bookings 0';
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_a AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_a;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_a AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_p, now() + interval '14 days', now() + interval '14 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    EXECUTE 'SELECT public.create_booking_atomic(p_member_id => $1, p_slot_id => $2, p_gym_id => $3, p_has_subscription => false, p_expect_free => true)'
      INTO v_res USING m_a, v_slot, c_gym;
    SELECT count(*) INTO v_nb FROM public.bookings WHERE member_id = m_a AND slot_id = v_slot;
    v_obtenu := coalesce(v_res->>'status', 'null') || ' ; lignes bookings ' || v_nb;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (24, 'p_expect_free sur un cours payant : not_free, aucune écriture',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 25 payant, membre avec crédits : 1 crédit débité (non-régression)
  v_att := 'credits_used 0 -> 1 ; debited_credit_id renseigné';
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_b AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_b;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_b AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, m_b, 2, 0, now() + interval '30 days') RETURNING id INTO v_credit;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_p, now() + interval '15 days', now() + interval '15 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    SELECT credits_used INTO v_avant FROM public.member_credits WHERE id = v_credit;
    v_res_p := public.create_booking_atomic(p_member_id => m_b, p_slot_id => v_slot, p_gym_id => c_gym, p_has_subscription => false);
    SELECT credits_used INTO v_apres FROM public.member_credits WHERE id = v_credit;
    SELECT debited_credit_id INTO v_deb FROM public.bookings WHERE id = (v_res_p->>'booking_id')::uuid;
    v_obtenu := 'credits_used ' || v_avant || ' -> ' || v_apres
      || ' ; debited_credit_id ' || CASE WHEN v_deb = v_credit THEN 'renseigné' ELSE coalesce(v_deb::text, 'NULL') END;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (25, 'payant, membre avec crédits : 1 crédit débité (non-régression)',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 26 payant, membre sans crédit : NO_CREDIT (non-régression)
  v_att := 'exception NO_CREDIT [P0001]';
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_a AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_a;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_a AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_p, now() + interval '16 days', now() + interval '16 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    PERFORM public.create_booking_atomic(p_member_id => m_a, p_slot_id => v_slot, p_gym_id => c_gym, p_has_subscription => false);
    v_obtenu := 'aucune exception';
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (26, 'payant, membre sans crédit : NO_CREDIT (non-régression)',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 27 clé free du retour (relue sur les retours des cas 21 et 25)
  v_att := 'gratuit true ; payant false';
  v_obtenu := 'gratuit ' || coalesce(v_res_f->>'free', 'absent') || ' ; payant ' || coalesce(v_res_p->>'free', 'absent');
  INSERT INTO r VALUES (27, 'le retour porte free = true sur gratuit, false sur payant',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 28 à 30 ACL de la nouvelle signature
  FOR i IN 1..3 LOOP
    v_role := (ARRAY['anon', 'authenticated', 'service_role'])[i];
    v_att := CASE WHEN i = 3 THEN 'true' ELSE 'false' END;
    BEGIN
      v_obtenu := has_function_privilege(v_role,
        'public.create_booking_atomic(uuid,uuid,uuid,boolean,uuid,boolean,boolean)', 'EXECUTE')::text;
    EXCEPTION WHEN OTHERS THEN
      v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
    END;
    INSERT INTO r VALUES (27 + i, 'EXECUTE sur create_booking_atomic (7 paramètres) pour ' || v_role,
      v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);
  END LOOP;
END $s2$;

SELECT n, cas, attendu, obtenu, verdict FROM r ORDER BY n;

ROLLBACK;
