# Spec — GYM-443 : l'abonnement couvre un cours selon la date du cours

**Créée le** : 20/12/2026 · **Statut** : validée (feu vert cockpit phase 2, 20/12) · **Plan** : `plan.md` · **Ticket** : GYM-443

## Objectif
Un abonnement ne couvre un cours payant que si le cours tombe dans sa période. Un membre en résiliation (`canceling`) ne peut plus réserver sans payer un cours placé après la fin de son abonnement.

## Règle (unique, serveur)
Un abonnement donne accès à un cours si :
`status IN ('active','canceling','past_due')` ET `starts_at <= slot.starts_at` ET (`ends_at IS NULL` OU `ends_at > slot.starts_at`).
Instants exacts (`timestamptz`), aucune conversion de fuseau. La condition `starts_at <=` est nouvelle (aucun prédicat ne la portait).

Décision métier : les crédits sont gelés pendant l'abonnement. Après le terme, un cours payant se règle par crédit s'il y en a, sinon 402. C'est voulu.

## Périmètre
- Edge : `hasAccessRights(supabase, memberId, gymId, at)` avec `at` OBLIGATOIRE = `slot.starts_at`. Nouveau helper `accessFilterAt(at)` dans `_shared/active-subscription.ts`. Appelants : `create-booking`, `admin-book-member`, `mark-attendance` (passage au comptoir, même règle).
- SQL (migration) : `promote_waitlist_atomic` lit `time_slots.starts_at` sous le verrou existant et applique la règle. `create_booking_atomic` recalcule le droit sous le verrou du créneau ; `p_has_subscription` reste dans la signature pour la compatibilité, il est ignoré (documenté). Le débit suit la valeur recalculée.

## Hors périmètre
- Questions « maintenant » inchangées : achat (`create-payment`, `create-subscription`, `counter-sale`, `findPurchaseBlockingSubscription`, `notExpiredFilter`), `get_communication_recipients`, `subscription.ts` dashboard et mobile.
- `cancel-booking` : l'écart `index.ts:145` (`status = 'active'` seul, repli LIFO pré-cutoff) part dans GYM-432.
- `auto_renew` sans renouvellement réel au terme : GYM-401.

## Critères d'acceptation (banc staging, salle Dopamine (Staging Clone) `a0000000-0000-0000-0000-0000000005ba`)
- [ ] a) `canceling`, cours avant `ends_at` → accepté, aucun débit.
- [ ] b) `canceling`, cours après `ends_at`, sans crédit → refus (402 / `NO_CREDIT`), aucune ligne écrite.
- [ ] c) `canceling`, cours après `ends_at`, avec crédit → accepté, 1 crédit débité.
- [ ] d) promotion de liste d'attente sur un cours après `ends_at` → `NO_CREDIT` sans crédit ; débit avec crédit.
- [ ] e) `active`, cours dans la période → accepté sans débit (non-régression).
- [ ] f) abonnement avec `starts_at` futur, cours avant `starts_at` → pas couvert.
- [ ] g) cours gratuit → inchangé (GYM-428).
- [ ] RPC : `p_has_subscription = true` passé par l'appelant n'évite plus le débit hors période.
- [ ] `test:rls` vert ; suites Deno `create-booking`, `admin-book-member`, `mark-attendance`, `confirm-waitlist` vertes.
- [ ] ACL inchangées : `has_function_privilege` faux pour `anon` et `authenticated` sur les deux RPC.

## Symétrie
`cancel-booking` rembourse selon `bookings.debited_credit_id`. Une réservation couverte par l'abonnement a `debited_credit_id` NULL : aucun remboursement possible. Comportement de `cancel-booking` inchangé.

## Scénarios utilisateur (/qa, staging)
1. `r1` en `canceling` (fin posée entre deux cours) réserve le cours avant la fin dans l'app → confirmé, crédits inchangés.
2. `r1` réserve le cours après la fin, sans crédit → message « Abonnement ou crédit requis ».
3. Même cours avec 1 crédit → confirmé, 1 crédit débité ; annulation dans les délais → crédit rendu.
4. Le gérant `admin-clone` inscrit `r1` sur le cours après la fin depuis le dashboard, sans crédit → refus « crédit requis ».

## Données et sécurité
Fonctions SQL modifiées : `create_booking_atomic`, `promote_waitlist_atomic` (SECURITY DEFINER, `search_path = public`, EXECUTE `service_role` seul). Argent → `[security]`, `security-auditor` obligatoire.

## UI
Aucune.
