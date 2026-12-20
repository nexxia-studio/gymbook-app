-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-430 LOT 1 — UN MEMBRE N'ÉCRIT PLUS DANS bookings PAR L'API                        ║
-- ║  BEGIN … ROLLBACK sur staging. Rien ne persiste. CE N'EST PAS UN DÉPLOIEMENT.         ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
--     psql "$STAGING_URL" -v ON_ERROR_STOP=1 -f supabase/tests/gym430_reservations_api.sql
--   ou
--     supabase db query --linked -o table -f supabase/tests/gym430_reservations_api.sql
--
-- Même méthode que gym409_confinement.sql : chaque appel est joué EN TANT QUE l'utilisateur
-- (role authenticated + request.jwt.claims), comme PostgREST. Le relevé final liste
-- attendu / obtenu ; `ok` doit être vrai partout.
--
-- Avant la migration 20261220100000, trois cas sont ROUGES, et ce sont eux qui prouvent la
-- migration : l'INSERT sur un créneau de SA salle, l'INSERT sur un créneau de Yoga avec le
-- gym_id de SA salle, et l'UPDATE → cancelled (plus le contrôle des règles restantes).
-- Les autres cas membre (INSERT avec le gym_id de Yoga, DELETE) sont déjà verts avant :
-- garde-fous de non-régression. Après la migration : tout est vert.
--
-- Acteurs (staging, docs/staging-comptes.md) :
--   r1          membre de Dopamine (Staging Clone)
--   admin-clone gérant de Dopamine (Staging Clone)
--   postgres    rôle d'administration, comme les RPC SECURITY DEFINER des fonctions serveur
--
-- Les créneaux visés sont lus au moment du banc (prochain créneau à venir de Dopamine sans
-- réservation de r1 ; un autre créneau de Dopamine, passé ou futur, pour la réservation de
-- référence ; le dernier créneau de Yoga). La réservation de référence de r1 naît et meurt dans la
-- transaction.

BEGIN;

CREATE TEMP TABLE releve (n serial, cas text, attendu text, obtenu text, ok boolean);

-- Joue p_sql en tant que p_uid, rend « OK <résultat> » ou « ERR <sqlstate> <message> ».
CREATE FUNCTION pg_temp.en_tant_que(p_uid uuid, p_sql text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_res text; v_state text; v_msg text;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  BEGIN
    EXECUTE p_sql INTO v_res;
    v_res := 'OK ' || coalesce(v_res, '');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    v_res := 'ERR ' || v_state || ' ' || v_msg;
  END;
  PERFORM set_config('role', 'none', true);
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v_res;
END $$;

CREATE FUNCTION pg_temp.note(p_cas text, p_attendu text, p_obtenu text) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO releve (cas, attendu, obtenu, ok)
  -- Préfixe seulement pour « ERR <sqlstate> » (le message suit) ; égalité exacte sinon.
  VALUES (p_cas, p_attendu, p_obtenu, coalesce(
    CASE WHEN p_attendu LIKE 'ERR %' THEN p_obtenu LIKE p_attendu || ' %'
         ELSE p_obtenu = p_attendu END, false));
$$;

DO $$
DECLARE
  c_r1     constant uuid := '76f757d6-e97f-4899-ab58-6cda8bf0ee3b';  -- monie.ant+r1
  c_admin  constant uuid := 'beb4ab19-f932-4399-8d33-3981b8a3aec0';  -- monie.ant+admin-clone
  c_dopa   constant uuid := 'a0000000-0000-0000-0000-0000000005ba';  -- Dopamine (Staging Clone)
  c_yoga   constant uuid := '96294d6f-9b91-4e65-803c-a610547d0aaa';  -- Studio Yoga Test 1
  v_slot_dopa  uuid;
  v_slot_dopa2 uuid;
  v_slot_yoga  uuid;
  v_booking    uuid := gen_random_uuid();
  v_txt        text;
BEGIN
  -- ── Préconditions : sans cible, le banc ne prouverait rien ──────────────────────────
  SELECT id INTO v_slot_dopa FROM public.time_slots s
   WHERE s.gym_id = c_dopa AND s.starts_at > now()
     AND NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.slot_id = s.id AND b.member_id = c_r1)
   ORDER BY s.starts_at LIMIT 1;
  -- Créneau de la réservation de référence : passé ou futur (aucun garde de date à
  -- l'insertion ni à la mise à jour ; le staging n'a parfois qu'un créneau futur libre pour r1).
  -- Index unique (slot_id, member_id) : il doit différer de v_slot_dopa, que l'INSERT membre
  -- occupe quand il passe (avant la migration).
  SELECT id INTO v_slot_dopa2 FROM public.time_slots s
   WHERE s.gym_id = c_dopa AND s.id <> v_slot_dopa
     AND NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.slot_id = s.id AND b.member_id = c_r1)
   ORDER BY s.starts_at DESC LIMIT 1;
  SELECT id INTO v_slot_yoga FROM public.time_slots s
   WHERE s.gym_id = c_yoga
   ORDER BY s.starts_at DESC LIMIT 1;
  -- Sans cible, un INSERT à slot_id NULL serait refusé en 42501 par la RLS avant le NOT NULL :
  -- vert sans rien prouver. On s'arrête net. La salle Clone garde aussi contre une base qui
  -- ne serait pas le staging.
  IF NOT EXISTS (SELECT 1 FROM public.nexxia_gyms WHERE id = c_dopa) THEN
    RAISE EXCEPTION 'GYM-430 : salle Dopamine (Staging Clone) absente, base qui n''est pas le staging ?';
  END IF;
  IF v_slot_dopa IS NULL OR v_slot_dopa2 IS NULL OR v_slot_yoga IS NULL THEN
    RAISE EXCEPTION 'GYM-430 : créneau cible manquant (Dopamine %, %, Yoga %)', v_slot_dopa, v_slot_dopa2, v_slot_yoga;
  END IF;

  -- ── Structure : il ne reste que la lecture membre et la règle gérant ────────────────
  SELECT string_agg(policyname || ' (' || cmd || ')', ' | ' ORDER BY policyname) INTO v_txt
    FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bookings';
  PERFORM pg_temp.note('règles sur bookings',
    'Gym admins voient toutes les réservations (ALL) | Voir ses propres réservations (SELECT)', v_txt);

  -- ── MEMBRE : création directe refusée ───────────────────────────────────────────────
  PERFORM pg_temp.note('r1 : INSERT confirmed sur un créneau de SA salle', 'ERR 42501',
    pg_temp.en_tant_que(c_r1, format(
      'with i as (insert into public.bookings (gym_id, slot_id, member_id, status) '
      'values (%L, %L, auth.uid(), ''confirmed'') returning 1) select count(*)::text from i',
      c_dopa, v_slot_dopa)));
  PERFORM pg_temp.note('r1 : INSERT sur un créneau de Yoga, gym_id de SA salle', 'ERR 42501',
    pg_temp.en_tant_que(c_r1, format(
      'with i as (insert into public.bookings (gym_id, slot_id, member_id, status) '
      'values (%L, %L, auth.uid(), ''confirmed'') returning 1) select count(*)::text from i',
      c_dopa, v_slot_yoga)));
  PERFORM pg_temp.note('r1 : INSERT sur un créneau de Yoga, gym_id de Yoga', 'ERR 42501',
    pg_temp.en_tant_que(c_r1, format(
      'with i as (insert into public.bookings (gym_id, slot_id, member_id, status) '
      'values (%L, %L, auth.uid(), ''confirmed'') returning 1) select count(*)::text from i',
      c_yoga, v_slot_yoga)));

  -- ── Réservation de référence, posée comme le ferait une fonction serveur ────────────
  INSERT INTO public.bookings (id, gym_id, slot_id, member_id, status)
  VALUES (v_booking, c_dopa, v_slot_dopa2, c_r1, 'confirmed');

  -- ── MEMBRE : modification directe sans effet ────────────────────────────────────────
  PERFORM pg_temp.note('r1 : UPDATE status → cancelled de SA réservation confirmée', 'OK 0',
    pg_temp.en_tant_que(c_r1, format(
      'with u as (update public.bookings set status = ''cancelled'', cancelled_at = now() '
      'where id = %L returning 1) select count(*)::text from u', v_booking)));
  PERFORM pg_temp.note('r1 : DELETE de SA réservation', 'OK 0',
    pg_temp.en_tant_que(c_r1, format(
      'with d as (delete from public.bookings where id = %L returning 1) select count(*)::text from d',
      v_booking)));
  SELECT status INTO v_txt FROM public.bookings WHERE id = v_booking;
  PERFORM pg_temp.note('réservation de r1 toujours confirmée', 'confirmed', v_txt);

  -- ── Lectures inchangées ─────────────────────────────────────────────────────────────
  PERFORM pg_temp.note('r1 : lit SA réservation', 'OK 1',
    pg_temp.en_tant_que(c_r1, format(
      'select count(*)::text from public.bookings where id = %L', v_booking)));
  PERFORM pg_temp.note('admin-clone : voit la réservation de son membre', 'OK 1',
    pg_temp.en_tant_que(c_admin, format(
      'select count(*)::text from public.bookings where id = %L', v_booking)));

  -- ── Administration (chemin des RPC SECURITY DEFINER) inchangée ──────────────────────
  UPDATE public.bookings SET status = 'cancelled', cancelled_at = now() WHERE id = v_booking;
  SELECT status INTO v_txt FROM public.bookings WHERE id = v_booking;
  PERFORM pg_temp.note('postgres : annule la réservation (chemin serveur)', 'cancelled', v_txt);

  -- ── Les RPC d'écriture restent fermées aux clients ──────────────────────────────────
  -- Limite : la regex sur prosrc ne voit ni le SQL dynamique (EXECUTE format), ni MERGE, ni
  -- les fonctions hors du schéma public.
  SELECT coalesce(string_agg(p.proname, ',' ORDER BY p.proname), 'aucune') INTO v_txt
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.prosrc ~* '(insert\s+into\s+(public\.)?bookings|update\s+(public\.)?bookings|delete\s+from\s+(public\.)?bookings)'
     AND (NOT p.prosecdef
          OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
          OR has_function_privilege('anon', p.oid, 'EXECUTE'));
  PERFORM pg_temp.note('RPC écrivant bookings : toutes DEFINER, aucune ouverte à anon/authenticated',
    'aucune', v_txt);
END $$;

SELECT n, ok, cas, attendu, obtenu FROM releve ORDER BY n;

ROLLBACK;
