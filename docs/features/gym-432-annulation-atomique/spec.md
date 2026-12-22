# Spec — GYM-432 lot 1 : annulation membre atomique

**Créée le** : 21/12/2026 · **Statut** : validée (décisions d'Antoine du 21/12, commentaire Linear « Décisions d'Antoine et cadrage du cockpit », plus arbitrages de session ci-dessous) · **Plan** : `plan.md`

## Objectif
Quand un membre annule une réservation, l'annulation entière est UNE transaction en base. Un crédit n'est rendu qu'une fois, et aucun débit simultané ne peut être écrasé.

## Constat sur le staging (lu le 21/12, `pg_get_functiondef` et bundle `cancel-booking` v43, identique au dépôt)
- **Défaut 1, confirmé** : `index.ts:140-146` lit `credits_used`, puis écrit la valeur absolue `credits_used - 1` (`logic.ts:88-89`). Un débit qui passe entre les deux est écrasé.
- **Défaut 2, confirmé** : réservation lue sans verrou (`index.ts:79`). `clearDebitedCredit` est sans condition. L'UPDATE du confirmé (`index.ts:177`) ne filtre pas sur `status`. Deux annulations simultanées remboursent toutes les deux.
- **Défaut 3, confirmé** : le remboursement (`index.ts:139`) passe avant le changement de statut (`index.ts:177`), en écritures distinctes.
- **Course entre chemins, confirmée** : `cancel_slot_atomic` et `mark_attendance_atomic` (excusé) remboursent sous verrou, mais `cancel-booking` a lu la réservation « confirmée » sans verrou avant eux, puis rembourse à son tour.
- Défaut 4 et repli « ancien crédit » : déjà réglés par GYM-443 (rien à faire).

## Écarts avec le cadrage, arbitrés par Antoine le 21/12
1. **Signature** : `cancel_booking_atomic(p_booking_id uuid, p_member_id uuid, p_expected_status text)`. `cancel-booking` lit le statut sans verrou et le transmet. Il vient de cette lecture serveur, jamais du corps de la requête. Sous verrou :
   - attendu `waitlisted`, trouvé `confirmed` : `state_changed`, rendu en 409 `BOOKING_STATE_CHANGED`, aucune écriture ;
   - trouvé hors (`confirmed`, `waitlisted`), quel que soit l'attendu : `not_cancellable`, rendu en 400 `ALREADY_CANCELLED` comme aujourd'hui (cas du double appui) ;
   - tout autre écart entre attendu et trouvé : `state_changed`, 409, aucune écriture.
2. **Banc de concurrence** : lanceur zsh, deux `supabase db query --linked` en parallèle (deux connexions réelles), ordre forcé par `pg_sleep`. Fixtures COMMITÉES sur le staging puis nettoyées. Garde-fous dans la section « Banc ».
3. **Interblocage 40P01 avec `mark_attendance_atomic` : traité au lot 1** (relecture cockpit du 21/12). `mark_attendance_atomic` verrouille la réservation, puis le créneau (via `trg_update_bookings_count` à son UPDATE). C'est l'ordre inverse de `cancel_booking_atomic` (créneau, puis réservation). Le risque est NOUVEAU pour l'annulation membre : aujourd'hui `cancel-booking` ne prend aucun verrou. Un croisement annulation × pointage peut finir en 40P01 : Postgres annule l'une des deux transactions, sans écriture. Traitement : `cancel-booking` rejoue l'appel RPC UNE seule fois sur 40P01 et répond selon le second résultat. Un second 40P01 donne 500 `UPDATE_FAILED`. Même risque, rare, avec le cron `expire_waitlist_confirmations` (réservation, puis créneau) sur une sortie de file, couvert par la même relance. L'ordre des verrous de `mark_attendance_atomic` reste à aligner au lot 2 (le même risque existe déjà entre `mark_attendance_atomic` et `cancel_slot_atomic`).
4. **`reorder_waitlist`** : `cancel-booking` ne l'appelle aujourd'hui que pour une sortie de file (`index.ts:170`). Sur le chemin confirmé, la file n'est pas renumérotée : c'est `notify_waitlist_for_free_seats` (`index.ts:307`), hors transaction et best-effort. La fonction SQL appelle donc `reorder_waitlist` sur la seule branche « file ». Pas de changement de règle.

## Écarts relevés, non bloquants, renvoyés au lot 2
- **`credit_refunded_at` résiduel** : les réactivations (`create_booking_atomic`, `waitlist_join_atomic`, promotion sous abonnement ou gratuite) remettent `debited_credit_id` à NULL (GYM-443 F1), mais pas `credit_refunded_at`. Seul `debit_credit_fifo` le remet à NULL dans ce lot. Une réservation réactivée sans nouveau débit garde donc `debited_credit_id NULL` avec `credit_refunded_at` posé. C'est sans effet sur l'argent : la primitive ne fait rien sans lien. Lot 2 : remise à NULL dans les trois réactivations, puis rattrapage.
- **Règle gérant `FOR ALL` sans `WITH CHECK` (GYM-445)** : un gérant peut écrire `credit_refunded_at` sur les réservations de sa salle par l'API. Ce n'est pas un gain pour le membre, et le gérant peut déjà ajuster les crédits. Suivi par GYM-445 et GYM-430 lot 2.
- **Membre de test `r2`** (`c1000000-…-0003`, salle Clone) : il a un abonnement actif jusqu'au 14/03/2027, donc `create_booking_atomic` ne lui débite rien. Les scénarios de débit du banc appellent `debit_credit_fifo` directement, la primitive en jeu. Le lot de fixture a un `expires_at` proche : le tri FIFO (`expires_at ASC NULLS LAST`) le choisit avant les lots existants de r2 (sans échéance). Le banc vérifie que le débit tombe bien sur le lot de fixture.
- `noshow_rules.active` n'est pas lu aujourd'hui par la règle d'annulation tardive. Il ne l'est pas non plus en SQL (comportement identique).

## Hors périmètre
- `cancel_slot_atomic`, `mark_attendance_atomic`, `create_booking_atomic`, `promote_waitlist_atomic`, `waitlist_join_atomic` : non modifiés (lot 2, avec GYM-394).
- `_shared/gym-booking-cancel.ts` (GYM-394).
- Rattrapage de `credit_refunded_at` sur les lignes existantes.
- Sanction (`apply_noshow_penalty`), notification de la file (`notify_waitlist_for_free_seats`), emails : restent après l'appel, hors transaction, alimentés par son retour.
- App mobile : aucun changement (codes et réponse inchangés).
- Prod : rien sans GO d'Antoine.

## Critères d'acceptation
- [ ] **a. Double annulation simultanée** de la même réservation confirmée débitée : une annulation réussit, l'autre renvoie `not_cancellable` (côté HTTP : 200 `already_cancelled: true` depuis l'avenant GYM-448, 400 `ALREADY_CANCELLED` avant). Un seul crédit est rendu (`credits_used` −1 exactement).
- [ ] **b. Annulation et débit en parallèle sur le même lot** : `credits_used` final = initial − 1 + 1. Aucun débit perdu.
- [ ] **c1. Annulation membre × `cancel_slot_atomic`**, dans les deux ordres : un seul remboursement. Le perdant ne rembourse rien.
- [ ] **c2. Annulation membre × `mark_attendance_atomic('excused')`**, dans les deux ordres : un seul remboursement. Le perdant est refusé (`not_cancellable` ou `INVALID_SOURCE_STATUS`), ou annulé en 40P01 sans écriture. Le relevé note lequel. Côté HTTP, après la relance unique sur 40P01, `cancel-booking` rend une réponse propre : 200 si l'annulation passe au second appel, 400 `ALREADY_CANCELLED` si le pointage l'a emporté. Jamais de 500 sur un seul 40P01.
- [ ] **d. Échec provoqué après le remboursement** (déclencheur de test qui fait échouer le passage en `cancelled`) : rien n'est écrit, ni crédit rendu, ni statut changé, ni `credit_refunded_at`.
- [ ] **e. Réactivation avec nouveau débit** : après une annulation remboursée (`credit_refunded_at` posé), `debit_credit_fifo` sur la même réservation remet `credit_refunded_at` à NULL et pose le nouveau `debited_credit_id`.
- [ ] **e'. Primitive rejouée** : un second appel à `refund_booking_credit` sur une réservation déjà remboursée ne rend rien (`already_refunded`).
- [ ] **f1. Sortie de file** : attendu `waitlisted`, trouvé `waitlisted` : annulée, `cancel_reason = 'member_left_waitlist'`, position et champs de notification à NULL, file renumérotée, aucun crédit touché.
- [ ] **f2. Promue entre-temps** : attendu `waitlisted`, trouvé `confirmed` : `state_changed`, aucune écriture (statut, crédit, `credit_refunded_at` inchangés).
- [ ] **f3. Annulation tardive** (cours dans moins de `late_cancel_hours`, 2 par défaut) : annulée, `is_late_cancel = true`, aucun remboursement, `debited_credit_id` gardé, `credit_refunded_at` NULL.
- [ ] **f4. Cours passé** : annulée, `is_late_cancel = false`, aucun remboursement.
- [ ] **f5. Cours gratuit** sans débit : annulée, aucun crédit touché, `is_free = true`, `refund_result = 'nothing_to_refund'`. Gratuit débité (payant passé en gratuit, GYM-443) annulé dans les délais : crédit rendu comme un payant. Gratuit débité tardif : rien rendu, `is_late_cancel = true`, pas de pénalité côté Edge.
- [ ] **f6. Membre non propriétaire** : `FORBIDDEN`, aucune écriture. Réservation absente : `BOOKING_NOT_FOUND`.
- [ ] **g. Droits** : `has_function_privilege` faux pour `anon` et `authenticated`, vrai pour `service_role`, sur `refund_booking_credit(uuid)` et `cancel_booking_atomic(uuid, uuid, text)`. `debit_credit_fifo` garde son ACL. `SECURITY DEFINER`, `search_path=public`, COMMENT présents.
- [ ] **h. HTTP** : `cancel-booking` fait un seul appel RPC. Codes d'erreur et réponse `{ cancelled, noshow }` inchangés, hors avenant GYM-448 (`already_cancelled`). Double appui réel (deux requêtes parallèles, membre r2) sur une réservation qui porte un débit RÉEL (`debit_credit_fifo` joué sur le lot de fixture avant les deux appels) : deux 200, dont exactement un avec `already_cancelled: true` (avenant GYM-448 ; un 200 puis un 400 `ALREADY_CANCELLED` avant), et exactement un crédit rendu sur le lot de fixture, à chacune des 10 passes.
- [ ] **i. Lot introuvable** : `refund_result = 'credit_line_missing'` fait écrire à `cancel-booking` un `console.error` avec `booking_id` et `gym_id`, sans identifiant du membre. La réponse au membre est inchangée.

## Scénarios utilisateur (joués par /qa, staging)
1. **Annulation dans les délais avec crédit** : le membre annule depuis « Mes réservations » un cours à plus de 2 h, réservé avec un crédit. La réservation disparaît et le solde affiché remonte d'un crédit. Mobile : oui.
2. **Double appui** : deux requêtes `cancel-booking` simultanées sur la même réservation, débitée réellement par `debit_credit_fifo` sur le lot de fixture juste avant (script, 10 passes car l'ordre n'est pas déterministe). Deux 200, dont un seul avec `already_cancelled: true` (avenant GYM-448), un seul crédit rendu sur le lot de fixture à chaque passe.
3. **Annulation tardive** : cours dans moins de 2 h. Annulé, pas de crédit rendu, avertissement selon la politique de la salle.
4. **Sortie de liste d'attente** : le membre quitte la file. Les positions des suivants sont renumérotées.
5. **Cours gratuit** : annulation sans effet sur les crédits, sans pénalité même tardive.

## Données et sécurité
- Tables touchées : `bookings` (nouvelle colonne `credit_refunded_at timestamptz NULL`, sans défaut ni rattrapage), `member_credits` (décrément relatif).
- Fonctions : `refund_booking_credit(uuid)` et `cancel_booking_atomic(uuid, uuid, text)` (nouvelles). `debit_credit_fifo` est redéfinie depuis son corps déployé (md5 avant `e1f503a3ffca0e7b8f715459afc95a17`), signature inchangée.
- Tout en `SECURITY DEFINER`, `SET search_path = public`. REVOKE nommé sur PUBLIC, anon et authenticated, GRANT EXECUTE à service_role, COMMENT.
- Multi-tenant : la salle n'est jamais un paramètre. Elle est lue sur la réservation verrouillée. Le décrément est gardé par `member_id` ET `gym_id` de la réservation, plus `credits_used > 0`.
- Ordre des verrous : créneau (`time_slots FOR UPDATE`), puis réservation (`bookings FOR UPDATE`), puis lot (UPDATE relatif). C'est l'ordre de `create_booking_atomic`, `promote_waitlist_atomic` et `cancel_slot_atomic`.
- Convention du lien (lot 1) : `debited_credit_id` est GARDÉ après remboursement. **« Remboursé » = `debited_credit_id` non nul ET `credit_refunded_at` non nul.** La date seule ne prouve rien tant que le lot 2 n'a pas aligné les réactivations (une réservation réactivée sans débit peut garder une date avec un lien NULL). Toute lecture, tout test et tout rattrapage appliquent les deux conditions. `credit_refunded_at` Il n'est posé que si le décrément a réellement eu lieu (lot introuvable ou déjà à 0 : rien n'est posé, retour `credit_line_missing`).
- Argent : oui. Toutes les tâches sont `[security]` : reviewer, puis security-auditor, une par une.

### Contrat de `refund_booking_credit`
- Retour `jsonb` : `{ status, credit_id }`, avec `status` dans `refunded`, `nothing_to_refund`, `already_refunded`, `credit_line_missing`. `credit_id` = `debited_credit_id` lu sous verrou (NULL pour `nothing_to_refund`). Dans le retour de `cancel_booking_atomic`, `refund_result` reprend ce `status` dès que l'annulation est éligible au remboursement (confirmée, non tardive, non passée), payant comme gratuit : un cours gratuit sans débit donne `nothing_to_refund`. Il vaut NULL si l'annulation n'était pas éligible (file, tardive, passée). `credit_refunded` vaut `true` seulement si `refund_result = 'refunded'`, sinon `false`.

### Contrat de `cancel_booking_atomic`
- Entrées : `p_expected_status` dans (`confirmed`, `waitlisted`), sinon exception `INVALID_EXPECTED_STATUS`.
- Exceptions (aucune écriture) : `BOOKING_NOT_FOUND`, `FORBIDDEN`, `SLOT_NOT_FOUND`, `INVALID_EXPECTED_STATUS`.
- Retour `jsonb` :
  - `{ status: 'not_cancellable', current_status }` ;
  - `{ status: 'state_changed', current_status }` ;
  - `{ status: 'cancelled', was_waitlisted, is_late_cancel, slot_passed, is_free, late_cancel_hours, credit_refunded, refund_result, slot_id, gym_id, starts_at }`.
- Règle tardive, identique au TypeScript d'aujourd'hui : `h = COALESCE(noshow_rules.late_cancel_hours de la salle, 2)` ; `hours_until = (starts_at − now()) / 1 h` ; `is_late = NOT was_waitlisted AND hours_until < h AND hours_until > 0` ; `slot_passed = starts_at < now()`. Remboursement si confirmée, non tardive et non passée.
- Écritures, dans la transaction : remboursement (`refund_booking_credit`), puis passage en `cancelled`. Confirmée : `cancelled_at`, `is_late_cancel`. File : `cancel_reason = 'member_left_waitlist'`, position et champs de notification à NULL, puis `reorder_waitlist`. Mêmes colonnes qu'aujourd'hui.
- `is_free` est lu sur l'activité du créneau, filtrée sur la salle du créneau. Absent : payant. Il sert à la sanction côté Edge, plus à `readSlotForBooking` pour la décision.

### Correspondance HTTP (`cancel-booking`, inchangée pour l'app)
| Cas | HTTP | code |
| -- | -- | -- |
| lecture serveur : absente / autre membre | 404 / 403 | `BOOKING_NOT_FOUND` / `FORBIDDEN` |
| lecture serveur : statut `cancelled` (GYM-448) | 200 | `{ cancelled: true, noshow: null, already_cancelled: true }` |
| lecture serveur : statut `attended` / `no_show` / `excused` | 400 | `ALREADY_CANCELLED` |
| RPC `not_cancellable`, `current_status = 'cancelled'` (GYM-448) | 200 | `{ cancelled: true, noshow: null, already_cancelled: true }` |
| RPC `not_cancellable`, autre `current_status` | 400 | `ALREADY_CANCELLED` |
| RPC `state_changed` | 409 | `BOOKING_STATE_CHANGED` |
| RPC `BOOKING_NOT_FOUND` / `FORBIDDEN` / `SLOT_NOT_FOUND` | 404 / 403 / 404 | même code |
| RPC en 40P01 (interblocage) | relance UNE fois | réponse du second appel |
| second appel encore en 40P01 | 500 | `UPDATE_FAILED` |
| toute autre erreur RPC | 500 | `UPDATE_FAILED` |
| retour `refund_result = 'credit_line_missing'` | inchangé | `console.error` avec `booking_id` et `gym_id`, sans le membre |

### Avenant GYM-448 (22/12) : annulation déjà faite = succès
Constat en prod : l'app envoie deux requêtes par annulation ; la seconde reçoit 400 `ALREADY_CANCELLED` et l'app affiche une fausse erreur. Décision d'Antoine : partie 1 côté serveur, sans SQL.
- Réservation du membre déjà `cancelled` (lecture serveur, ou `not_cancellable` avec `current_status = 'cancelled'`) : 200 `{ cancelled: true, noshow: null, already_cancelled: true }`. Aucune écriture, aucun mail, aucune sanction, aucun appel à `notify_waitlist_for_free_seats` ; une ligne `console.log`.
- Le contrôle du propriétaire reste avant : 404 et 403 inchangés. `attended`, `no_show`, `excused` : 400 `ALREADY_CANCELLED`. `state_changed` : 409.
- Partie 2 (app, prochaine version) hors de ce lot : voir GYM-448.

## Banc (garde-fous exigés par Antoine)
1. Le lanceur lit la référence du projet visé et s'arrête avant toute écriture si ce n'est pas `buovgpokubrkejunmauq`. Jamais `fcjupgvmjkqztxtwymdb`.
2. Fixtures à identifiants fixes (UUID `d4320000-…` écrits dans le banc), créées par le banc : créneaux dédiés dans la salle Clone, lot de crédits dédié à r2, réservations de r2. Aucune ligne existante modifiée. Nettoyage idempotent, relançable seul (`--clean`), en plus du `trap`. La vérification de fin compte les lignes restantes sur ces identifiants et échoue si ce n'est pas zéro.
3. Les lots de r2 hors fixture (`credits_used` de chacun) sont relevés avant et après. Le banc échoue s'ils diffèrent une fois le nettoyage fait.
- Le « rouge avant » rejoue en SQL la séquence actuelle de `cancel-booking` : instructions autocommit séparées, valeurs lues gardées en table temporaire de session. C'est le même découpage que les appels supabase-js.
- Le test HTTP de double appui réel reste dans la recette. Il n'est pas déterministe : plusieurs passes.

## UI
Aucune.

## Questions ouvertes
- Aucune bloquante pour le lot 1. Lot 2 (ticket à créer avec GYM-394) : voir `plan.md`, section « Symétrie et lot 2 ».
