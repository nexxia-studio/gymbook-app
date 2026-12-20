# Handoff — état courant

**Dernière mise à jour** : 18/12/2026. Prod = `main` 326ac74 (PR #412, 17/12, arbre identique à develop ef5a531). File complète : Linear.

## Où on en est
- 1.2.4 publiée et clôturée (min_version 1.2.3 en prod).
- En prod : GYM-409 (confinement), GYM-114, GYM-348, GYM-414 (vérifiée par le cockpit : policy « Avatar owner read », bucket `avatars` 5 Mo png/jpeg/webp, version 20261210160000 au registre), GYM-426, GYM-427 (14/12, mollie-connect-oauth v36, get-progression v23, recette `docs/recettes/gym-426-427-securite.md`). GYM-316 recetté.
- **En prod le 17/12 (22:15–22:40) : GYM-410 (doublon de message gérant) et GYM-428 (cours gratuit).** Recette et résultats : `docs/recettes/prod-2026-12-18.md` ; sauvegarde des 4 RPC d'avant : `docs/recettes/prod-2026-12-18/sauvegarde/`. 6 migrations (20261216120000, 20261217100000 à 20261217140000) ; fonctions admin-send-push v6, confirm-waitlist v44, create-booking v58, admin-book-member v21, mark-attendance v21, cancel-booking v55, admin-stop-subscription v4 ; dashboard Vercel `dpl_93S1D5MnDRXA4icMiCHHmEAyfJHN`. Tests prod réussis (2, 2 bis, 3). Aucune activité gratuite en prod tant que Nico ne coche pas la case.
- Écart à la règle 7 accordé pour cette mise en prod : migrations et fonctions avant la fusion vers main, depuis un worktree propre à ef5a531 (`/Users/Nexxia./gymbook-app-prod-1218`, branche `release/2026-12-18`). Le déploiement de fonctions en prod est bloqué pour Claude Code (`.claude/settings.json`) : c'est Antoine qui le lance.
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
- #411 et #413 ont été fusionnés dans develop pendant la session ; #418 a été remise à jour depuis develop (conflit sur ce fichier seulement). Tant que la PR était en conflit, GitHub ne lançait aucun run CI.
- Après fusion : fonctions en prod inchangées jusqu'à leur prochain déploiement sur GO d'Antoine ; relancer `scripts/drift-check` ; supprimer le worktree `gymbook-app-prod-1218` (#413 fusionnée).

## GYM-428 cours gratuit (en prod le 17/12)
- Branche `feature/gym-428-cours-gratuit`, worktree `/Users/Nexxia./gymbook-app-gym428`. Recette prod : `docs/recettes/prod-2026-12-18.md`. Aucune activité gratuite en prod tant que Nico ne coche pas la case.
- Écart avec `.claude/rules/tests.md`, accordé pour ce lot : banc SQL `supabase/tests/gym428_cours_gratuit.sql` joué sur le staging en BEGIN/ROLLBACK, données limitées à la salle 5ba. Jamais sur la prod.
- Défauts antérieurs relevés hors lot : GYM-432 (crédits, haute), GYM-433 (liste d'attente, messages d'erreur), GYM-430 (création de réservation). Lot 2 mobile : GYM-435.
- CI (GYM-362) : `--allow-read=supabase/functions` ajouté à l'étape « Bancs Deno » de `.github/workflows/ci.yml` (e2d4d63, validé par le cockpit). Le garde-fou `_shared/rpc_callsites_test.ts` relit les sources des fonctions pour vérifier que `create_booking_atomic` et `promote_waitlist_atomic` ne sont appelées que depuis la liste blanche ; sans lecture il échouait en NotCapable. Lecture seule, limitée à ce dossier, aucun contrôle retiré.
- `test:rls` bloqué le 16/12 : comptes de test périmés (gérant Clone absent, seul gérant Yoga supprimé le 07/12). Une salle dont le seul gérant est supprimé ne peut plus recevoir de gérant par le parcours normal : `invite-team-member` invite dans la salle active de l'appelant, et le super admin ne peut pas y basculer sans adhésion (`switch_active_gym` exige une ligne `member_gyms`). Contournement staging du 17/12 : adhésion temporaire du super admin (+cockpit) à Yoga, invitation de +admin-yoga, puis retour à l'état d'origine (`gym_id` NULL, aucune ligne `member_gyms`).

## GYM-435 cours gratuit, app membre 1.2.5 (en cours, 17/12)
- Branche `feature/gym-435-cours-gratuit-mobile`, worktree `/Users/Nexxia./gymbook-app-gym435`. Spec, plan et check-list `recette-visuelle.md` dans `docs/features/gym-435-cours-gratuit-mobile/`.
- Repli : l'app lit `activities(*)`, jamais `is_free` en nom de colonne ; sans la colonne, le cours est traité comme payant. La colonne est en prod depuis le 17/12.
- Arrêt prévu après PR vers develop : ni fusion ni build EAS sans GO d'Antoine (3 builds prévus : 1 `preview-staging`, 2 `production`).
- Défaut antérieur relevé (non corrigé, hors lot) : la date de fin de suspension est formatée en `fr-BE` avec « à » en dur (`formatSuspensionDate`, ex-`SuspensionModal`). Un téléphone en anglais lit « ends on jeudi 31 décembre à 00:00 ». Fuseau = `GYM_TIMEZONE` (Bruxelles) commun à l'app, pas celui de la salle.
- Reste à faire hors lot : traductions DE et NL des textes `free_course.*` (planning, panneau, fiche, messages) ; elles retombent sur le français.
- Retours du build staging (17/12), branche `feature/gym-435-retours-staging` : pastille sous le titre dans le planning (option 3 d'Antoine), pastille sur l'accueil (`SessionCard`, `OpenGymCard`), l'« Accès libre » et les réservations, rien sur un cours terminé ; 42 libellés français accentués. Détail et écarts acceptés : `docs/features/gym-435-cours-gratuit-mobile/retours-staging.md`. Largeurs vérifiées par `apps/mobile/tests/largeursCartes.test.ts`.

## Prochaine étape (copier dans la prochaine session)
`Lis docs/handoff.md. GYM-440 : PR #418 testée sur le staging (voir la section GYM-440). Si le cockpit valide, fusionner #418 (CI verte sur la tête, base develop). Ensuite GYM-411 : relire docs/features/gym-411/inventaire.md (branche feature/gym-411-gym-staff), trancher les 5 décisions avec le cockpit, avant toute spec. En parallèle si besoin : GYM-424.`

## File d'attente (extrait, le reste dans Linear)
| Priorité | Sujet | Où |
|---|---|---|
| Haute | Imports des fonctions en npm à version exacte : PR #418, test staging puis fusion | GYM-440 |
| Haute | GYM-411 : trancher les 5 décisions restantes de l'inventaire, avant toute spec | GYM-411 |
| Haute | URL prod en dur dans les migrations ; interdire le push direct sur `main` dans `.claude/settings.json` | GYM-424 |
| Haute | F3 : policies `is_gym_admin()` sans filtre de salle (activity_translations, gym_plan_translations, coach_sites) | GYM-411 |
| Haute | Gérant d'une salle, membre des autres (`admin-multi`) | GYM-409 |
| Haute | Offre annuelle à 75 € : création de formule chez Nico | capture à joindre |
| Haute | Suppression de compte différée pendant un engagement | GYM-402 |
| Moyenne | 401 « invalid X-Internal-Secret » de send-reminders et send-noshow-notification à chaque passage du cron, suivi d'un 200 | GYM-318 |
| Moyenne | Reports GYM-411 : erreurs détaillées renvoyées par mollie-connect-oauth, pas de contrôle `deleted_at` sur les endpoints gérant, `requireGymAdmin` commun | GYM-411 |

## Skills et agents pour la suite
1. `explorer` sur l'inventaire GYM-411, puis `brainstorming` pour les 5 décisions, puis `/feature gym-411`. 2. `security-auditor` sur F3. 3. `scribe` en fin de session.

## Où trouver quoi
- **Règle d'Antoine (18/12)** : main est la branche de référence. Les builds de production iOS et Android partent toujours de main à jour, jamais de develop.
- Builds prod : profil `production` = Dopamine (`production-viniz` = Viniz, non concernée). Android : AAB à déposer à la main en piste production (envoi auto en 403).
- Fonctions : `supabase functions deploy <fn> --project-ref <ref>` après fusion, prod sur GO d'Antoine ; les 10 fonctions important `_shared/notify.ts` embarquent l'ancienne version. Dérive : `scripts/drift-check` (`docs/ops/drift-check.md`) ; dernier passage le 17/12 après la prod GYM-410/428 : 0 dérive hors les 2 exceptions assumées. Mollie : clé de test, jamais la live.
