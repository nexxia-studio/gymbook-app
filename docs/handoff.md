# Handoff — état courant

**Dernière mise à jour** : 17/12/2026. Prod = `main` d4dffd1 (inchangée). File complète : Linear.

## Où on en est
- GYM-428 cours gratuit, lot 1 (serveur + dashboard) dans develop : PR #403 (a3cf2f1), #405 (48abcd0), #407 (3e3f174). Lot 2 mobile : GYM-435.
- Staging : 5 migrations appliquées (versions au registre réestampillées par le MCP, pas celles des fichiers), 6 fonctions déployées depuis efa356e, dashboard suit develop.
- Recette staging : 12 PASS (a à l), h PASS après #405. Cas 61 à 63 exclus. c et l : limite acceptée (reprise d'un arrêt déjà fait).
- Téléphone exigé sur activité gratuite sans coach : rien à changer (Q3).
- test:rls 32/32. Comptes de recette : `docs/staging-comptes.md`. Rapport : `docs/features/gym-428-cours-gratuit/qa-report.md`.
- Prod : aucune migration ni fonction GYM-428. Supabase Free : AUCUNE sauvegarde (pas de GYM-101).

## Acquis antérieurs (toujours vrais)
- 1.2.4 publiée et clôturée (min_version 1.2.3 en prod).
- En prod : GYM-409 (confinement), GYM-114, GYM-348, GYM-414 (vérifiée par le cockpit : policy « Avatar owner read », bucket `avatars` 5 Mo png/jpeg/webp, version 20261210160000 au registre), GYM-426, GYM-427 (14/12, mollie-connect-oauth v36, get-progression v23, recette `docs/recettes/gym-426-427-securite.md`). GYM-316 recetté.
- F1 repose sur le verrou de salle active GYM-409 (garde = rôle + `profiles.gym_id`).
- Dépôt GitHub privé depuis le 14/12 ; protection de `main` inactive (plan Free) : seul `.claude/settings.json` bloque le push direct.
- CI (GYM-362) : `--allow-read=supabase/functions` ajouté à l'étape « Bancs Deno » de `.github/workflows/ci.yml` (e2d4d63, validé par le cockpit). Le garde-fou `_shared/rpc_callsites_test.ts` relit les sources des fonctions pour vérifier que `create_booking_atomic` et `promote_waitlist_atomic` ne sont appelées que depuis la liste blanche ; sans lecture il échouait en NotCapable. Lecture seule, limitée à ce dossier, aucun contrôle retiré.
- `test:rls` bloqué le 16/12 : comptes de test périmés (gérant Clone absent, seul gérant Yoga supprimé le 07/12). Une salle dont le seul gérant est supprimé ne peut plus recevoir de gérant par le parcours normal : `invite-team-member` invite dans la salle active de l'appelant, et le super admin ne peut pas y basculer sans adhésion (`switch_active_gym` exige une ligne `member_gyms`). Contournement staging du 17/12 : adhésion temporaire du super admin (+cockpit) à Yoga, invitation de +admin-yoga, puis retour à l'état d'origine (`gym_id` NULL, aucune ligne `member_gyms`).

## GYM-435 cours gratuit, app membre 1.2.5 (en cours, 17/12)
- Branche `feature/gym-435-cours-gratuit-mobile`, worktree `/Users/Nexxia./gymbook-app-gym435`. Spec, plan et check-list `recette-visuelle.md` dans `docs/features/gym-435-cours-gratuit-mobile/`.
- Repli : l'app lit `activities(*)`, jamais `is_free` en nom de colonne ; sans la colonne (prod actuelle), le cours est traité comme payant. La 1.2.5 peut donc partir avant la migration GYM-428 en prod.
- Arrêt prévu après PR vers develop : ni fusion ni build EAS sans GO d'Antoine (3 builds prévus : 1 `preview-staging`, 2 `production`).
- Défaut antérieur relevé (non corrigé, hors lot) : la date de fin de suspension est formatée en `fr-BE` avec « à » en dur (`formatSuspensionDate`, ex-`SuspensionModal`). Un téléphone en anglais lit « ends on jeudi 31 décembre à 00:00 ». Fuseau = `GYM_TIMEZONE` (Bruxelles) commun à l'app, pas celui de la salle.
- Reste à faire hors lot : traductions DE et NL des textes `free_course.*` (planning, panneau, fiche, messages) ; elles retombent sur le français. Pas de pastille « Gratuit » sur l'accueil (`SessionCard`, `useHomeSchedule`), choix de périmètre.

## Prochaine étape (copier dans la prochaine session)
`Lis docs/handoff.md. Mise en prod du lot 1 de GYM-428 sur GO d'Antoine : PR develop → main ; migrations avec la version exacte des fichiers (pas apply_migration du MCP) ; puis les 6 fonctions dans l'ordre de la recette ; dashboard ; recette prod courte. Rien sans GO.`

## File d'attente (extrait, le reste dans Linear)
| Priorité | Sujet | Où |
|---|---|---|
| Haute | Mise en prod du lot 1 GYM-428, prévue 22/12, sur GO | GYM-428 |
| Haute | Crédits (défaut hors lot) | GYM-432 |
| Haute | GYM-411 : trancher les 5 décisions restantes, avant toute spec ; F3 (policies `is_gym_admin()` sans filtre de salle) | GYM-411 |
| Haute | Gérant d'une salle, membre des autres (`admin-multi`) | GYM-409 |
| Haute | Offre annuelle à 75 € : création de formule chez Nico | capture à joindre |
| Haute | Suppression de compte différée pendant un engagement | GYM-402 |
| Moyenne | Liste d'attente et messages ; création de réservation ; vue mois (« Novembre », en-têtes faux) | GYM-433, GYM-430, GYM-439 |
| Moyenne | Reports GYM-411 : erreurs mollie-connect-oauth, `deleted_at` sur endpoints gérant, `requireGymAdmin` commun | GYM-411 |
| À clore | URL prod retirée des migrations et push direct sur main bloqué : fait dans develop | GYM-424 |

## Où trouver quoi
- Builds prod : profil `production` = Dopamine (`production-viniz` = Viniz, non concernée). Android : AAB à déposer à la main en piste production (envoi auto en 403).
- Fonctions : `supabase functions deploy <fn> --project-ref <ref>` après fusion, prod sur GO d'Antoine ; les 10 fonctions important `_shared/notify.ts` embarquent l'ancienne version. Dérive : `scripts/drift-check` à relancer après la prod GYM-426/427 (`docs/ops/drift-check.md`). Mollie : clé de test, jamais la live.
