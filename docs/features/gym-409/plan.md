# GYM-409, étape 0 : plan

1. **[security] Migration `20261209100000_gym409_confinement`.** Gardes `GYM_ADMIN_GYM_LOCKED` dans `enforce_gym_id_immutable` (après le court-circuit service), `switch_active_gym` (après l'auth), `join_gym_self_serve` (avant rate limit et écritures), `claim_app_gym` (après `already_attached`, défense en profondeur). Corps repris de la PROD, ACL identiques. Banc `supabase/tests/gym409_confinement.sql`.
2. **[security] Migration `20261209110000_gym409_confinement_verrou`.** Correctif de revue : rôle lu `FOR UPDATE` dans les trois gardes (course `create` ∥ `join`).
3. **[security] Migration `20261209120000_gym409_garde_profil_supprime`.** Correctif d'audit : rôle lu sans filtre `deleted_at`.
3. **Mobile.** `lib/gymRpcErrors.ts` (HINT d'abord) ; `gymJoin`, `gymSwitch` (`gym_locked`) ; `gym-switch.tsx`, `CrossGymInterstitial.tsx`, `join-failed.tsx` ; réconciliation `gym_admin_locked` (server_wins, sans annonce) ; libellés FR/EN (NL/DE n'ont pas ces sections, repli existant). Tests : `tests/gymRpcErrors.test.ts`, scénario ajouté à `scripts/verify-course-salle-active.mjs`.
4. **Ordre** : reviewer → security-auditor → PR vers `develop`. Prod : pg_dump par le cockpit puis GO d'Antoine. Aucune dépendance ajoutée.
