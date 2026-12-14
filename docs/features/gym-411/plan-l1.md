# Plan GYM-411, lot L1

**Spec** : `spec-l1.md` · **Branche** : `feature/gym-411-gym-staff` → PR brouillon vers `develop`.
Aucune nouvelle dépendance. Aucun déploiement dans ce lot tant qu'Antoine n'a pas validé.

## Déployé lu le 14/12/2026 (staging, prod en lecture seule)

- `is_gym_admin()`, `is_super_admin()`, `get_my_gym_id()` : SQL STABLE SECURITY DEFINER, `search_path=public`, EXECUTE à PUBLIC, anon, authenticated, service_role. Identiques prod et staging.
- 28 policies citent `is_gym_admin()` : 25 avec `get_my_gym_id()`, 3 sans (F3).
- F3 : pas de colonne `gym_id` ; `activity_translations(activity_id)`, `gym_plan_translations(plan_id)`, `coach_sites(coach_id, site_id)` ; grants complets à anon et authenticated, TRUNCATE compris.
- `profiles` : triggers `trg_gym_id_immutable` (BEFORE UPDATE), `trg_profiles_updated`, `trg_track_consent`. `role` et `deleted_at` hors du GRANT UPDATE de `authenticated`.
- Données : prod 7 `gym_admin` actifs tous avec salle et adhésion à leur salle, 1 super admin sans salle ; staging 2 actifs, 2 supprimés, 1 super admin.
- Écrivains de `profiles.role` / `deleted_at` : voir le tableau de la spec § 5 (fonctions lues dans `pg_proc`, Edge Functions lues dans le dépôt, identiques au déployé d'après `scripts/drift-check` du 14/12).

## Tâches

### T1 [security] Banc rouge
`supabase/tests/gym411_l1_gym_staff.sql` (relevé attendu / obtenu, comme GYM-409) + `supabase/tests/gym411_l1_run.sh` (garde staging, option `--avec-migrations` qui joue les migrations du lot dans la même transaction, ROLLBACK final). Lancé sans les migrations : rouge (table absente).

### T2 [security] Migration socle `20261215100000_gym411_create_gym_staff.sql`
Table, CHECK, index (unique partiel actif, FK), RLS + 1 policy SELECT, REVOKE ALL à PUBLIC/anon/authenticated puis GRANT SELECT à authenticated, trigger de garde (pas de DELETE, seule la révocation), trigger miroir sur `profiles`, remplissage, `is_gym_admin()` réécrite (CREATE OR REPLACE, grants conservés). Banc vert sur la partie socle.

### T3 [security] Migration F3 `20261215110000_gym411_restrict_f3_policies.sql`
DROP des 3 policies `FOR ALL`, 9 policies par verbe à `authenticated`, retrait des grants listés dans la spec (hypothèse 9). Banc vert en entier.

### T4 Recette staging `docs/recettes/gym-411-l1.md`
Ordre de déploiement, requête de contrôle, scénarios (dont Nico / admin-clone), retour arrière.

### T5 Relecture
`reviewer` puis `security-auditor` sur T2, puis sur T3 (une par une). Corrections, banc relancé.

### T6 Livraison de nuit
Commits, push de la branche, PR brouillon vers `develop`, `rapport-nuit.md`.

## Retour arrière (si besoin après déploiement)
Nouvelle migration : `is_gym_admin()` remise à l'ancienne définition (texte dans la migration T2, en commentaire), DROP du trigger miroir. La table peut rester (inerte). F3 : recréer les 3 policies `FOR ALL` n'est PAS conseillé (faille) ; en cas de régression, ajuster les policies par verbe.

## Après L1 (rappel)
L2 : `requireGymAdmin` partagé, auteurs réels dans `created_by`/`revoked_by`, quotas sur `gym_staff`, `attach_profile_to_gym` sur `p_gym_id`. L3 : multi-salles, trigger miroir revu. L4 : `profiles.role` réduit, trigger miroir supprimé, storage `gym-media`.
