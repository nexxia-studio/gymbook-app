-- GYM-443 : droits d'abonnement évalués À LA DATE DU COURS, dans create_booking_atomic et promote_waitlist_atomic.
--
-- Faille corrigée : un abonnement résilié (canceling) dont ends_at est passé avant le cours donnait encore
--   accès, car le droit était comparé à now() (promote_waitlist_atomic) ou fourni par l'appelant
--   (create_booking_atomic, p_has_subscription).
-- Règle (instants exacts, aucune conversion de fuseau) : un abonnement couvre un cours si
--   status IN ('active','canceling','past_due') ET starts_at < time_slots.ends_at (F3 : le cours est déjà
--   commencé ou fini à l'achat, mais l'abonnement a démarré AVANT la fin du cours : couvert)
--   ET (ends_at IS NULL OU ends_at > time_slots.starts_at), même membre, salle = salle du créneau.
--   Un cours terminé avant le début de l'abonnement (ou qui finit exactement à ce début) n'est pas couvert.
-- create_booking_atomic : time_slots.starts_at et ends_at sont lus dans le SELECT ... FOR UPDATE du créneau ; le droit est
--   recalculé sous ce verrou (seulement si le cours est payant). p_has_subscription est CONSERVÉ pour la
--   compatibilité des appelants (signature inchangée) mais IGNORÉ : le débit suit la valeur recalculée.
--   credit_debited = (NOT v_is_free AND NOT v_has_sub).
-- promote_waitlist_atomic : starts_at et ends_at ajoutés au SELECT ... FOR UPDATE existant du créneau ; le prédicat now()
--   est remplacé par la règle ci-dessus.
-- Référence : corps DÉPLOYÉS (staging = prod, md5 identiques) = migrations 20261217110000 et 20261217120000.
--   Seuls changements : ceux listés ci-dessus. Signatures identiques : CREATE OR REPLACE, ACL rejouées
--   (REVOKE PUBLIC / anon / authenticated séparés, GRANT service_role), COMMENT mis à jour.
-- F1 (symétrie débit / remboursement) : debited_credit_id reflète TOUJOURS le débit de la réservation courante.
--   Le remboursement ne se fait que sur debited_credit_id non NULL (cancel-booking, cancel_slot_atomic,
--   mark_attendance_atomic « excusé » : déjà conformes, inchangés).
--   - create_booking_atomic, réactivation payante : debited_credit_id = NULL dans l'UPDATE ; debit_credit_fifo
--     (appelé ensuite, écrase sans lever) pose le NOUVEAU crédit s'il débite. Sous abonnement : reste NULL.
--   - promote_waitlist_atomic, branche payante : NULL si v_has_sub (debit_credit_fifo, appelé AVANT l'UPDATE,
--     a déjà posé le nouveau crédit sinon : non écrasé).
--   - waitlist_join_atomic : redéfinie à partir du corps DÉPLOYÉ (md5 db9fc241b6982ea57bb0002ada3dfd7a), seul
--     ajout debited_credit_id = NULL dans la réactivation (une ancienne trace périmée ne doit pas survivre),
--     et garde de la réactivation alignée sur create_booking_atomic : AND slot_id = p_slot_id AND member_id = p_member_id
--     AND status = 'cancelled' (0 ligne -> BOOKING_NOT_FOUND). Double appui sur la dernière place : A réactive et confirme,
--     B obtient « full » puis rejoint la file avec le même id ; sans la garde la réservation confirmée de A repassait en
--     « waitlisted » et perdait sa trace de débit. Les appelants (create-booking/logic.ts, admin-book-member) ne passent
--     p_existing_booking_id que pour une ligne lue 'cancelled' par (member_id, slot_id).
--   Crédits gelés pendant l'abonnement : après le terme, crédit ou refus.
-- Registre des migrations : à insérer par l'opérateur dans la même transaction (convention GYM-361).

CREATE OR REPLACE FUNCTION public.create_booking_atomic(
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
  v_slot_starts_at  timestamptz;
  v_slot_ends_at    timestamptz;
  v_has_sub         boolean := false;
BEGIN
  SELECT capacity, activity_id, gym_id, starts_at, ends_at INTO v_capacity, v_activity_id, v_slot_gym_id, v_slot_starts_at, v_slot_ends_at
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

  -- GYM-443 : droit d'abonnement recalculé ici, sous le verrou du créneau, À LA DATE DU COURS
  -- (instants exacts, aucun fuseau). p_has_subscription n'est plus lu.
  IF NOT v_is_free THEN
    SELECT EXISTS (
      SELECT 1 FROM member_subscriptions ms
      WHERE ms.member_id = p_member_id AND ms.gym_id = v_slot_gym_id
        AND ms.status IN ('active', 'canceling', 'past_due')
        AND ms.starts_at < v_slot_ends_at
        AND (ms.ends_at IS NULL OR ms.ends_at > v_slot_starts_at)
    ) INTO v_has_sub;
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
          waitlist_position = NULL,
          -- GYM-443 F1 : la trace de l'ancien débit ne survit pas ; debit_credit_fifo pose le nouveau s'il débite.
          debited_credit_id = NULL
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
  IF NOT v_is_free AND NOT v_has_sub THEN
    v_credit_id := public.debit_credit_fifo(p_member_id, p_gym_id, v_booking_id);
  END IF;

  RETURN jsonb_build_object(
    'status', 'confirmed',
    'booking_id', v_booking_id,
    'credit_debited', (NOT v_is_free AND NOT v_has_sub),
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
  'GYM-70 / GYM-231 — réservation atomique sous verrou FOR UPDATE du créneau : contrôle de capacité par COUNT live des confirmées, insertion ou réactivation, débit FIFO du crédit dans la même transaction. p_allow_overbook (défaut false) autorise le dépassement dans la limite de activities.max_overbook ; seul admin-book-member le passe à true, sur décision motivée du gérant. Retour ''full'' inchangé quand la place manque, marge comprise. GYM-428 : le caractère gratuit est lu sur l''activité du créneau, sous verrou ; p_expect_free renvoie not_free si l''activité n''est plus gratuite ; aucun débit sur un cours gratuit ; clé free dans le retour. GYM-443 : le droit d''abonnement est recalculé sous verrou à la date du cours (status active/canceling/past_due, starts_at < fin du cours, ends_at nul ou > début du cours) ; p_has_subscription est conservé pour compatibilité mais IGNORÉ. GYM-443 F1 : la réactivation payante remet debited_credit_id à NULL avant le débit éventuel (le nouveau crédit est tracé, aucune trace périmée).';

CREATE OR REPLACE FUNCTION public.promote_waitlist_atomic(p_booking_id uuid, p_expect_free boolean DEFAULT false)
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
  v_notified_at  timestamptz;
  v_deadline     timestamptz;
  v_n            integer;
  v_slot_starts_at timestamptz;
  v_slot_ends_at   timestamptz;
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

  SELECT capacity, status, activity_id, gym_id, starts_at, ends_at
    INTO v_capacity, v_slot_status, v_activity_id, v_slot_gym_id, v_slot_starts_at, v_slot_ends_at
  FROM time_slots
  WHERE id = v_slot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'SLOT_NOT_FOUND');
  END IF;

  -- Garde de salle : la réservation doit appartenir à la salle du créneau verrouillé.
  IF v_gym_id IS DISTINCT FROM v_slot_gym_id THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'WRONG_GYM');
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

  -- Relecture de la réservation SOUS VERROU (le premier SELECT n'en prenait pas).
  SELECT status, waitlist_notified_at, waitlist_confirmation_deadline
    INTO v_status, v_notified_at, v_deadline
  FROM bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'BOOKING_NOT_FOUND');
  END IF;
  IF v_status <> 'waitlisted' THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'NOT_WAITLISTED');
  END IF;

  -- Confirmation tardive : réservation expirée mais pas encore annulée par le cron.
  IF v_notified_at IS NOT NULL AND v_deadline < now() THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'WAITLIST_EXPIRED');
  END IF;

  -- GYM-428 : l'appelant attendait un cours gratuit, il ne l'est plus. Aucune écriture.
  IF p_expect_free AND NOT v_is_free THEN
    RETURN jsonb_build_object('status', 'not_free');
  END IF;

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
      SELECT 1 FROM member_subscriptions ms
      WHERE ms.member_id = v_member_id AND ms.gym_id = v_gym_id
        AND ms.status IN ('active', 'canceling', 'past_due')
        AND ms.starts_at < v_slot_ends_at
        AND (ms.ends_at IS NULL OR ms.ends_at > v_slot_starts_at)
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
    WHERE id = p_booking_id AND status = 'waitlisted';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 THEN
      RAISE EXCEPTION 'PROMOTION_CONFLICT';
    END IF;
  ELSE
    UPDATE bookings
    SET status = 'confirmed',
        waitlist_position = NULL,
        waitlist_notified_at = NULL,
        waitlist_confirmation_deadline = NULL,
        promoted_from_waitlist_at = now(),
        -- GYM-443 F1 : sous abonnement, rien n'est débité, donc aucune trace ; sinon debit_credit_fifo
        -- (appelé plus haut) a déjà posé le nouveau crédit : conservé.
        debited_credit_id = CASE WHEN v_has_sub THEN NULL ELSE debited_credit_id END
    WHERE id = p_booking_id AND status = 'waitlisted';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 THEN
      RAISE EXCEPTION 'PROMOTION_CONFLICT';
    END IF;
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


REVOKE ALL ON FUNCTION public.promote_waitlist_atomic(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.promote_waitlist_atomic(uuid, boolean) FROM anon;
REVOKE ALL ON FUNCTION public.promote_waitlist_atomic(uuid, boolean) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.promote_waitlist_atomic(uuid, boolean) TO service_role;

COMMENT ON FUNCTION public.promote_waitlist_atomic(uuid, boolean) IS
  'Promotion atomique d''une réservation en liste d''attente, sous verrou du créneau. GYM-428 : la gratuité est lue sur l''activité du créneau sous verrou, le plafond de réservations est sauté et aucun crédit n''est débité sur un cours gratuit ; p_expect_free renvoie not_free si l''activité n''est plus gratuite ; garde WRONG_GYM si la réservation n''est pas de la salle du créneau. GYM-443 : le droit d''abonnement est évalué à la date du cours (starts_at et ends_at lus sous verrou : abonnement commencé avant la fin du cours, non terminé au début du cours), plus à now(). GYM-443 F1 : sous abonnement, debited_credit_id est remis à NULL ; sinon le crédit tracé par debit_credit_fifo est conservé.';

CREATE OR REPLACE FUNCTION public.waitlist_join_atomic(p_member_id uuid, p_slot_id uuid, p_gym_id uuid, p_existing_booking_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_position   integer;
  v_booking_id uuid;
  v_key        text;
BEGIN
  -- ⚠️ LE MÊME VERROU QUE create_booking_atomic, SUR LA MÊME LIGNE.
  PERFORM 1 FROM time_slots WHERE id = p_slot_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SLOT_NOT_FOUND';
  END IF;

  -- MAX+1 et non count+1 : avec un trou (promotion → NULL, expiration → annulée),
  -- count+1 retombe sur une position déjà occupée.
  SELECT COALESCE(MAX(waitlist_position), 0) + 1
    INTO v_position
  FROM bookings
  WHERE slot_id = p_slot_id
    AND status  = 'waitlisted';

  v_key := p_member_id::text || '-' || p_slot_id::text;

  IF p_existing_booking_id IS NOT NULL THEN
    UPDATE bookings
    SET status         = 'waitlisted',
        waitlist_position = v_position,
        cancelled_at   = NULL,
        cancel_reason  = NULL,
        is_late_cancel = false,
        -- CORRECTIF : la réactivation TypeScript ne remettait pas ces colonnes à NULL —
        -- le membre redevenait invisible pour notify_next_in_waitlist.
        waitlist_notified_at = NULL,
        waitlist_confirmation_deadline = NULL,
        -- GYM-443 F1 : aucune trace d'un ancien débit sur une réservation remise en file (rien n'est débité ici).
        debited_credit_id = NULL
    WHERE id = p_existing_booking_id
      AND slot_id   = p_slot_id
      AND member_id = p_member_id
      AND status    = 'cancelled'
    RETURNING id INTO v_booking_id;

    IF v_booking_id IS NULL THEN
      RAISE EXCEPTION 'BOOKING_NOT_FOUND';
    END IF;
  ELSE
    INSERT INTO bookings (member_id, slot_id, gym_id, status, waitlist_position, idempotency_key)
    VALUES (p_member_id, p_slot_id, p_gym_id, 'waitlisted', v_position, v_key)
    RETURNING id INTO v_booking_id;
  END IF;

  RETURN jsonb_build_object(
    'status',     'waitlisted',
    'booking_id', v_booking_id,
    'position',   v_position
  );
END;
$function$;


REVOKE ALL ON FUNCTION public.waitlist_join_atomic(uuid, uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.waitlist_join_atomic(uuid, uuid, uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.waitlist_join_atomic(uuid, uuid, uuid, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.waitlist_join_atomic(uuid, uuid, uuid, uuid) TO service_role;

COMMENT ON FUNCTION public.waitlist_join_atomic(uuid, uuid, uuid, uuid) IS
  'GYM-280 — Inscrit un membre en liste d''attente en attribuant sa position SOUS LE VERROU de la ligne time_slots (le même que create_booking_atomic). Corrige le calcul (count+1) fait hors verrou par create-booking et admin-book-member, qui produisait des positions dupliquées sous charge. Utilise MAX+1 : count+1 collisionne dès qu''il y a un trou dans la file. Ne débite aucun crédit. GYM-443 : la réactivation remet debited_credit_id à NULL (aucune trace d''un ancien débit sur une réservation en file). GYM-443 : la réactivation exige que la ligne soit annulée, du même membre et du même créneau (sinon BOOKING_NOT_FOUND) : une réservation déjà confirmée n''est jamais rétrogradée en file.';
