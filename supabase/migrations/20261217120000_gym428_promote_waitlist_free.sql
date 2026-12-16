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
-- Durcissements (audit sécurité) : (1) garde de salle : si bookings.gym_id diffère de la salle
--   du créneau verrouillé, la RPC renvoie {skipped, WRONG_GYM} sans écriture. (2) p_expect_free
--   (défaut false), comme create_booking_atomic : l'appelant qui a validé ses gardes dans
--   l'hypothèse « cours gratuit » le passe à true ; si l'activité n'est plus gratuite sous
--   verrou (bascule du gérant pendant la fenêtre de confirmation), renvoie {status: not_free}
--   sans écriture. Seul appelant dans le dépôt : confirm-waitlist, par nom (p_booking_id) ;
--   aucune fonction SQL ne l'appelle. Les appels à un argument restent valides (défaut).
-- Deux corrections hors périmètre strict (défauts antérieurs, corrigés ici parce que la RPC est
--   réécrite dans ce lot) : (3) la réservation est relue SOUS VERROU (FOR UPDATE) après le
--   verrou du créneau et la lecture de l'activité : la lecture initiale du statut se faisait
--   sans verrou, deux appels simultanés lisaient tous deux 'waitlisted' et le second débitait
--   un deuxième crédit en écrasant debited_credit_id. Si la ligne n'est plus waitlisted : même
--   retour NOT_WAITLISTED, sans écriture. (4) une réservation expirée (waitlist_notified_at renseigné et
--   waitlist_confirmation_deadline < now()) renvoie {skipped, WAITLIST_EXPIRED} sans écriture
--   (même code que confirm-waitlist, 410 WAITLIST_EXPIRED). Les deux UPDATE de promotion
--   ajoutent AND status = 'waitlisted' et sont contrôlés par ROW_COUNT : 0 ligne =
--   RAISE 'PROMOTION_CONFLICT', qui annule aussi le débit (la RPC est une seule transaction).
--   confirm-waitlist la remonte en 500 PROMOTE_FAILED (promoError), sans écriture.
--   Ordre des verrous de la RPC : créneau, puis activité (FOR SHARE), puis réservation. Même
--   ordre créneau puis réservation que create_booking_atomic, waitlist_join_atomic,
--   notify_waitlist_for_free_seats et cancel_slot_atomic.
--   Le cron expire_waitlist_confirmations ne prend pas le créneau explicitement, mais
--   indirectement : chaque UPDATE de bookings déclenche trg_update_bookings_count
--   (baseline_prod.sql:3080, fonction update_slot_bookings_count redéfinie par
--   20260723135505_gym179_bookings_count_seats.sql) qui met à jour la ligne time_slots. Le cron
--   verrouille donc la réservation puis le créneau, dans l'ordre inverse de la RPC : un
--   interblocage (40P01) est possible, Postgres annule l'une des deux transactions sans
--   écriture partielle. Ce risque existait avant ce lot (même ordre dans l'ancien corps) et
--   le correctif ne l'aggrave pas.
-- Signature modifiée : DROP de (uuid), CREATE de (uuid, boolean) ; ACL rejouées sur la nouvelle
--   signature. Le commentaire de fonction n'existait pas : il est posé en fin de fichier.

DROP FUNCTION IF EXISTS public.promote_waitlist_atomic(uuid);

CREATE FUNCTION public.promote_waitlist_atomic(p_booking_id uuid, p_expect_free boolean DEFAULT false)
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
        promoted_from_waitlist_at = now()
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
  'Promotion atomique d''une réservation en liste d''attente, sous verrou du créneau. GYM-428 : la gratuité est lue sur l''activité du créneau sous verrou, le plafond de réservations est sauté et aucun crédit n''est débité sur un cours gratuit ; p_expect_free renvoie not_free si l''activité n''est plus gratuite ; garde WRONG_GYM si la réservation n''est pas de la salle du créneau.';
