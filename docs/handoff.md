# Handoff — état courant

**Dernière mise à jour** : 20/12/2026. Prod = `main` 8e03795 (PR #416, release 1.2.6, 19/12). Develop = 8a08c8e (PR #419, GYM-430 lot 1, 20/12). File complète : Linear.

## Où on en est
- Prod : 1.2.6 (#416, 19/12, sans GYM-440). GYM-410 et GYM-428 en prod le 17/12 (`docs/recettes/prod-2026-12-18.md`). Aucune activité gratuite en prod tant que Nico ne coche pas la case.
- **GYM-440** (imports npm à version exacte, PR #418) : fusionnée dans develop le 20/12 (cd1468f), CI verte. Fonctions en prod inchangées jusqu'au prochain déploiement sur GO d'Antoine. Test staging fait : get-progression v23 et auth-email-hook v9, versions résolues conformes à `deno.lock`. Le CLI ignore `deno.json` racine.
- **GYM-430 lot 1** (PR #419, réservations écrites par les fonctions serveur seulement) : migration `20261220100000_gym430_drop_member_booking_write_policies`. Reste sur `bookings` : « Voir ses propres réservations » (SELECT) et « Gym admins voient toutes les réservations » (ALL).
  - Staging : appliquée le 20/12, fichier et registre dans la même transaction. Banc `supabase/tests/gym430_reservations_api.sql` rouge avant (5 KO, dont un INSERT d'un membre sur un créneau d'une autre salle), vert après (11/11). `test:rls` 36/36. Recette scénarios 1 à 6 réussie.
  - Prod : appliquée le 20/12 sur GO d'Antoine, avant la fusion de #419 (écart à la règle 7). Registre et `pg_policies` relus. Aucun banc ni donnée de test. Retour arrière dans `docs/features/gym-430-reservations-api/plan.md`, non joué.
  - `main` n'a pas encore la migration : elle arrive avec la prochaine PR develop → main.
- GYM-435 (cours gratuit, app membre 1.2.5, inchangé depuis le 17/12) : PR vers develop à ouvrir ou à relire, puis builds EAS seulement sur GO d'Antoine. Hors lot : traductions DE et NL de `free_course.*` ; `formatSuspensionDate` a « à » en dur en fr-BE.
- Staging, état laissé : r1 `attended` sur le HIIT du 23/12 19:00 ; r1 et r2 `cancelled` sur les HIIT du 23/12.
- Relevé staging (20/12) : 15 réservations payantes sans débit ni `subscription_id`. 11 couvertes par un abonnement actif à `booked_at` (même membre, même salle). 4 inexpliquées : 2 de r1 (20 et 21/11, avant son abonnement du 22/11), 2 sans `idempotency_key` sur des comptes de test. Aucune colonne n'enregistre l'auteur d'une réservation.
- Supabase Free : aucune sauvegarde. Protection de `main` inactive (plan Free).

## Prochaine étape (copier dans la prochaine session)
`Lis docs/handoff.md. 1) Antoine : PR develop → main pour amener GYM-440 et GYM-430 lot 1 dans main (migration GYM-430 déjà en prod) ; builds production 1.2.6 depuis main à jour si pas encore faits. 2) GYM-443 (réservation acceptée après la fin d'un abonnement résilié, priorité haute), puis GYM-432. Supprimer le worktree gymbook-app-gym430 une fois la branche docs fusionnée.`

## File d'attente (extrait, le reste dans Linear)
| Priorité | Sujet | Où |
|---|---|---|
| Haute | Réservation acceptée après la fin d'un abonnement résilié : create-booking a accepté (staging, 20/12) r1 sur un cours payant du 23/12 sans débit, abonnement résilié fini le 21/12 | GYM-443 |
| Haute | Règle gérant « Gym admins voient toutes les réservations » (FOR ALL sans WITH CHECK) : un gérant peut poser une réservation sur le créneau d'une autre salle, pointer sans débit, supprimer des lignes. Piste : déclencheur `bookings.gym_id = time_slots.gym_id` | GYM-445 |
| Haute | GYM-430 lot 2 : REVOKE TRUNCATE puis INSERT/UPDATE/DELETE sur `bookings` pour `authenticated` ; `anon` perd tout ; écriture gardée sur `favorites` et `user_devices` ; REVOKE EXECUTE sur `update_slot_bookings_count` | GYM-430 |
| Haute | GYM-411 : trancher les 5 décisions restantes de l'inventaire, avant toute spec | GYM-411 |
| Haute | F3 : policies `is_gym_admin()` sans filtre de salle (activity_translations, gym_plan_translations, coach_sites) | GYM-411 |
| Haute | URL prod en dur dans les migrations ; interdire le push direct sur `main` dans `.claude/settings.json` | GYM-424 |
| Haute | Gérant d'une salle, membre des autres (`admin-multi`) | GYM-409 |
| Haute | Offre annuelle à 75 € : création de formule chez Nico | capture à joindre |
| Haute | Suppression de compte différée pendant un engagement | GYM-402 |
| Voir Linear | `bookings.subscription_id` jamais rempli par create-booking pour les abonnés (300 cas en prod, tous couverts par un abonnement actif) | GYM-444 |
| Voir Linear | `deno.lock` ignoré au déploiement des fonctions (le CLI ne lit pas `deno.json` racine ; dépendances transitives résolues par plage) | GYM-446 |
| Basse | Durcissement facultatif GYM-443 (F2) : `FOR SHARE` sur les lignes `member_subscriptions` lues par `create_booking_atomic` et `promote_waitlist_atomic`, pour fermer la fenêtre avec `admin-stop-subscription` (non exploitable par un membre) | pas de ticket |
| Moyenne | `.env.test.example` à compléter (STAGING_MEMBER_CLONE_*, STAGING_MEMBER2_CLONE_*) | GYM-430 |
| Moyenne | Reports GYM-318 (401 X-Internal-Secret du cron), GYM-411 (erreurs détaillées, `deleted_at`, `requireGymAdmin`) | Linear |

## Où trouver quoi
- Règle d'Antoine (18/12) : les builds de production iOS et Android partent de `main` à jour, jamais de develop. Profil `production` = Dopamine.
- Fonctions : `supabase functions deploy <fn> --project-ref <ref>` après fusion, prod sur GO d'Antoine. Dérive : `scripts/drift-check` (`docs/ops/drift-check.md`). Dernier passage le 17/12 ; à relancer après GYM-440. Les 10 fonctions qui importent `_shared/notify.ts` embarquent l'ancienne version jusqu'à leur redéploiement.
- Déploiement de fonctions en prod bloqué pour Claude Code (`.claude/settings.json`) : c'est Antoine qui le lance. Mollie : clé de test, jamais la live.
- Android : AAB à déposer à la main en piste production (envoi automatique en 403). `production-viniz` = Viniz, non concernée.
- Worktrees à supprimer : `gymbook-app-prod-1218` (#413 fusionnée), `gymbook-app-gym430` après fusion de la branche docs.
