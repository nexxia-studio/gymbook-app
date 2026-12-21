# Handoff — état courant

**Dernière mise à jour** : 21/12/2026. Develop = e4ace77 (#422, GYM-443). Main = 89c68e4 (#421). PR ouverte : #423 develop → main, non fusionnée. File complète : Linear.

## Où on en est
- **GYM-443** (#422, fusionnée dans develop le 21/12) : droit d'abonnement jugé à la date du cours. `status IN ('active','canceling','past_due')` ET `starts_at < slot.ends_at` ET (`ends_at IS NULL` OU `ends_at > slot.starts_at`). cancel-booking rembourse sur `debited_credit_id` seul.
  - Staging : migration `20261220140000_gym443_access_at_slot_time` appliquée (registre relu), banc 31/31, `test:rls` 36/36, recette 5/5 (`docs/features/gym-443-droits-date-du-cours/qa-report.md`). Fonctions : create-booking v51, admin-book-member v20, mark-attendance v18, cancel-booking v43.
  - Prod : rien. Migration absente à la lecture du 21/12. Déploiement dans l'ordre du corps de #423, sur GO d'Antoine.
  - Linear GYM-443 est passé en Done à la fusion dans develop, prod non déployée : Antoine tranche (Done ou en cours).
- **GYM-430 lot 1** et **GYM-440** : dans main (#421). Prod : migration GYM-430 appliquée le 20/12, fonctions inchangées.
- GYM-435 (cours gratuit, app membre 1.2.5) : PR vers develop à ouvrir ou relire ; builds EAS sur GO d'Antoine seulement.
- **GYM-432 lot 1** (en cours, branche `nexxiastudio/gym-432-annulation-atomique`, worktree `gymbook-app-gym432`) : spec et plan committés le 21/12 dans `docs/features/gym-432-annulation-atomique/`. Défauts 1, 2, 3 et course entre chemins confirmés sur le staging. Arbitrages d'Antoine : 3e paramètre `p_expected_status`, harnais zsh à deux connexions avec garde-fous. Tâche 1 à attaquer. Rien d'appliqué, ni staging ni prod.
- Staging, état laissé : 3 créneaux de recette cancelled (21/12, 24/12, 25/12 17:00 UTC) ; abonnement réel de r1 inchangé (`canceling`, fin 21/12 23:00 UTC).

## Prochaine étape (copier dans la prochaine session)
`Lis docs/handoff.md. 1) Antoine : fusion de #423 (GO prod GYM-443), puis déploiement prod dans l'ordre du corps de #423. Supprimer le worktree gymbook-app-gym443 après le déploiement prod.`

GYM-432 lot 1, dans le worktree `gymbook-app-gym432` (`/clear` puis `/model sonnet` avant) :
`Exécute docs/features/gym-432-annulation-atomique/plan.md avec subagent-driven-development, en dispatchant subagent_type implementer pour chaque tâche et subagent_type reviewer par bloc de tâches (une par une pour les tâches [security] et les migrations), puis security-auditor après le reviewer de chaque tâche [security]. Tests ciblés pendant les tâches, suite complète une seule fois avant la PR.`

## File d'attente (extrait, le reste dans Linear)
- Haute, GYM-445 : règle gérant « Gym admins voient toutes les réservations » (FOR ALL sans WITH CHECK). Piste : déclencheur `bookings.gym_id = time_slots.gym_id`.
- Haute, GYM-430 lot 2 : REVOKE écriture sur `bookings` pour `authenticated` ; `anon` sans rien ; garde sur `favorites`, `user_devices` ; REVOKE EXECUTE `update_slot_bookings_count`.
- Haute, GYM-411 : 5 décisions à trancher avant spec ; F3 : policies `is_gym_admin()` sans filtre de salle.
- Haute, GYM-424 : URL prod en dur dans les migrations ; interdire le push direct sur `main` dans `.claude/settings.json`.
- Haute : GYM-409 (gérant multi-salles), GYM-402 (suppression différée pendant engagement), offre annuelle 75 € (capture à joindre).
- Voir Linear : GYM-444 (`bookings.subscription_id` jamais rempli pour les abonnés), GYM-446 (`deno.lock` ignoré au déploiement).
- Moyenne, hors lot GYM-443 : double appui sur waitlist_join = 500 `BOOKING_NOT_FOUND` au second appel ; `create_booking_atomic` ne vérifie pas `time_slots.status` (préexistant) ; `debit_credit_fifo` ignore `expires_at` ; refus gérant = libellé membre (spec : « crédit requis »).
- Basse : F2 `FOR SHARE` sur `member_subscriptions` (pas de ticket). Moyenne : `.env.test.example` à compléter (STAGING_MEMBER_CLONE_*, STAGING_MEMBER2_CLONE_*), GYM-430.

## Où trouver quoi
- Supabase Free : aucune sauvegarde ; protection de `main` inactive. Builds prod iOS et Android depuis `main` à jour, jamais develop. Déploiement de fonctions prod : Antoine seul (`.claude/settings.json`). Dérive : `scripts/drift-check`, à relancer après GYM-440.
- Worktrees à supprimer : `gymbook-app-prod-1218`, `gymbook-app-gym430`, `gymbook-app-gym443` (après déploiement prod).
