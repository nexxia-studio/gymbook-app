CREATE OR REPLACE FUNCTION public.create_booking_atomic(p_member_id uuid, p_slot_id uuid, p_gym_id uuid, p_has_subscription boolean, p_existing_booking_id uuid DEFAULT NULL::uuid, p_allow_overbook boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_capacity        integer;
  v_confirmed       integer;
  v_booking_id      uuid;
  v_credit_id       uuid;
  v_idempotency_key text;
  v_activity_id     uuid;
  v_max_overbook    integer;
  v_overbooked      boolean := false;
BEGIN
  -- ⚠️ LE VERROU. Inchangé : c'est la ligne du CRÉNEAU qui est verrouillée, et tout le
  -- reste de la fonction s'exécute dessous. activity_id est simplement ajouté aux colonnes
  -- lues sur une ligne déjà verrouillée — aucune jointure ajoutée au SELECT verrouillant.
  SELECT capacity, activity_id INTO v_capacity, v_activity_id
  FROM time_slots
  WHERE id = p_slot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SLOT_NOT_FOUND';
  END IF;

  SELECT count(*) INTO v_confirmed
  FROM bookings
  WHERE slot_id = p_slot_id
    AND status = 'confirmed';

  IF v_confirmed >= v_capacity THEN
    -- ── GYM-231 — SEUL AJOUT DE CE LOT ────────────────────────────────────────
    -- Un appelant qui ne demande pas le dépassement ressort ICI, exactement comme avant.
    IF NOT p_allow_overbook THEN
      RETURN jsonb_build_object('status', 'full');
    END IF;

    -- Marge lue SOUS LE VERROU déjà pris, et seulement quand elle sert : sur un créneau
    -- non complet (le cas de très loin le plus fréquent), cette lecture n'a pas lieu.
    SELECT max_overbook INTO v_max_overbook
    FROM activities
    WHERE id = v_activity_id;

    -- La marge s'AJOUTE à la capacité. Épuisée, on retombe sur le MÊME retour 'full' :
    -- l'appelant n'a pas deux façons d'apprendre qu'il n'y a plus de place.
    IF v_confirmed >= v_capacity + COALESCE(v_max_overbook, 0) THEN
      RETURN jsonb_build_object('status', 'full');
    END IF;

    v_overbooked := true;
    -- ── FIN DE L'AJOUT GYM-231 ────────────────────────────────────────────────
  END IF;

  v_idempotency_key := p_member_id::text || '-' || p_slot_id::text;

  IF p_existing_booking_id IS NOT NULL THEN
    UPDATE bookings
    SET status         = 'confirmed',
        cancelled_at   = NULL,
        cancel_reason  = NULL,
        is_late_cancel = false,
        waitlist_position = NULL
    WHERE id = p_existing_booking_id
    RETURNING id INTO v_booking_id;

    IF v_booking_id IS NULL THEN
      RAISE EXCEPTION 'BOOKING_NOT_FOUND';
    END IF;
  ELSE
    INSERT INTO bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (p_member_id, p_slot_id, p_gym_id, 'confirmed', v_idempotency_key)
    RETURNING id INTO v_booking_id;
  END IF;

  -- ⚠️ INCHANGÉ, Y COMPRIS EN DÉPASSEMENT : rien ici ne teste v_overbooked, et c'est le
  -- point — une place forcée est une place payée.
  IF NOT p_has_subscription THEN
    v_credit_id := public.debit_credit_fifo(p_member_id, p_gym_id, v_booking_id);
  END IF;

  RETURN jsonb_build_object(
    'status', 'confirmed',
    'booking_id', v_booking_id,
    'credit_debited', (NOT p_has_subscription),
    'credit_id', v_credit_id,
    -- Champ AJOUTÉ, jamais retiré : les appelants existants ignorent les clés qu'ils ne
    -- lisent pas. false sur tout le chemin membre.
    'overbooked', v_overbooked
  );
END;
$function$
