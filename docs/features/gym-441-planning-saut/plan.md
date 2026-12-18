# Plan — GYM-441 Le planning saute et revient en haut (app membre 1.2.6)

**Ticket** : GYM-441 · **Branche** : `fix/gym-441-planning-saut` (depuis `develop`) · **Créé le** : 18/12/2026
**Worktree** : `/Users/Nexxia./gymbook-app-gym441`. App mobile seule : ni base, ni argent, ni accès, pas de tâche `[security]`.

Tests : scripts à corps de module, `cd apps/mobile && npx tsx tests/<nom>.test.ts` (helper `check`, modèle `tests/telephone.test.ts`). Contrôle de type : `cd apps/mobile && npx tsc --noEmit`. Aucune nouvelle dépendance.

## Diagnostic (reproduit le 18/12 sur simulateur, salle Dopamine Staging Clone)

- **Défaut 1** : `fetchSlots` repasse `isLoading` à `true` à chaque rechargement (30 s, temps réel, tirer pour rafraîchir) ; l'écran remplace la liste par le squelette, la liste est recréée et revient en haut (mesuré : y 2 600 → 6).
- **Défaut 2** : la `SectionList` (`windowSize={5}`, sans `getItemLayout`) démonte et remonte les cartes en défilant et ESTIME la hauteur de ce qu'elle ne rend pas. La hauteur totale varie de 1 891 à 32 963 pt sans que la position change, et les en-têtes collants se recalent sur des positions périmées : « Vendredi 25 » au-dessus des cours du 26, en-tête posé sur une carte. La carte gratuite, plus haute (86,3 pt contre 66,3 pt), aggrave l'écart d'estimation, mais n'est pas la cause : à hauteur égale, le décalage persiste ; en-têtes non collants ou liste entièrement rendue, il disparaît.
- **Décision d'Antoine (18/12)** : option 2, toute la liste rendue, sans fenêtre glissante. Design des cartes inchangé.

## Terminé (18/12/2026)

- [x] **1. Défaut 1 : squelette au premier chargement seulement**
  - Fichiers : `apps/mobile/lib/scheduleLoading.ts`, `apps/mobile/tests/rechargementPlanning.test.ts`, `apps/mobile/hooks/useSchedule.ts`
  - `showScheduleSkeleton(gymId, loadedGymId)` : squelette tant qu'aucune lecture n'a abouti pour la salle active. Un rechargement garde la liste ; un changement de salle réaffiche le squelette.
  - Test d'abord : « affiche le squelette au premier chargement », « garde la liste pendant un rechargement », « réaffiche le squelette après un changement de salle », « n'affiche pas de squelette sans salle active ».
  - Fini quand : test vert, `tsc` vert, sur simulateur un rechargement de 30 s garde la position.

- [x] **2. Défaut 2 : liste entièrement rendue, par lots**
  - Fichiers : `apps/mobile/lib/scheduleList.ts`, `apps/mobile/tests/listePlanningComplete.test.ts`, `apps/mobile/app/(tabs)/schedule.tsx`
  - Réglages de la `SectionList` : premier écran rendu tout de suite (`initialNumToRender`), le reste par lots en arrière-plan (`maxToRenderPerBatch`, `updateCellsBatchingPeriod`), `windowSize` assez grand pour que rien ne soit jamais démonté (côté de fenêtre = (windowSize − 1) / 2 écrans, `VirtualizeUtils`).
  - Test d'abord : « la fenêtre couvre le pire planning sans rien démonter » (horizon 366 jours, 20 cours par jour, carte de 140 pt, écran de 300 pt), « le premier écran est rendu d'emblée ».
  - Limite connue : horizon maximal 366 jours (`sanitizeHorizon`). Dopamine est à 30 jours (353 cours) ; une salle à 366 jours rendrait plusieurs milliers de cartes.
  - Fini quand : test vert, `tsc` vert, mesures avant/après (temps d'ouverture, blocage du fil JS) et 0 capture fausse sur toute la longueur.

- [x] **3. Favoris : délai d'un appui sur le cœur**
  - Mesure du rendu déclenché par un appui (Profiler React, build de dev) avec toute la liste rendue.
  - Si perceptible : `React.memo` sur `SlotListCard` et `OpenGymListCard`, rappels stables (la carte reçoit le créneau, plus de fermeture par carte). Aucune nouvelle dépendance.
  - Fait : `memo` seul ne suffisait pas (l'écran lisait `favorites`, donc toute la liste se redessinait : blocage de 121 ms en Release). `ScheduleSlotRow` abonne chaque carte à SON état de favori : 80 ms.

- [x] **4. Version 1.2.6**
  - Fichier : `apps/mobile/app.config.ts` (version marketing). Les numéros de build restent gérés par EAS.

## Tâches

- [ ] **5. Preuve sur simulateur** (ouvert : mesure sur Android d'entrée de gamme pour /qa ; validé sur iPhone le 18/12)
  - Données de test du staging (`notes = 'GYM-441 test'`, ~355 cours sur 31 jours, comme la prod) : défilement du premier au dernier jour, captures lues automatiquement, une puis deux cartes gratuites voisines le 26/12. Tableau avant/après dans la PR.
  - Données de test supprimées seulement après validation d'Antoine sur iPhone.

## Résultats (18/12, simulateur iPhone 17, build Release, 353 à 356 cours sur 30 jours)

Mêmes données, même binaire ; « avant » = réglages de la 1.2.5 (`windowSize 5`, lots de 10).

| Mesure | Avant | Après |
|---|---|---|
| Première carte affichée après réception des données | 3 ms | 4 à 16 ms |
| Liste complète rendue | jamais (23 cartes sur 353) | 4,5 s, en arrière-plan |
| Blocage max. du fil JS pendant l'ouverture | 32 ms | 35 à 51 ms |
| Appui sur un cœur : carte redessinée | 1 à 4 ms | 17 ms |
| Appui sur un cœur : blocage max. sur 2 s | 36 à 61 ms | 79 à 83 ms |
| Captures fausses, du premier au dernier jour | 1 sur 393 | 0 sur 382 (1 gratuit), 0 vraie sur 375 (2 gratuits voisins) |
| Changements de la hauteur totale de la liste | 28 (de 1 891 à 32 963 pt) | 0 |
| Rechargements de 30 s pendant le passage | squelette, retour en haut | 8 rechargements, 0 squelette, 0 saut |

- 2 cartes gratuites : 1 capture signalée (b306), vérifiée à l'œil : en-tête « Mercredi 13 janvier » à sa place, saisi en pleine transition collante et coupé en deux mots par l'OCR.
- Réglages des lots mesurés : lots de 40, blocage de 570 ms ; de 10 toutes les 50 ms, 84 à 99 ms ; de 5, 94 ms ; de 3 toutes les 16 ms, 33 à 46 ms (retenu). Chaque lot repasse sur tout ce qui est monté, en-têtes collants compris.
- Essayé sans gain mesuré, puis retiré : enveloppe mémorisée des en-têtes collants.
