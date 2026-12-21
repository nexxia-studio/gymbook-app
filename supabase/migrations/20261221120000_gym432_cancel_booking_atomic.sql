-- GYM-432 lot 1 : annulation membre atomique (cancel_booking_atomic) et primitive de remboursement (refund_booking_credit).
--
-- Objet : l'annulation membre, le remboursement du crédit et le passage en 'cancelled' deviennent UNE transaction en base.
--   Un crédit n'est rendu qu'une fois ; le décrément est relatif (credits_used - 1), il n'écrase aucun débit concurrent.
-- Décisions d'Antoine du 21/12/2026 : signature cancel_booking_atomic(p_booking_id, p_member_id, p_expected_status) ;
--   p_expected_status vient de la lecture serveur de cancel-booking, jamais du corps de la requête. Sous verrou :
--   - statut trouvé hors (confirmed, waitlisted), quel que soit l'attendu : 'not_cancellable' (400 ALREADY_CANCELLED) ;
--   - sinon trouvé <> attendu (ex. attendu waitlisted, trouvé confirmed, promue entre-temps) : 'state_changed' (409), aucune écriture.
-- Ordre des verrous : créneau (time_slots FOR UPDATE), puis réservation (bookings FOR UPDATE), puis lot (UPDATE relatif).
--   C'est l'ordre de create_booking_atomic, promote_waitlist_atomic et cancel_slot_atomic.
-- Convention du lien : debited_credit_id est GARDÉ après remboursement. « Remboursé » = debited_credit_id non nul ET
--   credit_refunded_at non nul (voir COMMENT de la colonne).
-- Risque 40P01 : mark_attendance_atomic verrouille la réservation puis le créneau, ordre inverse d'ici. Un croisement
--   annulation x pointage peut finir en interblocage (Postgres annule une des deux transactions, sans écriture). Traité par
--   cancel-booking : une seule relance de l'appel RPC sur 40P01, puis réponse selon le second résultat.
-- debit_credit_fifo : redéfinie depuis son corps DÉPLOYÉ (staging, md5 e1f503a3ffca0e7b8f715459afc95a17), signature inchangée.
--   Seul ajout : credit_refunded_at = NULL dans son UPDATE bookings (un nouveau débit annule la trace du remboursement précédent).
--   COMMENT ajouté (elle n'en avait pas). ACL rejouées.
-- Hors périmètre (lot 2) : cancel_slot_atomic, mark_attendance_atomic, create_booking_atomic, promote_waitlist_atomic,
--   waitlist_join_atomic non modifiées ; remise à NULL de credit_refunded_at dans les réactivations ; rattrapage des lignes existantes.
-- Choix assumé : ADD COLUMN sans IF NOT EXISTS et CREATE FUNCTION sans OR REPLACE (sauf debit_credit_fifo, qui existe) :
--   échec franc si la colonne ou une fonction existe déjà, jamais d'écrasement silencieux.
-- Registre : INSERT (20261221120000, gym432_cancel_booking_atomic) par l'opérateur dans la MÊME transaction que ce fichier,
--   convention GYM-361, jamais apply_migration du MCP. Ce fichier ne contient aucune commande de transaction.

-- ───────────── 1. Colonne ─────────────
ALTER TABLE public.bookings ADD COLUMN credit_refunded_at timestamptz NULL;

COMMENT ON COLUMN public.bookings.credit_refunded_at IS
  'GYM-432 : date du remboursement du crédit débité. Remboursé = debited_credit_id non nul ET credit_refunded_at non nul. La date seule ne prouve rien avant le lot 2 (les réactivations ne la remettent pas encore à NULL). Posée par refund_booking_credit seulement si le décrément a eu lieu ; remise à NULL par debit_credit_fifo.';

-- ───────────── 2. refund_booking_credit ─────────────
CREATE FUNCTION public.refund_booking_credit(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
DECLARE
  b       record;
  v_count integer;
BEGIN
  SELECT id, member_id, gym_id, debited_credit_id, credit_refunded_at
  INTO b
  FROM bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND';
  END IF;

  IF b.debited_credit_id IS NULL THEN
    RETURN jsonb_build_object('status', 'nothing_to_refund', 'credit_id', NULL);
  END IF;

  IF b.credit_refunded_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'already_refunded', 'credit_id', b.debited_credit_id);
  END IF;

  UPDATE member_credits
  SET credits_used = credits_used - 1,
      updated_at = now()
  WHERE id = b.debited_credit_id
    AND member_id = b.member_id
    AND gym_id = b.gym_id
    AND credits_used > 0;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  IF v_count = 0 THEN
    RETURN jsonb_build_object('status', 'credit_line_missing', 'credit_id', b.debited_credit_id);
  END IF;

  UPDATE bookings SET credit_refunded_at = now() WHERE id = p_booking_id;

  RETURN jsonb_build_object('status', 'refunded', 'credit_id', b.debited_credit_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.refund_booking_credit(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refund_booking_credit(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.refund_booking_credit(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.refund_booking_credit(uuid) TO service_role;

COMMENT ON FUNCTION public.refund_booking_credit(uuid) IS
  'GYM-432 : rend le crédit débité d''une réservation, une seule fois. Verrouille la réservation, décrément relatif gardé par member_id, gym_id et credits_used > 0, pose credit_refunded_at seulement si le décrément a eu lieu. Retour {status, credit_id} : refunded, nothing_to_refund, already_refunded, credit_line_missing. Aucune décision d''éligibilité (tardif, passé) : à l''appelant. À appeler avec le verrou du créneau déjà pris (le déclencheur trg_update_bookings_count reprend le créneau à l''UPDATE de credit_refunded_at), à respecter au lot 2. service_role uniquement.';

-- ───────────── 3. cancel_booking_atomic ─────────────
CREATE FUNCTION public.cancel_booking_atomic(p_booking_id uuid, p_member_id uuid, p_expected_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
DECLARE
  v_slot_id         uuid;
  v_owner           uuid;
  v_slot            record;
  b                 record;
  v_is_free         boolean;
  v_h               integer;
  v_hours_until     numeric;
  v_was_waitlisted  boolean;
  v_is_late         boolean;
  v_slot_passed     boolean;
  v_refund          jsonb := NULL;
  v_refund_result   text := NULL;
BEGIN
  IF p_expected_status IS NULL OR p_expected_status NOT IN ('confirmed', 'waitlisted') THEN
    RAISE EXCEPTION 'INVALID_EXPECTED_STATUS';
  END IF;

  -- Lecture sans verrou : créneau et propriétaire, avant tout verrou.
  SELECT slot_id, member_id INTO v_slot_id, v_owner
  FROM bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND';
  END IF;
  IF p_member_id IS NULL OR v_owner IS DISTINCT FROM p_member_id THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  -- 1) créneau
  SELECT id, gym_id, activity_id, starts_at INTO v_slot
  FROM time_slots WHERE id = v_slot_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SLOT_NOT_FOUND';
  END IF;

  SELECT a.is_free INTO v_is_free
  FROM activities a
  WHERE a.id = v_slot.activity_id AND a.gym_id = v_slot.gym_id;
  v_is_free := COALESCE(v_is_free, false);

  -- 2) réservation, relue sous verrou
  SELECT id, gym_id, slot_id, member_id, status INTO b
  FROM bookings WHERE id = p_booking_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND';
  END IF;
  IF b.member_id IS DISTINCT FROM p_member_id THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  -- Défense en profondeur (GYM-445) : la règle gérant FOR ALL sans WITH CHECK permet de poser une réservation dont gym_id
  -- diffère de celui du créneau. Salle de la réservation et salle du créneau doivent coïncider, sinon rien n'est écrit.
  IF v_slot.gym_id IS DISTINCT FROM b.gym_id THEN
    RAISE EXCEPTION 'SLOT_NOT_FOUND';
  END IF;

  IF b.status NOT IN ('confirmed', 'waitlisted') THEN
    RETURN jsonb_build_object('status', 'not_cancellable', 'current_status', b.status);
  END IF;
  IF b.status <> p_expected_status THEN
    RETURN jsonb_build_object('status', 'state_changed', 'current_status', b.status);
  END IF;

  v_was_waitlisted := (b.status = 'waitlisted');
  v_h := COALESCE((SELECT late_cancel_hours FROM noshow_rules WHERE gym_id = b.gym_id), 2);
  v_hours_until := extract(epoch FROM (v_slot.starts_at - now())) / 3600;
  v_is_late := NOT v_was_waitlisted AND v_hours_until < v_h AND v_hours_until > 0;
  v_slot_passed := v_slot.starts_at < now();

  -- 3) lot de crédit (via la primitive), seulement si confirmée, non tardive, non passée. Le cours gratuit n'est PAS exclu :
  --    un cours payant débité puis passé en gratuit est remboursé (GYM-443, runCreditRefund). Sans débit : nothing_to_refund.
  IF NOT v_was_waitlisted AND NOT v_is_late AND NOT v_slot_passed THEN
    v_refund := refund_booking_credit(p_booking_id);
    v_refund_result := v_refund->>'status';
  END IF;

  IF v_was_waitlisted THEN
    UPDATE bookings
    SET status = 'cancelled',
        cancelled_at = now(),
        cancel_reason = 'member_left_waitlist',
        waitlist_position = NULL,
        waitlist_notified_at = NULL,
        waitlist_confirmation_deadline = NULL
    WHERE id = p_booking_id;
    PERFORM reorder_waitlist(v_slot_id);
  ELSE
    UPDATE bookings
    SET status = 'cancelled',
        cancelled_at = now(),
        is_late_cancel = v_is_late
    WHERE id = p_booking_id;
  END IF;

  RETURN jsonb_build_object(
    'status', 'cancelled',
    'was_waitlisted', v_was_waitlisted,
    'is_late_cancel', v_is_late,
    'slot_passed', v_slot_passed,
    'is_free', v_is_free,
    'late_cancel_hours', v_h,
    'credit_refunded', COALESCE(v_refund_result = 'refunded', false),
    'refund_result', v_refund_result,
    'slot_id', v_slot_id,
    'gym_id', b.gym_id,
    'starts_at', v_slot.starts_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_booking_atomic(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_booking_atomic(uuid, uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.cancel_booking_atomic(uuid, uuid, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_booking_atomic(uuid, uuid, text) TO service_role;

COMMENT ON FUNCTION public.cancel_booking_atomic(uuid, uuid, text) IS
  'GYM-432 : annulation membre atomique. p_expected_status (confirmed ou waitlisted) vient de la lecture serveur. Verrous : créneau, réservation, lot. Retour not_cancellable (statut trouvé hors confirmed/waitlisted), state_changed (trouvé <> attendu, aucune écriture) ou cancelled {was_waitlisted, is_late_cancel, slot_passed, is_free, late_cancel_hours, credit_refunded, refund_result, slot_id, gym_id, starts_at}. Exceptions : INVALID_EXPECTED_STATUS, BOOKING_NOT_FOUND, FORBIDDEN, SLOT_NOT_FOUND. La salle est lue sur la base, jamais un paramètre. service_role uniquement.';

-- ───────────── 4. debit_credit_fifo (corps déployé + credit_refunded_at = NULL) ─────────────
CREATE OR REPLACE FUNCTION public.debit_credit_fifo(p_member_id uuid, p_gym_id uuid, p_booking_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_credit_id uuid;
BEGIN
  SELECT id INTO v_credit_id
  FROM member_credits
  WHERE member_id = p_member_id
    AND gym_id = p_gym_id
    AND (credits_total - credits_used) > 0
  ORDER BY expires_at ASC NULLS LAST, created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF v_credit_id IS NULL THEN
    RAISE EXCEPTION 'NO_CREDIT';
  END IF;

  UPDATE member_credits
  SET credits_used = credits_used + 1,
      updated_at = now()
  WHERE id = v_credit_id;

  UPDATE bookings
  SET debited_credit_id = v_credit_id,
      credit_refunded_at = NULL
  WHERE id = p_booking_id;

  RETURN v_credit_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.debit_credit_fifo(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.debit_credit_fifo(uuid, uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.debit_credit_fifo(uuid, uuid, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.debit_credit_fifo(uuid, uuid, uuid) TO service_role;

COMMENT ON FUNCTION public.debit_credit_fifo(uuid, uuid, uuid) IS
  'Débit FIFO d''un crédit (échéance la plus proche, puis ancienneté) pour une réservation : pose debited_credit_id et remet credit_refunded_at à NULL (GYM-432). NO_CREDIT si aucun crédit. service_role uniquement.';
