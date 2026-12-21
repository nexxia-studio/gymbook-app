-- GYM-432 lot 1 : banc mono-connexion de l'annulation membre atomique
-- (cancel_booking_atomic, refund_booking_credit, bookings.credit_refunded_at, debit_credit_fifo).
--
-- STAGING UNIQUEMENT (buovgpokubrkejunmauq), via supabase/tests/gym432_run.sh qui l'enveloppe dans
-- BEGIN ... ROLLBACK. Il crée ses fixtures (UUID d4320000-...), appelle les fonctions, puis finit TOUJOURS par
-- RAISE EXCEPTION 'RELEVE {...}' : rien ne persiste. L'erreur 'RELEVE' est le résultat attendu.
-- Relevé (encodé en base64 dans le message, décodé par le lanceur) : {"ko": n, "releve": [{cas, attendu, obtenu, ok, rouge_avant}]}. Méthode GYM-443.
--
-- Les fonctions et la colonne du lot n'existent pas avant la migration 20261221120000 : tout appel passe par
-- EXECUTE dynamique dans un sous-bloc BEGIN ... EXCEPTION, l'erreur est notée au relevé (cas KO), le banc continue.
--
-- Convention : « remboursé » = debited_credit_id non nul ET credit_refunded_at non nul (spec, convention du lien).
-- Le jeton d'état d'une réservation (g432_etat) = statut | lien de débit posé | remboursé.
-- r2 (c1000000-...-0003, salle Clone) a un abonnement actif : les débits passent par debit_credit_fifo direct.
-- Le lot de fixture (credits_total 10, used 2, expire dans 30 j) passe avant les lots de r2 sans échéance (FIFO).
--
-- Colonnes lues dans information_schema le 21/12/2026 : time_slots(id, gym_id, activity_id, starts_at, ends_at,
-- capacity, status ...), bookings(id, gym_id, slot_id, member_id, status, cancelled_at, cancel_reason,
-- is_late_cancel, waitlist_position, waitlist_notified_at, waitlist_confirmation_deadline, booked_at,
-- idempotency_key UNIQUE, debited_credit_id), member_credits(id, gym_id, member_id, credits_total, credits_used,
-- credits_remaining GENERATED, expires_at). UNIQUE (slot_id, member_id) : un créneau par réservation de r2.
--
-- Rouge attendu avant la migration : tous les cas sauf FIFO et l'ACL de debit_credit_fifo.

-- Sentinelle : le lanceur pose gym432.tx = 1 (SET LOCAL) juste après BEGIN. Sans elle, le banc refuse de tourner
-- (fichier joué à la main hors transaction : les fixtures seraient commitées).
DO $s$
BEGIN
  IF current_setting('gym432.tx', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'SENTINELLE: banc à jouer par gym432_run.sh (BEGIN … ROLLBACK), refus';
  END IF;
END $s$;

-- ───────────── Aides temporaires (disparaissent au ROLLBACK) ─────────────
CREATE FUNCTION pg_temp.g432_used(p_lot uuid) RETURNS integer
LANGUAGE sql SET search_path = public AS $f$
  SELECT credits_used FROM public.member_credits WHERE id = p_lot
$f$;

-- État d'une réservation : statut|lien de débit posé|remboursé (dynamique : la colonne peut être absente).
CREATE FUNCTION pg_temp.g432_etat(p_bk uuid) RETURNS text
LANGUAGE plpgsql SET search_path = public AS $f$
DECLARE v text;
BEGIN
  BEGIN
    EXECUTE 'SELECT b.status || ''|'' || (b.debited_credit_id IS NOT NULL)::text || ''|'' ||
                    (b.debited_credit_id IS NOT NULL AND b.credit_refunded_at IS NOT NULL)::text
             FROM public.bookings b WHERE b.id = $1' INTO v USING p_bk;
  EXCEPTION WHEN undefined_column THEN
    SELECT b.status || '|' || (b.debited_credit_id IS NOT NULL)::text || '|colonne_absente' INTO v
    FROM public.bookings b WHERE b.id = p_bk;
  END;
  RETURN v;
END $f$;

-- Appels dynamiques : le sous-bloc BEGIN ... EXCEPTION annule aussi les écritures partielles de la fonction.
CREATE FUNCTION pg_temp.g432_cab(p_bk uuid, p_m uuid, p_exp text) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $f$
DECLARE v jsonb;
BEGIN
  BEGIN
    EXECUTE 'SELECT public.cancel_booking_atomic($1, $2, $3)' INTO v USING p_bk, p_m, p_exp;
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('err', SQLERRM);
  END;
  RETURN v;
END $f$;

CREATE FUNCTION pg_temp.g432_rfd(p_bk uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $f$
DECLARE v jsonb;
BEGIN
  BEGIN
    EXECUTE 'SELECT public.refund_booking_credit($1)' INTO v USING p_bk;
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('err', SQLERRM);
  END;
  RETURN v;
END $f$;

-- Jeton d'un retour : 'ERR:<message>' ou les valeurs des clés demandées, séparées par '|'.
CREATE FUNCTION pg_temp.g432_tok(p_res jsonb, p_keys text[]) RETURNS text
LANGUAGE sql AS $f$
  SELECT CASE WHEN p_res ? 'err' THEN 'ERR:' || (p_res->>'err')
              ELSE (SELECT string_agg(coalesce(p_res->>k, '-'), '|' ORDER BY o) FROM unnest(p_keys) WITH ORDINALITY AS u(k, o))
         END
$f$;

CREATE FUNCTION pg_temp.g432_rec(p_rel jsonb, p_cas text, p_att text, p_obt text, p_rouge boolean) RETURNS jsonb
LANGUAGE sql AS $f$
  SELECT p_rel || jsonb_build_object('cas', p_cas, 'attendu', p_att, 'obtenu', p_obt,
                                     'ok', p_att IS NOT DISTINCT FROM p_obt, 'rouge_avant', p_rouge)
$f$;

-- Colonnes relues en base après annulation : is_late_cancel et cancelled_at posé.
CREATE FUNCTION pg_temp.g432_row(p_bk uuid) RETURNS text
LANGUAGE sql SET search_path = public AS $f$
  SELECT 'late=' || coalesce(is_late_cancel::text, 'NULL') || '|cat=' || (cancelled_at IS NOT NULL)::text
  FROM public.bookings WHERE id = p_bk
$f$;

-- g : exactement une fonction publique de ce nom, propriétaire postgres.
CREATE FUNCTION pg_temp.g432_own(p_name text) RETURNS text
LANGUAGE sql AS $f$
  SELECT count(*)::text || '|owner=' || coalesce(string_agg(DISTINCT pg_get_userbyid(proowner), ','), '-')
  FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = p_name
$f$;

CREATE FUNCTION pg_temp.g432_slot(p_n integer, p_off interval, p_free boolean) RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $f$
DECLARE v_id uuid := ('d4320000-0000-0000-0001-' || lpad(p_n::text, 12, '0'))::uuid;
BEGIN
  INSERT INTO public.time_slots (id, gym_id, activity_id, starts_at, ends_at, capacity, status)
  VALUES (v_id, 'a0000000-0000-0000-0000-0000000005ba',
          CASE WHEN p_free THEN '2372024c-34d1-431b-8a48-66162dbd7653'::uuid ELSE 'adb6b609-cd2c-405c-bb91-728e05b6a919'::uuid END,
          now() + p_off, now() + p_off + interval '1 hour', 8, 'scheduled');
  RETURN v_id;
END $f$;

-- Réservation de fixture. p_debit : débit RÉEL par debit_credit_fifo (lot de fixture, voir contrôle FIFO).
CREATE FUNCTION pg_temp.g432_bk(p_n integer, p_slot uuid, p_member uuid, p_status text, p_debit boolean,
                                p_pos integer, p_booked_at timestamptz) RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $f$
DECLARE v_id uuid := ('d4320000-0000-0000-0002-' || lpad(p_n::text, 12, '0'))::uuid;
BEGIN
  INSERT INTO public.bookings (id, member_id, slot_id, gym_id, status, idempotency_key, waitlist_position,
                               waitlist_notified_at, waitlist_confirmation_deadline, booked_at)
  VALUES (v_id, p_member, p_slot, 'a0000000-0000-0000-0000-0000000005ba', p_status, 'gym432-' || p_n, p_pos,
          CASE WHEN p_pos IS NOT NULL THEN now() END,
          CASE WHEN p_pos IS NOT NULL THEN now() + interval '1 day' END, p_booked_at);
  IF p_debit THEN
    -- lot de fixture remis à credits_used = 2 avant chaque débit : 8 places libres, jamais d'épuisement entre cas
    UPDATE public.member_credits SET credits_used = 2 WHERE id = 'd4320000-0000-0000-0003-000000000001';
    PERFORM public.debit_credit_fifo(p_member, 'a0000000-0000-0000-0000-0000000005ba', v_id);
  END IF;
  RETURN v_id;
END $f$;

CREATE FUNCTION pg_temp.g432_acl(p_sig text) RETURNS text
LANGUAGE plpgsql AS $f$
BEGIN
  RETURN 'anon=' || has_function_privilege('anon', p_sig, 'EXECUTE')
      || '|auth=' || has_function_privilege('authenticated', p_sig, 'EXECUTE')
      || '|service=' || has_function_privilege('service_role', p_sig, 'EXECUTE');
EXCEPTION WHEN OTHERS THEN
  RETURN 'absente';
END $f$;

CREATE FUNCTION pg_temp.g432_def(p_sig text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v_oid oid := to_regprocedure(p_sig);
BEGIN
  IF v_oid IS NULL THEN RETURN 'absente'; END IF;
  RETURN (SELECT 'secdef=' || p.prosecdef || '|cfg=' || coalesce(array_to_string(p.proconfig, ','), 'NULL')
                 || '|comment=' || (obj_description(p.oid, 'pg_proc') IS NOT NULL)
          FROM pg_proc p WHERE p.oid = v_oid);
END $f$;

-- ───────────── Banc ─────────────
DO $banc$
DECLARE
  c_gym  constant uuid := 'a0000000-0000-0000-0000-0000000005ba';
  c_m    constant uuid := 'c1000000-0000-0000-0000-000000000003'; -- r2
  c_lot  constant uuid := 'd4320000-0000-0000-0003-000000000001'; -- lot de fixture
  c_lot0 constant uuid := 'd4320000-0000-0000-0003-000000000002'; -- lot vide (credit_line_missing)
  v_other uuid;
  v_foreign uuid;  -- vrai membre d'une AUTRE salle
  v_gym2 uuid;     -- cette autre salle
  c_lot_g2 constant uuid := 'd4320000-0000-0000-0003-000000000004'; -- lot de r2 dans l'autre salle
  c_dead constant uuid := 'd4320000-0000-0000-0000-00000000dead'; -- membre inexistant, jamais r2 (FORBIDDEN)
  c_lot_o constant uuid := 'd4320000-0000-0000-0003-000000000003'; -- lot d'un AUTRE membre
  v_rel   jsonb := '[]'::jsonb;
  v_slot  uuid;
  v_bk    uuid;
  v_bk2   uuid;
  v_res   jsonb;
  v_res2  jsonb;
  v_u0    integer;
  v_u1    integer;
  v_t     text;
  v_att   text;
  v_obt   text;
  v_dc    uuid;
  v_ko    integer;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  SELECT member_id INTO v_other FROM public.member_gyms WHERE gym_id = c_gym AND member_id <> c_m ORDER BY member_id LIMIT 1;
  IF v_other IS NULL THEN RAISE EXCEPTION 'FIXTURE: aucun autre membre'; END IF;
  SELECT gym_id, member_id INTO v_gym2, v_foreign FROM public.member_gyms
   WHERE gym_id <> c_gym AND member_id <> c_m
     AND NOT EXISTS (SELECT 1 FROM public.member_gyms mc WHERE mc.gym_id = c_gym AND mc.member_id = public.member_gyms.member_id)
   ORDER BY gym_id, member_id LIMIT 1;
  IF v_foreign IS NULL THEN RAISE EXCEPTION 'FIXTURE: aucun membre d''une autre salle'; END IF;
  -- ligne témoin du staging : salle Clone, r2 dans la salle, activités de référence
  IF NOT EXISTS (SELECT 1 FROM public.nexxia_gyms WHERE id = c_gym)
     OR NOT EXISTS (SELECT 1 FROM public.member_gyms WHERE gym_id = c_gym AND member_id = c_m)
     OR (SELECT count(*) FROM public.activities WHERE gym_id = c_gym AND id IN ('adb6b609-cd2c-405c-bb91-728e05b6a919', '2372024c-34d1-431b-8a48-66162dbd7653')) <> 2 THEN
    RAISE EXCEPTION 'FIXTURE: témoin staging absent (salle Clone, r2, activités)';
  END IF;

  INSERT INTO public.member_credits (id, gym_id, member_id, credits_total, credits_used, expires_at)
  VALUES (c_lot, c_gym, c_m, 10, 2, now() + interval '30 days');
  INSERT INTO public.member_credits (id, gym_id, member_id, credits_total, credits_used, expires_at)
  VALUES (c_lot0, c_gym, c_m, 0, 0, NULL);
  -- lot d'un autre membre de la salle, entamé : jamais touché par l'annulation de r2 (garde membre du décrément)
  INSERT INTO public.member_credits (id, gym_id, member_id, credits_total, credits_used, expires_at)
  VALUES (c_lot_o, c_gym, v_other, 5, 3, NULL);
  -- lot de r2 dans une AUTRE salle, échéance plus proche que le lot de fixture : debit_credit_fifo (filtre par salle) ne doit pas le prendre
  INSERT INTO public.member_credits (id, gym_id, member_id, credits_total, credits_used, expires_at)
  VALUES (c_lot_g2, v_gym2, c_m, 5, 3, now() + interval '1 day');

  -- colonne
  v_rel := pg_temp.g432_rec(v_rel, 'colonne bookings.credit_refunded_at présente', '1',
    (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'credit_refunded_at'), true);

  -- FIFO : le débit direct de r2 tombe sur le lot de fixture (échéance la plus proche)
  BEGIN
    v_slot := pg_temp.g432_slot(1, interval '3 days', false);
    v_u0 := pg_temp.g432_used(c_lot);
    v_bk := pg_temp.g432_bk(1, v_slot, c_m, 'confirmed', true, NULL, now());
    SELECT debited_credit_id INTO v_dc FROM public.bookings WHERE id = v_bk;
    v_att := 'debited=lot_fixture|delta=1';
    v_obt := 'debited=' || CASE WHEN v_dc = c_lot THEN 'lot_fixture' ELSE coalesce(v_dc::text, 'NULL') END || '|delta=' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'FIFO : le débit tombe sur le lot de fixture', v_att, v_obt, false);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'FIFO erreur inattendue', 'aucune erreur', SQLERRM, false);
  END;

  IF NOT (v_rel->-1->>'ok')::boolean THEN
    RAISE EXCEPTION 'FIXTURE: FIFO, le débit ne tombe pas sur le lot de fixture (%)', v_rel->-1->>'obtenu';
  END IF;

  -- base : annulation confirmée dans les délais, débitée : un crédit rendu, lien gardé, remboursé
  BEGIN
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_t := pg_temp.g432_tok(v_res, ARRAY['status','was_waitlisted','refund_result','credit_refunded','is_late_cancel','slot_passed','is_free','late_cancel_hours']);
    v_att := 'cancelled|false|refunded|true|false|false|false|2|gym=true|slot=true|starts=true|cancelled|true|true|-1|late=false|cat=true';
    v_obt := v_t || '|gym=' || coalesce(((v_res->>'gym_id') = c_gym::text)::text, 'NULL')
             || '|slot=' || coalesce(((v_res->>'slot_id') = v_slot::text)::text, 'NULL')
             || '|starts=' || coalesce(((v_res->>'starts_at')::timestamptz = (SELECT starts_at FROM public.time_slots WHERE id = v_slot))::text, 'NULL')
             || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0) || '|' || pg_temp.g432_row(v_bk);
    v_rel := pg_temp.g432_rec(v_rel, 'base : annulation dans les délais, débitée : crédit rendu, lien gardé, remboursé, retour complet', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'base erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- double appui : un seul crédit rendu, le second appel est not_cancellable (400 ALREADY_CANCELLED côté HTTP)
  BEGIN
    v_slot := pg_temp.g432_slot(2, interval '3 days', false);
    v_bk := pg_temp.g432_bk(2, v_slot, c_m, 'confirmed', true, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_res2 := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_att := 'cancelled|not_cancellable|cancelled|-1';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status']) || '|' || pg_temp.g432_tok(v_res2, ARRAY['status','current_status']) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'double appui : un seul crédit rendu, second appel not_cancellable', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'double appui erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- e : réactivation avec nouveau débit : credit_refunded_at remis à NULL, nouveau lien posé
  BEGIN
    v_slot := pg_temp.g432_slot(3, interval '3 days', false);
    v_bk := pg_temp.g432_bk(3, v_slot, c_m, 'confirmed', true, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_t := pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    PERFORM public.debit_credit_fifo(c_m, c_gym, v_bk);
    SELECT debited_credit_id INTO v_dc FROM public.bookings WHERE id = v_bk;
    v_att := 'cancelled|true|true|-1|cancelled|true|false|0|lien=lot_fixture';
    v_obt := v_t || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0)
             || '|lien=' || CASE WHEN v_dc = c_lot THEN 'lot_fixture' ELSE coalesce(v_dc::text, 'NULL') END;
    v_rel := pg_temp.g432_rec(v_rel, 'e : après annulation remboursée, nouveau débit remet credit_refunded_at à NULL', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'e erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- e' : primitive rejouée sur une réservation déjà remboursée : already_refunded, rien de rendu
  BEGIN
    v_slot := pg_temp.g432_slot(4, interval '3 days', false);
    v_bk := pg_temp.g432_bk(4, v_slot, c_m, 'confirmed', true, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    PERFORM pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_res := pg_temp.g432_rfd(v_bk);
    v_att := 'already_refunded|' || c_lot::text || '|-1';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','credit_id']) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'e'' : refund_booking_credit rejouée : already_refunded, un seul crédit rendu', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'e'' erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- primitive sans lien : nothing_to_refund
  BEGIN
    v_slot := pg_temp.g432_slot(5, interval '3 days', false);
    v_bk := pg_temp.g432_bk(5, v_slot, c_m, 'confirmed', false, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_rfd(v_bk);
    v_att := 'nothing_to_refund|creditnull=true|confirmed|false|false|0';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status']) || '|creditnull=' || (v_res ? 'credit_id' AND v_res->'credit_id' = 'null'::jsonb)::text || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'primitive sans débit : nothing_to_refund', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'primitive sans débit erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- f1 : sortie de file : annulée, motif, position et notification à NULL, file renumérotée, aucun crédit touché
  BEGIN
    v_slot := pg_temp.g432_slot(7, interval '3 days', false);
    v_bk  := pg_temp.g432_bk(7, v_slot, c_m, 'waitlisted', false, 1, now() - interval '2 minutes');
    v_bk2 := pg_temp.g432_bk(8, v_slot, v_other, 'waitlisted', false, 2, now() - interval '1 minute');
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'waitlisted');
    v_att := 'cancelled|true|-|cancelled|false|false|member_left_waitlist|true|true|true|1|0';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','was_waitlisted','refund_result']) || '|' || pg_temp.g432_etat(v_bk) || '|' ||
      (SELECT coalesce(cancel_reason, 'NULL') || '|' || (waitlist_position IS NULL) || '|' || (waitlist_notified_at IS NULL) || '|' || (waitlist_confirmation_deadline IS NULL)
         FROM public.bookings WHERE id = v_bk) || '|' ||
      (SELECT coalesce(waitlist_position::text, 'NULL') FROM public.bookings WHERE id = v_bk2) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'f1 : sortie de file : annulée, motif, champs à NULL, suivant renuméroté, aucun crédit', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'f1 erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- f2 : attendu waitlisted, trouvé confirmed (promue entre-temps) : state_changed, aucune écriture
  BEGIN
    v_slot := pg_temp.g432_slot(9, interval '3 days', false);
    v_bk := pg_temp.g432_bk(9, v_slot, c_m, 'confirmed', true, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'waitlisted');
    v_att := 'state_changed|confirmed|confirmed|true|false|0';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','current_status']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'f2 : attendu waitlisted, trouvé confirmed : state_changed, aucune écriture', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'f2 erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- f2b : tout autre écart (attendu confirmed, trouvé waitlisted) : state_changed, aucune écriture
  BEGIN
    v_slot := pg_temp.g432_slot(10, interval '3 days', false);
    v_bk := pg_temp.g432_bk(10, v_slot, c_m, 'waitlisted', false, 1, now());
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_att := 'state_changed|waitlisted|waitlisted|false|false|0';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','current_status']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'f2b : attendu confirmed, trouvé waitlisted : state_changed, aucune écriture', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'f2b erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- f3 : annulation tardive (cours dans 1 h < late_cancel_hours 2) : annulée, tardive, aucun remboursement, lien gardé
  BEGIN
    v_slot := pg_temp.g432_slot(11, interval '1 hour', false);
    v_bk := pg_temp.g432_bk(11, v_slot, c_m, 'confirmed', true, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_att := 'cancelled|true|false|false|-|cancelled|true|false|0|late=true|cat=true';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','is_late_cancel','credit_refunded','slot_passed','refund_result']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0) || '|' || pg_temp.g432_row(v_bk);
    v_rel := pg_temp.g432_rec(v_rel, 'f3 : annulation tardive : is_late_cancel, aucun remboursement, lien gardé', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'f3 erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- f4 : cours passé : annulée, non tardive, aucun remboursement
  BEGIN
    v_slot := pg_temp.g432_slot(12, interval '-1 day', false);
    v_bk := pg_temp.g432_bk(12, v_slot, c_m, 'confirmed', true, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_att := 'cancelled|false|false|true|-|cancelled|true|false|0|late=false|cat=true';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','is_late_cancel','credit_refunded','slot_passed','refund_result']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0) || '|' || pg_temp.g432_row(v_bk);
    v_rel := pg_temp.g432_rec(v_rel, 'f4 : cours passé : annulée, non tardive, aucun remboursement', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'f4 erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- f5 : cours gratuit sans débit : annulée, is_free, rien à rendre (nothing_to_refund), aucun crédit touché
  BEGIN
    v_slot := pg_temp.g432_slot(13, interval '3 days', true);
    v_bk := pg_temp.g432_bk(13, v_slot, c_m, 'confirmed', false, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_att := 'cancelled|true|false|nothing_to_refund|cancelled|false|false|0';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','is_free','credit_refunded','refund_result']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'f5 : cours gratuit : annulée, is_free, aucun crédit touché', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'f5 erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- f5bis : cours gratuit débité (payant au débit, passé gratuit depuis, GYM-443) annulé à +3 j : crédit rendu, lien gardé, date posée
  BEGIN
    v_slot := pg_temp.g432_slot(20, interval '3 days', true);
    v_bk := pg_temp.g432_bk(20, v_slot, c_m, 'confirmed', true, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_att := 'cancelled|true|true|refunded|cancelled|true|true|-1';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','is_free','credit_refunded','refund_result']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'f5bis : cours gratuit débité, annulé tôt : crédit rendu, lien gardé, date posée', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'f5bis erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- f5ter : cours gratuit débité annulé à +1 h (tardif) : rien rendu, is_late_cancel, refund_result NULL
  BEGIN
    v_slot := pg_temp.g432_slot(21, interval '1 hour', true);
    v_bk := pg_temp.g432_bk(21, v_slot, c_m, 'confirmed', true, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_att := 'cancelled|true|true|false|-|cancelled|true|false|0';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','is_free','is_late_cancel','credit_refunded','refund_result']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'f5ter : cours gratuit débité, annulé tardivement : rien rendu, is_late_cancel', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'f5ter erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- f6 : membre non propriétaire, réservation absente, statut attendu invalide : exceptions, aucune écriture
  BEGIN
    v_slot := pg_temp.g432_slot(14, interval '3 days', false);
    v_bk := pg_temp.g432_bk(14, v_slot, c_m, 'confirmed', true, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_dead, 'confirmed');
    v_att := 'ERR:FORBIDDEN|confirmed|true|false|0';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'f6 : membre non propriétaire : FORBIDDEN, aucune écriture', v_att, v_obt, true);

    -- vrais membres : un autre membre de la salle, puis un membre d'une autre salle : FORBIDDEN, rien n'est écrit
    v_res := pg_temp.g432_cab(v_bk, v_other, 'confirmed');
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'f6 : vrai autre membre de la salle : FORBIDDEN, aucune écriture', v_att, v_obt, true);
    v_res := pg_temp.g432_cab(v_bk, v_foreign, 'confirmed');
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'f6 : vrai membre d''une autre salle : FORBIDDEN, aucune écriture', v_att, v_obt, true);

    v_res := pg_temp.g432_cab('d4320000-0000-0000-0002-000000000999'::uuid, c_m, 'confirmed');
    v_rel := pg_temp.g432_rec(v_rel, 'f6 : réservation absente : BOOKING_NOT_FOUND', 'ERR:BOOKING_NOT_FOUND', pg_temp.g432_tok(v_res, ARRAY['status']), true);

    v_res := pg_temp.g432_cab(v_bk, c_m, 'cancelled');
    v_att := 'ERR:INVALID_EXPECTED_STATUS|confirmed|true|false|0';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'f6 : statut attendu invalide : INVALID_EXPECTED_STATUS, aucune écriture', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'f6 erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- credit_line_missing : lien vers un lot à credits_used = 0 : annulée, rien rendu, credit_refunded_at non posé
  BEGIN
    v_slot := pg_temp.g432_slot(15, interval '3 days', false);
    v_bk := pg_temp.g432_bk(15, v_slot, c_m, 'confirmed', false, NULL, now());
    UPDATE public.bookings SET debited_credit_id = c_lot0 WHERE id = v_bk;
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_att := 'cancelled|credit_line_missing|false|cancelled|true|false|0|0';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','refund_result','credit_refunded']) || '|' || pg_temp.g432_etat(v_bk) || '|' ||
             (pg_temp.g432_used(c_lot) - v_u0) || '|' || pg_temp.g432_used(c_lot0);
    v_rel := pg_temp.g432_rec(v_rel, 'credit_line_missing : lot à credits_used = 0 : annulée, rien posé, rien rendu', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'credit_line_missing erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- garde de salle du décrément : lien vers un lot de r2 dans une AUTRE salle (credits_used 3) : credit_line_missing, lot intact
  BEGIN
    v_slot := pg_temp.g432_slot(18, interval '3 days', false);
    v_bk := pg_temp.g432_bk(18, v_slot, c_m, 'confirmed', false, NULL, now());
    UPDATE public.bookings SET debited_credit_id = c_lot_g2 WHERE id = v_bk;
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_att := 'cancelled|credit_line_missing|false|cancelled|true|false|0|3';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','refund_result','credit_refunded']) || '|' || pg_temp.g432_etat(v_bk) || '|' ||
             (pg_temp.g432_used(c_lot) - v_u0) || '|' || pg_temp.g432_used(c_lot_g2);
    v_rel := pg_temp.g432_rec(v_rel, 'garde de salle (cancel_booking_atomic) : lot de r2 d''une autre salle : credit_line_missing, lot intact', v_att, v_obt, true);

    v_slot := pg_temp.g432_slot(19, interval '3 days', false);
    v_bk := pg_temp.g432_bk(19, v_slot, c_m, 'confirmed', false, NULL, now());
    UPDATE public.bookings SET debited_credit_id = c_lot_g2 WHERE id = v_bk;
    v_res := pg_temp.g432_rfd(v_bk);
    v_att := 'credit_line_missing|confirmed|true|false|3';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status']) || '|' || pg_temp.g432_etat(v_bk) || '|' || pg_temp.g432_used(c_lot_g2);
    v_rel := pg_temp.g432_rec(v_rel, 'garde de salle (refund_booking_credit direct) : credit_line_missing, lot intact, rien posé', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'garde de salle erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- défense en profondeur (GYM-445) : réservation d'une AUTRE salle (gym_id) sur un créneau de la salle Clone, au nom de r2,
  -- liée au lot g2 (credits_used 3) : SLOT_NOT_FOUND, aucune écriture (statut, lot, date)
  BEGIN
    v_slot := pg_temp.g432_slot(22, interval '3 days', false);
    -- gym_id est immuable après création (trigger) : insertion directe avec la mauvaise salle
    v_bk := 'd4320000-0000-0000-0002-000000000022'::uuid;
    INSERT INTO public.bookings (id, member_id, slot_id, gym_id, status, idempotency_key, booked_at, debited_credit_id)
    VALUES (v_bk, c_m, v_slot, v_gym2, 'confirmed', 'gym432-22', now(), c_lot_g2);
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_att := 'ERR:SLOT_NOT_FOUND|confirmed|true|false|0|3';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status']) || '|' || pg_temp.g432_etat(v_bk) || '|' ||
             (pg_temp.g432_used(c_lot) - v_u0) || '|' || pg_temp.g432_used(c_lot_g2);
    v_rel := pg_temp.g432_rec(v_rel, 'créneau d''une autre salle que la réservation : SLOT_NOT_FOUND, aucune écriture', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'créneau d''une autre salle erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- double appui sur « quitter la file » : 1er cancelled, 2e not_cancellable (le statut hors confirmed/waitlisted l'emporte), final cancelled
  BEGIN
    v_slot := pg_temp.g432_slot(16, interval '3 days', false);
    v_bk := pg_temp.g432_bk(16, v_slot, c_m, 'waitlisted', false, 1, now());
    v_res := pg_temp.g432_cab(v_bk, c_m, 'waitlisted');
    v_res2 := pg_temp.g432_cab(v_bk, c_m, 'waitlisted');
    v_att := 'cancelled|not_cancellable|cancelled|cancelled';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status']) || '|' || pg_temp.g432_tok(v_res2, ARRAY['status','current_status']) || '|' || (SELECT status FROM public.bookings WHERE id = v_bk);
    v_rel := pg_temp.g432_rec(v_rel, 'double appui sur la sortie de file : cancelled puis not_cancellable, statut final cancelled', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'double appui file erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- garde membre du décrément : lien vers le lot d'un AUTRE membre (credits_used 3) : credit_line_missing, lot intact
  BEGIN
    v_slot := pg_temp.g432_slot(17, interval '3 days', false);
    v_bk := pg_temp.g432_bk(17, v_slot, c_m, 'confirmed', false, NULL, now());
    UPDATE public.bookings SET debited_credit_id = c_lot_o WHERE id = v_bk;
    v_u0 := pg_temp.g432_used(c_lot);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    v_att := 'cancelled|credit_line_missing|false|cancelled|true|false|0|3';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status','refund_result','credit_refunded']) || '|' || pg_temp.g432_etat(v_bk) || '|' ||
             (pg_temp.g432_used(c_lot) - v_u0) || '|' || pg_temp.g432_used(c_lot_o);
    v_rel := pg_temp.g432_rec(v_rel, 'garde membre : lot d''un autre membre : credit_line_missing, lot intact, rien posé', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'garde membre erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- d : échec provoqué APRÈS le remboursement (déclencheur de test sur le passage en cancelled) : rien n'est écrit.
  -- Le message porte credits_used du lot lu DANS le déclencheur : = relevé - 1 prouve que le remboursement a eu lieu avant l'échec.
  -- Placé juste avant g : CREATE TRIGGER prend SHARE ROW EXCLUSIVE sur bookings (jusqu'à la fin du banc, DROP TRIGGER le passe en ACCESS EXCLUSIVE).
  BEGIN
    v_slot := pg_temp.g432_slot(6, interval '3 days', false);
    v_bk := pg_temp.g432_bk(6, v_slot, c_m, 'confirmed', true, NULL, now());
    v_u0 := pg_temp.g432_used(c_lot);
    EXECUTE 'CREATE FUNCTION public.gym432_boom() RETURNS trigger LANGUAGE plpgsql AS $t$ BEGIN RAISE EXCEPTION ''GYM432_BOOM used=%'', (SELECT credits_used FROM public.member_credits WHERE id = ''d4320000-0000-0000-0003-000000000001''); END $t$';
    EXECUTE format('CREATE TRIGGER gym432_boom BEFORE UPDATE ON public.bookings FOR EACH ROW WHEN (NEW.id = %L AND NEW.status = ''cancelled'' AND OLD.status IS DISTINCT FROM ''cancelled'') EXECUTE FUNCTION public.gym432_boom()', v_bk);
    v_res := pg_temp.g432_cab(v_bk, c_m, 'confirmed');
    EXECUTE 'DROP TRIGGER gym432_boom ON public.bookings';
    EXECUTE 'DROP FUNCTION public.gym432_boom()';
    v_att := 'ERR:GYM432_BOOM used=' || (v_u0 - 1) || '|confirmed|true|false|0';
    v_obt := pg_temp.g432_tok(v_res, ARRAY['status']) || '|' || pg_temp.g432_etat(v_bk) || '|' || (pg_temp.g432_used(c_lot) - v_u0);
    v_rel := pg_temp.g432_rec(v_rel, 'd : échec après remboursement (used = relevé - 1 dans le message), puis rien d''écrit', v_att, v_obt, true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := pg_temp.g432_rec(v_rel, 'd erreur inattendue', 'aucune erreur', SQLERRM, true);
  END;

  -- g : droits et définition des trois fonctions
  v_rel := pg_temp.g432_rec(v_rel, 'g ACL refund_booking_credit(uuid)', 'anon=false|auth=false|service=true', pg_temp.g432_acl('public.refund_booking_credit(uuid)'), true);
  v_rel := pg_temp.g432_rec(v_rel, 'g ACL cancel_booking_atomic(uuid,uuid,text)', 'anon=false|auth=false|service=true', pg_temp.g432_acl('public.cancel_booking_atomic(uuid,uuid,text)'), true);
  v_rel := pg_temp.g432_rec(v_rel, 'g ACL debit_credit_fifo(uuid,uuid,uuid) inchangée', 'anon=false|auth=false|service=true', pg_temp.g432_acl('public.debit_credit_fifo(uuid,uuid,uuid)'), false);
  v_rel := pg_temp.g432_rec(v_rel, 'g définition refund_booking_credit : SECURITY DEFINER, search_path, COMMENT', 'secdef=true|cfg=search_path=public|comment=true', pg_temp.g432_def('public.refund_booking_credit(uuid)'), true);
  v_rel := pg_temp.g432_rec(v_rel, 'g définition cancel_booking_atomic : SECURITY DEFINER, search_path, COMMENT', 'secdef=true|cfg=search_path=public|comment=true', pg_temp.g432_def('public.cancel_booking_atomic(uuid,uuid,text)'), true);
  v_rel := pg_temp.g432_rec(v_rel, 'g définition debit_credit_fifo : SECURITY DEFINER, search_path, COMMENT (posé par la migration)', 'secdef=true|cfg=search_path=public|comment=true', pg_temp.g432_def('public.debit_credit_fifo(uuid,uuid,uuid)'), true);

  v_rel := pg_temp.g432_rec(v_rel, 'g une seule fonction cancel_booking_atomic, propriétaire postgres', '1|owner=postgres', pg_temp.g432_own('cancel_booking_atomic'), true);
  v_rel := pg_temp.g432_rec(v_rel, 'g une seule fonction refund_booking_credit, propriétaire postgres', '1|owner=postgres', pg_temp.g432_own('refund_booking_credit'), true);

  SELECT count(*) INTO v_ko FROM jsonb_array_elements(v_rel) e WHERE NOT (e->>'ok')::boolean;

  -- base64 sans retours à la ligne : le relevé survit aux guillemets et accolades des messages d'erreur
  RAISE EXCEPTION 'RELEVE %', replace(encode(convert_to(jsonb_build_object('ko', v_ko, 'cas', jsonb_array_length(v_rel), 'releve', v_rel)::text, 'UTF8'), 'base64'), E'\n', '');
END
$banc$;
