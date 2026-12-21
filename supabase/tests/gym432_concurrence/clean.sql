-- GYM-432 lot 1 : nettoyage du harnais de concurrence. IDEMPOTENT : peut tourner à vide, plusieurs fois, seul (run.sh --clean).
-- Ne touche QUE les lignes dont l'identifiant est dans la liste EXACTE des fixtures (2 créneaux, 2 réservations, 1 lot) ; les
-- réservations sont visées par id ET par slot_id. Ordre des clés étrangères : penalties (→ bookings), bookings (→ time_slots,
-- member_credits), time_slots, member_credits.
SET lock_timeout = '10s';
SET statement_timeout = '60s';
DELETE FROM public.penalties      WHERE booking_id IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002');
DELETE FROM public.bookings       WHERE id IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002') OR slot_id IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002');
DELETE FROM public.time_slots     WHERE id IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002');
DELETE FROM public.member_credits WHERE id IN ('d4320000-0000-00c0-0003-000000000001');
