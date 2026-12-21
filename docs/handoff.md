# Handoff — état courant

**Dernière mise à jour** : 21/12/2026. Develop = 4142107 (#425, GYM-432 lot 1). Main = ffb14a4 (#423, GYM-443 fusionnée le 21/12). File complète : Linear.

## Où on en est
- **GYM-432 lot 1** (#425, fusionnée dans develop le 21/12, tête 127d1a9) : annulation atomique, un seul appel RPC `cancel_booking_atomic`, relance unique sur 40P01, contrat HTTP inchangé.
  - Staging : migration `20261221120000_gym432_cancel_booking_atomic` appliquée (registre relu, version exacte) ; cancel-booking v44 déployée depuis la branche (v43 avant).
  - Relevés : banc 1 35/35 ; banc 2 14/14 (deux lancements) ; double appui HTTP v43 0/10, v44 10/10 ; `test:rls` 36/36 ; Deno 384/384 ; `/qa` 8/8 (`docs/features/gym-432-annulation-atomique/qa-report.md`).
  - Md5 staging après : `debit_credit_fifo` b9b48aee000ed36502a644d525708b2d ; `cancel_booking_atomic` 9aefaf5ca7fd6dc670372643e40a8050 ; `refund_booking_credit` 5e3efce1f33ce7d277f6908358626992.
  - Prod : rien appliqué par cette session. Statut Linear GYM-432 à trancher par Antoine (lot 1 dans develop, lot 2 = GYM-447).
- **GYM-443** (#422, #423 dans main) : déployé en prod (relevé cockpit du 21/12 à 17h, lecture seule : migration 20261220140000 au registre, fonctions SQL identiques au staging d'avant GYM-432). GYM-432 absent de la prod, `debit_credit_fifo` à e1f503a3ffca0e7b8f715459afc95a17.
- Remonté sans ticket (préexistant) : `apply_noshow_penalty` reçoit `profile.gym_id`, non la salle de la réservation (lié GYM-409) ; corps de `cancel-booking` non validé par zod.

## Prochaine étape
1. PR develop → main pour GYM-432, sur GO d'Antoine.
2. Déploiement prod GYM-432 : migration (fichier + INSERT au registre dans la même transaction, contrôle md5 `debit_credit_fifo` prod = e1f503a3ffca0e7b8f715459afc95a17), puis `cancel-booking` par Antoine. Ordre dans le corps de #425.
3. Supprimer les worktrees `gymbook-app-gym443` et `gymbook-app-gym432`.
Reprise du lot 2 (GYM-447) : `Lis docs/handoff.md, puis exécute le lot 2 de docs/features/gym-432-annulation-atomique/plan.md.`

## File d'attente (extrait, le reste dans Linear)
- Haute, GYM-445 : règle gérant « Gym admins voient toutes les réservations » (FOR ALL sans WITH CHECK).
- Haute, GYM-430 lot 2 : REVOKE écriture sur `bookings` pour `authenticated` ; garde sur `favorites`, `user_devices` ; REVOKE EXECUTE `update_slot_bookings_count`.
- Haute, GYM-411 : 5 décisions à trancher avant spec ; F3 : policies `is_gym_admin()` sans filtre de salle.
- Haute, GYM-424 : URL prod en dur dans les migrations ; interdire le push direct sur `main` dans `.claude/settings.json`.
- Haute : GYM-409 (gérant multi-salles), GYM-402 (suppression différée pendant engagement).
- Moyenne : double appui sur waitlist_join = 500 `BOOKING_NOT_FOUND` ; `create_booking_atomic` ne vérifie pas `time_slots.status` ; `debit_credit_fifo` ignore `expires_at` ; refus gérant = libellé membre.
- Basse : F2 `FOR SHARE` sur `member_subscriptions` (pas de ticket).
- Supabase Free : aucune sauvegarde ; `main` non protégée. Fonctions prod : Antoine seul.
- Worktrees à supprimer : `gymbook-app-prod-1218`, `gymbook-app-gym430`, `gymbook-app-gym443`, `gymbook-app-gym432` (après déploiements prod).
