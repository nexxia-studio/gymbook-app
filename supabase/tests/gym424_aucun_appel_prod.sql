-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-424 — UNE BASE NEUVE CRÉÉE DEPUIS LE DÉPÔT N'APPELLE JAMAIS LA PROD.               ║
-- ║  BASE LOCALE UNIQUEMENT (supabase start). Jamais --linked : le contrôle n°5 écrit       ║
-- ║  dans le coffre-fort, dans une transaction annulée.                                     ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
--     supabase start
--     psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f supabase/tests/gym424_aucun_appel_prod.sql
--     supabase stop
--
-- Attendu : `ok` vrai sur toutes les lignes.

\set ON_ERROR_STOP on

-- Garde-fou : le contrôle 5 exécute les vraies commandes cron. Sur une base qui a déjà ses
-- secrets (staging, prod), il mettrait de vraies requêtes en file : on refuse d'aller plus loin.
DO $garde$
BEGIN
  IF EXISTS (SELECT 1 FROM vault.secrets
              WHERE name IN ('project_url', 'internal_functions_secret', 'notify_waitlist_url')) THEN
    RAISE EXCEPTION 'GYM-424 : coffre-fort déjà rempli, ce test ne tourne que sur une base locale neuve';
  END IF;
END
$garde$;

BEGIN;

-- Contrôle 5 : avec un coffre-fort rempli, chaque tâche appelle l'URL lue dans le coffre-fort
-- (et pas une autre). Hôte .invalid : rien ne peut partir, et la transaction est annulée
-- avant que pg_net ne lise sa file.
CREATE TEMP TABLE gym424_cron_http ON COMMIT DROP AS
  SELECT jobname, command FROM cron.job WHERE command ILIKE '%net.http_post%';

CREATE TEMP TABLE gym424_resultat (controle text, ok boolean) ON COMMIT DROP;

DO $$
DECLARE
  v_job      record;
  v_avant    bigint;
  v_vide     bigint := 0;
  v_rempli   bigint := 0;
  v_mauvais  bigint := 0;
BEGIN
  -- a) Coffre-fort vide (base neuve) : aucune requête en file.
  FOR v_job IN SELECT * FROM gym424_cron_http LOOP
    SELECT count(*) INTO v_avant FROM net.http_request_queue;
    EXECUTE v_job.command;
    v_vide := v_vide + (SELECT count(*) FROM net.http_request_queue) - v_avant;
  END LOOP;
  INSERT INTO gym424_resultat VALUES
    ('coffre-fort vide : aucune tâche n''appelle quoi que ce soit', v_vide = 0);

  -- b) Coffre-fort rempli : une requête par tâche, vers l'URL du coffre-fort.
  PERFORM vault.create_secret('https://gym424.invalid', 'project_url');
  PERFORM vault.create_secret('gym424-secret-de-test', 'internal_functions_secret');
  SELECT count(*) INTO v_avant FROM net.http_request_queue;
  FOR v_job IN SELECT * FROM gym424_cron_http LOOP
    EXECUTE v_job.command;
  END LOOP;
  SELECT count(*) INTO v_rempli FROM net.http_request_queue;
  v_rempli := v_rempli - v_avant;
  SELECT count(*) INTO v_mauvais FROM net.http_request_queue
   WHERE url NOT LIKE 'https://gym424.invalid/functions/v1/%'
      OR headers->>'X-Internal-Secret' IS DISTINCT FROM 'gym424-secret-de-test';
  INSERT INTO gym424_resultat VALUES
    ('coffre-fort rempli : une requête par tâche HTTP',
     v_rempli = (SELECT count(*) FROM gym424_cron_http) AND v_rempli > 0),
    ('coffre-fort rempli : URL et secret lus dans le coffre-fort', v_mauvais = 0);
END
$$;

SELECT controle, ok FROM (
  SELECT 1 AS n, 'aucune tâche pg_cron ne contient la référence prod' AS controle,
         NOT EXISTS (SELECT 1 FROM cron.job WHERE command ILIKE '%fcjupgvmjkqztxtwymdb%') AS ok
  UNION ALL
  SELECT 2, 'aucune fonction ne contient la référence prod',
         NOT EXISTS (SELECT 1 FROM pg_proc WHERE prosrc ILIKE '%fcjupgvmjkqztxtwymdb%')
  UNION ALL
  SELECT 2, 'aucune fonction ni tâche ne contient d''URL supabase.co en dur',
         NOT EXISTS (SELECT 1 FROM pg_proc WHERE prosrc ILIKE '%supabase.co%')
     AND NOT EXISTS (SELECT 1 FROM cron.job WHERE command ILIKE '%supabase.co%')
  UNION ALL
  SELECT 3, 'aucune tâche ne contient d''espace réservé ${...} non substitué',
         NOT EXISTS (SELECT 1 FROM cron.job WHERE command LIKE '%${%')
  UNION ALL
  SELECT 4, 'toute tâche HTTP lit URL et secret dans le coffre-fort',
         NOT EXISTS (SELECT 1 FROM gym424_cron_http
                      WHERE command NOT LIKE '%''project_url''%'
                         OR command NOT LIKE '%''internal_functions_secret''%')
  UNION ALL
  SELECT 5, controle, ok FROM gym424_resultat
) t ORDER BY n, controle;

ROLLBACK;
