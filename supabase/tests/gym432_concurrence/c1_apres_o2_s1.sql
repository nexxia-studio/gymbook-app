-- GYM-432 lot 1 : session S1, cancel_slot_atomic(slot de B1).
SELECT pg_temp.g_marqueur();   -- marqueur : S2 se cale dessus
COMMIT;
BEGIN;
DO $do$
DECLARE v_ev jsonb := '[]'; v_res text;
BEGIN
  v_ev := pg_temp.g_ev(v_ev, 'S1 debut de transaction');
  v_ev := pg_temp.g_ev(v_ev, 'S1 appel: cancel_slot_atomic(slot de B1)');
  v_res := pg_temp.g_slot('d4320000-0000-00c0-0001-000000000001');
  v_ev := pg_temp.g_ev(v_ev, 'res=' || v_res);
  v_ev := pg_temp.g_ev(v_ev, 'S1 ' || pg_temp.g_tenir(1.5, 20));   -- verrous gardés jusqu'à voir S2 bloqué, puis 1,5 s

  v_ev := pg_temp.g_ev(v_ev, 'S1 fin du sommeil, COMMIT');
  PERFORM pg_temp.g_flush(v_ev);
END $do$;
COMMIT;
INSERT INTO g_log(e) VALUES ('S1 COMMIT fait');
COMMIT;
