# Spec — GYM-435 Cours gratuit, app membre (lot 2)

**Créée le** : 17/12/2026 · **Statut** : validée (17/12) · **Plan** : `plan.md` · **Version** : 1.2.5
**Ticket** : GYM-435 · **Lot 1** : GYM-428 (`docs/features/gym-428-cours-gratuit/spec.md`)
**Maquette** : https://claude.ai/artifact/EPQGsnWPobpraRGLpQ7B9a (variante C planning, variante D fiche), validée le 17/12.

## Objectif
Le membre voit qu'un cours est gratuit avant de le réserver, et l'app réagit aux refus serveur du lot 1 au lieu de rester muette.

## Hors périmètre
- Tout changement serveur, migration, Edge Function. Si un besoin serveur apparaît : STOP.
- `apps/dashboard` (autre session).
- Accueil (`SessionCard`, `useHomeSchedule`), onglet Réservations (affichage), carte agrégée Open Gym : pas de pastille.
- Locales `de` et `nl` : non traduites, elles retombent sur `fr` comme aujourd'hui.
- Case « autoriser les suspendus » par activité (décision future).
- Tout build EAS sans GO d'Antoine.

## Constat explorer (17/12)
- La colonne `activities.is_free` existe sur le staging, **pas en prod** (migration `20261217100000` dans develop, absente de main).
- Le mobile lit `activities` par select explicite (`useSchedule.ts:106`, `session/[id].tsx:184`). Ajouter `is_free` dans ces chaînes donnerait un 400 (42703) contre une base sans la colonne. Effets mesurés dans le code : planning vide en silence (`console.error`), fiche privée de description, image et icône (erreur ignorée). Même famille que GYM-385 (embed en 400, erreur avalée).
- Aucune colonne de `activities` n'a de GRANT par colonne : `activities(*)` est lisible par `authenticated`.
- `profiles.suspended_until` est déjà chargé (`useAuthStore.ts:276`, `suspendedUntil`), lu nulle part.
- Codes serveur (tous existants) :
  - `FREE_STATUS_CHANGED` 409 : `create-booking`, `confirm-waitlist`.
  - `BOOKING_STATE_CHANGED` 409 : `cancel-booking`, quitter la liste d'attente alors que la place vient d'être confirmée.
  - `SUSPENDED` 403 (avec `suspended_until`) et `PROFILE_UNAVAILABLE` 503 : `confirm-waitlist`.
- `edgeInvoke.ts:202` : seul un 4xx peut être « attendu ». `PROFILE_UNAVAILABLE` (503) reste donc envoyé à Sentry même s'il est listé.

## Décisions de conception
1. **Repli sans la colonne** : les deux lectures concernées passent à `activities(*)`. Base sans `is_free` : la clé est absente, le cours est traité comme payant, rien ne casse. Lecture : `isFree = activity.is_free === true` (fonction pure unique). Aucun 400 possible lié à cette colonne.
   - Exposition vérifiée le 17/12 (`information_schema` + `has_column_privilege('authenticated', …)`, staging et prod) : `authenticated` lit déjà les 19 colonnes de `activities` en prod (20 sur le staging avec `is_free`), sans GRANT par colonne. Policy SELECT « Activités visibles par les membres du gym » : `gym_id = get_my_gym_id()`. `activities(*)` ne renvoie donc rien qu'un membre ne pouvait déjà lire par l'API REST ; les colonnes en plus (`slug`, `default_capacity`, `default_level`, `requires_medical_check`, `active`, `sort_order`, `hidden_in_planning`, `max_overbook`, dates) sont des réglages d'activité, sans donnée personnelle ni montant.
   - À revoir si une colonne sensible est un jour ajoutée à `activities` : `*` l'enverrait à l'app. Dans ce cas, un GRANT par colonne la masquerait, mais casserait aussi `*` (42501) : il faudrait alors revenir à une liste explicite.
2. **Couleurs** : pastille = `tokens.accent` / `tokens.onAccent` (≥ 4,5:1 garanti par `resolveTheme`). Bouton « Réserver gratuitement » : `accent` / `onAccent` (règle du ticket, maquette D), même chez Dopamine où le bouton primaire habituel est inversé. Encart posé sur la page de la fiche : fond `melange(accent, page, 0.15)`, encre `onSurface` si elle tient 4,5:1, sinon repli `surface` + `onSurface`. Jamais `background`/`onBackground` (bande d'en-tête, sombre chez Dopamine). Aucune couleur en dur, aucun nouveau jeton.
3. **Message de suspension** : calculé côté client (`is_free` vrai et `suspendedUntil` futur). Personne d'autre ne le voit, par construction.
4. **Sentry** : `FREE_STATUS_CHANGED` et `BOOKING_STATE_CHANGED` ajoutés à `EXPECTED_EDGE_CODES` (l'app sait désormais les afficher). `SUSPENDED` y est déjà. `PROFILE_UNAVAILABLE` n'y est pas ajouté : c'est un 503, une panne de lecture du profil qui doit rester visible dans Sentry ; l'app affiche quand même un message. La règle des 4xx n'est pas modifiée.

## Critères d'acceptation
- [ ] Cours gratuit au planning : pastille « GRATUIT » à côté du nom, bouton info à droite (zone ≥ 44 px). Cours payant : ni pastille ni bouton.
- [ ] Bouton info → panneau du bas : pastille, « Ce cours est offert », trois lignes « Aucun crédit débité, même si tu en as. », « Ouvert à tous les membres, avec ou sans abonnement. », « Pas de pénalité si tu annules ou si tu es absent. », bouton « J'ai compris » qui ferme. Le reste de la carte ouvre toujours la fiche.
- [ ] Fiche d'un cours gratuit : pastille au-dessus du titre, ligne « Tarif : Gratuit, 0 crédit », encart « Ce cours est offert » + « Aucun crédit débité. Ouvert à tous les membres, avec ou sans abonnement. », bouton « Réserver gratuitement ».
- [ ] Membre suspendu sur un cours gratuit : la fiche affiche « Ta suspension ne s'applique pas à ce cours. ». Membre non suspendu, ou cours payant : rien.
- [ ] Lecteur d'écran : la pastille est annoncée « Cours gratuit » ; le bouton info est un bouton nommé « En savoir plus sur le cours gratuit ».
- [ ] Base sans `is_free` (prod actuelle) : planning et fiche identiques à la 1.2.4, aucune erreur de requête.
- [ ] `FREE_STATUS_CHANGED` à la réservation ou à la confirmation d'attente : message « Ce cours n'est plus gratuit », fiche rechargée (le bouton redevient celui d'un cours payant).
- [ ] `BOOKING_STATE_CHANGED` en quittant la liste d'attente (fiche ou onglet Réservations) : message, réservation rechargée, affichée confirmée.
- [ ] `confirm-waitlist` refusé `SUSPENDED` ou `PROFILE_UNAVAILABLE` (fiche ou onglet Réservations) : message dédié, plus de silence.
- [ ] `FREE_STATUS_CHANGED` et `BOOKING_STATE_CHANGED` ne créent plus d'événement Sentry.
- [ ] Textes FR et EN, aucun tiret long. Aucune couleur en dur ajoutée.
- [ ] Version 1.2.5 dans `app.config.ts`.

## Scénarios utilisateur (staging, build `preview-staging`, salle 5ba)
a. Membre sans formule ouvre le planning : pastille sur le cours gratuit, touche le bouton info, lit le panneau, « J'ai compris ». Touche la carte : fiche ouverte.
b. Même membre sur la fiche : pastille, tarif, encart, « Réserver gratuitement » → réservation confirmée.
c. Membre suspendu sur la fiche du cours gratuit : message de suspension visible, réservation acceptée. Sur un cours payant : refus habituel (SuspensionModal).
d. Le gérant repasse l'activité en payant pendant que la fiche est ouverte ; le membre touche « Réserver gratuitement » : message, fiche rechargée en cours payant.
e. Membre en liste d'attente promu ; il quitte la liste depuis un écran resté « en attente » : message, réservation affichée confirmée.
f. Non-régression : cours payant, planning et fiche inchangés ; la feuille de paiement s'ouvre comme avant.
(d et e demandent une manipulation simultanée : à jouer à deux, ou à couvrir par les tests unitaires si le timing est impossible.)

## Données et sécurité
- Tables lues : `time_slots`, `activities` (lecture seule, RLS existante). Aucune écriture nouvelle.
- Argent : aucun calcul de prix côté client ; l'autorité reste le serveur (le bouton gratuit ne change pas l'appel `create-booking`).
- Pas de tâche `[security]` : aucune migration, policy, auth ni action serveur touchée.

## UI
- Écrans : `components/schedule/SlotListCard.tsx`, nouveau panneau sur le modèle de `FilterSheet` / `PaymentRequiredSheet`, `app/session/[id].tsx`, `app/(tabs)/bookings.tsx`.
- Skill `nexxia-design`, composants existants (`Button`, Modal du bas), zones tactiles ≥ 44 px.

## Questions ouvertes
- [x] Décision 4 (`PROFILE_UNAVAILABLE` hors de `EXPECTED_EDGE_CODES`) : validée par Antoine le 17/12.
