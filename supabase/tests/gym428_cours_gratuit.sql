-- ╔═══════════════════════════════════════════════════════════════════════════════════════╗
-- ║  GYM-428 — COURS GRATUIT (activities.is_free)                                        ║
-- ║  BANC TRANSACTIONNEL : BEGIN … ROLLBACK. Rien ne persiste. JAMAIS SUR LA PROD.        ║
-- ╚═══════════════════════════════════════════════════════════════════════════════════════╝
--
-- Une section par tâche du plan (docs/features/gym-428-cours-gratuit/plan.md) :
--   section 1 = tâche 1 (colonne is_free) ; les sections 2 à 4 sont ajoutées avec les tâches
--   2 à 4 (create_booking_atomic, promote_waitlist_atomic, mark_attendance_atomic).
-- Chaque cas = une ligne de `r` (VERT / ROUGE). Aucun RAISE pour signaler un rouge : on veut
-- voir tous les cas. Les accès à is_free passent par du SQL dynamique, pour que le banc
-- donne des ROUGE (et non une erreur de compilation) tant que la migration est absente.
--
-- COMMENT LE JOUER (staging buovgpokubrkejunmauq uniquement) :
--   1. Avant fusion : remplacer la ligne `-- @@MIGRATIONS@@` par le contenu des migrations
--      GYM-428 (elles sont rejouées DANS la transaction, rien ne persiste).
--   2. Après fusion et application des migrations : jouer le fichier tel quel.
--
--     psql "$STAGING_URL" -v ON_ERROR_STOP=1 -f supabase/tests/gym428_cours_gratuit.sql
--   ou
--     supabase db query --linked -o table -f supabase/tests/gym428_cours_gratuit.sql
--
-- Fixtures : salle « Dopamine (Staging Clone) » (max_active_bookings = 3). Une activité
-- gratuite et une activité payante, chacune avec un créneau futur, naissent dans la
-- transaction (table temporaire `fx`). requires_coach = false : pas de coach à désigner.

BEGIN;

-- @@MIGRATIONS@@

CREATE TEMP TABLE r (n int, cas text, attendu text, obtenu text, verdict text) ON COMMIT DROP;
CREATE TEMP TABLE fx (cle text PRIMARY KEY, id uuid) ON COMMIT DROP;

-- ═══ FIXTURES ═══════════════════════════════════════════════════════════════════════════
DO $fx$
DECLARE
  c_gym constant uuid := 'a0000000-0000-0000-0000-0000000005ba'; -- Dopamine (Staging Clone)
  v_act_free uuid;
  v_act_paid uuid;
  v_slot_free uuid;
  v_slot_paid uuid;
  v_membre uuid;
  v_has_free boolean;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  SELECT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'activities'
                    AND column_name = 'is_free') INTO v_has_free;

  -- Activité payante (slug unique par salle : UNIQUE (gym_id, slug)).
  INSERT INTO public.activities (gym_id, name, slug, duration_min, default_capacity, requires_coach)
  VALUES (c_gym, 'GYM428 payant', 'gym428-payant', 60, 8, false)
  RETURNING id INTO v_act_paid;

  INSERT INTO public.activities (gym_id, name, slug, duration_min, default_capacity, requires_coach)
  VALUES (c_gym, 'GYM428 gratuit', 'gym428-gratuit', 60, 8, false)
  RETURNING id INTO v_act_free;

  -- Posée par le postgres du banc (le seul à écrire is_free ici). Sans la colonne : la
  -- activité « gratuite » reste payante, les sections suivantes rougiront d'elles-mêmes.
  IF v_has_free THEN
    EXECUTE 'UPDATE public.activities SET is_free = true WHERE id = $1' USING v_act_free;
  END IF;

  INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
  VALUES (c_gym, v_act_free, now() + interval '5 days', now() + interval '5 days 1 hour', 8, 'scheduled')
  RETURNING id INTO v_slot_free;
  INSERT INTO public.time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
  VALUES (c_gym, v_act_paid, now() + interval '6 days', now() + interval '6 days 1 hour', 8, 'scheduled')
  RETURNING id INTO v_slot_paid;

  -- Un membre de la salle (rôle member), pour simuler un utilisateur.
  SELECT mg.member_id INTO v_membre
    FROM public.member_gyms mg JOIN public.profiles p ON p.id = mg.member_id
   WHERE mg.gym_id = c_gym AND p.role = 'member'
   ORDER BY mg.member_id LIMIT 1;

  INSERT INTO fx (cle, id) VALUES
    ('gym', c_gym), ('act_free', v_act_free), ('act_paid', v_act_paid),
    ('slot_free', v_slot_free), ('slot_paid', v_slot_paid), ('membre', v_membre);
END $fx$;

-- ═══ SECTION 1 — TÂCHE 1 : activities.is_free ═══════════════════════════════════════════
DO $s1$
DECLARE
  v_membre    uuid := (SELECT id FROM fx WHERE cle = 'membre');
  v_act_paid  uuid := (SELECT id FROM fx WHERE cle = 'act_paid');
  v_existe    boolean;
  v_nullable  text;
  v_defaut    text;
  v_type      text;
  v_nb        bigint;
  v_obtenu    text;
  v_maj       bigint;
  v_apres     text;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  -- 1.1 la colonne existe (boolean)
  SELECT data_type, is_nullable, column_default
    INTO v_type, v_nullable, v_defaut
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'activities' AND column_name = 'is_free';
  v_existe := FOUND;
  INSERT INTO r VALUES (11, 'la colonne activities.is_free existe (boolean)', 'boolean',
    coalesce(v_type, 'absente'), CASE WHEN v_type = 'boolean' THEN 'VERT' ELSE 'ROUGE' END);

  -- 1.2 NOT NULL
  INSERT INTO r VALUES (12, 'is_free est NOT NULL', 'NO',
    coalesce(v_nullable, 'absente'), CASE WHEN v_nullable = 'NO' THEN 'VERT' ELSE 'ROUGE' END);

  -- 1.3 défaut false
  INSERT INTO r VALUES (13, 'is_free a pour défaut false', 'false',
    coalesce(v_defaut, 'aucun'), CASE WHEN v_defaut = 'false' THEN 'VERT' ELSE 'ROUGE' END);

  -- 1.4 aucune activité existante à true (hors fixture gratuite du banc)
  IF v_existe THEN
    EXECUTE 'SELECT count(*) FROM public.activities WHERE is_free AND slug <> $1'
      INTO v_nb USING 'gym428-gratuit';
    v_obtenu := v_nb::text;
  ELSE
    v_obtenu := 'colonne absente';
  END IF;
  INSERT INTO r VALUES (14, 'aucune activité existante n''est gratuite', '0',
    v_obtenu, CASE WHEN v_obtenu = '0' THEN 'VERT' ELSE 'ROUGE' END);

  -- 1.5 un membre ne peut pas passer is_free à true (RLS : 0 ligne, ou refus de droit)
  v_obtenu := NULL;
  IF v_existe AND v_membre IS NOT NULL THEN
    BEGIN
      PERFORM set_config('request.jwt.claims',
        json_build_object('sub', v_membre, 'role', 'authenticated')::text, true);
      PERFORM set_config('role', 'authenticated', true);
      EXECUTE 'UPDATE public.activities SET is_free = true WHERE id = $1' USING v_act_paid;
      GET DIAGNOSTICS v_maj = ROW_COUNT;
      v_obtenu := v_maj || ' ligne modifiée';
    EXCEPTION WHEN OTHERS THEN
      v_obtenu := 'refus ' || SQLSTATE;
    END;
    PERFORM set_config('role', 'none', true);          -- retour au rôle du banc
    PERFORM set_config('request.jwt.claims', '', true);
    -- contre-lecture en tant que postgres : l'activité payante doit rester payante
    EXECUTE 'SELECT is_free::text FROM public.activities WHERE id = $1' INTO v_apres USING v_act_paid;
    v_obtenu := v_obtenu || ' ; is_free après = ' || v_apres;
  ELSE
    v_obtenu := CASE WHEN v_existe THEN 'aucun membre de test' ELSE 'colonne absente' END;
  END IF;
  INSERT INTO r VALUES (15, 'un membre ne peut pas passer is_free à true',
    '0 ligne modifiée (ou refus) ; is_free après = false', v_obtenu,
    CASE WHEN v_obtenu IN ('0 ligne modifiée ; is_free après = false')
              OR (v_obtenu LIKE 'refus %' AND v_obtenu LIKE '%is_free après = false')
         THEN 'VERT' ELSE 'ROUGE' END);
END $s1$;

SELECT n, cas, attendu, obtenu, verdict FROM r ORDER BY n;

ROLLBACK;
