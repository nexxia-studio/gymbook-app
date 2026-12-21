-- GYM-432 lot 1 : moniteur (troisième connexion, lecture seule). Guette le marqueur de S1 (verrou 43200001), puis relève toute
-- session qui ATTEND un verrou (pg_locks NOT granted) et qui la bloque, jusqu'à la fin de S1. Preuve que deux connexions
-- réelles se bloquent. N'affiche que des numéros de processus et des types de verrou.
SET statement_timeout = '90s';
CREATE TEMP TABLE g_mon (t float8, bloque int, par int[], locktype text, mode text);
DO $$
DECLARE v_t0 timestamptz := clock_timestamp(); v_vu boolean := false; v_s1 boolean;
BEGIN
  LOOP
    SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND classid = 0 AND objid = 43200001 AND objsubid = 1 AND granted) INTO v_s1;
    IF v_s1 THEN v_vu := true; END IF;
    EXIT WHEN (v_vu AND NOT v_s1) OR clock_timestamp() - v_t0 > interval '40 seconds';
    INSERT INTO g_mon
      SELECT extract(epoch FROM clock_timestamp()), l.pid, pg_blocking_pids(l.pid), l.locktype, l.mode
      FROM pg_locks l WHERE NOT l.granted AND l.pid <> pg_backend_pid();
    PERFORM pg_sleep(0.1);
  END LOOP;
END $$;
SELECT jsonb_build_object(
  'attentes', (SELECT count(*) FROM g_mon),
  'premiere', (SELECT min(t) FROM g_mon), 'derniere', (SELECT max(t) FROM g_mon),
  'echantillons', (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('bloque', bloque, 'par', par, 'locktype', locktype, 'mode', mode)), '[]'::jsonb) FROM g_mon)
) AS moniteur;
