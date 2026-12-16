# Spec — GYM-428 Cours gratuit

**Créée le** : 16/12/2026 · **Statut** : validée (cockpit, 16/12) · **Plan** : `plan.md` · **Ticket** : GYM-428

## Objectif
Le gérant marque une activité « gratuite » : tout membre de la salle réserve ses créneaux sans abonnement ni crédit, sans rien débiter. Premier usage : running social Dopamine du 26/12 à 11h (staging 21/12, prod 22/12 sur GO d'Antoine).

## Décisions (cockpit, 16/12, non rediscutées)
1. Option portée par l'activité : `activities.is_free boolean NOT NULL DEFAULT false`.
2. Cours gratuit : aucun contrôle d'abonnement ni de crédit, aucun crédit débité, même si le membre en a.
3. No-show sur un cours gratuit : aucune pénalité.
4. Un membre suspendu peut s'inscrire à un cours gratuit.
5. Capacité, liste d'attente, rappels, pointage inchangés.

## Choix de conception
- **Lecture autoritative sous verrou.** `create_booking_atomic` et `promote_waitlist_atomic` lisent `activities.is_free` après le `FOR UPDATE` sur `time_slots`. Le client n'envoie jamais le caractère gratuit.
- **Lecture en direct, pas de copie sur `bookings`.** Les chemins aval (arrêt d'abonnement, no-show, annulation tardive) lisent `is_free` via `bookings → time_slots → activities`. Raison : la policy INSERT membre existante sur `bookings` (voir « Constat hors périmètre ») rendrait une colonne `bookings.is_free` falsifiable sans trigger dédié. Conséquence acceptée : basculer l'option sur une activité qui a des réservations à venir change leur traitement aval (voir Q4).
- **Fermeture de course.** Les Edge Functions lisent `is_free` (sans verrou) pour lever les gardes SUSPENDED, PAYMENT_REQUIRED et plafond. Elles passent alors `p_expect_free = true` à la RPC. Sous verrou, si l'activité n'est plus gratuite, la RPC renvoie `{status: 'not_free'}` sans rien écrire. La fonction répond 409 `FREE_STATUS_CHANGED` (l'app 1.2.4 n'affiche aucun message pour ce code, voir Limites connues). Un membre suspendu ou sans droits ne peut donc pas passer sur un cours redevenu payant.
- **Pas de crédit hérité.** En réactivation (`p_existing_booking_id`) d'un cours gratuit, la RPC remet `debited_credit_id` à NULL. Sinon, une ligne annulée tardivement (crédit conservé) puis réactivée sur un cours gratuit garderait un `debited_credit_id` et ouvrirait un remboursement indu via `cancel_slot_atomic` ou `excused`.

## Symétrie transactionnelle (cartographie explorer + base staging du 16/12)
| Chemin | Aujourd'hui | Cours gratuit |
|---|---|---|
| `create-booking` | SUSPENDED (avant lecture créneau) → téléphone → doublon → plafond → droits → RPC | créneau + `is_free` lus en tête ; SUSPENDED, plafond et droits sautés ; téléphone et doublon gardés ; RPC `p_expect_free` |
| `admin-book-member` | gardes 2 (SUSPENDED), 6 (plafond), 7 (droits) | idem create-booking ; surbooking gérant inchangé ; la garde du téléphone ne s'applique pas côté gérant (Q3 : elle reste là où elle existait, côté membre) |
| `mark-attendance` walk-in | 402 `NO_CREDIT` sans droits | pas de débit, la RPC décide |
| `create_booking_atomic` | débite si `NOT p_has_subscription` | ne débite jamais si gratuit ; `credit_debited:false`, `free:true` |
| `waitlist_join_atomic` | ne débite pas | inchangé |
| `promote_waitlist_atomic` | plafond puis débit, `NO_CREDIT` → skipped | gratuit : pas de plafond, pas de débit, promu |
| `confirm-waitlist` | ne débite pas ; appelle la RPC | lit `is_free` ; gratuit : `p_expect_free: true`, `not_free` → 409 `FREE_STATUS_CHANGED` ; payant : refuse un membre suspendu (SUSPENDED) avant la RPC. Retours : 403 `SUSPENDED` sur un cours payant ; 403 `FORBIDDEN` pour un compte supprimé ou une autre salle active ; 503 `PROFILE_UNAVAILABLE` ; 410 `WAITLIST_EXPIRED` renvoyé par la RPC, sans annulation (c'est le cron qui annule) ; 404 `BOOKING_NOT_FOUND` ; 403 `WRONG_GYM` ; 409 `FREE_STATUS_CHANGED` ; dans la branche d'expiration, 0 ligne touchée donne 400 `NOT_WAITLISTED` si la réservation est confirmée, 410 si elle est annulée |
| `notify-waitlist`, `expire_waitlist_confirmations` | ne débitent pas | inchangés (test de non-régression via la RPC) |
| `cancel-booking` | remboursement ciblé sur `debited_credit_id` ; pénalité d'annulation tardive | remboursement ciblé gardé si `debited_credit_id` est renseigné (cours payant débité puis passé en gratuit), repli legacy LIFO bloqué ; pas de pénalité tardive (Q2, validée) |
| `cancel_slot_atomic` | rembourse si `debited_credit_id` non NULL | inchangé, sûr |
| `admin-stop-subscription` | annule les réservations sans crédit après `ends_at` | exclut les réservations dont l'activité est gratuite |
| `expire_subscriptions`, `suspend_overdue_subscriptions` | ne touchent pas `bookings` | inchangés |
| `delete-account` | annule toutes les réservations futures via cancel-booking | inchangé (le compte disparaît) |
| `mark_attendance_atomic` | `no_show` : `noshow_count` +1 et pénalité ; retour arrière : −1 et suppression | gratuit : ni +1 ni pénalité ; retour arrière : ni −1 |
| `reset_noshow_counters` | ancre la remise à zéro sur le dernier no_show ou la dernière annulation tardive | exclut les incidents sur un cours gratuit (sinon un no-show gratuit repousserait la remise à zéro) |
| `process_no_shows` / `send-noshow-notification` | passent `confirmed` → `attended`, aucune pénalité | inchangés |
| `send-reminders` | par réservation | inchangé |

## Hors périmètre
- Mobile (lot 2) : mention « Gratuit » sur la fiche. Explorer confirme que la 1.2.4 ne bloque pas avant l'appel serveur (`apps/mobile/app/session/[id].tsx:435`, `PaymentRequiredSheet` ouvert seulement sur réponse 402).
- Mobile (lot 2, note) : `apps/mobile/lib/edgeInvoke.ts` doit ajouter `FREE_STATUS_CHANGED` aux codes attendus (Sentry).
- Case « autoriser les suspendus » par activité.
- Garde `PHONE_REQUIRED` : inchangée (Q3, validée).
- Policy INSERT membre sur `bookings` (constat ci-dessous) : GYM-430.

## Critères d'acceptation
- [ ] `activities.is_free` existe sur le staging, NOT NULL, défaut false ; toutes les activités existantes à false.
- [ ] Membre sans abonnement ni crédit : create-booking sur un créneau gratuit → 200, `confirmed`, `debited_credit_id` NULL.
- [ ] Membre à crédits : réservation gratuite → `credits_used` inchangé ; annulation (> délai ou tardive) → `credits_used` inchangé, aucune pénalité.
- [ ] Membre suspendu (`suspended_until` futur) : gratuit → 200 ; cours payant → 403 `SUSPENDED` inchangé.
- [ ] Plafond `max_active_bookings` atteint : gratuit accepté ; une réservation gratuite ne compte pas dans le plafond d'un cours payant (Q1, validée).
- [ ] Gratuit complet : liste d'attente ; promotion d'un membre sans droits → `promoted`, `credit_debited:false`.
- [ ] Arrêt d'abonnement par le gérant : réservations gratuites après la date de fin conservées ; réservations sous abonnement annulées comme avant.
- [ ] No-show sur gratuit : statut `no_show`, `noshow_count` inchangé, aucune ligne `penalties`. Retour à `attended` : `noshow_count` inchangé.
- [ ] No-show ou annulation tardive gratuits récents : la remise à zéro du compteur n'est pas repoussée (`reset_noshow_counters`).
- [ ] Course : activité repassée payante entre la lecture et le verrou → 409 `FREE_STATUS_CHANGED`, aucune ligne écrite.
- [ ] Réactivation d'une ligne annulée avec `debited_credit_id` sur un cours gratuit → `debited_credit_id` NULL.
- [ ] Non-régression : cours payant, membre sans droits → 402 `PAYMENT_REQUIRED` ; membre à crédits → 1 crédit débité ; promotion payante débite.
- [ ] RPC modifiées : `EXECUTE` réservé à `service_role` (`has_function_privilege` false pour `anon`, `authenticated`).
- [ ] Dashboard : case « Cours gratuit (0 crédit) » dans la fenêtre d'activité (création et édition), enregistrée ; repère « Gratuit » visible sur le créneau dans le planning (grille, liste mobile, tiroir).

## Scénarios utilisateur (joués par /qa sur le staging)
a. Membre sans abonnement ni crédit réserve le cours gratuit : confirmé.
b. Membre à crédits réserve : solde inchangé. Annule : solde inchangé.
c. Membre abonné réserve ; le gérant arrête son abonnement (date de fin avant le cours) : la réservation gratuite reste.
d. Cours gratuit complet : liste d'attente, puis promotion sans débit.
e. Membre suspendu réserve le cours gratuit ; reste refusé sur un cours normal.
f. No-show marqué sur le cours gratuit : aucune pénalité, compteur inchangé.
g. Non-régression cours normal : sans droits → PAYMENT_REQUIRED ; à crédits → débité.
h. Gérant : coche « Cours gratuit (0 crédit) », enregistre, voit le repère sur le créneau du planning.

## Données et sécurité
- Tables : `activities` (+ `is_free`). Lecture de `time_slots`, `bookings`, `profiles`, `penalties`.
- RLS : aucune nouvelle policy. `is_free` modifiable par la policy existante « Gym admins gèrent les activités » (`gym_id = get_my_gym_id() AND is_gym_admin()`) ; membres en lecture seule.
- Argent : oui (débit et remboursement de crédits) → `security-auditor` obligatoire sur chaque tâche [security].

## UI
- `ActivityModal.tsx` : case à cocher sur le modèle de « requiert un coach ». Libellé « Cours gratuit (0 crédit) », aide « Réservable par tout membre de la salle, sans abonnement ni crédit. »
- Planning : pastille « Gratuit » dans `SlotCard` et `MobileDayList`, ligne dans `SlotDrawer`. Couleurs et typo du thème existant (skill `nexxia-design`). Pas de tiret long.
- Locales FR et EN.

## Constat hors périmètre (à remonter, ticket séparé)
- Policy « Créer ses propres réservations » (INSERT, `member_id = auth.uid() AND gym_id = get_my_gym_id()`) : un membre peut insérer une réservation `confirmed` directement par l'API REST, sans create-booking ni crédit. Existait avant GYM-428 ; suivi dans GYM-430.
- `cancel-booking` ne considère que `status = 'active'` pour l'abonnement (≠ `ACCESS_SUBSCRIPTION_STATUSES`). Sans effet sur le gratuit.

## Décisions du cockpit sur les questions ouvertes (16/12/2026)
- [x] **Q1** Une réservation gratuite ne compte pas dans le plafond de réservations à venir et n'est pas bloquée par lui.
- [x] **Q2** Annulation tardive d'un cours gratuit : aucune pénalité.
- [x] **Q3** La garde `PHONE_REQUIRED` reste active sur un cours gratuit.
- [x] **Q4** Bascule gratuit ou payant acceptée sur une activité avec réservations à venir, avec avertissement dans la fenêtre d'activité.
  - Limite connue : la gratuité est lue au moment du calcul, jamais figée sur la réservation. Une bascule touche donc aussi les incidents passés (`reset_noshow_counters` les recompte ou les ignore selon l'état courant de l'activité) et le re-pointage d'un no-show (`mark_attendance_atomic`) : payant vers gratuit, le `noshow_count` déjà compté n'est pas décompté ; gratuit vers payant, un no-show jamais compté est décompté (plancher 0). Asymétrie non corrigée, décision cockpit à venir.
  - Limite connue (liste d'attente) : après une bascule gratuit vers payant, un membre sans droits ou suspendu peut rester en liste d'attente. Il est notifié, il bloque la place pendant le délai de confirmation, puis il est refusé à la confirmation (402 ou 403). Risque accepté.
- [x] La faille de la policy « Créer ses propres réservations » est suivie dans GYM-430, non corrigée ici. Choix maintenu : caractère gratuit lu sur l'activité, aucune copie sur la réservation.
- [x] Tests SQL : bancs transactionnels sur le staging (BEGIN … ROLLBACK), exception à `.claude/rules/tests.md` acceptée pour ce lot. Jamais sur la prod.

## Limites connues
- Un membre suspendu pendant qu'il était en liste d'attente d'un cours payant bloque la place jusqu'à l'expiration du délai, puis il est refusé à la confirmation.
- L'app 1.2.4 n'affiche aucun message pour `SUSPENDED` ni `FREE_STATUS_CHANGED` sur `confirm-waitlist` (comme déjà pour `PAYMENT_REQUIRED`). `FREE_STATUS_CHANGED` absent de `EXPECTED_EDGE_CODES` (`apps/mobile/lib/edgeInvoke.ts`) produit du bruit Sentry. Les deux vont au lot 2 mobile.
- L'app 1.2.4 n'affiche rien non plus pour le 503 `PROFILE_UNAVAILABLE` de `confirm-waitlist`.
- `cancel-booking` : par symétrie avec `mark_attendance` excused et `cancel_slot_atomic`, le remboursement ciblé par `debited_credit_id` est gardé sur un cours gratuit (cas légitime : cours payant débité, passé en gratuit, annulé tôt), avec les conditions d'un cours payant (pas de remboursement en annulation tardive, en liste d'attente, sur créneau passé, ni sous abonnement actif). Le repli legacy LIFO est bloqué sur un cours gratuit. Quitter la liste d'attente alors que la réservation vient d'être promue (0 ligne touchée par l'annulation conditionnelle) : 409 `BOOKING_STATE_CHANGED`, aucune annulation silencieuse, le membre réessaie.
- Walk-in `mark-attendance` : refus `NOT_A_MEMBER` (403) et `MEMBER_DELETED` (409), alignés sur `admin-book-member`. Le walk-in refuse les gérants (`gym_admin`, `super_admin`) et les comptes supprimés, ainsi qu'un rôle `coach` théorique (aucun en prod). Seul le re-pointage via l'action `walkin` est concerné, pas l'action `mark`. Le dashboard filtrait déjà ces comptes (`usePlanning.ts:781-782`).
- Quitter la liste d'attente pendant une promotion : le serveur répond 409 `BOOKING_STATE_CHANGED`. L'app 1.2.4 ne recharge pas la réservation, qui reste affichée « en attente » alors qu'elle est confirmée. Correctif au lot 2 mobile : recharger la réservation sur ce code et l'ajouter à `EXPECTED_EDGE_CODES`.
