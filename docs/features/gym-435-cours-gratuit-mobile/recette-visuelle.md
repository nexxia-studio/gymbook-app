# Recette visuelle — GYM-435 (build `preview-staging`)

Build : profil `preview-staging` (staging, salle unique `…05ba` « Dopamine (Staging Clone) »). À cocher sur téléphone, lecteur d'écran compris.
Données staging lues le 17/12 : la salle 5ba a 2 activités gratuites ; accent `#C8F000` (clair), secondaire `#111111`.

## Préparation
- [ ] Un créneau à venir d'une activité gratuite et un créneau d'une activité payante, le même jour.
- [ ] Comptes : un membre sans formule ni crédit, un membre suspendu (`suspended_until` futur), un membre à crédits.
- [ ] Accent sombre : la salle 5ba est le seul thème du build. Pour le tester, changer temporairement la couleur primaire de la salle 5ba sur le staging (ex. `#1E3A8A`), relancer l'app, puis remettre `#C8F000`. Valeur d'origine à remettre : `#C8F000`. À faire seulement avec ton accord.

## 1. Planning, carte d'un cours gratuit
- [ ] Pastille « GRATUIT » à côté du nom du cours, fond = accent de la salle, texte lisible.
- [ ] Bouton info à droite de la carte ; il se touche facilement au pouce (≥ 44 px), sans ouvrir la fiche.
- [ ] Toucher le reste de la carte ouvre la fiche, comme avant.
- [ ] Cœur favori, jauge de places et chevron toujours visibles et utilisables ; rien ne déborde sur un nom de cours long.
- [ ] Lecteur d'écran : la pastille est lue « Cours gratuit » ; le bouton info est lu comme un bouton « En savoir plus sur le cours gratuit ».
- [ ] VoiceOver (iOS) : la carte gratuite est un seul élément ; le rotor « Actions » propose « En savoir plus sur le cours gratuit », qui ouvre le panneau ; double-toucher ouvre la fiche.
- [ ] TalkBack (Android) : même parcours, le bouton info est atteignable (élément séparé ou action personnalisée).
- [ ] Nom de cours long + pastille : la pastille reste visible, rien ne passe sous le cœur ni la jauge.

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
- [ ] Planning : ni pastille ni bouton info, carte identique à la 1.2.4.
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
Pour chaque thème : accent clair (`#C8F000`, d'origine) puis accent sombre (temporaire, voir Préparation).
- [ ] Pastille du planning, pastille du panneau, pastille de la fiche : texte lisible.
- [ ] Bouton « Réserver gratuitement » : libellé lisible.
- [ ] Encart de la fiche : texte lisible ; avec l'accent sombre, l'encart reste discret (sinon il prend la couleur des cartes, c'est le repli prévu).
- [ ] Icône du bouton info visible sur la carte.
- [ ] Couleur primaire de la salle 5ba remise à `#C8F000` à la fin.

## 8. Textes
- [ ] Téléphone en anglais : tous les textes ci-dessus traduits, aucun texte français.
- [ ] Aucun tiret long dans les textes.
