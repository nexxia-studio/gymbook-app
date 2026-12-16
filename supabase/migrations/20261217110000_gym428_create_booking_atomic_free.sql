-- GYM-428 : cours gratuit dans create_booking_atomic.
--
-- Objet : si l'activité du créneau est gratuite (activities.is_free, lu SOUS LE VERROU du
--   créneau, jamais un paramètre client), aucun crédit n'est débité, quel que soit
--   p_has_subscription. Nouveau paramètre p_expect_free : l'appelant qui a validé ses gardes
--   dans l'hypothèse « cours gratuit » (ex. membre suspendu, plafond ignoré) le passe à true ;
--   si le créneau n'est plus gratuit au moment du verrou (bascule gérant entre-temps), la RPC
--   renvoie {status: 'not_free'} AVANT toute écriture et l'appelant rejoue ses gardes.
-- Réactivation d'une réservation annulée : sur un cours gratuit, debited_credit_id est remis
--   à NULL (sinon un crédit forfait d'une annulation tardive serait remboursé plus tard par
--   cancel_slot_atomic ou un pointage « excusé »).
-- Référence : corps déployé au STAGING (pg_get_functiondef du 16/12/2026), pas le fichier gym231.
--   Seuls changements : v_is_free, garde p_expect_free, debited_credit_id = NULL à la
--   réactivation gratuite, débit conditionné par NOT v_is_free, clé 'free' dans le retour.
-- Garde tenant : is_free n'est lu que sur une activité de la MÊME salle que le créneau ; une
--   activité d'une autre salle donne v_is_free = false (payant, sûr). Pas de cas de banc (il
--   faudrait insérer une activité dans une autre salle).
-- Durcissements ajoutés après audit (défauts pré-existants, corrigés ici) : (1) p_gym_id doit
--   être la salle du créneau, sinon WRONG_GYM, avant toute écriture ; la lecture de max_overbook
--   filtre sur la salle du créneau. (2) La réactivation ne touche qu'une ligne 'cancelled' du
--   MÊME membre et du MÊME créneau ; sinon BOOKING_NOT_FOUND. Les trois appelants
--   (create-booking, admin-book-member, mark-attendance) ne passent p_existing_booking_id que
--   pour une ligne cancelled lue par (member_id, slot_id).
-- Compatibilité : les appels nommés à 5 ou 6 paramètres (et les appels positionnels des
--   bancs SQL) restent valides grâce aux valeurs par défaut ; les Edge Functions actuelles
--   continuent de fonctionner avant leur redéploiement (p_expect_free = false, cours payants
--   inchangés).

DROP FUNCTION IF EXISTS public.create_booking_atomic(uuid, uuid, uuid, boolean, uuid, boolean);

CREATE FUNCTION public.create_booking_atomic(
  p_member_id uuid,
  p_slot_id uuid,
  p_gym_id uuid,
  p_has_subscription boolean,
  p_existing_booking_id uuid DEFAULT NULL::uuid,
  p_allow_overbook boolean DEFAULT false,
  p_expect_free boolean DEFAULT false
)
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
  v_slot_gym_id     uuid;
  v_max_overbook    integer;
  v_overbooked      boolean := false;
  v_is_free         boolean := false;
BEGIN
  SELECT capacity, activity_id, gym_id INTO v_capacity, v_activity_id, v_slot_gym_id
  FROM time_slots
  WHERE id = p_slot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SLOT_NOT_FOUND';
  END IF;

  -- Le créneau verrouillé doit appartenir à la salle annoncée par l'appelant.
  IF p_gym_id IS DISTINCT FROM v_slot_gym_id THEN
    RAISE EXCEPTION 'WRONG_GYM';
  END IF;

  -- GYM-428 : caractère gratuit lu sur l'activité, sous le verrou du créneau.
  -- FOR SHARE : ferme la fenêtre où le gérant repasse l'activité en payant entre la lecture et le commit.
  SELECT is_free INTO v_is_free
  FROM activities
  WHERE id = v_activity_id AND gym_id = v_slot_gym_id
  FOR SHARE;
  v_is_free := COALESCE(v_is_free, false);

  -- GYM-428 : l'appelant attendait un cours gratuit, il ne l'est plus. Aucune écriture.
  IF p_expect_free AND NOT v_is_free THEN
    RETURN jsonb_build_object('status', 'not_free');
  END IF;

  SELECT count(*) INTO v_confirmed
  FROM bookings
  WHERE slot_id = p_slot_id
    AND status = 'confirmed';

  IF v_confirmed >= v_capacity THEN
    -- ── GYM-231 — SEUL AJOUT ──────────────────────────────────────────────────
    IF NOT p_allow_overbook THEN
      RETURN jsonb_build_object('status', 'full');
    END IF;

    SELECT max_overbook INTO v_max_overbook
    FROM activities
    WHERE id = v_activity_id AND gym_id = v_slot_gym_id;

    IF v_confirmed >= v_capacity + COALESCE(v_max_overbook, 0) THEN
      RETURN jsonb_build_object('status', 'full');
    END IF;

    v_overbooked := true;
    -- ── FIN DE L'AJOUT ────────────────────────────────────────────────────────
  END IF;

  v_idempotency_key := p_member_id::text || '-' || p_slot_id::text;

  IF p_existing_booking_id IS NOT NULL THEN
    IF v_is_free THEN
      -- GYM-428 : cours gratuit, on coupe toute trace d'un ancien débit (rien à rembourser plus tard).
      UPDATE bookings
      SET status         = 'confirmed',
          cancelled_at   = NULL,
          cancel_reason  = NULL,
          is_late_cancel = false,
          waitlist_position = NULL,
          debited_credit_id = NULL
      WHERE id = p_existing_booking_id
        AND slot_id = p_slot_id AND member_id = p_member_id AND status = 'cancelled'
      RETURNING id INTO v_booking_id;
    ELSE
      UPDATE bookings
      SET status         = 'confirmed',
          cancelled_at   = NULL,
          cancel_reason  = NULL,
          is_late_cancel = false,
          waitlist_position = NULL
      WHERE id = p_existing_booking_id
        AND slot_id = p_slot_id AND member_id = p_member_id AND status = 'cancelled'
      RETURNING id INTO v_booking_id;
    END IF;

    IF v_booking_id IS NULL THEN
      RAISE EXCEPTION 'BOOKING_NOT_FOUND';
    END IF;
  ELSE
    INSERT INTO bookings (member_id, slot_id, gym_id, status, idempotency_key)
    VALUES (p_member_id, p_slot_id, p_gym_id, 'confirmed', v_idempotency_key)
    RETURNING id INTO v_booking_id;
  END IF;

  -- ⚠️ INCHANGÉ, Y COMPRIS EN DÉPASSEMENT : une place forcée est une place payée.
  -- (GYM-428 : sauf cours gratuit, où rien n'est débité.)
  IF NOT v_is_free AND NOT p_has_subscription THEN
    v_credit_id := public.debit_credit_fifo(p_member_id, p_gym_id, v_booking_id);
  END IF;

  RETURN jsonb_build_object(
    'status', 'confirmed',
    'booking_id', v_booking_id,
    'credit_debited', (NOT v_is_free AND NOT p_has_subscription),
    'credit_id', v_credit_id,
    'overbooked', v_overbooked,
    'free', v_is_free
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_booking_atomic(uuid, uuid, uuid, boolean, uuid, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_booking_atomic(uuid, uuid, uuid, boolean, uuid, boolean, boolean) FROM anon;
REVOKE ALL ON FUNCTION public.create_booking_atomic(uuid, uuid, uuid, boolean, uuid, boolean, boolean) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.create_booking_atomic(uuid, uuid, uuid, boolean, uuid, boolean, boolean) TO service_role;

COMMENT ON FUNCTION public.create_booking_atomic(uuid, uuid, uuid, boolean, uuid, boolean, boolean) IS
  'GYM-70 / GYM-231 — réservation atomique sous verrou FOR UPDATE du créneau : contrôle de capacité par COUNT live des confirmées, insertion ou réactivation, débit FIFO du crédit dans la même transaction. p_allow_overbook (défaut false) autorise le dépassement dans la limite de activities.max_overbook ; seul admin-book-member le passe à true, sur décision motivée du gérant. Retour ''full'' inchangé quand la place manque, marge comprise. GYM-428 : le caractère gratuit est lu sur l''activité du créneau, sous verrou ; p_expect_free renvoie not_free si l''activité n''est plus gratuite ; aucun débit sur un cours gratuit ; clé free dans le retour.';
