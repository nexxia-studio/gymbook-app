-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-428 — COURS GRATUIT (activities.is_free)                                        ║
-- ║  BANC TRANSACTIONNEL : BEGIN … ROLLBACK. Rien ne persiste. JAMAIS SUR LA PROD.        ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
-- Une section par tâche du plan (docs/features/gym-428-cours-gratuit/plan.md) :
--   section 1 = tâche 1 (colonne is_free), section 2 = tâche 2 (create_booking_atomic),
--   section 3 = tâche 3 (promote_waitlist_atomic), section 4 = tâche 4 (mark_attendance_atomic),
--   section 5 = tâche 4 bis (reset_noshow_counters).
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
--   · les appels directs de RPC existantes avant migration sont permis ; EXECUTE (SQL
--     dynamique) seulement pour une signature ou une colonne qui n'existe pas avant migration ;
--   · tout rôle usurpé (set_config 'role' et 'request.jwt.claims') est rétabli après le cas,
--     même en cas d'exception ;
--   · pas de CREATE FUNCTION, même temporaire ; aucune écriture hors de la salle 5ba ; les autres salles ne sont lues qu'en lecture seule.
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
  v_autre   uuid;
  i         int;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  -- 20 surbooking gérant sur un cours gratuit : confirmé en dépassement, rien de débité
  v_att := 'confirmed ; overbooked true ; credit_debited false';
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_a AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_a;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_a AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '10 days', now() + interval '10 days 1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_b, v_slot, c_gym, 'confirmed', m_b::text || '-' || v_slot::text);
    UPDATE public.activities SET max_overbook = 1 WHERE id = v_act_f;
    v_res := public.create_booking_atomic(p_member_id => m_a, p_slot_id => v_slot, p_gym_id => c_gym,
                                          p_has_subscription => false, p_allow_overbook => true);
    v_obtenu := coalesce(v_res->>'status', 'null') || ' ; overbooked ' || coalesce(v_res->>'overbooked', 'absent')
      || ' ; credit_debited ' || coalesce(v_res->>'credit_debited', 'absent');
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  UPDATE public.activities SET max_overbook = 0 WHERE id = v_act_f;
  INSERT INTO r VALUES (20, 'surbooking gérant sur un cours gratuit : confirmé en dépassement, rien de débité',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 21 gratuit, membre sans abonnement ni crédit : confirmé, rien de débité
  v_att := 'confirmed ; credit_debited false ; debited_credit_id NULL';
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
    v_obtenu := (v_res_f->>'status') || ' ; credit_debited ' || coalesce(v_res_f->>'credit_debited', 'absent') || ' ; debited_credit_id ' || coalesce(v_deb::text, 'NULL');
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
  -- 40 réactivation avec la réservation d'un AUTRE membre : BOOKING_NOT_FOUND, ligne intacte
  v_att := 'exception BOOKING_NOT_FOUND [P0001] ; debited_credit_id inchangé';
  v_obtenu := NULL;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id IN (m_a, m_b) AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id IN (m_a, m_b) AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id IN (m_a, m_b);
    INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, m_b, 1, 1, now() + interval '30 days') RETURNING id INTO v_credit;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '17 days', now() + interval '17 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, debited_credit_id, cancelled_at, is_late_cancel)
    VALUES (m_b, v_slot, c_gym, 'cancelled', m_b::text || '-' || v_slot::text, v_credit, now(), true)
    RETURNING id INTO v_bk;
    -- sous-bloc : l'exception de la RPC ne doit pas emporter la préparation
    BEGIN
      PERFORM public.create_booking_atomic(p_member_id => m_a, p_slot_id => v_slot, p_gym_id => c_gym,
                                           p_has_subscription => false, p_existing_booking_id => v_bk);
      v_obtenu := 'aucune exception';
    EXCEPTION WHEN OTHERS THEN
      v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
    END;
    SELECT debited_credit_id INTO v_deb FROM public.bookings WHERE id = v_bk;
    v_obtenu := v_obtenu || ' ; debited_credit_id ' || CASE WHEN v_deb = v_credit THEN 'inchangé' ELSE coalesce(v_deb::text, 'NULL') END;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception de préparation ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (40, 'réactivation avec la réservation d''un autre membre : BOOKING_NOT_FOUND, ligne intacte',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 41 p_gym_id d'une autre salle : WRONG_GYM, aucune ligne créée (rien n'est écrit dans l'autre salle)
  v_att := 'exception WRONG_GYM [P0001] ; lignes bookings 0';
  v_obtenu := NULL;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    SELECT id INTO v_autre FROM public.nexxia_gyms WHERE id <> c_gym ORDER BY id LIMIT 1;
    IF v_autre IS NULL THEN RAISE EXCEPTION 'aucune autre salle'; END IF;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '18 days', now() + interval '18 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    BEGIN
      PERFORM public.create_booking_atomic(p_member_id => m_a, p_slot_id => v_slot, p_gym_id => v_autre,
                                           p_has_subscription => false);
      v_obtenu := 'aucune exception';
    EXCEPTION WHEN OTHERS THEN
      v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
    END;
    SELECT count(*) INTO v_nb FROM public.bookings WHERE slot_id = v_slot;
    v_obtenu := v_obtenu || ' ; lignes bookings ' || v_nb;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception de préparation ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (41, 'p_gym_id d''une autre salle : WRONG_GYM, aucune ligne créée',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);
END $s2$;

-- ═══ SECTION 3 — TÂCHE 3 : promote_waitlist_atomic (cours gratuit) ══════════════════════
-- Appels directs de la RPC (rôle du banc = postgres). Un créneau de capacité 1 par cas : un
-- autre membre l'occupe (confirmed), le membre testé est waitlisted (position 1, inséré
-- directement), puis la place est libérée (occupant annulé) juste avant l'appel. Les 3
-- réservations futures éventuelles reposent sur des créneaux dédiés, insérées confirmed.
-- La concurrence (deux appels simultanés, cron d'expiration) n'est PAS testée dans ce banc :
-- une seule session. Les cas 46 et 47 couvrent les retours sans écriture, pas la course ;
-- la course est vérifiée à la recette (double appel de confirm-waitlist).
-- Plafond max_active_bookings figé à 3 par fx. Cas 31 à 36 : état du membre posé par le cas.
DO $s3$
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
  v_credit  uuid;
  v_bk      uuid;
  v_occ     uuid;
  v_status  text;
  v_row_avant jsonb;
  v_row_apres jsonb;
  v_deb     uuid;
  v_avant   bigint;
  v_apres   bigint;
  v_obtenu  text;
  v_att     text;
  v_role    text;
  v_autre   uuid;
  v_act_ext uuid;
  i         int;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  -- 31 promotion gratuite, membre sans abonnement ni crédit : promu, rien de débité
  v_att := 'promoted ; reason none ; credit_debited false ; debited_credit_id NULL ; credits_used 0 -> 0 ; booking confirmed ; free true';
  v_obtenu := NULL; v_res := NULL; v_credit := NULL; v_avant := 0; v_apres := 0;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_a AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_a;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_a AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    -- créneau de capacité 1 : m_b occupe la place, m_a est en liste d'attente, puis la place se libère
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '20 days', now() + interval '20 days 1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_b, v_slot, c_gym, 'confirmed', m_b::text || '-' || v_slot::text) RETURNING id INTO v_occ;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, waitlist_position)
    VALUES (m_a, v_slot, c_gym, 'waitlisted', m_a::text || '-' || v_slot::text, 1) RETURNING id INTO v_bk;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now() WHERE id = v_occ;
    SELECT coalesce(sum(credits_used), 0) INTO v_avant FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    v_res := public.promote_waitlist_atomic(v_bk);
    SELECT coalesce(sum(credits_used), 0) INTO v_apres FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    SELECT status, debited_credit_id INTO v_status, v_deb FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; reason ' || coalesce(v_res->>'reason', 'none')
      || ' ; credit_debited ' || coalesce(v_res->>'credit_debited', 'absent')
      || ' ; debited_credit_id ' || CASE WHEN v_deb IS NULL THEN 'NULL' ELSE 'renseigné' END
      || ' ; credits_used ' || v_avant || ' -> ' || v_apres || ' ; booking ' || v_status || ' ; free ' || coalesce(v_res->>'free', 'absent');
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (31, 'promotion gratuite, membre sans abonnement ni crédit : promu, rien de débité',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 32 promotion gratuite, membre à 3 réservations payantes futures (plafond 3) : promu
  v_att := 'promoted ; reason none ; credit_debited false ; debited_credit_id NULL ; credits_used 0 -> 0 ; booking confirmed';
  v_obtenu := NULL; v_res := NULL; v_credit := NULL; v_avant := 0; v_apres := 0;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_b AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_b;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_b AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    FOR i IN 1..3 LOOP
      INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
      VALUES (c_gym, v_act_p, now() + (interval '1 day' * (30+i)), now() + (interval '1 day' * (30+i)) + interval '1 hour', 8, 'scheduled')
      RETURNING id INTO v_slot;
      INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
      VALUES (m_b, v_slot, c_gym, 'confirmed', m_b::text || '-' || v_slot::text);
    END LOOP;
    -- créneau de capacité 1 : m_c occupe la place, m_b est en liste d'attente, puis la place se libère
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '30 days', now() + interval '30 days 1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_c, v_slot, c_gym, 'confirmed', m_c::text || '-' || v_slot::text) RETURNING id INTO v_occ;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, waitlist_position)
    VALUES (m_b, v_slot, c_gym, 'waitlisted', m_b::text || '-' || v_slot::text, 1) RETURNING id INTO v_bk;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now() WHERE id = v_occ;
    SELECT coalesce(sum(credits_used), 0) INTO v_avant FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    v_res := public.promote_waitlist_atomic(v_bk);
    SELECT coalesce(sum(credits_used), 0) INTO v_apres FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    SELECT status, debited_credit_id INTO v_status, v_deb FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; reason ' || coalesce(v_res->>'reason', 'none')
      || ' ; credit_debited ' || coalesce(v_res->>'credit_debited', 'absent')
      || ' ; debited_credit_id ' || CASE WHEN v_deb IS NULL THEN 'NULL' ELSE 'renseigné' END
      || ' ; credits_used ' || v_avant || ' -> ' || v_apres || ' ; booking ' || v_status;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (32, 'promotion gratuite, membre à 3 réservations payantes futures (plafond 3) : promu',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 33 promotion payante, 3 réservations futures toutes gratuites : non bloquée, 1 crédit débité
  v_att := 'promoted ; reason none ; credit_debited true ; debited_credit_id renseigné ; credits_used 0 -> 1 ; booking confirmed ; free false';
  v_obtenu := NULL; v_res := NULL; v_credit := NULL; v_avant := 0; v_apres := 0;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_c AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_c AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_c;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_c AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, m_c, 2, 0, now() + interval '30 days') RETURNING id INTO v_credit;
    FOR i IN 1..3 LOOP
      INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
      VALUES (c_gym, v_act_f, now() + (interval '1 day' * (40+i)), now() + (interval '1 day' * (40+i)) + interval '1 hour', 8, 'scheduled')
      RETURNING id INTO v_slot;
      INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
      VALUES (m_c, v_slot, c_gym, 'confirmed', m_c::text || '-' || v_slot::text);
    END LOOP;
    -- créneau de capacité 1 : m_a occupe la place, m_c est en liste d'attente, puis la place se libère
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_p, now() + interval '40 days', now() + interval '40 days 1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_a, v_slot, c_gym, 'confirmed', m_a::text || '-' || v_slot::text) RETURNING id INTO v_occ;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, waitlist_position)
    VALUES (m_c, v_slot, c_gym, 'waitlisted', m_c::text || '-' || v_slot::text, 1) RETURNING id INTO v_bk;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now() WHERE id = v_occ;
    SELECT coalesce(sum(credits_used), 0) INTO v_avant FROM public.member_credits WHERE member_id = m_c AND gym_id = c_gym;
    v_res := public.promote_waitlist_atomic(v_bk);
    SELECT coalesce(sum(credits_used), 0) INTO v_apres FROM public.member_credits WHERE member_id = m_c AND gym_id = c_gym;
    SELECT status, debited_credit_id INTO v_status, v_deb FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; reason ' || coalesce(v_res->>'reason', 'none')
      || ' ; credit_debited ' || coalesce(v_res->>'credit_debited', 'absent')
      || ' ; debited_credit_id ' || CASE WHEN v_deb IS NULL THEN 'NULL' ELSE 'renseigné' END
      || ' ; credits_used ' || v_avant || ' -> ' || v_apres || ' ; booking ' || v_status || ' ; free ' || coalesce(v_res->>'free', 'absent');
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (33, 'promotion payante, 3 réservations futures toutes gratuites : non bloquée, 1 crédit débité',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 34 promotion payante, 3 réservations payantes futures : BOOKING_LIMIT_REACHED (non-régression)
  v_att := 'skipped ; reason BOOKING_LIMIT_REACHED ; credit_debited absent ; debited_credit_id NULL ; credits_used 0 -> 0 ; booking waitlisted';
  v_obtenu := NULL; v_res := NULL; v_credit := NULL; v_avant := 0; v_apres := 0;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_a AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_a;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_a AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, m_a, 2, 0, now() + interval '30 days') RETURNING id INTO v_credit;
    FOR i IN 1..3 LOOP
      INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
      VALUES (c_gym, v_act_p, now() + (interval '1 day' * (50+i)), now() + (interval '1 day' * (50+i)) + interval '1 hour', 8, 'scheduled')
      RETURNING id INTO v_slot;
      INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
      VALUES (m_a, v_slot, c_gym, 'confirmed', m_a::text || '-' || v_slot::text);
    END LOOP;
    -- créneau de capacité 1 : m_b occupe la place, m_a est en liste d'attente, puis la place se libère
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_p, now() + interval '50 days', now() + interval '50 days 1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_b, v_slot, c_gym, 'confirmed', m_b::text || '-' || v_slot::text) RETURNING id INTO v_occ;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, waitlist_position)
    VALUES (m_a, v_slot, c_gym, 'waitlisted', m_a::text || '-' || v_slot::text, 1) RETURNING id INTO v_bk;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now() WHERE id = v_occ;
    SELECT coalesce(sum(credits_used), 0) INTO v_avant FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    v_res := public.promote_waitlist_atomic(v_bk);
    SELECT coalesce(sum(credits_used), 0) INTO v_apres FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    SELECT status, debited_credit_id INTO v_status, v_deb FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; reason ' || coalesce(v_res->>'reason', 'none')
      || ' ; credit_debited ' || coalesce(v_res->>'credit_debited', 'absent')
      || ' ; debited_credit_id ' || CASE WHEN v_deb IS NULL THEN 'NULL' ELSE 'renseigné' END
      || ' ; credits_used ' || v_avant || ' -> ' || v_apres || ' ; booking ' || v_status;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (34, 'promotion payante, 3 réservations payantes futures : BOOKING_LIMIT_REACHED (non-régression)',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 35 promotion payante sans crédit : NO_CREDIT, reste en liste d''attente (non-régression)
  v_att := 'skipped ; reason NO_CREDIT ; credit_debited absent ; debited_credit_id NULL ; credits_used 0 -> 0 ; booking waitlisted';
  v_obtenu := NULL; v_res := NULL; v_credit := NULL; v_avant := 0; v_apres := 0;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_b AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_b;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_b AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    -- créneau de capacité 1 : m_c occupe la place, m_b est en liste d'attente, puis la place se libère
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_p, now() + interval '60 days', now() + interval '60 days 1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_c, v_slot, c_gym, 'confirmed', m_c::text || '-' || v_slot::text) RETURNING id INTO v_occ;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, waitlist_position)
    VALUES (m_b, v_slot, c_gym, 'waitlisted', m_b::text || '-' || v_slot::text, 1) RETURNING id INTO v_bk;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now() WHERE id = v_occ;
    SELECT coalesce(sum(credits_used), 0) INTO v_avant FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    v_res := public.promote_waitlist_atomic(v_bk);
    SELECT coalesce(sum(credits_used), 0) INTO v_apres FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    SELECT status, debited_credit_id INTO v_status, v_deb FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; reason ' || coalesce(v_res->>'reason', 'none')
      || ' ; credit_debited ' || coalesce(v_res->>'credit_debited', 'absent')
      || ' ; debited_credit_id ' || CASE WHEN v_deb IS NULL THEN 'NULL' ELSE 'renseigné' END
      || ' ; credits_used ' || v_avant || ' -> ' || v_apres || ' ; booking ' || v_status;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (35, 'promotion payante sans crédit : NO_CREDIT, reste en liste d''attente (non-régression)',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 36 promotion gratuite, membre avec crédits : solde inchangé
  v_att := 'promoted ; reason none ; credit_debited false ; debited_credit_id NULL ; credits_used 0 -> 0 ; booking confirmed';
  v_obtenu := NULL; v_res := NULL; v_credit := NULL; v_avant := 0; v_apres := 0;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_c AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_c AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_c;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_c AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, m_c, 2, 0, now() + interval '30 days') RETURNING id INTO v_credit;
    -- créneau de capacité 1 : m_a occupe la place, m_c est en liste d'attente, puis la place se libère
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '70 days', now() + interval '70 days 1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_a, v_slot, c_gym, 'confirmed', m_a::text || '-' || v_slot::text) RETURNING id INTO v_occ;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, waitlist_position)
    VALUES (m_c, v_slot, c_gym, 'waitlisted', m_c::text || '-' || v_slot::text, 1) RETURNING id INTO v_bk;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now() WHERE id = v_occ;
    SELECT coalesce(sum(credits_used), 0) INTO v_avant FROM public.member_credits WHERE member_id = m_c AND gym_id = c_gym;
    v_res := public.promote_waitlist_atomic(v_bk);
    SELECT coalesce(sum(credits_used), 0) INTO v_apres FROM public.member_credits WHERE member_id = m_c AND gym_id = c_gym;
    SELECT status, debited_credit_id INTO v_status, v_deb FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; reason ' || coalesce(v_res->>'reason', 'none')
      || ' ; credit_debited ' || coalesce(v_res->>'credit_debited', 'absent')
      || ' ; debited_credit_id ' || CASE WHEN v_deb IS NULL THEN 'NULL' ELSE 'renseigné' END
      || ' ; credits_used ' || v_avant || ' -> ' || v_apres || ' ; booking ' || v_status;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (36, 'promotion gratuite, membre avec crédits : solde inchangé',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 42 promotion gratuite d'une réservation waitlisted portant un debited_credit_id hérité (crédit 1/1) : remis à NULL
  v_att := 'promoted ; reason none ; credit_debited false ; debited_credit_id NULL ; credits_used 1 -> 1 ; booking confirmed';
  v_obtenu := NULL; v_res := NULL; v_credit := NULL; v_avant := 0; v_apres := 0;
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
    -- créneau de capacité 1 : m_a occupe la place, m_c est en liste d'attente, puis la place se libère
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '80 days', now() + interval '80 days 1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_a, v_slot, c_gym, 'confirmed', m_a::text || '-' || v_slot::text) RETURNING id INTO v_occ;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, waitlist_position, debited_credit_id)
    VALUES (m_c, v_slot, c_gym, 'waitlisted', m_c::text || '-' || v_slot::text, 1, v_credit) RETURNING id INTO v_bk;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now() WHERE id = v_occ;
    SELECT coalesce(sum(credits_used), 0) INTO v_avant FROM public.member_credits WHERE member_id = m_c AND gym_id = c_gym;
    v_res := public.promote_waitlist_atomic(v_bk);
    SELECT coalesce(sum(credits_used), 0) INTO v_apres FROM public.member_credits WHERE member_id = m_c AND gym_id = c_gym;
    SELECT status, debited_credit_id INTO v_status, v_deb FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; reason ' || coalesce(v_res->>'reason', 'none')
      || ' ; credit_debited ' || coalesce(v_res->>'credit_debited', 'absent')
      || ' ; debited_credit_id ' || CASE WHEN v_deb IS NULL THEN 'NULL' ELSE 'renseigné' END
      || ' ; credits_used ' || v_avant || ' -> ' || v_apres || ' ; booking ' || v_status;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (42, 'promotion gratuite avec debited_credit_id hérité (crédit 1/1) : remis à NULL, solde inchangé',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 43 réservation d'une autre salle sur un créneau de 5ba : WRONG_GYM. NON JOUÉ : il faudrait
  -- écrire une ligne bookings portant le gym_id d'une autre salle, hors des conditions du banc
  -- staging (écritures limitées à la salle 5ba). Garde couverte par la relecture du code.
  INSERT INTO r VALUES (43, 'réservation d''une autre salle sur un créneau de 5ba : WRONG_GYM, aucune écriture',
    'skipped ; reason WRONG_GYM ; booking waitlisted', 'non joué : écrirait une ligne hors salle 5ba', 'NON JOUÉ');

  -- 44 p_expect_free sur un cours payant : not_free, réservation toujours en attente, crédits inchangés
  v_att := 'not_free ; booking waitlisted ; credits_used 0 -> 0';
  v_obtenu := NULL; v_res := NULL; v_avant := 0; v_apres := 0;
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
    VALUES (c_gym, v_act_p, now() + interval '91 days', now() + interval '91 days 1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, waitlist_position)
    VALUES (m_b, v_slot, c_gym, 'waitlisted', m_b::text || '-' || v_slot::text, 1) RETURNING id INTO v_bk;
    SELECT coalesce(sum(credits_used), 0) INTO v_avant FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    EXECUTE 'SELECT public.promote_waitlist_atomic(p_booking_id => $1, p_expect_free => true)' INTO v_res USING v_bk;
    SELECT coalesce(sum(credits_used), 0) INTO v_apres FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    SELECT status INTO v_status FROM public.bookings WHERE id = v_bk;
    v_obtenu := coalesce(v_res->>'status', 'null') || ' ; booking ' || v_status || ' ; credits_used ' || v_avant || ' -> ' || v_apres;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (44, 'p_expect_free sur un cours payant : not_free, aucune écriture',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 45 créneau de 5ba dont l'activité est GRATUITE mais d'une autre salle : traité payant (NO_CREDIT).
  -- NON JOUÉ : exigerait une activité gratuite hors 5ba (la colonne is_free n'existe pas encore
  -- sur le staging, et le banc n'écrit pas hors de la salle 5ba). Garde couverte par la relecture.
  INSERT INTO r VALUES (45, 'activité gratuite d''une autre salle sur un créneau de 5ba : traitée payante, NO_CREDIT',
    'skipped ; reason NO_CREDIT ; booking waitlisted', 'non joué : exigerait une activité gratuite hors 5ba', 'NON JOUÉ');

  -- 46 réservation déjà confirmée : NOT_WAITLISTED, aucun débit
  v_att := 'skipped ; reason NOT_WAITLISTED ; credits_used 0 -> 0 ; booking confirmed';
  v_obtenu := NULL; v_res := NULL; v_avant := 0; v_apres := 0;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = m_a AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0 WHERE id = m_a;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE member_id = m_a AND gym_id = c_gym AND status = 'confirmed'
       AND slot_id IN (SELECT id FROM public.time_slots WHERE starts_at > now());
    INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, m_a, 2, 0, now() + interval '30 days') RETURNING id INTO v_credit;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_p, now() + interval '93 days', now() + interval '93 days 1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_a, v_slot, c_gym, 'confirmed', m_a::text || '-' || v_slot::text) RETURNING id INTO v_bk;
    SELECT coalesce(sum(credits_used), 0) INTO v_avant FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    v_res := public.promote_waitlist_atomic(v_bk);
    SELECT coalesce(sum(credits_used), 0) INTO v_apres FROM public.member_credits WHERE member_id = m_a AND gym_id = c_gym;
    SELECT status INTO v_status FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; reason ' || coalesce(v_res->>'reason', 'none')
      || ' ; credits_used ' || v_avant || ' -> ' || v_apres || ' ; booking ' || v_status;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (46, 'réservation déjà confirmée : NOT_WAITLISTED, aucun débit',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 47 réservation notifiée dont la date limite est passée : WAITLIST_EXPIRED, réservation inchangée
  v_att := 'skipped ; reason WAITLIST_EXPIRED ; credits_used 0 -> 0 ; booking waitlisted ; ligne inchangée';
  v_row_avant := NULL; v_row_apres := NULL;
  v_obtenu := NULL; v_res := NULL; v_avant := 0; v_apres := 0;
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
    VALUES (c_gym, v_act_p, now() + interval '94 days', now() + interval '94 days 1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, waitlist_position,
                                 waitlist_notified_at, waitlist_confirmation_deadline)
    VALUES (m_b, v_slot, c_gym, 'waitlisted', m_b::text || '-' || v_slot::text, 1,
            now() - interval '1 hour', now() - interval '30 minutes') RETURNING id INTO v_bk;
    SELECT coalesce(sum(credits_used), 0) INTO v_avant FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    -- Ligne entière avant l'appel (updated_at exclu : un trigger pourrait le toucher).
    SELECT to_jsonb(b) - 'updated_at' INTO v_row_avant FROM public.bookings b WHERE b.id = v_bk;
    v_res := public.promote_waitlist_atomic(v_bk);
    SELECT coalesce(sum(credits_used), 0) INTO v_apres FROM public.member_credits WHERE member_id = m_b AND gym_id = c_gym;
    SELECT status INTO v_status FROM public.bookings WHERE id = v_bk;
    SELECT to_jsonb(b) - 'updated_at' INTO v_row_apres FROM public.bookings b WHERE b.id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; reason ' || coalesce(v_res->>'reason', 'none')
      || ' ; credits_used ' || v_avant || ' -> ' || v_apres || ' ; booking ' || v_status
      || ' ; ligne ' || CASE WHEN v_row_avant IS NOT NULL AND v_row_avant = v_row_apres THEN 'inchangée' ELSE 'modifiée' END;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (47, 'réservation notifiée dont la date limite est passée : WAITLIST_EXPIRED, réservation inchangée',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 37 à 39 ACL de promote_waitlist_atomic
  FOR i IN 1..3 LOOP
    v_role := (ARRAY['anon', 'authenticated', 'service_role'])[i];
    v_att := CASE WHEN i = 3 THEN 'true' ELSE 'false' END;
    BEGIN
      v_obtenu := has_function_privilege(v_role, 'public.promote_waitlist_atomic(uuid,boolean)', 'EXECUTE')::text;
    EXCEPTION WHEN OTHERS THEN
      v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
    END;
    INSERT INTO r VALUES (36 + i, 'EXECUTE sur promote_waitlist_atomic pour ' || v_role,
      v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);
  END LOOP;
END $s3$;

-- ═══ SECTION 4 — TÂCHE 4 : mark_attendance_atomic (no-show gratuit sans pénalité) ═══════
-- Le corps déployé n'exige pas de créneau passé : créneaux futurs, un par cas. L'état du membre
-- (noshow_count, suspended_until, pénalités de la salle) est posé par le cas juste avant l'appel.
-- Sans la migration 20261217130000 : 51 à 55, 59 et 60 rouges (69 vert, 68 non joué) (la clé 'free' du retour est absente, et le
-- comportement gratuit manque) ; 56 à 58 verts (ACL déployées : service_role seul). 52 et 54 restent des
-- non-régressions sur tout le reste du texte, seule la clé 'free' les rougit avant migration.
DO $s4$
DECLARE
  c_gym     uuid := (SELECT id FROM fx WHERE cle = 'gym');
  m_a       uuid := (SELECT id FROM fx WHERE cle = 'm_a');
  m_b       uuid := (SELECT id FROM fx WHERE cle = 'm_b');
  m_c       uuid := (SELECT id FROM fx WHERE cle = 'm_c');
  v_manque  boolean := EXISTS (SELECT 1 FROM fx WHERE cle = 'manque_membres');
  v_act_f   uuid := (SELECT id FROM fx WHERE cle = 'act_free');
  v_act_p   uuid := (SELECT id FROM fx WHERE cle = 'act_paid');
  v_att     text;
  v_obtenu  text;
  v_res     jsonb;
  v_slot    uuid;
  v_bk      uuid;
  v_cnt     integer;
  v_pen     bigint;
  v_susp    timestamptz;
  v_status  text;
  v_w1      integer;
  v_w2      integer;
  v_seuil   integer;
  v_pen_att integer;
  v_role    text;
  v_credit  uuid;
  v_cu      integer;
  i         int;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  -- Règles de no-show de la salle (défauts du corps déployé : 1 / 2 / 3, suspension 48 h, 336 h).
  SELECT COALESCE(nr.warning_1_at, 1), COALESCE(nr.warning_2_at, 2), COALESCE(nr.suspension_at, 3) INTO v_w1, v_w2, v_seuil
  FROM public.noshow_rules nr WHERE nr.gym_id = c_gym;
  IF NOT FOUND THEN v_w1 := 1; v_w2 := 2; v_seuil := 3; END IF;
  -- 1er no-show (count = 1), paliers dans l'ordre de la RPC : > suspension_at, = suspension_at
  -- (suspension), >= warning_2_at, >= warning_1_at (avertissements) ; sinon aucune pénalité.
  -- Une ligne de pénalité si l'un des quatre est atteint ; suspended_until posé seulement si 1 >= suspension_at.
  v_pen_att := CASE WHEN 1 > v_seuil OR 1 = v_seuil OR 1 >= v_w2 OR 1 >= v_w1 THEN 1 ELSE 0 END;

  v_att := 'updated ; booking no_show ; noshow_count 0 -> 0 ; penalties 0 ; suspended_until NULL ; free true';
  -- 51 no_show sur un cours gratuit : noshow_count inchangé, aucune pénalité, pas de suspension
  v_obtenu := NULL; v_res := NULL;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0, updated_at = now() WHERE id = m_a;
    DELETE FROM public.penalties WHERE member_id = m_a AND gym_id = c_gym;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '151 days', now() + interval '151 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_a, v_slot, c_gym, 'confirmed', m_a::text || '-' || v_slot::text) RETURNING id INTO v_bk;
    v_res := public.mark_attendance_atomic(v_bk, 'no_show');
    SELECT noshow_count, suspended_until INTO v_cnt, v_susp FROM public.profiles WHERE id = m_a;
    SELECT count(*) INTO v_pen FROM public.penalties WHERE member_id = m_a AND gym_id = c_gym;
    SELECT status INTO v_status FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; booking ' || v_status
      || ' ; noshow_count 0 -> ' || v_cnt || ' ; penalties ' || v_pen
      || ' ; suspended_until ' || CASE WHEN v_susp IS NULL THEN 'NULL' ELSE 'posé' END || ' ; free ' || coalesce(v_res->>'free', 'absent');
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (51, 'no_show sur un cours gratuit : noshow_count inchangé, aucune pénalité, pas de suspension',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  v_att := 'updated ; booking no_show ; noshow_count 0 -> 1 ; penalties ' || v_pen_att || ' ; suspended_until ' || CASE WHEN 1 >= v_seuil THEN 'posé' ELSE 'NULL' END || ' ; free false';
  -- 52 no_show sur un cours payant : noshow_count + 1 et pénalité selon les règles (non-régression)
  v_obtenu := NULL; v_res := NULL;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0, updated_at = now() WHERE id = m_b;
    DELETE FROM public.penalties WHERE member_id = m_b AND gym_id = c_gym;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_p, now() + interval '152 days', now() + interval '152 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_b, v_slot, c_gym, 'confirmed', m_b::text || '-' || v_slot::text) RETURNING id INTO v_bk;
    v_res := public.mark_attendance_atomic(v_bk, 'no_show');
    SELECT noshow_count, suspended_until INTO v_cnt, v_susp FROM public.profiles WHERE id = m_b;
    SELECT count(*) INTO v_pen FROM public.penalties WHERE member_id = m_b AND gym_id = c_gym;
    SELECT status INTO v_status FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; booking ' || v_status
      || ' ; noshow_count 0 -> ' || v_cnt || ' ; penalties ' || v_pen
      || ' ; suspended_until ' || CASE WHEN v_susp IS NULL THEN 'NULL' ELSE 'posé' END || ' ; free ' || coalesce(v_res->>'free', 'absent');
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (52, 'no_show sur un cours payant : noshow_count + 1 et pénalité selon les règles (non-régression)',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  v_att := 'updated ; booking attended ; noshow_count 2 -> 2 ; penalties 1 ; suspended_until NULL ; free true';
  -- 53 retour no_show -> attended sur un cours gratuit : noshow_count inchangé, pénalité conservée
  v_obtenu := NULL; v_res := NULL;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 2, updated_at = now() WHERE id = m_c;
    DELETE FROM public.penalties WHERE member_id = m_c AND gym_id = c_gym;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '153 days', now() + interval '153 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_c, v_slot, c_gym, 'no_show', m_c::text || '-' || v_slot::text) RETURNING id INTO v_bk;
    INSERT INTO public.penalties (gym_id, member_id, booking_id, type, applied_at, notes)
    VALUES (c_gym, m_c, v_bk, 'warning_1', now(), 'banc GYM-428');
    v_res := public.mark_attendance_atomic(v_bk, 'attended');
    SELECT noshow_count, suspended_until INTO v_cnt, v_susp FROM public.profiles WHERE id = m_c;
    SELECT count(*) INTO v_pen FROM public.penalties WHERE member_id = m_c AND gym_id = c_gym;
    SELECT status INTO v_status FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; booking ' || v_status
      || ' ; noshow_count 2 -> ' || v_cnt || ' ; penalties ' || v_pen
      || ' ; suspended_until ' || CASE WHEN v_susp IS NULL THEN 'NULL' ELSE 'posé' END || ' ; free ' || coalesce(v_res->>'free', 'absent');
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (53, 'retour no_show -> attended sur un cours gratuit : noshow_count inchangé, pénalité conservée',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  v_att := 'updated ; booking attended ; noshow_count 1 -> 0 ; penalties 0 ; suspended_until NULL ; free false';
  -- 54 retour no_show -> attended sur un cours payant : noshow_count - 1 et pénalité supprimée (non-régression)
  v_obtenu := NULL; v_res := NULL;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 1, updated_at = now() WHERE id = m_a;
    DELETE FROM public.penalties WHERE member_id = m_a AND gym_id = c_gym;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_p, now() + interval '154 days', now() + interval '154 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_a, v_slot, c_gym, 'no_show', m_a::text || '-' || v_slot::text) RETURNING id INTO v_bk;
    INSERT INTO public.penalties (gym_id, member_id, booking_id, type, applied_at, notes)
    VALUES (c_gym, m_a, v_bk, 'warning_1', now(), 'banc GYM-428');
    v_res := public.mark_attendance_atomic(v_bk, 'attended');
    SELECT noshow_count, suspended_until INTO v_cnt, v_susp FROM public.profiles WHERE id = m_a;
    SELECT count(*) INTO v_pen FROM public.penalties WHERE member_id = m_a AND gym_id = c_gym;
    SELECT status INTO v_status FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; booking ' || v_status
      || ' ; noshow_count 1 -> ' || v_cnt || ' ; penalties ' || v_pen
      || ' ; suspended_until ' || CASE WHEN v_susp IS NULL THEN 'NULL' ELSE 'posé' END || ' ; free ' || coalesce(v_res->>'free', 'absent');
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (54, 'retour no_show -> attended sur un cours payant : noshow_count - 1 et pénalité supprimée (non-régression)',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  v_att := 'updated ; booking no_show ; noshow_count ' || GREATEST(v_seuil - 1, 0) || ' -> ' || GREATEST(v_seuil - 1, 0) || ' ; penalties 0 ; suspended_until NULL ; free true';
  -- 55 no_show gratuit pour un membre au seuil de suspension moins 1 : pas de suspension
  v_obtenu := NULL; v_res := NULL;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = GREATEST(v_seuil - 1, 0), updated_at = now() WHERE id = m_b;
    DELETE FROM public.penalties WHERE member_id = m_b AND gym_id = c_gym;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '155 days', now() + interval '155 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_b, v_slot, c_gym, 'confirmed', m_b::text || '-' || v_slot::text) RETURNING id INTO v_bk;
    v_res := public.mark_attendance_atomic(v_bk, 'no_show');
    SELECT noshow_count, suspended_until INTO v_cnt, v_susp FROM public.profiles WHERE id = m_b;
    SELECT count(*) INTO v_pen FROM public.penalties WHERE member_id = m_b AND gym_id = c_gym;
    SELECT status INTO v_status FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; booking ' || v_status
      || ' ; noshow_count ' || GREATEST(v_seuil - 1, 0) || ' -> ' || v_cnt || ' ; penalties ' || v_pen
      || ' ; suspended_until ' || CASE WHEN v_susp IS NULL THEN 'NULL' ELSE 'posé' END || ' ; free ' || coalesce(v_res->>'free', 'absent');
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (55, 'no_show gratuit pour un membre au seuil de suspension moins 1 : pas de suspension',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  v_att := 'updated ; booking excused ; noshow_count 2 -> 2 ; penalties 1 ; suspended_until NULL ; free true ; credit_movement NULL';
  -- 59 retour no_show -> excused sur un cours gratuit : noshow_count inchangé, pénalité conservée, aucun mouvement de crédit
  v_obtenu := NULL; v_res := NULL;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 2, updated_at = now() WHERE id = m_c;
    DELETE FROM public.penalties WHERE member_id = m_c AND gym_id = c_gym;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_f, now() + interval '159 days', now() + interval '159 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (m_c, v_slot, c_gym, 'no_show', m_c::text || '-' || v_slot::text) RETURNING id INTO v_bk;
    INSERT INTO public.penalties (gym_id, member_id, booking_id, type, applied_at, notes)
    VALUES (c_gym, m_c, v_bk, 'warning_1', now(), 'banc GYM-428');
    v_res := public.mark_attendance_atomic(v_bk, 'excused');
    SELECT noshow_count, suspended_until INTO v_cnt, v_susp FROM public.profiles WHERE id = m_c;
    SELECT count(*) INTO v_pen FROM public.penalties WHERE member_id = m_c AND gym_id = c_gym;
    SELECT status INTO v_status FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; booking ' || v_status
      || ' ; noshow_count 2 -> ' || v_cnt || ' ; penalties ' || v_pen
      || ' ; suspended_until ' || CASE WHEN v_susp IS NULL THEN 'NULL' ELSE 'posé' END || ' ; free ' || coalesce(v_res->>'free', 'absent')
      || ' ; credit_movement ' || coalesce(v_res->>'credit_movement', 'NULL');
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (59, 'retour no_show -> excused sur un cours gratuit : noshow_count inchangé, pénalité conservée',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 60 réservation de m_a portant le debited_credit_id d'un crédit de m_b (même salle) : excused ne crédite pas m_b
  v_att := 'updated ; booking excused ; credit_movement NULL ; credits_used m_b 1 -> 1';
  v_obtenu := NULL; v_res := NULL;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    DELETE FROM public.member_credits WHERE member_id IN (m_a, m_b) AND gym_id = c_gym;
    INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, m_b, 2, 1, now() + interval '30 days') RETURNING id INTO v_credit;
    UPDATE public.profiles SET suspended_until = NULL, noshow_count = 0, updated_at = now() WHERE id = m_a;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_p, now() + interval '160 days', now() + interval '160 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, debited_credit_id)
    VALUES (m_a, v_slot, c_gym, 'confirmed', m_a::text || '-' || v_slot::text, v_credit) RETURNING id INTO v_bk;
    v_res := public.mark_attendance_atomic(v_bk, 'excused');
    SELECT credits_used INTO v_cu FROM public.member_credits WHERE id = v_credit;
    SELECT status INTO v_status FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; booking ' || v_status
      || ' ; credit_movement ' || coalesce(v_res->>'credit_movement', 'NULL')
      || ' ; credits_used m_b 1 -> ' || v_cu;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (60, 'crédit d''un autre membre sur la réservation : excused ne le rembourse pas (durcissement)',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 68 créneau d'une autre salle que la réservation = payant. NON JOUÉ : il faudrait un créneau
  -- (ou une activité gratuite) portant le gym_id d'une autre salle, hors des conditions du banc
  -- staging (écritures limitées à 5ba). Garde s.gym_id = v_booking.gym_id couverte par la relecture.
  INSERT INTO r VALUES (68, 'créneau d''une autre salle que la réservation : traité payant, no_show compté',
    'noshow_count 0 -> 1 ; penalties selon les règles', 'non joué : écrirait une ligne hors salle 5ba', 'NON JOUÉ');

  -- 69 chemin normal du crédit : crédit de m_a sur sa réservation, excused rembourse (non-régression)
  v_att := 'updated ; booking excused ; credit_movement refunded ; credits_used m_a 1 -> 0';
  v_obtenu := NULL; v_res := NULL;
  BEGIN
    IF v_manque THEN RAISE EXCEPTION 'membres de test manquants'; END IF;
    DELETE FROM public.member_credits WHERE member_id IN (m_a, m_b) AND gym_id = c_gym;
    INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, m_a, 2, 1, now() + interval '30 days') RETURNING id INTO v_credit;
    INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_p, now() + interval '161 days', now() + interval '161 days 1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, debited_credit_id)
    VALUES (m_a, v_slot, c_gym, 'confirmed', m_a::text || '-' || v_slot::text, v_credit) RETURNING id INTO v_bk;
    v_res := public.mark_attendance_atomic(v_bk, 'excused');
    SELECT credits_used INTO v_cu FROM public.member_credits WHERE id = v_credit;
    SELECT status INTO v_status FROM public.bookings WHERE id = v_bk;
    v_obtenu := (v_res->>'status') || ' ; booking ' || v_status
      || ' ; credit_movement ' || coalesce(v_res->>'credit_movement', 'NULL')
      || ' ; credits_used m_a 1 -> ' || v_cu;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (69, 'crédit du membre sur sa réservation : excused rembourse (non-régression)',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);

  -- 56 à 58 ACL de mark_attendance_atomic
  FOR i IN 1..3 LOOP
    v_role := (ARRAY['anon', 'authenticated', 'service_role'])[i];
    v_att := CASE WHEN i = 3 THEN 'true' ELSE 'false' END;
    BEGIN
      v_obtenu := has_function_privilege(v_role, 'public.mark_attendance_atomic(uuid, text)', 'EXECUTE')::text;
    EXCEPTION WHEN OTHERS THEN
      v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
    END;
    INSERT INTO r VALUES (55 + i, 'EXECUTE sur mark_attendance_atomic pour ' || v_role,
      v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);
  END LOOP;
END $s4$;

-- ═══ SECTION 5 — TÂCHE 4 bis : reset_noshow_counters ignore les cours gratuits ══════════
-- reset_noshow_counters() n'a pas de paramètre et met à jour les profils de TOUTES les salles :
-- écritures hors 5ba exclues des bancs staging. Cas 61 à 63 NON JOUÉS (à vérifier en recette,
-- voir plan tâche 12) ; cas 67 en lecture seule sur la définition déployée ; 64 à 66 ACL.
-- Sans la migration 20261217140000 : 67 rouge, 64 à 66 verts (ACL déployées).
DO $s5$
DECLARE
  v_obtenu  text;
  v_att     text;
  v_role    text;
  v_def     text;
  i         int;
  c_raison  constant text := 'non joué : l''appel met à jour les profils de toutes les salles ; écritures hors 5ba exclues des bancs staging ; à vérifier en recette';
BEGIN
  PERFORM set_config('search_path', 'public', true);

  INSERT INTO r VALUES (61, 'no_show payant ancien + no_show gratuit récent : la remise à zéro n''est pas repoussée',
    'noshow_count 1 -> 0', c_raison, 'NON JOUÉ');
  INSERT INTO r VALUES (62, 'no_show payant ancien + no_show PAYANT récent (témoin) : compteur conservé',
    'noshow_count 1 -> 1', c_raison, 'NON JOUÉ');
  INSERT INTO r VALUES (63, 'no_show payant ancien + annulation tardive gratuite récente : la remise à zéro n''est pas repoussée',
    'noshow_count 1 -> 0', c_raison, 'NON JOUÉ');

  -- 64 à 66 ACL de reset_noshow_counters
  FOR i IN 1..3 LOOP
    v_role := (ARRAY['anon', 'authenticated', 'service_role'])[i];
    v_att := CASE WHEN i = 3 THEN 'true' ELSE 'false' END;
    BEGIN
      v_obtenu := has_function_privilege(v_role, 'public.reset_noshow_counters()', 'EXECUTE')::text;
    EXCEPTION WHEN OTHERS THEN
      v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
    END;
    INSERT INTO r VALUES (63 + i, 'EXECUTE sur reset_noshow_counters pour ' || v_role,
      v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);
  END LOOP;
  -- 67 lecture seule : la définition déployée exclut les cours gratuits, filtre de salle compris
  v_att := 'true';
  BEGIN
    v_def := pg_get_functiondef('public.reset_noshow_counters'::regproc);
    v_def := regexp_replace(v_def, '\s+', ' ', 'g');
    v_obtenu := (position('(b.status = ''no_show'' OR b.is_late_cancel IS TRUE) AND NOT COALESCE(a.is_free, false)' IN v_def) > 0
                 AND position('a.gym_id = s.gym_id' IN v_def) > 0)::text;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM || ' [' || SQLSTATE || ']';
  END;
  INSERT INTO r VALUES (67, 'définition de reset_noshow_counters : (no_show OR is_late_cancel) AND NOT COALESCE(a.is_free, false), et a.gym_id = s.gym_id',
    v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);
END $s5$;

SELECT n, cas, attendu, obtenu, verdict FROM r ORDER BY n;

ROLLBACK;
