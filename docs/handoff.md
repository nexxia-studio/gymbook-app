# Handoff — état courant

**Dernière mise à jour** : 20/12/2026. Prod = `main` 8e03795 (PR #416, release 1.2.6, 19/12). Develop = cd1468f (PR #418, GYM-440, 20/12). File complète : Linear.

## Où on en est
- 1.2.4 publiée et clôturée. GYM-316 recetté. En prod : GYM-409, GYM-114, GYM-348, GYM-414, GYM-426, GYM-427 (14/12), GYM-410 et GYM-428 (17/12, `docs/recettes/prod-2026-12-18.md`).
- Supabase Free, donc AUCUNE sauvegarde, jusqu'à la 2e salle (GYM-101). Dépôt privé ; `main` non protégée (plan Free) : seul `.claude/settings.json` bloque le push direct.
- Règle (18/12, PR #415) : `main` est la référence des builds de production iOS et Android, à jour ; jamais develop.
## GYM-441 planning qui sautait (app 1.2.6, 18/12)
- PR #414 fusionnée dans develop (3a46c97) : liste rendue par lots (`lib/scheduleList.ts`), squelette au premier chargement seulement (`lib/scheduleLoading.ts`), favoris par carte. Plan et mesures : `docs/features/gym-441-planning-saut/plan.md`.
- Validé par Antoine sur iPhone (preview-staging). Reste pour /qa : mesure sur un Android d'entrée de gamme. Builds 1.2.6 partis aux stores depuis develop 3a46c97, avant la règle main.
- Staging : données de test GYM-441 supprimées (686 → 325 créneaux, 6 → 4 activités, salle 5ba). PR #416 (release 1.2.6, develop → main) fusionnée par Antoine le 19/12 (8e03795), sans GYM-440. Aucune migration ni fonction.
## GYM-440 imports des fonctions serveur (fusionnée dans develop le 20/12)
- PR #418 (cd1468f) : imports `npm:<paquet>@<x.y.z>` (supabase-js 2.110.7, standardwebhooks 1.0.0), plus aucun esm.sh, `deno.json` racine (lock figé), garde-fou `_shared/remote_imports_test.ts`. Corrige la CI rouge « Integrity check failed » de #411, #413 et #416.
- Test staging du 18/12 : get-progression v23 et auth-email-hook v9 démarrent (401 attendus, aucune erreur d'import), versions résolues = `deno.lock`. Le CLI ignore `deno.json`/`deno.lock` à l'empaquetage : versions indirectes résolues par plage au déploiement.
- En prod : fonctions inchangées jusqu'à leur prochain déploiement sur GO d'Antoine.
## GYM-428 cours gratuit (en prod le 17/12)
- Branche `feature/gym-428-cours-gratuit`, worktree `/Users/Nexxia./gymbook-app-gym428`. Banc SQL `supabase/tests/gym428_cours_gratuit.sql` : écart à `tests.md` accordé (staging, BEGIN/ROLLBACK, jamais la prod). Aucune activité gratuite en prod tant que Nico ne coche pas la case.
- Hors lot : GYM-432 (crédits, haute), GYM-433, GYM-430. `test:rls` bloqué depuis le 16/12 (comptes de test périmés).
## GYM-435 cours gratuit, app membre 1.2.5 (en cours)
- Branche `feature/gym-435-cours-gratuit-mobile`, worktree `/Users/Nexxia./gymbook-app-gym435`. Retours staging : `docs/features/gym-435-cours-gratuit-mobile/retours-staging.md`. Ni fusion ni build EAS sans GO d'Antoine.
- Hors lot : traductions DE et NL de `free_course.*` ; `formatSuspensionDate` (fr-BE, « à » en dur).
## Prochaine étape (copier dans la prochaine session)
`Lis docs/handoff.md. 1) Builds production 1.2.6 depuis main à jour (8e03795). 2) Reprendre GYM-411 : relire docs/features/gym-411/inventaire.md (branche feature/gym-411-gym-staff), trancher les 5 décisions avec le cockpit, avant toute spec. En parallèle si besoin : GYM-424.`
## File d'attente (extrait, le reste dans Linear)
| Priorité | Sujet | Où |
|---|---|---|
| Haute | GYM-411 : 5 décisions, F3 (`is_gym_admin()` sans filtre de salle), reports | GYM-411 |
| Haute | URL prod en dur dans les migrations ; push direct sur `main` à interdire | GYM-424 |
| Haute | Gérant membre des autres salles (`admin-multi`) ; suppression de compte différée pendant un engagement | GYM-409, GYM-402 |
| Haute | Offre annuelle à 75 € : création de formule chez Nico | capture à joindre |
| Moyenne | Planning : premier chargement en échec = liste vide sans écran d'erreur (1.2.5) ; 401 « invalid X-Internal-Secret » du cron | ticket à ouvrir, GYM-318 |
## Où trouver quoi
- Builds prod : profil `production` = Dopamine (`production-viniz` = Viniz, non concernée), depuis `main` à jour ; Android : AAB à déposer à la main. Fonctions : `supabase functions deploy <fn> --project-ref <ref>` après fusion, prod sur GO d'Antoine ; dérive : `scripts/drift-check`. Mollie : clé de test, jamais la live.
