# Recette visuelle — GYM-435 (build `preview-staging`)

Build : profil `preview-staging` (staging, salle unique `…05ba` « Dopamine (Staging Clone) »). À cocher sur téléphone, lecteur d'écran compris.
Données staging lues le 17/12 : la salle 5ba a 2 activités gratuites ; accent `#C8F000` (clair), secondaire `#111111`.

## Préparation
- [ ] Un créneau à venir d'une activité gratuite et un créneau d'une activité payante, le même jour.
- [ ] Comptes : un membre sans formule ni crédit, un membre suspendu (`suspended_until` futur), un membre à crédits.
- [ ] Un cours gratuit au nom long (deux lignes) et, si possible, une activité gratuite en accès libre (sans coach).
- Accent sombre : **non testable sur ce build.** `preview-staging` est en mode salle unique et applique le thème Dopamine figé dans le code (`DOPAMINE_THEME`) ; `nexxia_gyms.primary_color` n'y est pas lu. L'accent sombre concerne l'app Viniz multi-salles ; il est couvert par les tests de contraste (`tests/coursGratuit.test.ts`).

## 1. Planning, carte d'un cours gratuit (disposition du 17/12, option 3)
- [ ] Sous le titre : le coach sur sa ligne, puis « GRATUIT » suivi des places, sur la même ligne (à 320 pt, les places passent sous « GRATUIT »).
- [ ] À droite : bouton info, cœur, flèche ; plus de jauge de places à droite.
- [ ] Bouton info : il se touche facilement au pouce (≥ 44 px), sans ouvrir la fiche.
- [ ] Toucher le reste de la carte ouvre la fiche, comme avant.
- [ ] Nom de cours long : le titre passe à la ligne (deux lignes au plus, puis « … ») ; rien ne passe sous le bouton info ni le cœur.
- [ ] Cours gratuit terminé : ni « GRATUIT » ni bouton info ; « Terminé » sous le titre, places à droite.
- [ ] Cours en cours : « En cours » sous le titre, après les places, jamais sur la ligne du titre.
- [ ] Lecteur d'écran : la pastille est lue « Cours gratuit » ; le bouton info est lu comme un bouton « En savoir plus sur le cours gratuit ».
- [ ] VoiceOver (iOS) : la carte gratuite est un seul élément ; le rotor « Actions » propose « En savoir plus sur le cours gratuit », qui ouvre le panneau ; double-toucher ouvre la fiche.
- [ ] TalkBack (Android) : même parcours, le bouton info est atteignable (élément séparé ou action personnalisée).

## 1 bis. Planning, carte « Accès libre » d'une activité gratuite
- [ ] « GRATUIT » sous la ligne « Accès libre » ; pastille des créneaux à droite, inchangée.
- [ ] Carte dépliée : « GRATUIT » sous l'horaire de chaque créneau à venir, rien sur les créneaux passés ; toucher un créneau ouvre sa fiche.
- [ ] Tous les créneaux du jour passés : plus de pastille sur la carte groupée.
- [ ] Activité payante en accès libre : aucune pastille, carte identique à avant.

## 1 ter. Accueil et réservations
- [ ] Accueil : « GRATUIT » en haut à gauche du visuel, à l'opposé du cœur ; avec « En cours », les deux pastilles côte à côte ; bouton « Réserver » inchangé.
- [ ] Accueil, cours gratuit terminé : pas de pastille.
- [ ] Accueil, carte « Accès libre » d'une activité gratuite : « GRATUIT » en haut à gauche du visuel ; dépliée, sous chaque créneau à venir ; lecteur d'écran : « …, Cours gratuit » à la fin du libellé de la carte.
- [ ] Réservations, onglet « À venir » : « GRATUIT » après le titre ; « Confirmé » et « Annuler » à leur place ; titre long sur deux lignes sans chevaucher la pastille.
- [ ] Réservations, historique : « GRATUIT » après le titre ; le statut à droite reste entier.
- [ ] Libellés accentués : « Terminé », « Confirmé », « À venir », et le reste de la liste de `retours-staging.md` (profil, fiche, réservations).
- [ ] TalkBack (Android) : sur la carte de l'accueil, l'en-tête « Accès libre » et une tuile de créneau, « Cours gratuit » est lu avec la carte, pas comme un arrêt séparé qui ne fait rien. VoiceOver : même contrôle.

## 2. Panneau du bas
- [ ] S'ouvre depuis le bas, fond assombri derrière.
- [ ] Pastille « GRATUIT », titre « Ce cours est offert ».
- [ ] Trois lignes exactes : « Aucun crédit débité, même si tu en as. » ; « Ouvert à tous les membres, avec ou sans abonnement. » ; « Pas de pénalité si tu annules ou si tu es absent. »
- [ ] « J'ai compris » ferme le panneau ; toucher le fond assombri le ferme aussi ; retour Android le ferme.
- [ ] Aucun texte ne parle de suspension.

## 3. Fiche d'un cours gratuit
- [ ] Pastille « GRATUIT » au-dessus du titre.
- [ ] Ligne « Tarif : Gratuit, 0 crédit » ; le lecteur d'écran la lit d'un seul tenant.
- [ ] En arrivant du planning, la fiche s'affiche directement en cours gratuit (pas d'affichage payant puis gratuit). Depuis l'accueil ou une notification, un bref passage payant puis gratuit est attendu.
- [ ] Pendant la réservation, les « ... » du bouton restent lisibles.
- [ ] Encart « Ce cours est offert » + « Aucun crédit débité. Ouvert à tous les membres, avec ou sans abonnement. », texte lisible sur son fond teinté.
- [ ] Bouton principal « Réserver gratuitement » ; réservation confirmée, solde de crédits inchangé (membre à crédits).
- [ ] Après réservation, la fiche affiche l'état réservé habituel.

## 4. Membre suspendu
- [ ] Fiche du cours gratuit : « Ta suspension ne s'applique pas à ce cours. » visible, réservation acceptée.
- [ ] Même compte, fiche d'un cours payant : pas de ce message ; à la réservation, refus habituel (fenêtre de suspension).
- [ ] Membre non suspendu, fiche du cours gratuit : pas de ce message.

## 5. Cours payant inchangé (non-régression)
- [ ] Planning : ni pastille ni bouton info ; places à droite comme en 1.2.4. Seul changement voulu : « Terminé », « En cours » ou « Annulé » sous le titre au lieu de sa droite.
- [ ] Accueil et réservations : aucune pastille sur un cours payant.
- [ ] Fiche : ni pastille, ni ligne tarif, ni encart ; bouton « Réserver » habituel.
- [ ] Membre sans droits : la feuille de paiement s'ouvre comme avant.

## 6. Codes serveur
- [ ] Le gérant repasse l'activité en payant, fiche ouverte côté membre, « Réserver gratuitement » : message « Ce cours n'est plus gratuit », fiche rechargée en cours payant. Remettre l'activité en gratuit après.
- [ ] Membre en attente promu, quitte la liste depuis un écran resté « en attente » : message, réservation affichée confirmée (fiche, puis onglet Réservations).
- [ ] iOS, ce même cas depuis la fiche : la fenêtre d'annulation se ferme, PUIS le message s'affiche, une seule fois.
- [ ] Android, ce même cas depuis la fiche : le message s'affiche moins d'une demi-seconde après la fermeture, une seule fois.
- [ ] Annulation hors ligne (mode avion), fiche puis onglet Réservations : message hors ligne, la fenêtre d'annulation reste ouverte.
- [ ] Sentry staging : aucun événement `FREE_STATUS_CHANGED` ni `BOOKING_STATE_CHANGED` après ces essais.

## 7. Thèmes
Thème unique du build : Dopamine, accent `#C8F000` (voir Préparation pour l'accent sombre).
- [ ] Pastilles (planning, « Accès libre », accueil, réservations, panneau, fiche) : texte lisible.
- [ ] Pastille de l'accueil lisible sur une photo claire comme sur une photo sombre.
- [ ] Pastille des réservations à venir lisible sur le fond sombre de la carte.
- [ ] Bouton « Réserver gratuitement » : libellé lisible.
- [ ] Encart de la fiche : texte lisible sur son fond teinté.
- [ ] Icône du bouton info visible sur la carte.

## 8. Textes
- [ ] Téléphone en anglais : tous les textes ci-dessus traduits, aucun texte français.
- [ ] Aucun tiret long dans les textes.
- [ ] Taille de texte agrandie dans les réglages du téléphone (un cran, puis le maximum) : rien ne se chevauche sur les cartes du planning, de l'accueil et des réservations. Non couvert par le calcul des largeurs.
