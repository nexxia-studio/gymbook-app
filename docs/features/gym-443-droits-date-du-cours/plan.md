# Plan — GYM-443 : droits d'abonnement à la date du cours

Spec : `spec.md`. Branche : `nexxiastudio/gym-443-security-reservation-acceptee-sur-un`. PR vers `develop`. Rien en prod.

Empreintes md5 de `pg_get_functiondef` AVANT (staging = prod, 20/12) :
- `create_booking_atomic` : `fc19c4beff75662338f1c9d27629f390`
- `promote_waitlist_atomic` : `b89255185187694801db570d2eaf0e68`

Méthode du banc SQL (précédent GYM-409, GYM-428, GYM-430) : joué sur le staging en BEGIN/ROLLBACK ; le banc crée lui-même ses créneaux, abonnements et crédits dans la transaction (salle Clone, membre `r2` `c1000000-0000-0000-0000-000000000003`), rien ne persiste.

## Tâches

- [x] **1. Banc SQL** [security] — `supabase/tests/gym443_droits_date_du_cours.sql`
  - Cas a→g de la spec au niveau des RPC (`create_booking_atomic`, `promote_waitlist_atomic`), joués en `postgres` comme les fonctions serveur ; plus le cas « `p_has_subscription = true` hors période → débit quand même ».
  - Relevé attendu / obtenu, `ok` partout. Rouge attendu avant la migration sur b, c (avec `p_has_subscription` vrai), d, f et le cas `p_has_subscription`.
  - Fini quand : rouge constaté sur le staging, relevé collé dans le rapport.

- [x] **2. Migration** [security] — `supabase/migrations/20261220140000_gym443_access_at_slot_time.sql`
  - `CREATE OR REPLACE` des deux fonctions à partir du corps DÉPLOYÉ (pg_get_functiondef staging), signatures inchangées.
  - `create_booking_atomic` : `starts_at` lu dans le SELECT … FOR UPDATE du créneau ; `v_has_sub` recalculé (règle de la spec, `member_id`, `gym_id = v_slot_gym_id`) si non gratuit ; débit `IF NOT v_is_free AND NOT v_has_sub` ; `credit_debited` suit `v_has_sub`. `p_has_subscription` ignoré, documenté dans l'en-tête et le COMMENT.
  - `promote_waitlist_atomic` : `starts_at` ajouté au SELECT … FOR UPDATE existant ; prédicat `now()` remplacé par la règle.
  - REVOKE PUBLIC / anon / authenticated, GRANT service_role, COMMENT rejoués.
  - Fini quand : appliquée sur le STAGING (fichier + `(20261220140000, gym443_access_at_slot_time)` au registre dans la même transaction, jamais `apply_migration` du MCP), registre relu, banc de la tâche 1 vert, md5 après relevés.

- [x] **3. Edge** [security] — `_shared/active-subscription.ts`, `_shared/booking-guards.ts`, `create-booking`, `admin-book-member`, `mark-attendance`
  - `accessFilterAt(at)` : valide `at` (date invalide → erreur, jamais de repli sur maintenant) ; filtre `starts_at <= at` et `ends_at` nul ou `> at`.
  - `hasAccessRights(supabase, memberId, gymId, at: string)` : `at` obligatoire, `.limit(1)` avant `maybeSingle` (deux lignes ne doivent pas valoir « pas d'abonnement »).
  - Appelants : `deps.hasAccessRights(gymId, slot.starts_at)` dans les deux `logic.ts` ; `mark-attendance` lit `starts_at` dans `readSlotForBooking` et le passe.
  - `notExpiredFilter()` inchangé pour les questions « maintenant ».
  - Tests Deno d'abord : les deps reçoivent bien `slot.starts_at` ; `accessFilterAt` (bornes, date invalide).
  - Fini quand : `cd supabase/functions && deno test --no-check --allow-read` vert.

- [x] **4. Staging** : fonctions `create-booking`, `admin-book-member`, `mark-attendance`, `cancel-booking` déployées sur `buovgpokubrkejunmauq` après relecture (`confirm-waitlist` non modifiée, pas de redéploiement) ; `test:rls` vert ; `/qa` scénarios 1 à 5. Fait le 20/12 : migration appliquée (registre relu), banc 31/31, `test:rls` 36/36, recette 5/5 (`qa-report.md`).

## Points connus, non traités ici
- `confirm-waitlist` lit `starts_at` sans le passer : la RPC le relit sous verrou, aucune modification d'Edge.

## Avenant du 20/12 (décisions cockpit après audit)
- [x] **5. SQL** [security] : même fichier de migration (jamais appliqué à distance) : borne de début `ms.starts_at < slot.ends_at` (ends_at lu sous le verrou) dans les deux RPC ; F1 : `debited_credit_id = NULL` dans la réactivation payante de `create_booking_atomic` (avant `debit_credit_fifo`, qui pose le nouveau), dans la promotion couverte de `promote_waitlist_atomic`, et dans la réactivation de `waitlist_join_atomic` (redéfinie depuis le corps déployé, md5 avant `db9fc241b6982ea57bb0002ada3dfd7a`). Banc : cas f', F1 (deux variantes), bornes de fin.
- [x] **6. Edge** [security] : `hasAccessRights(…, slot: { starts_at, ends_at })` (F3) ; `cancel-booking` rembourse sur `debited_credit_id` seul, sans lecture d'abonnement, repli LIFO supprimé ; tests Deno (M1).
- F2 (verrou des lignes d'abonnement) : non traité, noté dans docs/handoff.md.

## Terminé
- 21/12 : tâches 1 à 6 et staging (banc 31/31, `test:rls` 36/36, recette 5/5) fusionnées dans develop (#422, e4ace77).
- Reste : déploiement prod (migration + 4 fonctions, ordre dans le corps de #423, PR non fusionnée, GO d'Antoine).
