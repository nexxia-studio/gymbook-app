-- GYM-432 lot 1 : session S1 de c2_deadlock. Prend la RÉSERVATION d'abord (comme mark_attendance_atomic), puis le créneau (via
-- trg_update_bookings_count). Ordre inverse de cancel_booking_atomic (créneau, puis réservation) : interblocage attendu.
-- Tout le corps est dans un sous-bloc : en cas de 40P01, ses verrous sont relâchés (la transaction perdante est annulée, sans écriture).
-- lock_timeout = 30 s (_lib.sql) : plus long que deadlock_timeout (1 s), le 40P01 doit pouvoir se produire.
SELECT pg_advisory_lock(43200001);   -- marqueur : S2 se cale dessus
COMMIT;
BEGIN;
DO $do$
DECLARE v_ev jsonb := '[]'; v_res text;
BEGIN
  v_ev := pg_temp.g_ev(v_ev, 'S1 debut de transaction');
  BEGIN
    PERFORM 1 FROM public.bookings WHERE id = 'd4320000-0000-00c0-0002-000000000001' FOR UPDATE;
    v_ev := pg_temp.g_ev(v_ev, 'S1 verrou de la reservation B1 pris (SELECT FOR UPDATE)');
    PERFORM pg_sleep(3);
    v_ev := pg_temp.g_ev(v_ev, 'S1 appel: mark_attendance_atomic(B1, excused)');
    PERFORM public.mark_attendance_atomic('d4320000-0000-00c0-0002-000000000001', 'excused');
    v_res := 'mark:ok';
  EXCEPTION WHEN OTHERS THEN
    v_res := 'mark:ERR:' || SQLSTATE || ':' || SQLERRM;
  END;
  v_ev := pg_temp.g_ev(v_ev, 'res=' || v_res);
  PERFORM pg_temp.g_flush(v_ev);
END $do$;
COMMIT;
INSERT INTO g_log(e) VALUES ('S1 COMMIT fait');
COMMIT;
