-- d4320000-0000-00c0 gym432 harnais de concurrence (repère lu dans pg_stat_activity : les 1024 premiers caractères de la requête)
-- Verrou PARTAGÉ 43200000, pris en tête de toute session d'écriture (S1, S2, rejeu) et gardé jusqu'à la fin de la session : clean.sql
-- (verrou exclusif) attend donc les sessions orphelines. Libéré avec la session.
SELECT pg_advisory_lock_shared(43200000);
-- GYM-432 lot 1 : prélude commun des sessions du harnais de concurrence (concaténé par run.sh devant chaque fichier de session).
-- Une session = UNE requête `supabase db query` = UNE connexion : tables temporaires, GUC et verrous de session y vivent
-- jusqu'à la fin de la requête. COMMIT dans le fichier ferme la transaction implicite (un BEGIN qui suit est sans effet
-- tant qu'un COMMIT n'a pas été joué : on met donc un COMMIT entre deux étapes « autocommit »).
SET statement_timeout = '90s';
SET lock_timeout = '30s';   -- nettement plus long que deadlock_timeout (1 s) : le 40P01 doit pouvoir se produire

-- Journal de la session : t = secondes epoch (clock_timestamp), comparable entre sessions (même serveur).
CREATE TEMP TABLE g_log (i serial, t float8 DEFAULT extract(epoch FROM clock_timestamp()), e text);

-- Accumulateur d'évènements pour les blocs DO (les INSERT dans un sous-bloc annulé disparaîtraient avec lui).
CREATE FUNCTION pg_temp.g_ev(p_ev jsonb, p_txt text) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT p_ev || jsonb_build_array(jsonb_build_object('t', extract(epoch FROM clock_timestamp()), 'e', p_txt))
$f$;
CREATE FUNCTION pg_temp.g_flush(p_ev jsonb) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO g_log (t, e) SELECT (x->>'t')::float8, x->>'e' FROM jsonb_array_elements(p_ev) x
$f$;

-- Synchronisation de S2 sur S1 : S1 pose le verrou de session 43200001 en tout premier ; S2 le guette (jusqu'à 30 s),
-- puis attend p_delai secondes. Rend l'écart réel (le démarrage des deux processus CLI n'est pas simultané).
CREATE FUNCTION pg_temp.g_sync(p_delai float8) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v_t0 timestamptz := clock_timestamp(); v_vu boolean := false;
BEGIN
  LOOP
    SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND classid = 0 AND objid = 43200001
                   AND objsubid = 1 AND granted AND pid <> pg_backend_pid()) INTO v_vu;
    EXIT WHEN v_vu OR clock_timestamp() - v_t0 > interval '30 seconds';
    PERFORM pg_sleep(0.05);
  END LOOP;
  IF NOT v_vu THEN RETURN 'MARQUEUR DE S1 ABSENT apres 30 s'; END IF;
  PERFORM pg_sleep(p_delai);
  RETURN 'marqueur de S1 vu, attente ' || p_delai || ' s';
END $f$;

-- Appels des fonctions du lot et des chemins concurrents : rendent un JETON texte, jamais d'exception
-- (le sous-bloc BEGIN … EXCEPTION annule les écritures partielles de l'appel, comme le ferait un 40P01 réel).
CREATE FUNCTION pg_temp.g_cab(p_bk uuid, p_m uuid, p_exp text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v jsonb;
BEGIN
  EXECUTE 'SELECT public.cancel_booking_atomic($1, $2, $3)' INTO v USING p_bk, p_m, p_exp;
  RETURN 'cab:' || coalesce(v->>'status', '?') || ':refund=' || coalesce(v->>'refund_result', '-');
EXCEPTION WHEN OTHERS THEN
  RETURN 'cab:ERR:' || SQLSTATE || ':' || SQLERRM;
END $f$;

CREATE FUNCTION pg_temp.g_slot(p_slot uuid) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v jsonb;
BEGIN
  SELECT public.cancel_slot_atomic(p_slot, 'gym432 concurrence') INTO v;
  RETURN 'slot:' || coalesce(v->>'status', '?') || ':rembourses=' || coalesce(v->>'credits_refunded', '-');
EXCEPTION WHEN OTHERS THEN
  RETURN 'slot:ERR:' || SQLSTATE || ':' || SQLERRM;
END $f$;

CREATE FUNCTION pg_temp.g_mark(p_bk uuid, p_new text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v jsonb;
BEGIN
  SELECT public.mark_attendance_atomic(p_bk, p_new) INTO v;
  RETURN 'mark:' || coalesce(v->>'status', '?') || ':mouvement=' || coalesce(v->>'credit_movement', '-');
EXCEPTION WHEN OTHERS THEN
  RETURN 'mark:ERR:' || SQLSTATE || ':' || SQLERRM;
END $f$;

-- Débit direct (r2 a un abonnement actif : create_booking_atomic ne débite rien). Si le débit ne tombe PAS sur le lot de
-- fixture, on LÈVE dans le même sous-bloc : le débit est annulé avec lui (jamais de débit validé sur un vrai lot).
CREATE FUNCTION pg_temp.g_debit(p_bk uuid) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v uuid;
BEGIN
  SELECT public.debit_credit_fifo('c1000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-0000000005ba', p_bk) INTO v;
  IF v IS DISTINCT FROM 'd4320000-0000-00c0-0003-000000000001'::uuid THEN
    RAISE EXCEPTION 'DEBIT HORS LOT DE FIXTURE (annule)';
  END IF;
  RETURN 'debit:ok:lot_fixture=true';
EXCEPTION WHEN OTHERS THEN
  RETURN 'debit:ERR:' || SQLSTATE || ':' || SQLERRM;
END $f$;

-- Marqueur de S1 : verrou de session, pris en arrêt franc s'il l'est déjà (connexion restée ouverte d'un run précédent).
-- Libéré en fin de session par _fin.sql.
CREATE FUNCTION pg_temp.g_marqueur() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF NOT pg_try_advisory_lock(43200001) THEN
    RAISE EXCEPTION 'MARQUEUR 43200001 DEJA PRIS par une autre connexion : arret';
  END IF;
END $f$;

-- Tenue du verrou de S1 (scénarios « après » à une attente) : S1 garde ses verrous jusqu'à voir un autre pid BLOQUÉ par le sien
-- (pg_blocking_pids sur pg_locks, lecture vivante : pg_stat_activity est figé pendant une transaction), puis encore p_apres secondes
-- (de quoi mesurer d2 >= 1,5 s sans dépendre du retard de démarrage de S2). Au-delà de p_max secondes : rend un texte « S2 JAMAIS BLOQUE »
-- (le scénario sort KO sur d2). Les scénarios d'interblocage n'utilisent pas cette fonction.
CREATE FUNCTION pg_temp.g_tenir(p_apres float8, p_max float8) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v_t0 timestamptz := clock_timestamp(); v_vu boolean := false;
BEGIN
  LOOP
    SELECT EXISTS (SELECT 1 FROM pg_locks l WHERE NOT l.granted AND l.pid <> pg_backend_pid() AND pg_backend_pid() = ANY (pg_blocking_pids(l.pid))) INTO v_vu;
    EXIT WHEN v_vu OR clock_timestamp() - v_t0 > make_interval(secs => p_max);
    PERFORM pg_sleep(0.05);
  END LOOP;
  IF NOT v_vu THEN RETURN 'S2 JAMAIS BLOQUE apres ' || p_max || ' s'; END IF;
  PERFORM pg_sleep(p_apres);
  RETURN 'S2 bloque par S1 vu apres ' || round(extract(epoch FROM clock_timestamp() - v_t0)::numeric, 2) || ' s, verrou tenu ' || p_apres || ' s de plus';
END $f$;
