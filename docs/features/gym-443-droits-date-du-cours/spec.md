# Spec — GYM-443 : l'abonnement couvre un cours selon la date du cours

**Créée le** : 20/12/2026 · **Statut** : validée (feu vert cockpit phase 2, 20/12) · **Plan** : `plan.md` · **Ticket** : GYM-443

## Objectif
Un abonnement ne couvre un cours payant que si le cours tombe dans sa période. Un membre en résiliation (`canceling`) ne peut plus réserver sans payer un cours placé après la fin de son abonnement.

## Règle (unique, serveur)
Un abonnement donne accès à un cours si :
`status IN ('active','canceling','past_due')` ET `starts_at < slot.ends_at` ET (`ends_at IS NULL` OU `ends_at > slot.starts_at`).
Instants exacts (`timestamptz`), aucune conversion de fuseau. La borne de début est nouvelle (aucun prédicat ne la portait). Elle porte sur la FIN du cours (décision cockpit F3, 20/12) : un abonnement vendu au comptoir à 18:05 couvre le cours 18:00-19:00 ; un cours terminé avant l'achat n'est pas couvert.

Décision métier : les crédits sont gelés pendant l'abonnement. Après le terme, un cours payant se règle par crédit s'il y en a, sinon 402. C'est voulu.

## Périmètre
- Edge : `hasAccessRights(supabase, memberId, gymId, slot)` avec `slot` OBLIGATOIRE = `{ starts_at, ends_at }` du créneau (les deux validés, fin > début). Nouveau helper `accessFilterAt(q, slot)` dans `_shared/active-subscription.ts`. Appelants : `create-booking`, `admin-book-member`, `mark-attendance` (passage au comptoir, même règle).
- SQL (migration) : `promote_waitlist_atomic` lit `time_slots.starts_at` sous le verrou existant et applique la règle. `create_booking_atomic` recalcule le droit sous le verrou du créneau ; `p_has_subscription` reste dans la signature pour la compatibilité, il est ignoré (documenté). Le débit suit la valeur recalculée.

## Hors périmètre
- Questions « maintenant » inchangées : achat (`create-payment`, `create-subscription`, `counter-sale`, `findPurchaseBlockingSubscription`, `notExpiredFilter`), `get_communication_recipients`, `subscription.ts` dashboard et mobile.
- `auto_renew` sans renouvellement réel au terme : GYM-401.

## Critères d'acceptation (banc staging, salle Dopamine (Staging Clone) `a0000000-0000-0000-0000-0000000005ba`)
- [ ] a) `canceling`, cours avant `ends_at` → accepté, aucun débit.
- [ ] b) `canceling`, cours après `ends_at`, sans crédit → refus (402 / `NO_CREDIT`), aucune ligne écrite.
- [ ] c) `canceling`, cours après `ends_at`, avec crédit → accepté, 1 crédit débité.
- [ ] d) promotion de liste d'attente sur un cours après `ends_at` → `NO_CREDIT` sans crédit ; débit avec crédit.
- [ ] e) `active`, cours dans la période → accepté sans débit (non-régression).
- [ ] f) abonnement avec `starts_at` futur, cours terminé avant `starts_at` → pas couvert.
- [ ] f') vente comptoir à 18:05, cours 18:00-19:00, passage au comptoir → couvert, aucun débit.
- [ ] F1) débit → annulation (remboursé) → réactivation sous abonnement → annulation : aucun second remboursement, solde identique au départ. Variante annulation tardive (non remboursée) → réactivation sous abonnement : `debited_credit_id` NULL, annulation suivante sans remboursement.
- [ ] M1) abonnement `active` fini avant le cours, crédit débité, annulation dans les délais → crédit rendu.
- [ ] g) cours gratuit → inchangé (GYM-428).
- [ ] RPC : `p_has_subscription = true` passé par l'appelant n'évite plus le débit hors période.
- [ ] `test:rls` vert ; suites Deno `create-booking`, `admin-book-member`, `mark-attendance`, `confirm-waitlist` vertes.
- [ ] ACL inchangées : `has_function_privilege` faux pour `anon` et `authenticated` sur les deux RPC.

## Symétrie (décisions cockpit M1 et F1, 20/12)
- Règle unique de remboursement : un crédit est rendu si et seulement si `bookings.debited_credit_id` est renseigné (et l'annulation est éligible : pas de liste d'attente, pas tardive, cours non passé). L'abonnement n'est plus lu à l'annulation.
  - Sans ce changement, GYM-443 faisait perdre un crédit : abonnement `active` fini le 08/01, cours du 10/01 payé par crédit, annulation dans les délais refusée parce qu'une ligne `active` existait.
  - `cancel-booking` : fin du test `status = 'active'` et suppression du repli LIFO pré-cutoff (prod le 20/12 : 0 réservation à venir antérieure au cutoff du 08/07/2026).
  - `cancel_slot_atomic` et `mark_attendance_atomic` (excusé) suivent déjà cette règle (lu sur le déployé).
- `debited_credit_id` reflète toujours le débit de la réservation courante : à chaque réactivation d'une ligne annulée (`create_booking_atomic`, `waitlist_join_atomic`) et à la promotion couverte, il repart à NULL ; si un crédit est débité, il prend le NOUVEAU crédit (`debit_credit_fifo`).

## Scénarios utilisateur (/qa, staging)
1. `r1` en `canceling` (fin posée entre deux cours) réserve le cours avant la fin dans l'app → confirmé, crédits inchangés.
2. `r1` réserve le cours après la fin, sans crédit → message « Abonnement ou crédit requis ».
3. Même cours avec 1 crédit → confirmé, 1 crédit débité ; annulation dans les délais → crédit rendu.
4. Le gérant `admin-clone` inscrit `r1` sur le cours après la fin depuis le dashboard, sans crédit → refus « crédit requis ».
5. M1 : `r1` avec un abonnement `active` qui finit avant le cours, 1 crédit : réserve (crédit débité), annule dans les délais → crédit rendu.

Fonctions Edge modifiées : `create-booking`, `admin-book-member`, `mark-attendance`, `cancel-booking`.

## Données et sécurité
Fonctions SQL modifiées : `create_booking_atomic`, `promote_waitlist_atomic`, `waitlist_join_atomic` (SECURITY DEFINER, `search_path = public`, EXECUTE `service_role` seul). Argent → `[security]`, `security-auditor` obligatoire.

## UI
Aucune.
