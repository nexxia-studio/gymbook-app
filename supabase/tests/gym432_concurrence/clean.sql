-- d4320000-0000-00c0 gym432 harnais de concurrence (repère lu dans pg_stat_activity : les 1024 premiers caractères de la requête)
-- GYM-432 lot 1 : nettoyage du harnais de concurrence. IDEMPOTENT : peut tourner à vide, plusieurs fois, seul (run.sh --clean).
-- Ne touche QUE les lignes dont l'identifiant est dans la liste EXACTE des fixtures (2 créneaux, 2 réservations, 1 lot) ; les
-- réservations sont visées par id ET par slot_id. Ordre des clés étrangères : penalties (→ bookings), bookings (→ time_slots,
-- member_credits), time_slots, member_credits.
-- 1. Verrou exclusif 43200000 (transaction) : attend la fin de toute session d'écriture orpheline du harnais (elles prennent le même
--    verrou en partagé en tête, voir _lib.sql). Un nettoyage ne peut donc plus s'intercaler entre le contrôle et l'écriture d'une session.
-- 2. Deux refus AVANT toute suppression : une ligne qui n'est pas du harnais touche les fixtures (rien n'est supprimé).
SET lock_timeout = '10s';
SET statement_timeout = '60s';
SELECT pg_advisory_xact_lock(43200000);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.bookings WHERE slot_id IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002') AND id NOT IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002')) THEN
    RAISE EXCEPTION 'NETTOYAGE REFUSE : une réservation hors fixture existe sur un créneau de fixture. Rien n''est supprimé. PREVENIR ANTOINE.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bookings WHERE debited_credit_id = 'd4320000-0000-00c0-0003-000000000001' AND id NOT IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002')) THEN
    RAISE EXCEPTION 'NETTOYAGE REFUSE : une réservation hors fixture porte le lot de fixture comme débit. Rien n''est supprimé. PREVENIR ANTOINE.';
  END IF;
END $$;
DELETE FROM public.penalties      WHERE booking_id IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002');
DELETE FROM public.bookings       WHERE id IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002') OR slot_id IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002');
DELETE FROM public.time_slots     WHERE id IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002');
DELETE FROM public.member_credits WHERE id = 'd4320000-0000-00c0-0003-000000000001';
