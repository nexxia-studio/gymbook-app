-- GYM-432 lot 1 : session S2 de c2_deadlock. cancel_booking_atomic(B1, r2, 'confirmed') : créneau d'abord, puis attente de la
-- réservation que S1 détient. Lancée 1 s après S1, donc pendant son sommeil.
INSERT INTO g_log(e) VALUES ('S2 demarre');
COMMIT;
INSERT INTO g_log(e) SELECT 'S2 ' || pg_temp.g_sync(1.0);
COMMIT;
BEGIN;
DO $do$
DECLARE v_ev jsonb := '[]'; v_res text;
BEGIN
  v_ev := pg_temp.g_ev(v_ev, 'S2 debut de transaction');
  v_ev := pg_temp.g_ev(v_ev, 'S2 appel: cancel_booking_atomic(B1)');
  v_res := pg_temp.g_cab('d4320000-0000-00c0-0002-000000000001', 'c1000000-0000-0000-0000-000000000003', 'confirmed');
  v_ev := pg_temp.g_ev(v_ev, 'res=' || v_res);
  PERFORM pg_temp.g_flush(v_ev);
END $do$;
COMMIT;
INSERT INTO g_log(e) VALUES ('S2 COMMIT fait');
COMMIT;
