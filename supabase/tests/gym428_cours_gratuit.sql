-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-428 — COURS GRATUIT (activities.is_free)                                        ║
-- ║  BANC TRANSACTIONNEL : BEGIN … ROLLBACK. Rien ne persiste. JAMAIS SUR LA PROD.        ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
-- Une section par tâche du plan (docs/features/gym-428-cours-gratuit/plan.md) :
--   section 1 = tâche 1 (colonne is_free) ; les sections 2 à 4 sont ajoutées avec les tâches
--   2 à 4 (create_booking_atomic, promote_waitlist_atomic, mark_attendance_atomic).
-- Chaque cas = une ligne de `r` (VERT / ROUGE). Aucun RAISE pour signaler un rouge : on veut
-- voir tous les cas. Les accès à is_free passent par du SQL dynamique, pour que le banc
-- donne des ROUGE (et non une erreur de compilation) tant que la migration est absente.
--
-- COMMENT LE JOUER (staging buovgpokubrkejunmauq uniquement) :
--   1. Avant fusion : remplacer la ligne `-- @@MIGRATIONS@@` par le contenu des migrations
--      GYM-428 (elles sont rejouées DANS la transaction, rien ne persiste).
--   2. Après fusion et application des migrations : jouer le fichier tel quel.
--
--     psql "$STAGING_URL" -v ON_ERROR_STOP=1 -f supabase/tests/gym428_cours_gratuit.sql
--   ou
--     supabase db query --linked -o table -f supabase/tests/gym428_cours_gratuit.sql
--
-- Fixtures : salle « Dopamine (Staging Clone) » (max_active_bookings = 3). Une activité
-- gratuite et une activité payante, chacune avec un créneau futur, naissent dans la
-- transaction (table temporaire `fx`). requires_coach = false : pas de coach à désigner.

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
  v_membre uuid;
  v_has_free boolean;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  SELECT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'activities'
                    AND column_name = 'is_free') INTO v_has_free;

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

  -- Un membre de la salle (rôle member), pour simuler un utilisateur.
  SELECT mg.member_id INTO v_membre
    FROM public.member_gyms mg JOIN public.profiles p ON p.id = mg.member_id
   WHERE mg.gym_id = c_gym AND p.role = 'member'
   ORDER BY mg.member_id LIMIT 1;

  INSERT INTO fx (cle, id) VALUES
    ('gym', c_gym), ('act_free', v_act_free), ('act_paid', v_act_paid),
    ('slot_free', v_slot_free), ('slot_paid', v_slot_paid), ('membre', v_membre);
END $fx$;

-- ═══ SECTION 1 — TÂCHE 1 : activities.is_free ═══════════════════════════════════════════
DO $s1$
DECLARE
  v_membre    uuid := (SELECT id FROM fx WHERE cle = 'membre');
  v_act_paid  uuid := (SELECT id FROM fx WHERE cle = 'act_paid');
  v_existe    boolean;
  v_nullable  text;
  v_defaut    text;
  v_type      text;
  v_nb        bigint;
  v_obtenu    text;
  v_maj       bigint;
  v_apres     text;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  -- 1.1 la colonne existe (boolean)
  SELECT data_type, is_nullable, column_default
    INTO v_type, v_nullable, v_defaut
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'activities' AND column_name = 'is_free';
  v_existe := FOUND;
  INSERT INTO r VALUES (11, 'la colonne activities.is_free existe (boolean)', 'boolean',
    coalesce(v_type, 'absente'), CASE WHEN v_type = 'boolean' THEN 'VERT' ELSE 'ROUGE' END);

  -- 1.2 NOT NULL
  INSERT INTO r VALUES (12, 'is_free est NOT NULL', 'NO',
    coalesce(v_nullable, 'absente'), CASE WHEN v_nullable = 'NO' THEN 'VERT' ELSE 'ROUGE' END);

  -- 1.3 défaut false
  INSERT INTO r VALUES (13, 'is_free a pour défaut false', 'false',
    coalesce(v_defaut, 'aucun'), CASE WHEN v_defaut = 'false' THEN 'VERT' ELSE 'ROUGE' END);

  -- 1.4 aucune activité existante à true (hors fixture gratuite du banc)
  IF v_existe THEN
    EXECUTE 'SELECT count(*) FROM public.activities WHERE is_free AND slug <> $1'
      INTO v_nb USING 'gym428-gratuit';
    v_obtenu := v_nb::text;
  ELSE
    v_obtenu := 'colonne absente';
  END IF;
  INSERT INTO r VALUES (14, 'aucune activité existante n''est gratuite', '0',
    v_obtenu, CASE WHEN v_obtenu = '0' THEN 'VERT' ELSE 'ROUGE' END);

  -- 1.5 un membre ne peut pas passer is_free à true (RLS : 0 ligne, ou refus de droit)
  v_obtenu := NULL;
  IF v_existe AND v_membre IS NOT NULL THEN
    BEGIN
      PERFORM set_config('request.jwt.claims',
        json_build_object('sub', v_membre, 'role', 'authenticated')::text, true);
      PERFORM set_config('role', 'authenticated', true);
      EXECUTE 'UPDATE public.activities SET is_free = true WHERE id = $1' USING v_act_paid;
      GET DIAGNOSTICS v_maj = ROW_COUNT;
      v_obtenu := v_maj || ' ligne modifiée';
    EXCEPTION WHEN OTHERS THEN
      v_obtenu := 'refus ' || SQLSTATE;
    END;
    PERFORM set_config('role', 'none', true);          -- retour au rôle du banc
    PERFORM set_config('request.jwt.claims', '', true);
    -- contre-lecture en tant que postgres : l'activité payante doit rester payante
    EXECUTE 'SELECT is_free::text FROM public.activities WHERE id = $1' INTO v_apres USING v_act_paid;
    v_obtenu := v_obtenu || ' ; is_free après = ' || v_apres;
  ELSE
    v_obtenu := CASE WHEN v_existe THEN 'aucun membre de test' ELSE 'colonne absente' END;
  END IF;
  INSERT INTO r VALUES (15, 'un membre ne peut pas passer is_free à true',
    '0 ligne modifiée (ou refus) ; is_free après = false', v_obtenu,
    CASE WHEN v_obtenu IN ('0 ligne modifiée ; is_free après = false')
              OR (v_obtenu LIKE 'refus %' AND v_obtenu LIKE '%is_free après = false')
         THEN 'VERT' ELSE 'ROUGE' END);
END $s1$;

-- ═══ SECTION 2 — TÂCHE 2 : create_booking_atomic (cours gratuit) ════════════════════════
-- Appels directs de la RPC (rôle du banc = postgres). Les appels qui passent p_expect_free
-- sont en SQL dynamique : sans la migration ils rougissent au lieu de planter.
DO $s2$
DECLARE
  c_gym     uuid := (SELECT id FROM fx WHERE cle = 'gym');
  v_free    uuid := (SELECT id FROM fx WHERE cle = 'slot_free');
  v_paid    uuid := (SELECT id FROM fx WHERE cle = 'slot_paid');
  v_membres uuid[];
  v_a uuid; v_b uuid; v_c uuid;
  v_res_free jsonb; v_res_paid jsonb; v_res jsonb;
  v_credit_b uuid; v_credit_c uuid;
  v_used_avant int; v_used_apres int;
  v_bk uuid; v_bk_c uuid;
  v_status text; v_deb uuid; v_nb bigint; v_obtenu text;
  v_u uuid;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  SELECT array_agg(m ORDER BY m) INTO v_membres FROM (
    SELECT mg.member_id AS m
      FROM public.member_gyms mg JOIN public.profiles p ON p.id = mg.member_id
     WHERE mg.gym_id = c_gym AND p.role = 'member'
     ORDER BY mg.member_id LIMIT 3) q;
  v_a := v_membres[1]; v_b := coalesce(v_membres[2], v_membres[1]); v_c := coalesce(v_membres[3], v_membres[1]);

  -- État voulu, DANS la transaction : plus d'abonnement actif, plus de crédit pour A, B, C.
  FOREACH v_u IN ARRAY ARRAY[v_a, v_b, v_c] LOOP
    UPDATE public.member_subscriptions SET status = 'expired' WHERE member_id = v_u AND gym_id = c_gym AND status <> 'expired';
    DELETE FROM public.member_credits WHERE member_id = v_u AND gym_id = c_gym;
  END LOOP;
  -- B : 2 crédits (utilisés 0). C : 1 crédit (utilisé 1, celui d'une ancienne annulation tardive).
  INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
  VALUES (c_gym, v_b, 2, 0, now() + interval '30 days') RETURNING id INTO v_credit_b;
  INSERT INTO public.member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
  VALUES (c_gym, v_c, 1, 1, now() + interval '30 days') RETURNING id INTO v_credit_c;

  -- 21 gratuit, sans abonnement ni crédit
  BEGIN
    v_res_free := public.create_booking_atomic(p_member_id => v_a, p_slot_id => v_free, p_gym_id => c_gym, p_has_subscription => false);
    SELECT debited_credit_id INTO v_deb FROM public.bookings WHERE id = (v_res_free->>'booking_id')::uuid;
    v_obtenu := (v_res_free->>'status') || ' ; debited_credit_id ' || coalesce(v_deb::text, 'NULL');
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM;
  END;
  INSERT INTO r VALUES (21, 'gratuit, membre sans abonnement ni crédit : confirmé, rien de débité',
    'confirmed ; debited_credit_id NULL', v_obtenu,
    CASE WHEN v_obtenu = 'confirmed ; debited_credit_id NULL' THEN 'VERT' ELSE 'ROUGE' END);

  -- 22 gratuit, membre avec crédits : credits_used inchangé
  BEGIN
    SELECT credits_used INTO v_used_avant FROM public.member_credits WHERE id = v_credit_b;
    v_res := public.create_booking_atomic(p_member_id => v_b, p_slot_id => v_free, p_gym_id => c_gym, p_has_subscription => false);
    SELECT credits_used INTO v_used_apres FROM public.member_credits WHERE id = v_credit_b;
    v_obtenu := (v_res->>'status') || ' ; credits_used ' || v_used_avant || ' -> ' || v_used_apres;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM;
  END;
  INSERT INTO r VALUES (22, 'gratuit, membre avec crédits : solde inchangé',
    'confirmed ; credits_used 0 -> 0', v_obtenu,
    CASE WHEN v_obtenu = 'confirmed ; credits_used 0 -> 0' THEN 'VERT' ELSE 'ROUGE' END);

  -- 23 réactivation d'une annulation tardive débitée, sur cours gratuit
  BEGIN
    INSERT INTO public.bookings (member_id, slot_id, gym_id, status, idempotency_key, debited_credit_id, cancelled_at, is_late_cancel)
    VALUES (v_c, v_free, c_gym, 'cancelled', v_c::text || '-' || v_free::text, v_credit_c, now(), true)
    RETURNING id INTO v_bk_c;
    v_res := public.create_booking_atomic(p_member_id => v_c, p_slot_id => v_free, p_gym_id => c_gym,
                                          p_has_subscription => false, p_existing_booking_id => v_bk_c);
    SELECT status, debited_credit_id INTO v_status, v_deb FROM public.bookings WHERE id = v_bk_c;
    SELECT credits_used INTO v_used_apres FROM public.member_credits WHERE id = v_credit_c;
    v_obtenu := v_status || ' ; debited_credit_id ' || coalesce(v_deb::text, 'NULL') || ' ; credits_used ' || v_used_apres;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM;
  END;
  INSERT INTO r VALUES (23, 'gratuit, réactivation : debited_credit_id remis à NULL, solde inchangé',
    'confirmed ; debited_credit_id NULL ; credits_used 1', v_obtenu,
    CASE WHEN v_obtenu = 'confirmed ; debited_credit_id NULL ; credits_used 1' THEN 'VERT' ELSE 'ROUGE' END);

  -- 24 p_expect_free = true sur le créneau payant : not_free, aucune ligne créée
  BEGIN
    EXECUTE 'SELECT public.create_booking_atomic(p_member_id => $1, p_slot_id => $2, p_gym_id => $3, p_has_subscription => false, p_expect_free => true)'
      INTO v_res USING v_a, v_paid, c_gym;
    SELECT count(*) INTO v_nb FROM public.bookings WHERE member_id = v_a AND slot_id = v_paid;
    v_obtenu := coalesce(v_res->>'status', 'null') || ' ; lignes bookings ' || v_nb;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM;
  END;
  INSERT INTO r VALUES (24, 'p_expect_free sur un cours payant : not_free, aucune écriture',
    'not_free ; lignes bookings 0', v_obtenu,
    CASE WHEN v_obtenu = 'not_free ; lignes bookings 0' THEN 'VERT' ELSE 'ROUGE' END);

  -- 25 payant, membre avec crédits : 1 crédit débité (non-régression)
  BEGIN
    SELECT credits_used INTO v_used_avant FROM public.member_credits WHERE id = v_credit_b;
    v_res_paid := public.create_booking_atomic(p_member_id => v_b, p_slot_id => v_paid, p_gym_id => c_gym, p_has_subscription => false);
    SELECT credits_used INTO v_used_apres FROM public.member_credits WHERE id = v_credit_b;
    SELECT debited_credit_id INTO v_deb FROM public.bookings WHERE id = (v_res_paid->>'booking_id')::uuid;
    v_obtenu := 'credits_used ' || v_used_avant || ' -> ' || v_used_apres
      || ' ; debited_credit_id ' || CASE WHEN v_deb = v_credit_b THEN 'renseigné' ELSE coalesce(v_deb::text, 'NULL') END;
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM;
  END;
  INSERT INTO r VALUES (25, 'payant, membre avec crédits : 1 crédit débité (non-régression)',
    'credits_used 0 -> 1 ; debited_credit_id renseigné', v_obtenu,
    CASE WHEN v_obtenu = 'credits_used 0 -> 1 ; debited_credit_id renseigné' THEN 'VERT' ELSE 'ROUGE' END);

  -- 26 payant, membre sans crédit : NO_CREDIT (non-régression)
  BEGIN
    PERFORM public.create_booking_atomic(p_member_id => v_a, p_slot_id => v_paid, p_gym_id => c_gym, p_has_subscription => false);
    v_obtenu := 'aucune exception';
  EXCEPTION WHEN OTHERS THEN
    v_obtenu := 'exception ' || SQLERRM;
  END;
  INSERT INTO r VALUES (26, 'payant, membre sans crédit : NO_CREDIT (non-régression)',
    'exception NO_CREDIT', v_obtenu,
    CASE WHEN v_obtenu = 'exception NO_CREDIT' THEN 'VERT' ELSE 'ROUGE' END);

  -- 27 clé free du retour
  v_obtenu := 'gratuit ' || coalesce(v_res_free->>'free', 'absent') || ' ; payant ' || coalesce(v_res_paid->>'free', 'absent');
  INSERT INTO r VALUES (27, 'le retour porte free = true sur gratuit, false sur payant',
    'gratuit true ; payant false', v_obtenu,
    CASE WHEN v_obtenu = 'gratuit true ; payant false' THEN 'VERT' ELSE 'ROUGE' END);

  -- 28 à 30 ACL de la nouvelle signature
  FOR i IN 1..3 LOOP
    DECLARE
      v_role text := (ARRAY['anon', 'authenticated', 'service_role'])[i];
      v_att  text := CASE WHEN i = 3 THEN 'true' ELSE 'false' END;
    BEGIN
      BEGIN
        v_obtenu := has_function_privilege(v_role,
          'public.create_booking_atomic(uuid,uuid,uuid,boolean,uuid,boolean,boolean)', 'EXECUTE')::text;
      EXCEPTION WHEN OTHERS THEN
        v_obtenu := 'exception ' || SQLERRM;
      END;
      INSERT INTO r VALUES (27 + i, 'EXECUTE sur create_booking_atomic (7 paramètres) pour ' || v_role,
        v_att, v_obtenu, CASE WHEN v_obtenu = v_att THEN 'VERT' ELSE 'ROUGE' END);
    END;
  END LOOP;
END $s2$;

SELECT n, cas, attendu, obtenu, verdict FROM r ORDER BY n;

ROLLBACK;
