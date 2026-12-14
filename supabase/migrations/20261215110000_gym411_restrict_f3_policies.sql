-- GYM-411, lot L1, F3 — Les traductions et les affectations coach/site filtrent la salle.
--
-- Spec : docs/features/gym-411/spec-l1.md (§ 4, hypothèses 6 à 9) · Banc : supabase/tests/gym411_l1_gym_staff.sql
--
-- Déployé lu le 14/12/2026, identique prod et staging (inventaire.md § 0, F3) :
--   activity_translations  "Gym admins gèrent les traductions"               FOR ALL TO public USING (is_gym_admin())
--   gym_plan_translations  "Gym admins gèrent les traductions plans"         FOR ALL TO public USING (is_gym_admin())
--   coach_sites            "Gym admins gèrent les assignations coaches/sites" FOR ALL TO public USING (is_gym_admin())
--   + une policy SELECT « visibles par les membres » par table (salle active), CONSERVÉE.
--   Grants : tout à anon et authenticated, TRUNCATE compris. Tables vides en prod.
-- Faille : tout gérant lisait et écrivait chez toutes les salles.
--
-- Ces tables n'ont pas de colonne gym_id : la salle est lue sur la table parente
-- (activities, gym_plans, coaches + gym_sites), comparée à la salle active.
-- Une policy par verbe d'écriture, réservée à authenticated. Appels d'aide en (SELECT …) :
-- évalués une fois par requête, pas par ligne (advisor auth_rls_initplan).

-- Garde : aucune ligne coach_sites « mixte » (coach d'une salle, site d'une autre). Une telle
-- ligne, créable seulement par la faille F3, serait lisible par la salle du site et supprimable
-- par aucun gérant après cette migration. 0 en prod et en staging le 15/12/2026.
DO $$
DECLARE
  v_mixtes integer;
BEGIN
  SELECT count(*) INTO v_mixtes
    FROM public.coach_sites cs
    JOIN public.coaches c   ON c.id = cs.coach_id
    JOIN public.gym_sites s ON s.id = cs.site_id
   WHERE c.gym_id <> s.gym_id;
  IF v_mixtes <> 0 THEN
    RAISE EXCEPTION 'GYM-411 F3 : % ligne(s) coach_sites mixte(s), à nettoyer avant la migration', v_mixtes;
  END IF;
END $$;

-- ── activity_translations ────────────────────────────────────────────────────────────────
DROP POLICY "Gym admins gèrent les traductions" ON public.activity_translations;

CREATE POLICY activity_translations_insert_admin ON public.activity_translations
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.activities a
                 WHERE a.id = activity_translations.activity_id AND a.gym_id = (SELECT public.get_my_gym_id()))
  );
CREATE POLICY activity_translations_update_admin ON public.activity_translations
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.activities a
                 WHERE a.id = activity_translations.activity_id AND a.gym_id = (SELECT public.get_my_gym_id()))
  )
  WITH CHECK (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.activities a
                 WHERE a.id = activity_translations.activity_id AND a.gym_id = (SELECT public.get_my_gym_id()))
  );
CREATE POLICY activity_translations_delete_admin ON public.activity_translations
  FOR DELETE TO authenticated
  USING (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.activities a
                 WHERE a.id = activity_translations.activity_id AND a.gym_id = (SELECT public.get_my_gym_id()))
  );

-- ── gym_plan_translations ────────────────────────────────────────────────────────────────
DROP POLICY "Gym admins gèrent les traductions plans" ON public.gym_plan_translations;

CREATE POLICY gym_plan_translations_insert_admin ON public.gym_plan_translations
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.gym_plans gp
                 WHERE gp.id = gym_plan_translations.plan_id AND gp.gym_id = (SELECT public.get_my_gym_id()))
  );
CREATE POLICY gym_plan_translations_update_admin ON public.gym_plan_translations
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.gym_plans gp
                 WHERE gp.id = gym_plan_translations.plan_id AND gp.gym_id = (SELECT public.get_my_gym_id()))
  )
  WITH CHECK (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.gym_plans gp
                 WHERE gp.id = gym_plan_translations.plan_id AND gp.gym_id = (SELECT public.get_my_gym_id()))
  );
CREATE POLICY gym_plan_translations_delete_admin ON public.gym_plan_translations
  FOR DELETE TO authenticated
  USING (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.gym_plans gp
                 WHERE gp.id = gym_plan_translations.plan_id AND gp.gym_id = (SELECT public.get_my_gym_id()))
  );

-- ── coach_sites : le coach ET le site appartiennent à la salle active ────────────────────
DROP POLICY "Gym admins gèrent les assignations coaches/sites" ON public.coach_sites;

CREATE POLICY coach_sites_insert_admin ON public.coach_sites
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.coaches c
                 WHERE c.id = coach_sites.coach_id AND c.gym_id = (SELECT public.get_my_gym_id()))
    AND EXISTS (SELECT 1 FROM public.gym_sites s
                 WHERE s.id = coach_sites.site_id AND s.gym_id = (SELECT public.get_my_gym_id()))
  );
CREATE POLICY coach_sites_update_admin ON public.coach_sites
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.coaches c
                 WHERE c.id = coach_sites.coach_id AND c.gym_id = (SELECT public.get_my_gym_id()))
    AND EXISTS (SELECT 1 FROM public.gym_sites s
                 WHERE s.id = coach_sites.site_id AND s.gym_id = (SELECT public.get_my_gym_id()))
  )
  WITH CHECK (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.coaches c
                 WHERE c.id = coach_sites.coach_id AND c.gym_id = (SELECT public.get_my_gym_id()))
    AND EXISTS (SELECT 1 FROM public.gym_sites s
                 WHERE s.id = coach_sites.site_id AND s.gym_id = (SELECT public.get_my_gym_id()))
  );
CREATE POLICY coach_sites_delete_admin ON public.coach_sites
  FOR DELETE TO authenticated
  USING (
    (SELECT public.is_gym_admin())
    AND EXISTS (SELECT 1 FROM public.coaches c
                 WHERE c.id = coach_sites.coach_id AND c.gym_id = (SELECT public.get_my_gym_id()))
    AND EXISTS (SELECT 1 FROM public.gym_sites s
                 WHERE s.id = coach_sites.site_id AND s.gym_id = (SELECT public.get_my_gym_id()))
  );

-- ── Grants ───────────────────────────────────────────────────────────────────────────────
-- anon n'écrit jamais ; TRUNCATE ignore la RLS. SELECT anon conservé (la policy rend 0 ligne :
-- un client anonyme garde une liste vide plutôt qu'une erreur).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.activity_translations, public.gym_plan_translations, public.coach_sites FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER
  ON public.activity_translations, public.gym_plan_translations, public.coach_sites FROM authenticated;
