-- GYM-432 lot 1 : session S1, debit_credit_fifo(B2), verrou du lot gardé 3 s (ordre 2 de b).
SELECT pg_temp.g_marqueur();   -- marqueur : S2 se cale dessus
COMMIT;
BEGIN;
DO $do$
DECLARE v_ev jsonb := '[]'; v_res text;
BEGIN
  v_ev := pg_temp.g_ev(v_ev, 'S1 debut de transaction');
  v_ev := pg_temp.g_ev(v_ev, 'S1 appel: debit_credit_fifo(B2)');
  v_res := pg_temp.g_debit('d4320000-0000-00c0-0002-000000000002');
  v_ev := pg_temp.g_ev(v_ev, 'res=' || v_res);
  PERFORM pg_sleep(3);   -- verrous gardés jusqu'au COMMIT
  v_ev := pg_temp.g_ev(v_ev, 'S1 fin du sommeil, COMMIT');
  PERFORM pg_temp.g_flush(v_ev);
END $do$;
COMMIT;
INSERT INTO g_log(e) VALUES ('S1 COMMIT fait');
COMMIT;
