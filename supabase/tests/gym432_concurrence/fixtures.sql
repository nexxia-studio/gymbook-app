-- GYM-432 lot 1 : fixtures COMMITÉES du harnais de concurrence (STAGING UNIQUEMENT, jouées par run.sh après clean.sql).
-- INSERT seulement, aucune ligne existante modifiée. Tout est dans une seule requête = une transaction : si un contrôle
-- échoue (RAISE EXCEPTION), RIEN n'est écrit.
-- UUID fixes, segment « 00c0 » (le banc mono-connexion de la tâche 1 utilise d4320000-0000-0000-…).
--   lot    d4320000-0000-00c0-0003-000000000001 (r2, salle Clone, total 10, utilisé 2 puis 3 après le débit de B1, échéance +1 j)
--   slots  d4320000-0000-00c0-0001-00000000000{1,2} (+3 j et +3 j 3 h : hors fenêtre d'annulation tardive)
--   bookings d4320000-0000-00c0-0002-00000000000{1,2} : B1 (slot 1, débitée), B2 (slot 2, confirmée, SANS débit)
-- r2 : abonnement actif, donc le débit de B1 passe par debit_credit_fifo en direct ; le lot de fixture doit être le premier du tri FIFO.
DO $$
DECLARE
  v_clone  constant uuid := 'a0000000-0000-0000-0000-0000000005ba';
  v_r2     constant uuid := 'c1000000-0000-0000-0000-000000000003';
  v_lot    constant uuid := 'd4320000-0000-00c0-0003-000000000001';
  v_paid   constant uuid := 'adb6b609-cd2c-405c-bb91-728e05b6a919';
  v_s1 constant uuid := 'd4320000-0000-00c0-0001-000000000001';
  v_s2 constant uuid := 'd4320000-0000-00c0-0001-000000000002';
  v_b1 constant uuid := 'd4320000-0000-00c0-0002-000000000001';
  v_b2 constant uuid := 'd4320000-0000-00c0-0002-000000000002';
  v_n integer; v_lien uuid; v_used integer;
BEGIN
  -- Témoins du staging (la prod n'a pas ces lignes).
  SELECT count(*) INTO v_n FROM public.nexxia_gyms WHERE id = v_clone;
  IF v_n <> 1 THEN RAISE EXCEPTION 'FIXTURE: salle Clone absente (%)', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.profiles WHERE id = v_r2;
  IF v_n <> 1 THEN RAISE EXCEPTION 'FIXTURE: membre r2 absent'; END IF;
  SELECT count(*) INTO v_n FROM public.activities WHERE gym_id = v_clone AND id IN (v_paid, '2372024c-34d1-431b-8a48-66162dbd7653');
  IF v_n <> 2 THEN RAISE EXCEPTION 'FIXTURE: activités témoins absentes (%)', v_n; END IF;
  -- Rien de fixture ne doit rester (clean.sql passe avant).
  SELECT (SELECT count(*) FROM public.bookings WHERE id IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002') OR slot_id IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002'))
       + (SELECT count(*) FROM public.time_slots WHERE id IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002'))
       + (SELECT count(*) FROM public.member_credits WHERE id = v_lot)
       + (SELECT count(*) FROM public.penalties WHERE booking_id IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002')) INTO v_n;
  IF v_n <> 0 THEN RAISE EXCEPTION 'FIXTURE: % ligne(s) de fixture déjà présentes (relancer --clean)', v_n; END IF;
  -- FIFO : aucun lot disponible de r2 dans la salle Clone ne doit passer avant la fixture (échéance +1 j).
  SELECT count(*) INTO v_n FROM public.member_credits
   WHERE member_id = v_r2 AND gym_id = v_clone AND (credits_total - credits_used) > 0
     AND expires_at IS NOT NULL AND expires_at <= now() + interval '1 day';
  IF v_n <> 0 THEN RAISE EXCEPTION 'FIXTURE: % lot(s) de r2 avec une échéance avant la fixture', v_n; END IF;

  INSERT INTO public.member_credits (id, gym_id, member_id, credits_total, credits_used, expires_at)
  VALUES (v_lot, v_clone, v_r2, 10, 2, now() + interval '1 day');

  INSERT INTO public.time_slots (id, gym_id, activity_id, starts_at, ends_at, capacity, status) VALUES
    (v_s1, v_clone, v_paid, now() + interval '3 days',            now() + interval '3 days 1 hour', 8, 'scheduled'),
    (v_s2, v_clone, v_paid, now() + interval '3 days 3 hours',    now() + interval '3 days 4 hours', 8, 'scheduled');

  INSERT INTO public.bookings (id, member_id, slot_id, gym_id, status, idempotency_key, booked_at) VALUES
    (v_b1, v_r2, v_s1, v_clone, 'confirmed', 'gym432c-1', now()),
    (v_b2, v_r2, v_s2, v_clone, 'confirmed', 'gym432c-2', now());

  -- Débit RÉEL de B1 par debit_credit_fifo : doit tomber sur le lot de fixture, sinon tout est annulé.
  SELECT public.debit_credit_fifo(v_r2, v_clone, v_b1) INTO v_lien;
  IF v_lien IS DISTINCT FROM v_lot THEN RAISE EXCEPTION 'FIXTURE: le débit de B1 ne tombe pas sur le lot de fixture (FIFO)'; END IF;
  SELECT credits_used INTO v_used FROM public.member_credits WHERE id = v_lot;
  IF v_used <> 3 THEN RAISE EXCEPTION 'FIXTURE: credits_used du lot = % (attendu 3)', v_used; END IF;
  SELECT debited_credit_id INTO v_lien FROM public.bookings WHERE id = v_b1;
  IF v_lien IS DISTINCT FROM v_lot THEN RAISE EXCEPTION 'FIXTURE: B1 ne porte pas le lien de débit'; END IF;
  SELECT debited_credit_id INTO v_lien FROM public.bookings WHERE id = v_b2;
  IF v_lien IS NOT NULL THEN RAISE EXCEPTION 'FIXTURE: B2 porte un débit'; END IF;
END $$;
SELECT 'fixtures posees' AS fixtures;
