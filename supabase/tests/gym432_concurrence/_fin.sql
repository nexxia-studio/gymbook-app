-- Sortie commune d'une session : une ligne JSON {pid, ev:[{t,e}…]} lue par releve.mjs.
SELECT jsonb_build_object('pid', pg_backend_pid(), 'ev', coalesce((SELECT jsonb_agg(jsonb_build_object('t', t, 'e', e) ORDER BY t, i) FROM g_log), '[]'::jsonb)) AS sortie;
