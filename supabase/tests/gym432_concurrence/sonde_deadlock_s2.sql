-- GYM-432 lot 1 : sonde du harnais : S2 = cancel_slot_atomic(créneau de B1) : créneau d'abord, puis réservation (que S1 détient) : interblocage préexistant, hors lot.
INSERT INTO g_log(e) VALUES ('S2 demarre');
COMMIT;
INSERT INTO g_log(e) SELECT 'S2 ' || pg_temp.g_sync(1.0);
COMMIT;
BEGIN;
DO $do$
DECLARE v_ev jsonb := '[]'; v_res text;
BEGIN
  v_ev := pg_temp.g_ev(v_ev, 'S2 debut de transaction');
  v_ev := pg_temp.g_ev(v_ev, 'S2 appel: cancel_slot_atomic(slot de B1)');
  v_res := pg_temp.g_slot('d4320000-0000-00c0-0001-000000000001');
  v_ev := pg_temp.g_ev(v_ev, 'res=' || v_res);
  PERFORM pg_temp.g_flush(v_ev);
END $do$;
COMMIT;
INSERT INTO g_log(e) VALUES ('S2 COMMIT fait');
COMMIT;
