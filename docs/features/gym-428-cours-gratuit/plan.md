# Plan — GYM-428 Cours gratuit

**Spec** : `spec.md` · **Branche** : `feature/gym-428-cours-gratuit` · **Créé le** : 16/12/2026 · **Échéance** : staging 21/12, prod 22/12 (GO d'Antoine)

Règles du lot :
- Corps SQL repris de `pg_get_functiondef` sur le STAGING (lu le 16/12), jamais du dernier fichier de migration. Relire juste avant d'écrire.
- Chaque migration RPC : `CREATE OR REPLACE` (ou `DROP` + `CREATE` si la signature change), ACL rejouée : `REVOKE ALL … FROM PUBLIC`, `FROM anon`, `FROM authenticated`, `GRANT EXECUTE … TO service_role`.
- Tests SQL : banc transactionnel `supabase/tests/gym428_cours_gratuit.sql` (BEGIN … ROLLBACK), pratique du dépôt (cf. `gym_booking_quota.sql`). Avant fusion, le banc est joué sur le staging en rejouant la migration DANS la transaction (rien ne persiste) ; après fusion dans `develop`, il est rejoué contre les migrations appliquées. Jamais sur la prod. Exception à `.claude/rules/tests.md` validée par le cockpit pour ce lot.
- Migrations : appliquées au staging APRÈS fusion de la PR dans `develop` et `git pull` (CLAUDE.md, workflow 7). Tests TS : `deno test --no-check` sur la logique pure, client mocké.
- Aucune nouvelle dépendance.
- Tâches [security] relues une par une : reviewer puis security-auditor.

## Tâches

- [x] **1. Ajouter `activities.is_free`** [security]
  - Fichiers : `supabase/migrations/20261217100000_gym428_add_activities_is_free.sql`, `supabase/tests/gym428_cours_gratuit.sql` (création du banc, section 1)
  - Contenu : `ALTER TABLE public.activities ADD COLUMN IF NOT EXISTS is_free boolean NOT NULL DEFAULT false;` + commentaire de colonne. Modèle : `20260815090000_gym229_activity_requires_coach.sql`.
  - Test d'abord (banc) : « la colonne existe, NOT NULL, défaut false » ; « toutes les activités existantes valent false » ; « un membre (rôle authenticated, autre salle) ne peut pas modifier is_free ».
  - Fini quand : banc vert sur staging (migration rejouée dans la transaction).

- [x] **2. `create_booking_atomic` : branche gratuite sous verrou** [security]
  - Fichiers : `supabase/migrations/20261217110000_gym428_create_booking_atomic_free.sql`, banc section 2
  - Contenu : nouveau paramètre `p_expect_free boolean DEFAULT false` (7 paramètres : `DROP` de la signature à 6, appels nommés compatibles). Après le `FOR UPDATE` sur `time_slots`, lire `activities.is_free`. Si `p_expect_free AND NOT v_is_free` → `RETURN {status:'not_free'}` avant toute écriture. Si gratuit : pas de `debit_credit_fifo`, `debited_credit_id = NULL` en réactivation, retour `credit_debited:false, free:true`. Payant : corps inchangé.
  - Test d'abord : « gratuit sans droits : confirmé, aucun débit » ; « gratuit avec crédits : credits_used inchangé » ; « réactivation d'une ligne avec debited_credit_id : remis à NULL » ; « p_expect_free sur un cours payant : not_free, aucune ligne » ; « payant sans abonnement : débite (non-régression) » ; « payant sans crédit : NO_CREDIT » ; « anon et authenticated n'ont pas EXECUTE ».
  - Fini quand : banc vert sur staging.

- [x] **3. `promote_waitlist_atomic` : promotion gratuite sans débit ni plafond** [security]
  - Fichiers : `supabase/migrations/20261217120000_gym428_promote_waitlist_free.sql`, banc section 3
  - Contenu : après le verrou du créneau, lire `is_free`. Si gratuit : sauter le plafond `BOOKING_LIMIT_REACHED` (Q1) et le débit, `debited_credit_id = NULL`, retour `credit_debited:false`. Payant : le comptage du plafond exclut les réservations dont l'activité est gratuite (Q1).
  - Test d'abord : « promotion gratuite d'un membre sans droits : promoted, aucun débit » ; « promotion gratuite au plafond : promoted » ; « promotion payante d'un membre dont les seules réservations à venir sont gratuites : non bloquée par le plafond » ; « promotion payante sans crédit : skipped NO_CREDIT (non-régression) ».
  - Fini quand : banc vert. Q1 validée.

- [x] **4. `mark_attendance_atomic` : no-show gratuit sans pénalité** [security]
  - Fichiers : `supabase/migrations/20261217130000_gym428_mark_attendance_free.sql`, banc section 4
  - Contenu : lire `is_free` via `time_slots`. Gratuit et `no_show` : pas d'incrément de `noshow_count`, pas de `penalties`, `penalty` reste NULL et le retour `updated` porte la clé `free`. Gratuit et retour depuis `no_show` : pas de décrément. Branches crédit inchangées (pilotées par `debited_credit_id`).
  - Test d'abord : « no-show gratuit : compteur et penalties inchangés » ; « no_show → attended gratuit : compteur inchangé » ; « no-show payant : pénalité créée (non-régression) ».
  - Fini quand : banc vert.

- [x] **4 bis. `reset_noshow_counters` : les cours gratuits n'ancrent pas la remise à zéro** [security]
  - Fichiers : `supabase/migrations/20261217140000_gym428_reset_noshow_free.sql`, banc section 5
  - Contenu : `last_incident` exclut les réservations dont l'activité est gratuite (`LEFT JOIN activities` filtré sur la salle du créneau, `(no_show OR is_late_cancel) AND NOT COALESCE(is_free, false)`). `eligible` et `updated` inchangés, ACL rejouées. Sinon un no-show gratuit repousserait la remise à zéro, contre la décision « pas de pénalité sur un cours gratuit ».
  - Test d'abord : « no_show payant ancien + no_show gratuit récent : compteur remis à 0 » ; « no_show payant récent (témoin) : compteur conservé » ; « annulation tardive gratuite récente : compteur remis à 0 ».
  - Fini quand : banc vert (la fonction agit sur toutes les salles, annulé par le ROLLBACK).

- [x] **5. Gardes partagées : lecture du caractère gratuit et plafond** [security]
  - Fichiers : `supabase/functions/_shared/booking-guards.ts`, `supabase/functions/_shared/booking-guards_test.ts`
  - Contenu : `readSlotForBooking(admin, slotId)` → `{ slot, isFree }` (jointure `activities(is_free)`, filtre `gym_id` conservé par l'appelant) ; fonction pure `bookingGuardsFor({ isFree })` → liste des gardes à appliquer (`suspended`, `maxBookings`, `accessRights` sautées si gratuit ; `phone`, `duplicate` gardées). `countFutureConfirmedBookings` exclut les réservations dont l'activité est gratuite (Q1).
  - Test d'abord : « un cours gratuit saute SUSPENDED, plafond et droits » ; « un cours gratuit garde téléphone et doublon » ; « un cours payant garde toutes les gardes » ; test du filtre de comptage avec client mocké.
  - Fini quand : `deno test --no-check supabase/functions/_shared/booking-guards_test.ts` vert, `deno check` des appelants vert.

- [x] **6. `create-booking`** [security]
  - Fichiers : `supabase/functions/create-booking/index.ts`
  - Contenu : lire le créneau (et `is_free`) AVANT la garde SUSPENDED ; appliquer `bookingGuardsFor` ; passer `p_expect_free: isFree` ; `not_free` → 409 `FREE_STATUS_CHANGED`. Ordre et codes des gardes payantes inchangés.
  - Test d'abord : extraction de la décision dans une fonction pure testée (`create-booking/logic.ts` + `logic_test.ts`) : « suspendu + gratuit → RPC appelée avec p_expect_free » ; « suspendu + payant → 403 SUSPENDED » ; « sans droits + payant → 402 PAYMENT_REQUIRED ».
  - Fini quand : tests verts, `deno check` vert.

- [x] **6 bis. `confirm-waitlist`** [security]
  - Fichiers : `supabase/functions/confirm-waitlist/index.ts` (+ logique pure testée)
  - Contenu : lire `is_free` de l'activité du créneau (filtre salle). Gratuit : appeler `promote_waitlist_atomic` avec `p_expect_free: true` et mapper `{status:'not_free'}` → 409 `FREE_STATUS_CHANGED`. Payant : refuser un membre suspendu (403 `SUSPENDED`) avant la RPC. Invariant : gardes sautées ⇒ `p_expect_free === true`. La RPC garde aussi `WRONG_GYM` côté base. Retours : 403 `SUSPENDED` sur un cours payant ; 403 `FORBIDDEN` pour un compte supprimé ou une autre salle active ; 503 `PROFILE_UNAVAILABLE` ; 410 `WAITLIST_EXPIRED` renvoyé par la RPC, sans annulation (c'est le cron qui annule) ; 404 `BOOKING_NOT_FOUND` ; 403 `WRONG_GYM` ; 409 `FREE_STATUS_CHANGED` ; dans la branche d'expiration, 0 ligne touchée donne 400 `NOT_WAITLISTED` si la réservation est confirmée, 410 si elle est annulée. Si le profil est illisible : 503 `PROFILE_UNAVAILABLE`.
  - Test d'abord (deno) : « gratuit + suspendu → RPC appelée avec p_expect_free: true » ; « payant + suspendu → 403 SUSPENDED, RPC non appelée » ; « not_free → 409 FREE_STATUS_CHANGED ».
  - Fini quand : tests verts, `deno check` vert.

- [x] **7. `admin-book-member`** [security]
  - Fichiers : `supabase/functions/admin-book-member/index.ts` (+ réutilisation de la logique de la tâche 6)
  - Contenu : même traitement ; GARDE 2 après lecture du créneau ; `p_allow_overbook` inchangé.
  - Test d'abord : mêmes trois cas côté gérant.
  - Fini quand : tests verts, `deno check` vert.

- [x] **8. `mark-attendance` walk-in** [security]
  - Fichiers : `supabase/functions/mark-attendance/index.ts`
  - Contenu : lire `is_free` ; si gratuit, pas de 402 `NO_CREDIT` côté fonction et `p_expect_free: true` ; la RPC ne débite pas.
  - Test d'abord : logique pure « walk-in gratuit sans droits → RPC appelée, pas de 402 ».
  - Fini quand : tests verts.

- [x] **9. `cancel-booking` : pas de pénalité tardive sur un cours gratuit** [security]
  - Fichiers : `supabase/functions/cancel-booking/index.ts`
  - Contenu : lire `activities(is_free)` avec le créneau (select existant l.~108) ; si gratuit, ne pas appeler `apply_noshow_penalty` (Q2). Remboursement : piloté par `debited_credit_id`. `is_late_cancel` reste fidèle aux faits (true) ; seule `apply_noshow_penalty` est sautée sur un cours gratuit (la remise à zéro l'ignore côté serveur, voir 4 bis). Règle de remboursement sur un cours gratuit : le remboursement ciblé par `debited_credit_id` est gardé (par symétrie avec `mark_attendance` excused et `cancel_slot_atomic` ; cas légitime : cours payant débité, passé en gratuit, annulé tôt), avec les conditions d'un cours payant (aucun remboursement en annulation tardive, en liste d'attente, créneau passé ou abonnement actif) ; seul le repli legacy LIFO est bloqué. La ligne « annulation tardive » de l'email n'apparaît que si un avertissement séparé est réellement parti, soit `noshowResult?.level` égal à `warning` ou `suspension` (pas si la RPC est en erreur ni sous le 1er seuil).
  - Test d'abord : logique pure « annulation tardive gratuite → aucune pénalité » ; « annulation tardive payante → pénalité (non-régression) ».
  - Fini quand : tests verts.

- [x] **10. `admin-stop-subscription` : garder les réservations gratuites** [security]
  - Fichiers : `supabase/functions/admin-stop-subscription/index.ts`, `logic.ts`, `logic_test.ts`
  - Contenu : `lireReservations` sélectionne `activities(name, is_free)` (écart assumé : les activités sont lues à part, avec un filtre de salle, et non par l'embed `activities(name, is_free)`, pour qu'une erreur de lecture donne « tout annulé, avec console.error » et non une 500) ; `BookingCandidate.is_free` ; `bookingsToCancel` exclut `is_free = true`.
  - Test d'abord : « une réservation gratuite après la date de fin n'est pas annulée » ; « une réservation sous abonnement après la date de fin est annulée (non-régression) ».
  - Fini quand : `deno test --no-check` de `logic_test.ts` et `handler_test.ts` verts.

- [x] **11. Dashboard : case et repère** (terminée 17/12, PR #405, fusion 48abcd0 ; pas [security] : écrit via la policy existante, aucune logique serveur)
  - Fichiers : `apps/dashboard/src/types/database.ts` (régénéré depuis le staging), `hooks/useMemberDiscipline.ts` (`lastNoShowAt`, ~l.156 : aligné sur le serveur, no_show OU is_late_cancel, activités payantes seulement ; l'avertissement de la modale (Q4) mentionne aussi les incidents passés), `hooks/useActivities.ts`, `components/settings/ActivityModal.tsx`, `hooks/usePlanning.ts`, `lib/edgeErrors.ts`, `components/planning/SlotCard.tsx`, `MobileDayList.tsx`, `SlotDrawer.tsx`, `locales/fr.json`, `locales/en.json`
  - Contenu : case « Cours gratuit (0 crédit) » (modèle `requiresCoach`) ; avertissement à chaque changement de la case en édition, réservations à venir ou non, car il couvre aussi les incidents passés (Q4) ; pastille « Gratuit » sur le créneau ; ajouter `FREE_STATUS_CHANGED` à `KNOWN_EDGE_ERROR_CODES` (`apps/dashboard/src/lib/edgeErrors.ts`, ~l.113) avec les clés `edge_errors.FREE_STATUS_CHANGED` en fr et en en (texte sans tiret long) ; skill `nexxia-design`, thème existant, pas de tiret long.
  - Test d'abord : `apps/dashboard/src/tests/gym428-activity-free.test.ts` (tsx) sur le mapping `useActivities` (is_free lu et écrit) et sur le libellé de pastille.
  - Fini quand : test vert, `npm run build` vert dans `apps/dashboard`.

- [x] **12. Recette et déploiement staging** (terminée 17/12, PR #407, fusion 3e3f174)
  - Fichiers : `docs/recettes/gym-428-cours-gratuit.md`
  - Contenu : ordre de déploiement staging après fusion de la PR dans `develop` et `git pull` : migrations 1 → 4 bis, soit 20261217100000 → 20261217140000 (staging uniquement), puis fonctions `confirm-waitlist` (tâche 6 bis, avant `create-booking` ou en même temps), `create-booking` (6), `admin-book-member` (7), `mark-attendance` (8), `cancel-booking` (9), `admin-stop-subscription` (10). Les migrations précèdent les fonctions (le paramètre `p_expect_free` a un défaut, l'ancien code reste compatible). Prod : uniquement sur GO d'Antoine, le 22/12.
  - Avant d'appliquer chaque migration, sur la base cible : `SELECT oid::regprocedure FROM pg_proc WHERE proname = 'create_booking_atomic';` (exactement une ligne attendue) ; idem pour `promote_waitlist_atomic` (une seule surcharge, `(uuid)`) et `mark_attendance_atomic`. Après application : relire `obj_description` de la fonction (le commentaire déployé doit être conservé, phrase GYM-428 ajoutée).
  - Recette du reset, avec les 3 cas 61, 62 et 63 du banc (non jouables : l'appel manuel écrit pour de bon dans toutes les salles du staging, équivalent du passage quotidien du cron) : après application de la migration 4 bis sur le staging, avec un membre de test de 5ba à `noshow_count` 1, un no_show payant ancien (créneau à plus de `reset_after_days` jours) et un no_show gratuit récent : lancer `reset_noshow_counters()` et vérifier que son compteur passe à 0 ; avec un no_show payant récent à la place (cas 62), il reste à 1 ; avec une annulation tardive gratuite récente à la place du no_show gratuit (cas 63), il passe à 0.
  - Tests des fonctions, commande unique (depuis la racine du dépôt) : `cd supabase/functions && deno test --no-check --allow-read` (340 tests, tous les `*_test.ts` du dossier, dont `_shared/rpc_callsites_test.ts` qui lit les sources). Puis `deno check <fonction>/index.ts` pour chaque fonction modifiée.
  - Recette : double appel de `confirm-waitlist` (deux requêtes parallèles) sur la même réservation d'un cours payant, puis vérifier qu'un seul crédit a été débité (`credits_used` +1, `debited_credit_id` cohérent).
  - Recette : « quitter la liste d'attente pendant une promotion » : non reproductible à la main (fenêtre de quelques millisecondes entre la promotion et l'annulation) ; couvert par le test unitaire `decideWaitlistLeave` (0 ligne touchée, 409 `BOOKING_STATE_CHANGED`).
  - Fini quand : `/qa gym-428-cours-gratuit` vert sur les scénarios a à h.

## Dépendances
1 → 2, 3, 4 → 5 → 6, 7, 8 · 9, 10 après 1 · 11 après 1 · 12 en dernier.

## Corrections QA

## Terminé
- 16/12 : tâches 1 à 10, serveur et gardes (PR #403, fusion a3cf2f1).
- 17/12 : tâche 11, dashboard, repère « Gratuit » sur grille, mois, liste mobile et tiroir (PR #405, fusion 48abcd0 ; types régénérés 0e0bb44).
- 17/12 : tâche 12, recette staging 12 PASS, h PASS au second passage, cas 61 à 63 exclus (PR #407, fusion 3e3f174). Prod du lot 1 : 22/12, sur GO.
