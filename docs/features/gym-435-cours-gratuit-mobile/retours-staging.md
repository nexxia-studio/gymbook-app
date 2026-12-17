# GYM-435 — retours sur le build staging (17/12)

Branche `feature/gym-435-retours-staging`, partie de develop `3e3f174`. Panneau du bouton info validé tel quel.

## Décisions
- **Carte du planning, option 3 (Antoine, 17/12).** La disposition d'abord demandée (pile « GRATUIT » / places à droite, puis info, cœur, flèche) laissait 3 pt au titre sur 320 pt et 58 pt sur 375. Les pastilles passent donc sous le titre, à toutes les tailles :
  - ligne 1 : le titre, seul ;
  - ligne 2 : le coach, s'il y en a un ;
  - ligne 3 : « GRATUIT », les places, puis l'état éventuel.
  - À droite : info, cœur, flèche.
- **Correctif à part, toutes cartes, payantes comprises.** « Terminé », « En cours » et « Annulé » quittent la ligne du titre pour la ligne des pastilles : ils chevauchaient le cœur en prod sur un titre long.
- **Cours terminé** : ni « GRATUIT » ni bouton info (planning, accueil, créneaux dépliés de l'« Accès libre »). Les places reviennent à droite. Une seule règle, `showFreeBadge` (lib/freeCourse.ts), testée. La carte groupée garde sa pastille tant qu'un créneau du jour n'est pas terminé. Exception voulue : l'historique des réservations montre « GRATUIT » sur un cours passé (point 5 de la demande).
- **Carte « Accès libre »** : « GRATUIT » sous la ligne « Accès libre », qui joue le rôle de la ligne du coach. Sur la carte dépliée, « GRATUIT » apparaît sous l'horaire de chaque créneau.
- **Accueil** : « GRATUIT » en haut à gauche du visuel, avant « En cours ». La ligne s'arrête avant le cœur.
- **Réservations** : « GRATUIT » après le titre ; le titre passe à la ligne, la pastille ne rétrécit pas.
- **Données.** L'accueil (`useHomeSchedule`) et les réservations (`useBookingStore`) lisent `activities(*)`, comme le planning : même repli quand la colonne `is_free` manque, et aucune colonne nouvelle n'est exposée (vérifié le 17/12).

## Écarts acceptés par Antoine (17/12)
- **320 pt : « GRATUIT » et les places sur deux lignes** : il faut 148 pt (FR) ou 121 pt (EN) pour 108 pt disponibles. Les places passent sous « GRATUIT » (flexWrap), sans chevauchement. À partir de 375 pt, les deux pastilles sont sur la même ligne, et le test l'exige.
- **Carte d'un cours payant à 320 pt** : disposition inchangée, titre de 55 à 61 pt.

## Ajout du 17/12
- **Carte « Accès libre » de l'accueil** (`components/home/OpenGymCard.tsx`) : « GRATUIT » en haut à gauche du visuel, et sur chaque créneau déplié encore à venir. Même règle que le planning (`showFreeBadgeOnGroup`). Le libellé accessible de la carte, posé à la main, ajoute « Cours gratuit ».

## Largeurs (tests/largeursCartes.test.ts)
Le calcul utilise les métriques des polices DM Sans et Barlow (fichiers TTF), sans crénage. Pour chaque carte, il prend le pire texte, en FR et en EN. Place laissée au titre d'un cours gratuit :

| Écran | 320 | 375 | 430 |
|---|---|---|---|
| Titre | 88 pt | 143 pt | 198 pt |

Antérieur au lot et inchangé : la carte d'un cours payant garde 55 à 61 pt de titre sur 320 pt. Le test le signale sans échouer.

## Libellés sans accent (fr.json), corrigés le 17/12 avec l'accord d'Antoine
Valeurs du fichier français seulement : ni les clés, ni les autres langues. Aucune de ces valeurs n'est comparée dans le code ni dans les tests (recherche des chaînes exactes hors fichiers de traduction).
Déjà corrigés (demandés) : `planning.status.completed` « Terminé », `bookings.status_confirmed` « Confirmé », `bookings.tab_upcoming` « À venir ».

| Clé | Actuel | Proposé |
|---|---|---|
| planning.status.cancelled | Annule | Annulé |
| planning.status.scheduled | Planifie | Planifié (non affiché aujourd'hui) |
| bookings.status_cancelled | Annule | Annulé |
| bookings.status_attended | Present | Présent |
| bookings.status_excused | Excuse | Excusé |
| bookings.book | Reserver | Réserver |
| bookings.empty_upcoming | Aucune reservation a venir | Aucune réservation à venir |
| bookings.empty_upcoming_hint | Reservez votre prochain cours | Réservez votre prochain cours |
| bookings.empty_upcoming_cta | Decouvrir les cours | Découvrir les cours |
| bookings.empty_favorites_hint | Appuyez sur le coeur… | Appuyez sur le cœur… |
| bookings.favorite_no_upcoming | Aucune seance a venir | Aucune séance à venir |
| bookings.empty_history_hint | Vos cours passes apparaitront ici | Vos cours passés apparaîtront ici |
| session.about | A propos | À propos |
| session.other_slots | Autres creneaux | Autres créneaux |
| session.waitlist_message | Vous etes … se libere | Vous êtes … se libère |
| session.suspended_message | suite a … a nouveau reserver | suite à … à nouveau réserver |
| session.suspended_message_generic | suite a des annulations | suite à des annulations |
| session.booking_confirmed | Reservation confirmee ! | Réservation confirmée ! |
| session.view_bookings | Voir mes reservations | Voir mes réservations |
| session.cancel_title | Annuler votre reservation ? | Annuler votre réservation ? |
| session.cancel_keep | Garder ma reservation | Garder ma réservation |
| session.cancel_late_warning | sera compte comme no-show | sera comptée comme no-show (accord avec « Annulation ») |
| common.coming_soon | Bientot disponible | Bientôt disponible |
| profile.reward | 1 seance offerte debloquee ! | 1 séance offerte débloquée ! |
| profile.gamification.account_created | Compte cree | Compte créé |
| profile.gamification.has_phone | Telephone renseigne | Téléphone renseigné |
| profile.gamification.has_address | Adresse complete | Adresse complète |
| profile.gamification.has_payment | Methode de paiement | Méthode de paiement |
| profile.level.athlete | Athlete | Athlète |
| profile.level.elite | Elite | Élite |
| profile.section_preferences | Preferences | Préférences |
| profile.notifications_detail | Push activees | Push activées |
| profile.language_detail | Francais | Français |
| profile.security | Securite | Sécurité |
| profile.section_privacy | Confidentialite | Confidentialité |
| profile.privacy_policy | Politique de confidentialite | Politique de confidentialité |
| profile.export_data | Exporter mes donnees | Exporter mes données |
| profile.logout, profile.logout_title | Se deconnecter (?) | Se déconnecter (?) |
| profile.stats.sessions | Seances | Séances (clé non trouvée dans le code) |
| profile.subscription_detail | Illimite 6 mois · … | Illimité (texte de démonstration, clé non trouvée dans le code) |

Repérage automatique (mots présents ailleurs dans le fichier avec accent), complété par une relecture des libellés courts. Les impératifs (« Termine le paiement », « Confirme ta réservation », « Trouve ta salle ») sont corrects et restent. Le tutoiement et le vouvoiement mélangés ne sont pas traités ici.
