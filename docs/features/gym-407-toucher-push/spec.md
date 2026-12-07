# Spec — GYM-407, toucher d'un push

**Créée le** : 04/12/2026 · **Statut** : livrée sur `develop` après fusion de la PR #368 · **Train** : app 1.2.4 (avec GYM-391)

## Objectif
Le membre qui touche une notification arrive sur le même écran que s'il touchait le même message dans Messages, jamais sur `/session/undefined`.

## Hors périmètre
- Aucune valeur de `data.type` changée côté serveur (les binaires en circulation lisent `waitlist_promotion` et `slot_cancelled`).
- Aucune Edge Function touchée. `admin-send-push` : GYM-408.

## Critères d'acceptation
- [x] Table type → route figée par `apps/mobile/tests/messages.test.ts` (dont `slot_id` absent ou non uuid, charge invalide).
- [x] Type inconnu → Messages.
- [ ] Le toucher d'un push relit le compteur de la cloche (scénario 2, non testable sous `tsx`).

## Correctif du 07/12 : démarrage à froid (scénario 1 en échec)
Constat (recette GYM-408, staging, iPhone, 1.2.4) : app tuée, push touché → accueil. Le toucher qui lance l'app n'était jamais lu (seul l'écouteur était branché), et une navigation faite trop tôt est remplacée par l'animation d'entrée ou bloquée par une porte.
- [x] Au démarrage, la réponse qui a lancé l'app est lue (`getLastNotificationResponse`, variante synchrone ; la variante `…Async` est dépréciée en 0.32) ; sa route (`pushRoute`, inchangé) est mise en attente (`lib/pushEnAttente.ts`).
- [x] La route part une fois l'accueil connecté atteint (groupe `(tabs)`, après l'animation), portes ouvertes : accueil dessous, cible dessus (`components/PushReplay.tsx`, sous les portes).
- [x] Cible d'onglet (`/(tabs)/…`) : `router.navigate`, bascule d'onglet sans pile. Autres cibles : `router.push` par-dessus l'accueil.
- [x] Pas connecté, conditions, mise à jour obligatoire, « Complète ton profil » : la route attend. Déconnexion : elle est abandonnée. Mode multi sans salle active : elle attend.
- [x] Une notification (`request.identifier`) n'est traitée qu'une fois, écouteur ou lecture au démarrage. La dernière réponse est vidée après navigation.
- [x] App ouverte (démarrage terminé) : la route part tout de suite, depuis n'importe quel écran.
- Écart voulu, app ouverte : un toucher pendant « Complète ton profil », ou en mode multi sans salle active, attend la fin de l'étape au lieu de partir sous l'écran qui le recouvre.
- Banc : `npx tsx tests/pushEnAttente.test.ts`. La navigation réelle se prouve au scénario 1 (build `preview-staging`), avec au moins une cible d'onglet (`/(tabs)/bookings`) en plus de Messages : l'onglet bascule, sans second jeu d'onglets empilé.
- À savoir (mode multi) : si le membre n'est plus membre de la salle active, l'accueil peut remplacer la cible par `/gym/not-member` (`useActiveGymNotice`). C'est voulu.

## Scénarios utilisateur (joués par /qa, recette 1.2.4)
Build `preview-staging`, compte membre de test, gérant de staging pour émettre. Jamais la production. Ces scénarios s'ajoutent à la recette manuelle GYM-391 (`docs/features/gym-391-ecran-messages/qa-report.md`) ; ils remplacent son scénario 13, dont l'attendu « même destination qu'avant » ne vaut plus.

1. **Démarrage à froid.** App tuée, toucher une notification de chaque famille : place libérée en liste d'attente (fiche du cours), cours annulé (Planning), formule (Ma formule), no-show (Profil), communication du gérant (Messages). Attendu : l'écran visé s'ouvre après le démarrage, pas l'accueil seul ; la pastille est juste.
2. **App ouverte.** App au premier plan, push reçu, l'ouvrir depuis le centre de notifications. Attendu : l'écran visé s'ouvre et la pastille de la cloche se met à jour.
3. **Déconnecté.** Se déconnecter, recevoir ou retrouver un push dans le centre de notifications, le toucher. Attendu : aucun plantage, aucun écran vide sans issue (connexion ou écran d'accueil atteignable).
4. **Sans salle active** (variante Viniz, mode multi, aucune salle choisie). Toucher un push. Attendu : aucun plantage, aucun écran vide sans issue ; Messages ou la fiche reste quittable.
5. **`slot_id` invalide.** Push de cours sans `slot_id` exploitable. Attendu : Mes réservations, jamais une fiche vide.

## Données et sécurité
- Aucune table touchée. Charge du push traitée comme non fiable : `type` en liste blanche, seul un uuid entre dans une route (audit security-auditor OK, 04/12).
