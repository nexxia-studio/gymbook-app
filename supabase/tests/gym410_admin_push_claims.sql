-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-410 — BANC DE LA REVENDICATION ANTI-DOUBLON. BASE LOCALE, TRANSACTION ANNULÉE.    ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
--     supabase stop --no-backup && supabase start
--     psql "$(supabase status -o env | sed -n 's/^DB_URL=\"\(.*\)\"/\1/p')" \
--          -v ON_ERROR_STOP=1 -f supabase/tests/gym410_admin_push_claims.sql
--
-- Après 20261216120000_gym410_admin_push_claims. Toute assertion fausse lève : le banc
-- s'arrête en erreur. Sinon il affiche « GYM-410 : banc OK ». Rien ne persiste (ROLLBACK).

BEGIN;

DO $$
DECLARE
  v_gym    uuid := gen_random_uuid();
  v_gym2   uuid := gen_random_uuid();
  v_admin  uuid := gen_random_uuid();
  v_admin2 uuid := gen_random_uuid();
  v_member uuid := gen_random_uuid();
  c1 uuid; c2 uuid; c3 uuid; c4 uuid; c5 uuid; c6 uuid;
BEGIN
  -- Une salle jetable (colonnes NOT NULL sans défaut remplies dynamiquement).
  EXECUTE (
    SELECT format('INSERT INTO public.nexxia_gyms (id%s) VALUES (%L%s)',
                  coalesce(string_agg(', ' || quote_ident(column_name), '' ORDER BY ordinal_position), ''),
                  v_gym,
                  coalesce(string_agg(', ' || CASE WHEN data_type IN ('text', 'character varying') THEN quote_literal('banc-gym410')
                                                    WHEN data_type = 'uuid' THEN quote_literal(gen_random_uuid()::text) || '::uuid'
                                                    WHEN data_type = 'boolean' THEN 'false'
                                                    ELSE '0' END, '' ORDER BY ordinal_position), ''))
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'nexxia_gyms'
       AND is_nullable = 'NO' AND column_default IS NULL AND column_name <> 'id'
  );

  -- 1. premier envoi : revendiqué
  c1 := public.claim_admin_push(v_admin, v_gym, v_member, 'Salle fermée lundi.');
  ASSERT c1 IS NOT NULL, '1. le premier envoi doit être revendiqué';

  -- 2. même gérant, même membre, même corps, dans les 30 s : refusé
  c2 := public.claim_admin_push(v_admin, v_gym, v_member, 'Salle fermée lundi.');
  ASSERT c2 IS NULL, '2. le doublon dans les 30 s doit être refusé';

  -- 3. corps différent : accepté
  c3 := public.claim_admin_push(v_admin, v_gym, v_member, 'Salle fermée mardi.');
  ASSERT c3 IS NOT NULL, '3. un autre corps doit passer';

  -- 4. autre gérant, même texte : accepté (la clé est le gérant, pas la salle)
  c4 := public.claim_admin_push(v_admin2, v_gym, v_member, 'Salle fermée lundi.');
  ASSERT c4 IS NOT NULL, '4. un autre gérant doit passer';

  -- 4 bis. même gérant, autre salle active, même texte : accepté (rien n'est parti là-bas)
  EXECUTE (
    SELECT format('INSERT INTO public.nexxia_gyms (id%s) VALUES (%L%s)',
                  coalesce(string_agg(', ' || quote_ident(column_name), '' ORDER BY ordinal_position), ''),
                  v_gym2,
                  coalesce(string_agg(', ' || CASE WHEN data_type IN ('text', 'character varying') THEN quote_literal('banc-gym410-b')
                                                    WHEN data_type = 'uuid' THEN quote_literal(gen_random_uuid()::text) || '::uuid'
                                                    WHEN data_type = 'boolean' THEN 'false'
                                                    ELSE '0' END, '' ORDER BY ordinal_position), ''))
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'nexxia_gyms'
       AND is_nullable = 'NO' AND column_default IS NULL AND column_name <> 'id'
  );
  ASSERT public.claim_admin_push(v_admin, v_gym2, v_member, 'Salle fermée lundi.') IS NOT NULL,
         '4 bis. une autre salle du même gérant doit passer';

  -- 5. revendication libérée (ligne non écrite) : le renvoi passe
  DELETE FROM public.admin_push_claims WHERE id = c1;
  c5 := public.claim_admin_push(v_admin, v_gym, v_member, 'Salle fermée lundi.');
  ASSERT c5 IS NOT NULL, '5. après libération, le renvoi doit passer';

  -- 6. au-delà de 30 s : accepté de nouveau
  UPDATE public.admin_push_claims SET created_at = clock_timestamp() - interval '31 seconds' WHERE id = c5;
  c6 := public.claim_admin_push(v_admin, v_gym, v_member, 'Salle fermée lundi.');
  ASSERT c6 IS NOT NULL, '6. après 30 s, le même message doit passer';

  -- 7. ménage : une revendication de plus d'un jour disparaît au prochain appel
  UPDATE public.admin_push_claims SET created_at = clock_timestamp() - interval '2 days' WHERE id = c3;
  PERFORM public.claim_admin_push(v_admin, v_gym, v_member, 'Autre texte encore.');
  ASSERT NOT EXISTS (SELECT 1 FROM public.admin_push_claims WHERE id = c3), '7. purge des revendications de plus d''un jour';

  -- 8. argument manquant : erreur
  BEGIN
    PERFORM public.claim_admin_push(NULL, v_gym, v_member, 'x');
    RAISE EXCEPTION '8. un gérant NULL aurait dû lever';
  EXCEPTION WHEN null_value_not_allowed THEN NULL;
  END;
END $$;

-- 9. droits : RPC et table fermées à anon et authenticated, ouvertes à service_role
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    ASSERT NOT has_function_privilege(r, 'public.claim_admin_push(uuid,uuid,uuid,text)', 'EXECUTE'), '9. EXECUTE ouvert à ' || r;
    ASSERT NOT has_table_privilege(r, 'public.admin_push_claims', 'SELECT'), '9. SELECT ouvert à ' || r;
    ASSERT NOT has_table_privilege(r, 'public.admin_push_claims', 'INSERT'), '9. INSERT ouvert à ' || r;
    ASSERT NOT has_table_privilege(r, 'public.admin_push_claims', 'UPDATE'), '9. UPDATE ouvert à ' || r;
    ASSERT NOT has_table_privilege(r, 'public.admin_push_claims', 'DELETE'), '9. DELETE ouvert à ' || r;
  END LOOP;
  ASSERT has_function_privilege('service_role', 'public.claim_admin_push(uuid,uuid,uuid,text)', 'EXECUTE'), '9. service_role doit exécuter';
  ASSERT has_table_privilege('service_role', 'public.admin_push_claims', 'DELETE'), '9. service_role doit pouvoir libérer';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.admin_push_claims'::regclass), '9. RLS active';
  ASSERT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.claim_admin_push(uuid,uuid,uuid,text)'::regprocedure), '9. SECURITY DEFINER';
END $$;

-- 10. le rôle authenticated n'a aucun accès à la table (droits retirés, aucune policy)
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM count(*) FROM public.admin_push_claims;
    RAISE EXCEPTION '10. authenticated a pu lire admin_push_claims';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

SELECT 'GYM-410 : banc OK' AS resultat;
ROLLBACK;
