-- GYM-432 lot 1 : sonde du harnais (fonctions DÉJÀ déployées) : S1 = mark_attendance_atomic(B1, excused), verrous (réservation puis créneau) gardés 3 s.
SELECT pg_advisory_lock(43200001);   -- marqueur : S2 se cale dessus
COMMIT;
BEGIN;
DO $do$
DECLARE v_ev jsonb := '[]'; v_res text;
BEGIN
  v_ev := pg_temp.g_ev(v_ev, 'S1 debut de transaction');
  v_ev := pg_temp.g_ev(v_ev, 'S1 appel: mark_attendance_atomic(B1, excused)');
  v_res := pg_temp.g_mark('d4320000-0000-00c0-0002-000000000001', 'excused');
  v_ev := pg_temp.g_ev(v_ev, 'res=' || v_res);
  PERFORM pg_sleep(3);   -- verrous gardés jusqu'au COMMIT
  v_ev := pg_temp.g_ev(v_ev, 'S1 fin du sommeil, COMMIT');
  PERFORM pg_temp.g_flush(v_ev);
END $do$;
COMMIT;
INSERT INTO g_log(e) VALUES ('S1 COMMIT fait');
COMMIT;
