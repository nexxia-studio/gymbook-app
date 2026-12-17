# Plan — GYM-435 Cours gratuit, app membre (lot 2)

**Spec** : `spec.md` · **Branche** : `feature/gym-435-cours-gratuit-mobile` · **Créé le** : 17/12/2026
**Worktree** : `/Users/Nexxia./gymbook-app-gym435`. Ne jamais toucher `apps/dashboard`.

Tests : scripts à corps de module, `cd apps/mobile && npx tsx tests/<nom>.test.ts` (modèle `tests/telephone.test.ts`, helper `check`). Contrôle de type : `cd apps/mobile && npx tsc --noEmit` (seul contrôle mobile en CI). Aucune nouvelle dépendance.
Tâches UI (4, 5) : skill `nexxia-design`, jetons de `useTheme()` uniquement.

## Tâches
- [ ] **1. Logique pure du cours gratuit**
  - Fichiers : `apps/mobile/lib/freeCourse.ts`, `apps/mobile/tests/coursGratuit.test.ts`
  - Contenu : `isFreeActivity(act)` (`act?.is_free === true`, clé absente ou null → false) ; `suspensionWaived(isFree, suspendedUntil, now)` ; `freeNoticeColors(tokens)` (fond `melange(accent, background, 0.15)`, encre `onBackground` si ≥ 4,5:1, sinon fond `surface`) via `lib/theme/contrast.ts`.
  - Test d'abord : « traite comme payante une activité sans colonne is_free », « montre la levée de suspension seulement si gratuit et suspension future », « garde une encre lisible sur l'encart pour un accent clair et un accent sombre ».
  - Fini quand : test vert, `tsc` vert.

- [ ] **2. Lire is_free avec repli**
  - Fichiers : `apps/mobile/hooks/useSchedule.ts` (`activities(*)`, `ScheduleSlot.isFree`), `apps/mobile/app/session/[id].tsx` (select l.184 : `activities(*)`, état `isFree`)
  - Test : `coursGratuit.test.ts` étendu, mappage d'une ligne `time_slots` avec et sans `is_free` (extraire le mappage de `useSchedule` en fonction exportée si nécessaire).
  - Fini quand : aucune chaîne de select ne nomme `is_free` ; `tsc` vert.

- [ ] **3. Textes FR et EN**
  - Fichiers : `apps/mobile/locales/fr.json`, `apps/mobile/locales/en.json`, `apps/mobile/tests/textesCoursGratuit.test.ts`
  - Clés `free_course.*` : pastille, libellé lecteur d'écran, bouton info, titre et trois lignes du panneau, « J'ai compris », tarif, encart, bouton réserver, levée de suspension, messages FREE_STATUS_CHANGED / BOOKING_STATE_CHANGED / SUSPENDED (confirmation) / PROFILE_UNAVAILABLE. Textes FR exacts du ticket.
  - Test d'abord : « chaque clé free_course existe en fr et en en », « aucun texte free_course ne contient de tiret long ».
  - Fini quand : test vert.

- [ ] **4. Planning : pastille, bouton info, panneau**
  - Fichiers : `apps/mobile/components/schedule/FreeBadge.tsx`, `apps/mobile/components/schedule/FreeCourseSheet.tsx` (Modal du bas, modèle `FilterSheet`), `apps/mobile/components/schedule/SlotListCard.tsx`, `apps/mobile/app/(tabs)/schedule.tsx`
  - Pastille `accent`/`onAccent`, `accessibilityLabel`. Bouton info : `accessibilityRole="button"`, label, 44×44 minimum. Le toucher de la carte ouvre toujours la fiche.
  - Test : pas de cadre de rendu dans le dépôt → vérification `tsc` + contrôle visuel sur le build staging (scénario a).
  - Fini quand : `tsc` vert ; cours payant strictement inchangé.

- [ ] **5. Fiche du cours : variante D et message de suspension**
  - Fichiers : `apps/mobile/app/session/[id].tsx`, `apps/mobile/components/session/FreeCourseNotice.tsx` (+ `SessionInfo.tsx` si la ligne tarif y vit)
  - Pastille au-dessus du titre, ligne tarif, encart (`freeNoticeColors`), titre du bouton principal, ligne « Ta suspension ne s'applique pas à ce cours. » (`suspensionWaived`, `useAuthStore().suspendedUntil`).
  - Fini quand : `tsc` vert ; fiche d'un cours payant inchangée.

- [ ] **6. Codes serveur : décision pure, Sentry, store**
  - Fichiers : `apps/mobile/lib/freeCourse.ts` (ou `lib/bookingOutcome.ts`), `apps/mobile/lib/edgeInvoke.ts`, `apps/mobile/stores/useBookingStore.ts`, test `apps/mobile/tests/codesCoursGratuit.test.ts`
  - Fonction pure `outcomeForCode(code)` → `{ messageKey, reload: 'slot' | 'booking' | 'bookings' | null }`. `EXPECTED_EDGE_CODES` += `FREE_STATUS_CHANGED`, `BOOKING_STATE_CHANGED`. `confirmWaitlist` renvoie aussi `suspended_until` ; `createBooking` laisse passer `FREE_STATUS_CHANGED`.
  - Test d'abord : un cas par code ; « un 409 FREE_STATUS_CHANGED est attendu », « un 503 PROFILE_UNAVAILABLE reste envoyé » (via la fonction de classement exportée de `edgeInvoke`, sinon l'exporter).
  - Fini quand : test vert, `tsc` vert.

- [ ] **7. Codes serveur : écrans**
  - Fichiers : `apps/mobile/app/session/[id].tsx` (`handleBook` l.~430, `handleConfirmWaitlist` l.~900, `handleCancel` l.~877), `apps/mobile/app/(tabs)/bookings.tsx` (`handleCancel` l.107 qui n'attrape rien aujourd'hui, `handleConfirmWaitlist` l.114)
  - Même canal que `WAITLIST_EXPIRED` dans chaque écran (Alert sur la fiche, bannière dans Réservations). Rechargement : créneau et réservation sur la fiche, `fetchBookings` dans Réservations.
  - Fini quand : `tsc` vert ; aucun code de la liste ignoré en silence.

- [ ] **8. Version 1.2.5**
  - Fichiers : `apps/mobile/app.config.ts` (l.350 + bloc de commentaire de version, convention existante)
  - Fini quand : `version: '1.2.5'`, `tsc` vert.

Relecture : `reviewer` après 1-3, après 4-5, après 6-8. Aucune tâche `[security]` (pas de migration, policy, auth ni écriture serveur).

## Builds EAS (GO d'Antoine requis pour chacun)
1. `preview-staging`, une plateforme (celle du téléphone de recette), pour `/qa` vendredi 18/12.
2. `production` iOS + `production` Android pour l'envoi aux stores, après recette OK.
Total prévu : **3 builds**. Un correctif après recette en coûte un de plus par plateforme concernée.

## Ordre de mise en prod
La 1.2.5 fonctionne sans `is_free` en base (repli) : elle peut partir avant la migration GYM-428 en prod ; la pastille n'apparaîtra qu'après celle-ci.

## Corrections QA

## Terminé
