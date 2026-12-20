# Spec — GYM-430 lot 1 : réservations écrites par les fonctions serveur seulement

**Créée le** : 20/12/2026 · **Statut** : validée (décisions d'Antoine du 19/12) · **Plan** : `plan.md` · **Ticket** : GYM-430

## Objectif
Un membre ne peut plus créer ni modifier une réservation en appelant l'API en direct. Seules les fonctions serveur (`create-booking`, `cancel-booking`, `confirm-waitlist`, `mark-attendance`, RPC atomiques en `SECURITY DEFINER`) écrivent dans `bookings`.

## Hors périmètre
- Réduction des droits de table (`anon` perd tout ; `authenticated` garde la lecture, l'écriture seulement sur `favorites` et `user_devices` ; `TRUNCATE` en priorité) : **lot 2, PR séparée** (décision 2).
- Règle « tout faire » du gérant (« Gym admins voient toutes les réservations », `FOR ALL`) : **ticket séparé** (décision 3).
- Aucune modification d'app, de dashboard ni de fonction serveur.

## Critères d'acceptation
- [x] Sur `bookings`, il ne reste que deux règles : « Voir ses propres réservations » (SELECT) et la règle gérant (ALL).
- [x] Un membre authentifié qui insère une réservation pour lui-même dans sa salle est refusé (42501).
- [x] Même refus sur un créneau d'une autre salle.
- [x] Un membre qui passe sa réservation confirmée en `cancelled` par l'API ne touche aucune ligne.
- [x] Le membre lit toujours ses réservations ; le gérant les voit toujours.
- [x] Réserver, annuler, s'inscrire en liste d'attente et pointer par les fonctions serveur marchent toujours.

## Scénarios utilisateur (joués par /qa, staging)
Joués avec les appels de l'app 1.2.5 et du dashboard (mêmes fonctions, mêmes corps), comptes `r1`, `r2` et `admin-clone` de Dopamine (Staging Clone).
1. **Réserver** : `r1` réserve un cours à venir par `create-booking` → réservation `confirmed`, crédit ou abonnement appliqué comme avant.
2. **Annuler** : `r1` annule cette réservation par `cancel-booking` → `cancelled`, place libérée.
3. **Liste d'attente** : cours complet, `r2` s'inscrit en liste d'attente (`waitlisted`) ; une place se libère, la promotion passe par la fonction serveur.
4. **Favoris** : `r1` ajoute puis retire un favori (écriture directe dans `favorites`, qui doit rester permise).
5. **Écriture directe refusée** : `r1` tente un INSERT puis un UPDATE sur `bookings` par l'API → refus / 0 ligne.
6. **Pointage** : le gérant `admin-clone` pointe la réservation de `r1` par `mark-attendance` (comme le dashboard) → la réservation passe en présent ou absent.

## Données et sécurité
- Table touchée : `bookings` (aucune colonne). Migration : `DROP POLICY` des deux règles membre, rien d'autre.
- Vérifié sur le staging le 20/12 : les 11 fonctions SQL qui écrivent `bookings` sont `SECURITY DEFINER` et réservées à `service_role` ; aucune vue sur `bookings` ; trois déclencheurs, aucun ne dépend des règles. App 1.2.5 et 1.2.6 et dashboard : lectures seules, écritures par les fonctions serveur (cartographie `explorer`).
- Accès / RLS concerné → `[security]`, `security-auditor` obligatoire.

## UI
Aucune.

## Questions ouvertes
- [x] Les trois décisions du ticket : tranchées par Antoine (lot 1 seul ; lot 2 séparé ; règle gérant en ticket séparé).
- [ ] La règle UPDATE visait le statut `waitlist`, qui n'existe pas (le vrai statut est `waitlisted`) : sans objet une fois la règle retirée.
