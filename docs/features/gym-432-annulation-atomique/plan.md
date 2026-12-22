# Plan — GYM-432 lot 1 : annulation membre atomique

**Spec** : `spec.md` · **Branche** : `nexxiastudio/gym-432-annulation-atomique` · **Créé le** : 21/12/2026 · PR vers `develop`. Rien en prod.

Toutes les tâches touchent l'argent : `[security]` partout. Chaque tâche est relue seule par `reviewer`, puis `security-auditor`. Staging uniquement (`buovgpokubrkejunmauq`).

Empreintes md5 de `pg_get_functiondef` AVANT (staging, 21/12) :
- `debit_credit_fifo` : `e1f503a3ffca0e7b8f715459afc95a17` (seule fonction existante redéfinie)
- Non modifiées, relevées pour contrôle en fin de lot : `create_booking_atomic` `24b3a814d7ab42ea8c09816de2a97cec` · `promote_waitlist_atomic` `5d37af739dfbc54be8feee2540610b1a` · `cancel_slot_atomic` `b040e5afd2200e9fe77d0c2be14ed131` · `mark_attendance_atomic` `20cce6e26a4ec1a3cf4d18f422ad16b9` · `waitlist_join_atomic` `3a2b2471d5a6f93870d4bece073bb766` · `reorder_waitlist` `8128e41c7c69ebb08b240a6728aa0f07` · `update_slot_bookings_count` `46e352fbe62f75baa15a47a9790a9177`
- `cancel-booking` déployée : v43, bundle identique au dépôt (diff du 21/12).
- Registre staging : dernière version `20261220140000`.

Repères fixes du banc : salle Clone `a0000000-0000-0000-0000-0000000005ba`, membre r2 `c1000000-0000-0000-0000-000000000003` (abonnement actif jusqu'au 14/03/2027, donc les débits passent par `debit_credit_fifo` direct, voir spec), activité payante « HIIT / Hyrox » `adb6b609-cd2c-405c-bb91-728e05b6a919`, activité gratuite « Running test » `2372024c-34d1-431b-8a48-66162dbd7653`, `late_cancel_hours = 2`. Fixtures : préfixe `d4320000-0000-0000-0000-…`.

## Tâches

- [x] **1. Banc mono-connexion (rouge)** [security]
  - Fichiers : `supabase/tests/gym432_cancel_booking_atomic.sql`, `supabase/tests/gym432_run.sh`.
  - Contenu : un bloc `DO`, fixtures créées DANS la transaction (créneaux à +3 j, +1 h, −1 j, gratuit ; lot dédié `credits_total 10, credits_used 2, expires_at now()+30 j`), conclu par `RAISE EXCEPTION 'RELEVE …'` (méthode GYM-443). Cas de la spec : d (déclencheur de test `BEFORE UPDATE` sur `bookings` qui lève quand le statut passe à `cancelled` sur la réservation de fixture ; appel dans un sous-bloc `BEGIN … EXCEPTION` ; relecture : `credits_used`, statut et `credit_refunded_at` inchangés), e, e', f1 à f6, g (`has_function_privilege` anon, authenticated, service_role ; `prosecdef` ; `proconfig` ; `obj_description`). Contrôle FIFO : le débit tombe sur le lot de fixture.
  - Lanceur `gym432_run.sh` sur le modèle de `gym411_l1_run.sh` : workdir forcé sur le staging, `BEGIN … ROLLBACK`, option `--avec-migration` qui joue le fichier de la tâche 3 dans la transaction.
  - Test d'abord : c'est la tâche. Rouge attendu : fonctions absentes (`cancel_booking_atomic`, `refund_booking_credit`, colonne `credit_refunded_at`).
  - Fini quand : rouge constaté sur le staging, relevé collé dans le compte rendu de tâche, rien ne persiste (registre et tables relus).

- [x] **2. Harnais de concurrence à deux connexions (rouge)** [security]
  - Fichiers : `supabase/tests/gym432_concurrence/run.sh`, `fixtures.sql`, `clean.sql`, `check.sql`, et un fichier par session : `a_avant_s1.sql`, `a_avant_s2.sql`, `a_apres_s1.sql`, `a_apres_s2.sql`, idem pour `b`, `c1` (deux ordres), `c2` (deux ordres).
  - Lanceur zsh, deux `supabase db query --workdir <staging forcé> --linked` lancés en parallèle. Session 1 : `BEGIN`, action, `pg_sleep(3)`, `COMMIT`. Session 2 : démarre 1 s après. Les relevés sont lus par `check.sql` après chaque scénario. Les fixtures sont remises à zéro entre deux scénarios.
  - « Avant » : rejoue la séquence actuelle de `cancel-booking` (`index.ts:79-181`) en instructions autocommit séparées, valeurs lues gardées en table temporaire de session, `pg_sleep` entre lecture et écriture. Rouge attendu : a = 2 crédits rendus ; b = un débit perdu ; c1, c2 = 2 remboursements.
  - « Après » : `cancel_booking_atomic` contre lui-même (a), contre `debit_credit_fifo` (b), contre `cancel_slot_atomic` (c1) et contre `mark_attendance_atomic(…, 'excused')` (c2), chacun dans les deux ordres. Rouge avant la tâche 3 (fonction absente). c2 accepte un 40P01 du perdant, noté au relevé. Cas ajouté (relecture cockpit) : `c2_deadlock`, où la session 1 prend la réservation par `mark_attendance_atomic` et la session 2 le créneau par `cancel_booking_atomic`, avec `pg_sleep` pour forcer le croisement. On attend un 40P01 sur l'une des deux, aucune écriture du perdant, puis un second `cancel_booking_atomic` rejoué par le banc qui rend un résultat propre (`cancelled` ou `not_cancellable`), avec un seul remboursement au total.
  - Garde-fous (exigés par Antoine) :
    1. avant toute écriture, lecture de la référence du projet visé (fichier `project-ref` du workdir forcé, et `select current_database()` plus une ligne témoin du staging) : arrêt si ce n'est pas `buovgpokubrkejunmauq`. Aucun chemin vers `fcjupgvmjkqztxtwymdb` ;
    2. fixtures à UUID fixes, créées par `fixtures.sql` (`INSERT`, jamais `UPDATE` d'une ligne existante). `clean.sql` est idempotent et relançable seul (`run.sh --clean`), appelé aussi par `trap`. `check.sql` final compte les lignes restantes sur ces UUID (`bookings`, `time_slots`, `member_credits`, `penalties`) : échec si ce n'est pas 0 ;
    3. `credits_used` de chaque lot de r2 hors fixture, et nombre de réservations de r2 hors fixture, relevés avant et après : échec s'ils diffèrent après nettoyage.
  - Aucune nouvelle dépendance.
  - Fini quand : « avant » rouge sur a, b, c1, c2, relevés collés ; « après » en échec (fonction absente) ; nettoyage vérifié à 0 ligne et lots de r2 inchangés.

- [x] **3. Migration** [security]
  - Fichier : `supabase/migrations/20261221120000_gym432_cancel_booking_atomic.sql`.
  - `ALTER TABLE bookings ADD COLUMN credit_refunded_at timestamptz NULL` (+ COMMENT de colonne). Pas de rattrapage.
  - `refund_booking_credit(p_booking_id uuid) RETURNS jsonb` : `SELECT … FOR UPDATE` de la réservation. `nothing_to_refund` si `debited_credit_id` est NULL, `already_refunded` si `credit_refunded_at` est posé. Sinon `UPDATE member_credits SET credits_used = credits_used - 1, updated_at = now() WHERE id = debited_credit_id AND member_id = b.member_id AND gym_id = b.gym_id AND credits_used > 0`. Une ligne touchée : `credit_refunded_at = now()`, retour `refunded`. Zéro ligne : `credit_line_missing`, rien n'est posé. Aucune décision d'éligibilité : c'est l'appelant qui décide.
  - `cancel_booking_atomic(p_booking_id uuid, p_member_id uuid, p_expected_status text) RETURNS jsonb` : contrat de la spec. Lecture sans verrou de `slot_id`, `member_id` (`BOOKING_NOT_FOUND`, `FORBIDDEN` avant tout verrou). Puis `time_slots FOR UPDATE` (`SLOT_NOT_FOUND`), `is_free` (activité filtrée sur la salle du créneau), relecture `bookings FOR UPDATE`, contrôle du statut (`not_cancellable` / `state_changed`). Puis règle tardive (`noshow_rules`, 2 par défaut), `refund_booking_credit` si éligible, passage en `cancelled` (mêmes colonnes qu'aujourd'hui), `reorder_waitlist` sur la branche file.
  - `debit_credit_fifo` : `CREATE OR REPLACE` depuis le corps DÉPLOYÉ (md5 ci-dessus). Seul ajout : `credit_refunded_at = NULL` dans son `UPDATE bookings`.
  - Pour les trois fonctions : `SECURITY DEFINER`, `SET search_path = public`, `REVOKE ALL … FROM PUBLIC`, `FROM anon`, `FROM authenticated`, `GRANT EXECUTE … TO service_role`, COMMENT. En-tête : décisions, ordre des verrous, convention du lien, rappel registre GYM-361.
  - Application sur le STAGING seulement : `supabase db query --workdir <staging forcé> --linked` avec `BEGIN`, fichier, `INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261221120000', 'gym432_cancel_booking_atomic')`, `COMMIT`. Jamais `apply_migration` du MCP, jamais `supabase db push`. Registre relu.
  - Test : bancs des tâches 1 (`--avec-migration` d'abord, puis après application) et 2 (« après »).
  - Fini quand : banc 1 vert, banc 2 « après » vert sur a, b, c1, c2 (deux ordres), nettoyage à 0 ; md5 après relevés (`debit_credit_fifo` changé, les 7 autres identiques).

- [x] **4. `cancel-booking` : un seul appel RPC** [security]
  - Fichiers : `supabase/functions/cancel-booking/logic.ts`, `logic_test.ts`, `index.ts`, `supabase/functions/_shared/rpc_callsites_test.ts`.
  - `logic.ts` : retirer `runCreditRefund` et `RefundDeps`. Ajouter `callCancelWithDeadlockRetry(call)`, qui rejoue l'appel injecté UNE seule fois si l'erreur porte le code `40P01` et renvoie le second résultat. Un second 40P01 remonte tel quel (500 `UPDATE_FAILED`). Toute autre erreur n'est pas rejouée. Ajouter `refundAnomaly(result)`, qui renvoie le message à journaliser quand `refund_result = 'credit_line_missing'` (`booking_id` et `gym_id` seulement, jamais le membre). `index.ts` l'écrit en `console.error`. Ajouter `buildCancelBookingRpcParams({ bookingId, memberId, expectedStatus })` (`expectedStatus` typé `'confirmed' | 'waitlisted'`, venu de la lecture serveur). Ajouter `decideCancelRpcOutcome(data, error)`, qui applique la table HTTP de la spec (`not_cancellable` → 400 `ALREADY_CANCELLED`, `state_changed` → 409 `BOOKING_STATE_CHANGED`, exceptions connues → même code, le reste → 500 `UPDATE_FAILED`). `decideWaitlistLeave` est retirée si plus appelée. `ownershipError` et `shouldApplyPenalty` sont gardées.
  - `index.ts` : auth et corps inchangés. Lecture serveur `id, member_id, status` → `ownershipError` → statut hors confirmed/waitlisted → 400 `ALREADY_CANCELLED` → `admin.rpc('cancel_booking_atomic', buildCancelBookingRpcParams(…))` → issue. File : `{ cancelled: true, noshow: null }`, rien d'autre (le `reorder_waitlist` est fait en SQL). Confirmée : sanction (`shouldApplyPenalty` sur `is_late_cancel`, `slot_passed`, `is_free` du RETOUR), `notify_waitlist_for_free_seats`, emails (libellés : `readSlotForBooking` pour le nom de l'activité et le coach, affichage seulement ; `late_cancel_hours` du retour). Supprimer la lecture de `noshow_rules`, le calcul horaire, `readCredit`, `setCreditUsed`, `clearDebitedCredit` et les deux UPDATE. Corriger le commentaire périmé `notify_next_in_waitlist`.
  - `rpc_callsites_test.ts` : ajouter `cancel_booking_atomic` à `RPCS`, `buildCancelBookingRpcParams(` à `ALLOWED`.
  - Test d'abord (`logic_test.ts`) : paramètres construits sans champ venu du corps ; chaque ligne de la table HTTP ; 40P01 puis succès = un seul rejeu et réponse du second appel ; 40P01 puis `not_cancellable` = 400 `ALREADY_CANCELLED` ; 40P01 deux fois = 500 `UPDATE_FAILED` après exactement deux appels ; autre erreur = un seul appel ; `credit_line_missing` = message avec `booking_id` et `gym_id`, sans `member_id` ; `refunded` = aucun message ; `shouldApplyPenalty` alimenté par le retour (gratuit tardif sans pénalité, payant tardif avec) ; plus aucun export `runCreditRefund`.
  - Fini quand : `cd supabase/functions && deno test --no-check --allow-read` vert, `deno check supabase/functions/cancel-booking/index.ts` sans nouvelle erreur.

- [x] **5. Types du dashboard** [security]
  - Fichier : `apps/dashboard/src/types/database.ts`, régénéré depuis le staging (`generate_typescript_types` du MCP sur `buovgpokubrkejunmauq`) après la tâche 3.
  - Fini quand : diff limité à `credit_refunded_at` et aux deux fonctions (sinon, signaler la dérive avant de committer) ; `cd apps/dashboard && npx tsc --noEmit` vert.

- [x] **6. Staging : déploiement, double appui réel, recette** [security]
  - Déployer `cancel-booking` sur `buovgpokubrkejunmauq` seulement, après relecture de la tâche 4.
  - Script `supabase/tests/gym432_concurrence/http_double_tap.mjs`, sans dépendance. Il lit les identifiants par `node --env-file=apps/dashboard/.env.test` sans les afficher, vérifie que le compte connecté est r2 (booléen), et réutilise les fixtures et garde-fous de la tâche 2. À chaque passe : réservation de fixture de r2 confirmée, puis débit RÉEL par `debit_credit_fifo` (vérifié sur le lot de fixture, `credits_used` relevé), puis deux `cancel-booking` en parallèle. On attend un 200 et un 400 `ALREADY_CANCELLED`, et `credits_used` du lot de fixture = relevé − 1 exactement. La réservation est remise à zéro entre deux passes. **Non déterministe** : 10 passes, toutes vertes exigées. Rouge attendu sur v43 au moins une fois (relevé avant déploiement).
  - `cd apps/dashboard && npm run test:rls` vert. `/qa gym-432-annulation-atomique` : scénarios 1 à 5 de la spec.
  - Fini quand : 10/10 passes, `test:rls` vert, recette verte, nettoyage à 0, lots de r2 inchangés, md5 de fin relevés.

- [x] **7. Avenant GYM-448 : annulation déjà faite = 200** [security]
  - Fichiers : `supabase/functions/cancel-booking/{logic.ts,logic_test.ts,index.ts}`, `supabase/tests/gym432_concurrence/http_double_tap.mjs`. Aucun SQL, aucune migration.
  - Tests d'abord : `cancelled` à la lecture serveur ou `not_cancellable` avec `current_status = 'cancelled'` donnent 200 `{ cancelled: true, noshow: null, already_cancelled: true }` ; `attended`, `no_show`, `excused` restent 400 `ALREADY_CANCELLED` ; `state_changed` reste 409 ; `ownershipError` reste avant (404, 403).
  - Sur ce chemin : aucune écriture, aucun mail, aucune sanction, aucun `notify_waitlist_for_free_seats`, une ligne `console.log`.
  - Double appui HTTP : deux 200 dont exactement un `already_cancelled`, un crédit rendu sur le lot de fixture, 10 passes.
  - Staging seulement : déploiement de `cancel-booking`, 10 passes, `test:rls`, suite Deno. Reviewer puis security-auditor.

## Symétrie (règle 2 de la constitution)
- **Débit ↔ remboursement** : `debit_credit_fifo` (verrou du lot, `+1`, pose `debited_credit_id`, et désormais `credit_refunded_at = NULL`) ↔ `refund_booking_credit` (verrou de la réservation, `−1` relatif gardé par membre, salle et `> 0`, pose `credit_refunded_at`). Un débit ouvre exactement un droit à remboursement, un remboursement le ferme.
- **Création ↔ annulation** : `create_booking_atomic` (créneau, puis réservation, puis lot) ↔ `cancel_booking_atomic` (même ordre). Statut contrôlé sous verrou des deux côtés.
- **Réservation ↔ promotion de file** : `promote_waitlist_atomic` verrouille le créneau, puis la réservation. `cancel_booking_atomic` aussi, et refuse (`state_changed`) une sortie de file devenue confirmée. La promotion ne peut donc pas être annulée par erreur comme « a quitté la file », et une sortie de file ne débite ni ne rembourse.

## Lot 2 (ticket à créer, avec GYM-394) : ce qu'il devra aligner
1. `cancel_slot_atomic` : rembourser par `refund_booking_credit`. Aujourd'hui, c'est `GREATEST(credits_used - 1, 0)` sans garde membre/salle ni `credit_refunded_at`.
2. `mark_attendance_atomic` : verrou du créneau EN TÊTE. Cela supprime l'interblocage 40P01 à la source : avec `cancel_booking_atomic`, il est couvert au lot 1 par la relance unique de `cancel-booking` ; avec `cancel_slot_atomic`, il est préexistant et non couvert. La relance pourra rester en filet. Excusé : `refund_booking_credit`. Retour d'excusé vers présent ou absent : redébit qui remet `credit_refunded_at` à NULL (aujourd'hui `LEAST(+1, total)` direct).
3. Réactivations (`create_booking_atomic`, `waitlist_join_atomic`, promotion gratuite ou sous abonnement) : `credit_refunded_at = NULL` avec `debited_credit_id = NULL`.
4. `_shared/gym-booking-cancel.ts` (GYM-394) : passer par `cancel_booking_atomic` ou une variante gérant, pour un seul chemin d'annulation.
5. Rattrapage : `credit_refunded_at` sur les réservations annulées dans les délais avec lien, après relecture prod (aucune trace aujourd'hui, `debited_credit_id` était vidé).
6. `adjust-credits` et les ajustements manuels : relire contre la convention `credit_refunded_at`.

## Relevé du 21/12 (tâches 1 à 3)
- Migration appliquée sur le STAGING le 21/12 (script d'application : transaction unique, `lock_timeout` 3 s, md5 avant vérifié, contrôles ACL/surcharges/propriétaire, INSERT `(20261221120000, gym432_cancel_booking_atomic)` au registre). Registre relu. Prod : rien.
- md5 APRÈS : `debit_credit_fifo` `b9b48aee000ed36502a644d525708b2d` (changé) · `cancel_booking_atomic` `9aefaf5ca7fd6dc670372643e40a8050` · `refund_booking_credit` `5e3efce1f33ce7d277f6908358626992` · les 7 autres identiques aux empreintes AVANT.
- Banc 1 : 35/35. Banc 2 : sondes OK, 4 « avant » rouges (défauts reproduits), 8 « après » OK (a, b deux ordres, c1 deux ordres, c2 deux ordres, c2_deadlock avec 40P01 réel puis rejeu `not_cancellable`). Nettoyage à 0, lots, réservations et profil de r2 inchangés.
- Ajouts issus des relectures : garde salle du créneau = salle de la réservation (`SLOT_NOT_FOUND`), cours gratuit débité remboursé (GYM-443), contrat de retour de `refund_booking_credit`.
- `supabase db lint` : rien sur les fonctions du lot (erreurs préexistantes sur `encrypt_medical` / `decrypt_medical`, hors lot).

## Relevé du 21/12 (tâches 4 à 6)
- cancel-booking : un seul appel `cancel_booking_atomic` (paramètres serveur : `p_member_id` = JWT, `p_expected_status` = lecture serveur), relance unique sur 40P01 journalisée, erreurs Postgres jamais renvoyées brutes, `credit_line_missing` journalisé sans le membre. Reviewer OK, security-auditor OK, relecture cockpit OK sur f1cee78.
- Staging : cancel-booking v43 → v44 (cette branche). Prod : rien.
- Double appui HTTP réel (débit `debit_credit_fifo` sur le lot de fixture, 2 POST simultanés, JWT de r2) : v43 0/10 (deux 200 à chaque passe, deux crédits rendus 7 fois sur 10) ; v44 10/10 (200 + 400 `ALREADY_CANCELLED`, delta −1, remboursé). Nettoyage à 0, empreintes de r2 identiques.
- Banc 2 rendu indépendant de la latence de l'API (`g_tenir`) : deux lancements 14/14.
- `test:rls` 36/36. Suite Deno 384/384. `tsc -b` du dashboard OK.
- Recette `/qa` : 8/8 PASS (`qa-report.md`).
- Hors lot, remonté au cockpit : `apply_noshow_penalty` reçoit `profile.gym_id` et non la salle de la réservation (préexistant, GYM-409) ; corps de cancel-booking sans zod (préexistant).

## Relevé du 22/12 (tâche 7, GYM-448)
- Reviewer OK (remarques non bloquantes appliquées en 4ec9970), security-auditor OK.
- Staging : cancel-booking v44 → v45 (branche gym-448). Prod : rien.
- Double appui HTTP : avant (v44) 0/2, 200 + 400 `ALREADY_CANCELLED` ; après (v45) 10/10, 200 + 200 `already_cancelled`, delta −1, remboursé. Nettoyage à 0, empreintes de r2 identiques.
- Lanceur `http_run.sh` : liaison IPv4 du dossier temporaire (`supabase link`), réseau sans IPv6.
- `test:rls` 36/36. Suite Deno 391/391.

## Corrections QA

## Terminé
