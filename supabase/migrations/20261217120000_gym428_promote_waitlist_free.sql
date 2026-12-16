-- GYM-428 : cours gratuit dans promote_waitlist_atomic.
--
-- Objet : la promotion d'une liste d'attente sur un cours gratuit (activities.is_free, lu SOUS
--   LE VERROU du créneau, jamais un paramètre client) ne débite aucun crédit, ne vérifie pas
--   l'abonnement et n'est pas bloquée par le plafond max_active_bookings ; la réservation
--   promue a debited_credit_id = NULL (rien à rembourser plus tard).
-- Q1 (cockpit, validée) : une réservation gratuite ne compte pas dans le plafond de
--   réservations à venir et n'est pas bloquée par lui. Pour une promotion PAYANTE, le comptage
--   du plafond exclut donc les réservations à venir dont l'activité est gratuite.
-- Symétrie : create_booking_atomic (migration 20261217110000) applique la même lecture de
--   is_free (même filtre de salle) ; ici comme là-bas, un cours gratuit ne débite jamais.
-- Référence : corps déployé au STAGING (pg_get_functiondef du 16/12/2026, identique à la prod
--   selon le cockpit), pas les fichiers de migration du dépôt. Seuls changements : v_activity_id,
--   v_slot_gym_id, v_is_free, plafond sauté (gratuit) ou filtré (payant), débit conditionné par
--   NOT v_is_free, debited_credit_id = NULL en gratuit, 'credit_debited' et clé 'free' du retour.
-- Garde tenant : is_free n'est lu que sur une activité de la MÊME salle que le créneau ; une
--   activité d'une autre salle donne v_is_free = false (payant, sûr). Dans le comptage du
--   plafond, la jointure activities (LEFT JOIN) porte aussi sur la salle : activité absente ou hors salle = payante.
-- Signature et attributs inchangés (CREATE OR REPLACE), ACL rejouées.

CREATE OR REPLACE FUNCTION public.promote_waitlist_atomic(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_slot_id      uuid;
  v_member_id    uuid;
  v_gym_id       uuid;
  v_status       text;
  v_slot_status  text;
  v_capacity     integer;
  v_confirmed    integer;
  v_has_sub      boolean := false;
  v_credit_id    uuid;
  v_limit        integer;
  v_future_count integer;
  v_activity_id  uuid;
  v_slot_gym_id  uuid;
  v_is_free      boolean := false;
BEGIN
  SELECT slot_id, member_id, gym_id, status
    INTO v_slot_id, v_member_id, v_gym_id, v_status
  FROM bookings
  WHERE id = p_booking_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'BOOKING_NOT_FOUND');
  END IF;
  IF v_status <> 'waitlisted' THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'NOT_WAITLISTED');
  END IF;

  SELECT capacity, status, activity_id, gym_id
    INTO v_capacity, v_slot_status, v_activity_id, v_slot_gym_id
  FROM time_slots
  WHERE id = v_slot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'SLOT_NOT_FOUND');
  END IF;

  IF v_slot_status = 'cancelled' THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'SLOT_CANCELLED');
  END IF;

  -- GYM-428 : caractère gratuit lu sur l'activité, sous le verrou du créneau.
  -- FOR SHARE : ferme la fenêtre où le gérant repasse l'activité en payant entre la lecture et le commit.
  SELECT is_free INTO v_is_free
  FROM activities
  WHERE id = v_activity_id AND gym_id = v_slot_gym_id
  FOR SHARE;
  v_is_free := COALESCE(v_is_free, false);

  SELECT count(*) INTO v_confirmed
  FROM bookings
  WHERE slot_id = v_slot_id
    AND status = 'confirmed';

  IF v_confirmed >= v_capacity THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'FULL');
  END IF;

  -- GYM-428 (Q1) : un cours gratuit n'est pas bloqué par le plafond ; pour un cours payant,
  -- les réservations à venir sur des cours gratuits ne comptent pas.
  IF NOT v_is_free THEN
    SELECT g.max_active_bookings INTO v_limit
    FROM nexxia_gyms g
    WHERE g.id = v_gym_id;

    IF v_limit IS NOT NULL THEN
      SELECT count(*) INTO v_future_count
      FROM bookings b
      JOIN time_slots s ON s.id = b.slot_id
      LEFT JOIN activities a ON a.id = s.activity_id AND a.gym_id = s.gym_id
      WHERE b.member_id = v_member_id
        AND b.status = 'confirmed'
        AND s.starts_at > now()
        AND NOT COALESCE(a.is_free, false);

      IF v_future_count >= v_limit THEN
        RETURN jsonb_build_object(
          'status', 'skipped',
          'reason', 'BOOKING_LIMIT_REACHED',
          'limit', v_limit
        );
      END IF;
    END IF;
  END IF;

  -- GYM-428 : cours gratuit, ni lecture d'abonnement ni débit.
  IF NOT v_is_free THEN
    SELECT EXISTS (
      SELECT 1 FROM member_subscriptions
      WHERE member_id = v_member_id AND gym_id = v_gym_id
        AND status IN ('active', 'canceling', 'past_due')
        AND (ends_at IS NULL OR ends_at > now())
    ) INTO v_has_sub;

    IF NOT v_has_sub THEN
      BEGIN
        v_credit_id := public.debit_credit_fifo(v_member_id, v_gym_id, p_booking_id);
      EXCEPTION WHEN OTHERS THEN
        IF SQLERRM = 'NO_CREDIT' THEN
          RETURN jsonb_build_object('status', 'skipped', 'reason', 'NO_CREDIT');
        ELSE
          RAISE;
        END IF;
      END;
    END IF;
  END IF;

  IF v_is_free THEN
    UPDATE bookings
    SET status = 'confirmed',
        waitlist_position = NULL,
        waitlist_notified_at = NULL,
        waitlist_confirmation_deadline = NULL,
        promoted_from_waitlist_at = now(),
        debited_credit_id = NULL
    WHERE id = p_booking_id;
  ELSE
    UPDATE bookings
    SET status = 'confirmed',
        waitlist_position = NULL,
        waitlist_notified_at = NULL,
        waitlist_confirmation_deadline = NULL,
        promoted_from_waitlist_at = now()
    WHERE id = p_booking_id;
  END IF;

  -- GYM-280 : le promu a quitté la file en laissant sa position à NULL.
  PERFORM public.reorder_waitlist(v_slot_id);

  RETURN jsonb_build_object(
    'status', 'promoted',
    'booking_id', p_booking_id,
    'credit_debited', (NOT v_is_free AND NOT v_has_sub),
    'credit_id', v_credit_id,
    'free', v_is_free
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.promote_waitlist_atomic(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.promote_waitlist_atomic(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.promote_waitlist_atomic(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.promote_waitlist_atomic(uuid) TO service_role;
