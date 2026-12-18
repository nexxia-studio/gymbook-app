# Handoff — état courant

**Dernière mise à jour** : 18/12/2026. Prod = `main` d4dffd1 (PR #391, 14/12). File complète : Linear.

## Où on en est
- 1.2.4 publiée et clôturée (min_version 1.2.3 en prod).
- En prod : GYM-409 (confinement), GYM-114, GYM-348, GYM-414 (vérifiée par le cockpit : policy « Avatar owner read », bucket `avatars` 5 Mo png/jpeg/webp, version 20261210160000 au registre), GYM-426, GYM-427 (14/12, mollie-connect-oauth v36, get-progression v23, recette `docs/recettes/gym-426-427-securite.md`). GYM-316 recetté.
- F1 repose sur le verrou de salle active GYM-409 (garde = rôle + `profiles.gym_id`).
- Supabase reste en Free jusqu'à la 2e salle (pas de GYM-101) : AUCUNE sauvegarde.
- Dépôt GitHub privé depuis le 14/12 ; protection de `main` inactive (plan Free) : seul `.claude/settings.json` bloque le push direct.

## GYM-440 imports des fonctions serveur (PR #418, 18/12)
- Cause : esm.sh a reconstruit `tslib@2.8.1/denonext/tslib.mjs` sous la même URL (c38da5dd… → ebce3cd5…) ; `deno.lock` refuse l'empreinte, CI rouge. Contrôle : ancien et nouveau ne diffèrent que de 6 parenthèses, équivalents au tslib npm minifié par esbuild ; code inchangé.
- Fait : 54 imports (51 fichiers) `esm.sh/@supabase/supabase-js@2` → `npm:@supabase/supabase-js@2.110.7` ; `esm.sh/standardwebhooks@1.0.0` → `npm:standardwebhooks@1.0.0`. `deno.lock` sans esm.sh (12 paquets npm, integrity vérifiées contre le registre).
- `deno.json` racine (`nodeModulesDir` none, lock figé) : le `package.json` racine mettait Deno en mode node_modules manuel.
- Garde-fou `_shared/remote_imports_test.ts` (échec si `https://esm.sh` réapparaît). Relance CI sur échec d'intégrité retirée de `ci.yml`.
- reviewer OK, security-auditor OK. CI de la PR verte (39 fonctions, 26 bancs, 0 échec, lu dans le journal du run 50392323684).
- Arrêt : ni déploiement ni fusion. Avant fusion : le cockpit choisit une fonction peu critique à déployer sur le STAGING, et lit dans les journaux les versions résolues. Risque : le CLI ne lit probablement pas `deno.json`/`deno.lock` racine ; `iceberg-js ^0.8.1`, `fast-sha256 ^1.3.0`, `@stablelib/base64 ^1.0.0` seraient résolues par plage. Ticket possible : lock appliqué à l'empaquetage (`deno.json` dans `supabase/functions` ou par fonction).
- Après fusion : débloquer #411 et #413 (mise à jour depuis develop, relancer CI) ; fonctions en prod inchangées jusqu'à leur prochain déploiement sur GO d'Antoine ; relancer `scripts/drift-check` ; supprimer le worktree `gymbook-app-prod-1218` après fusion de #413.

## GYM-428 cours gratuit (en cours, 16/12)
- Branche `feature/gym-428-cours-gratuit`, worktree `/Users/Nexxia./gymbook-app-gym428` (une autre session occupe le dépôt principal). Tâches 1 à 12 implémentées, relues, auditées ; arrêt avant `/qa`.
- Aucune migration appliquée au staging : elles le seront après fusion dans develop, dans l'ordre de `docs/recettes/gym-428-cours-gratuit.md`.
- Écart avec `.claude/rules/tests.md`, accordé par Antoine pour ce lot seulement : banc SQL `supabase/tests/gym428_cours_gratuit.sql` joué sur le staging dans une transaction BEGIN/ROLLBACK, données limitées à la salle 5ba, contrôle de non-persistance après chaque passage. Jamais sur la prod.
- Défauts antérieurs relevés hors lot : GYM-432 (crédits, haute), GYM-433 (liste d'attente, messages d'erreur), GYM-430 (création de réservation). Lot 2 mobile : GYM-435.
- CI (GYM-362) : `--allow-read=supabase/functions` ajouté à l'étape « Bancs Deno » de `.github/workflows/ci.yml` (e2d4d63, validé par le cockpit). Le garde-fou `_shared/rpc_callsites_test.ts` relit les sources des fonctions pour vérifier que `create_booking_atomic` et `promote_waitlist_atomic` ne sont appelées que depuis la liste blanche ; sans lecture il échouait en NotCapable. Lecture seule, limitée à ce dossier, aucun contrôle retiré.
- `test:rls` bloqué le 16/12 : comptes de test périmés (gérant Clone absent, seul gérant Yoga supprimé le 07/12). Une salle dont le seul gérant est supprimé ne peut plus recevoir de gérant par le parcours normal : `invite-team-member` invite dans la salle active de l'appelant, et le super admin ne peut pas y basculer sans adhésion (`switch_active_gym` exige une ligne `member_gyms`). Contournement staging du 17/12 : adhésion temporaire du super admin (+cockpit) à Yoga, invitation de +admin-yoga, puis retour à l'état d'origine (`gym_id` NULL, aucune ligne `member_gyms`).

## GYM-435 cours gratuit, app membre 1.2.5 (en cours, 17/12)
- Branche `feature/gym-435-cours-gratuit-mobile`, worktree `/Users/Nexxia./gymbook-app-gym435`. Spec, plan et check-list `recette-visuelle.md` dans `docs/features/gym-435-cours-gratuit-mobile/`.
- Repli : l'app lit `activities(*)`, jamais `is_free` en nom de colonne ; sans la colonne (prod actuelle), le cours est traité comme payant. La 1.2.5 peut donc partir avant la migration GYM-428 en prod.
- Arrêt prévu après PR vers develop : ni fusion ni build EAS sans GO d'Antoine (3 builds prévus : 1 `preview-staging`, 2 `production`).
- Défaut antérieur relevé (non corrigé, hors lot) : la date de fin de suspension est formatée en `fr-BE` avec « à » en dur (`formatSuspensionDate`, ex-`SuspensionModal`). Un téléphone en anglais lit « ends on jeudi 31 décembre à 00:00 ». Fuseau = `GYM_TIMEZONE` (Bruxelles) commun à l'app, pas celui de la salle.
- Reste à faire hors lot : traductions DE et NL des textes `free_course.*` (planning, panneau, fiche, messages) ; elles retombent sur le français.
- Retours du build staging (17/12), branche `feature/gym-435-retours-staging` : pastille sous le titre dans le planning (option 3 d'Antoine), pastille sur l'accueil (`SessionCard`, `OpenGymCard`), l'« Accès libre » et les réservations, rien sur un cours terminé ; 42 libellés français accentués. Détail et écarts acceptés : `docs/features/gym-435-cours-gratuit-mobile/retours-staging.md`. Largeurs vérifiées par `apps/mobile/tests/largeursCartes.test.ts`.

## Prochaine étape (copier dans la prochaine session)
`Lis docs/handoff.md. GYM-440 : PR #418 en attente du test de déploiement staging (cockpit). Si l'empaquetage accepte npm:, fusionner #418 (CI verte, base develop), puis remettre à jour #411 et #413 depuis develop et attendre leur CI.`
Ensuite, GYM-411 : relire docs/features/gym-411/inventaire.md (branche feature/gym-411-gym-staff) et trancher les 5 décisions restantes avec le cockpit, avant toute spec. En parallèle si besoin : GYM-424 (retirer l'URL prod en dur des migrations + interdire le push direct sur main dans .claude/settings.json).

## File d'attente (extrait, le reste dans Linear)
| Priorité | Sujet | Où |
|---|---|---|
| Haute | GYM-411 : trancher les 5 décisions restantes de l'inventaire, avant toute spec | GYM-411 |
| Haute | URL prod en dur dans les migrations ; interdire le push direct sur `main` dans `.claude/settings.json` | GYM-424 |
| Haute | F3 : policies `is_gym_admin()` sans filtre de salle (activity_translations, gym_plan_translations, coach_sites) | GYM-411 |
| Haute | Gérant d'une salle, membre des autres (`admin-multi`) | GYM-409 |
| Haute | Offre annuelle à 75 € : création de formule chez Nico | capture à joindre |
| Haute | Suppression de compte différée pendant un engagement | GYM-402 |
| Moyenne | Reports GYM-411 : erreurs détaillées renvoyées par mollie-connect-oauth, pas de contrôle `deleted_at` sur les endpoints gérant, `requireGymAdmin` commun | GYM-411 |

## Skills et agents pour la suite
1. `explorer` sur l'inventaire GYM-411, puis `brainstorming` pour les 5 décisions, puis `/feature gym-411`. 2. `security-auditor` sur F3. 3. `scribe` en fin de session.

## Où trouver quoi
- Builds prod : profil `production` = Dopamine (`production-viniz` = Viniz, non concernée). Android : AAB à déposer à la main en piste production (envoi auto en 403).
- Fonctions : `supabase functions deploy <fn> --project-ref <ref>` après fusion, prod sur GO d'Antoine ; les 10 fonctions important `_shared/notify.ts` embarquent l'ancienne version. Dérive : `scripts/drift-check` à relancer après la prod GYM-426/427 (`docs/ops/drift-check.md`). Mollie : clé de test, jamais la live.
