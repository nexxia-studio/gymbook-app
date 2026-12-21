-- GYM-432 lot 1 : nettoyage du harnais de concurrence. IDEMPOTENT : peut tourner à vide, plusieurs fois, seul (run.sh --clean).
-- Ne touche QUE les lignes d'identifiants d4320000-… (bookings par id ET par slot_id). Ordre des clés étrangères :
-- penalties (→ bookings), bookings (→ time_slots, member_credits), time_slots, member_credits.
DELETE FROM public.penalties      WHERE booking_id::text LIKE 'd4320000%';
DELETE FROM public.bookings       WHERE id::text LIKE 'd4320000%' OR slot_id::text LIKE 'd4320000%';
DELETE FROM public.time_slots     WHERE id::text LIKE 'd4320000%';
DELETE FROM public.member_credits WHERE id::text LIKE 'd4320000%';
