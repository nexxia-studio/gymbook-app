## QA — gym-428-cours-gratuit — 17/12/2026

Staging `buovgpokubrkejunmauq`, salle Dopamine (Staging Clone) `a0000000-0000-0000-0000-0000000005ba`. Code : develop `efa356e` (migrations GYM-428 appliquées, 6 fonctions déployées le 17/12). Dashboard : `staging.viniz.app` (bundle contenant les changements GYM-428, vérifié).
Cas 61 à 63 du banc (remise à zéro des compteurs) : exclus, non joués.

Méthode : h et j dans le navigateur d'Antoine (Chrome, onglet dédié, session `admin-clone` par lien magique, salle vérifiée, déconnexion en fin). Les autres scénarios par appels directs aux Edge Functions avec la session du compte concerné (lien magique par l'API admin, aucun mot de passe), contrôles en lecture sur la base.

| # | Scénario | Résultat | Preuve |
|---|---|---|---|
| a | m1 sans droits réserve un cours gratuit | PASS | 200 `confirmed`, `debited_credit_id` NULL |
| b | m2 à crédits réserve un cours gratuit, annule tôt, puis réserve et annule tard (créneau à moins de 2 h) | PASS | crédits 0/5 inchangés aux deux étapes ; annulation tardive `is_late_cancel = true`, `noshow: null`, 0 pénalité, `noshow_count` 0 |
| c | arrêt d'abonnement : réservation gratuite après la fin conservée, payante annulée | PASS | voir l |
| d | cours gratuit plein (capacité 1), m1 en liste d'attente, m2 annule, m1 confirme | PASS | m1 notifié puis `confirmed`, `debited_credit_id` NULL, crédits m1 0/0 (pas de débit) |
| e | m4 suspendu : gratuit puis payant | PASS | gratuit 200 `confirmed` ; payant 403 `SUSPENDED` |
| f | no_show puis attended sur un cours gratuit | PASS | réponses `free: true`, `penalty: null` ; `noshow_count` 0, 0 ligne `penalties` |
| g | cours payant : m1 sans droits, m2 à crédits | PASS | m1 402 `PAYMENT_REQUIRED` ; m2 200, crédits 0/5 → 1/5 |
| h | case « Cours gratuit (0 crédit) » et repère « Gratuit » dans le planning | **FAIL** | case et texte d'aide OK, `is_free = true` en base, tiroir « Tarif : Gratuit » OK ; **aucun repère sur la grille du planning ni sur la liste mobile** |
| i | cours payant, deux `confirm-waitlist` simultanés sur la même réservation | PASS | un appel 200, l'autre 400 `NOT_WAITLISTED` ; un seul débit (1/5 → 2/5), `debited_credit_id` cohérent |
| j | bascule gratuit ↔ payant dans la fiche activité | PASS | avertissement affiché avant enregistrement, dans les deux sens ; en payant, m1 reçoit 402 `PAYMENT_REQUIRED` ; remis en gratuit (`is_free = true` relu) |
| k | walk-in sur cours gratuit, m1 sans droits ; refus gérant et compte supprimé | PASS | 200 `walkin`, pointé `attended`, `free: true`, aucun débit ; gérant 403 `NOT_A_MEMBER` ; compte supprimé (`gym348`) 409 `MEMBER_DELETED` |
| l | +r1 abonné : une réservation gratuite et une sous abonnement après la fin, arrêt par le gérant | PASS | `already: true`, `cancelled_bookings` = la réservation payante seule ; la gratuite reste `confirmed` ; abonnement non modifié (`updated_at` 02/12) |

Bilan : 11 PASS, 1 FAIL (h).

### Échecs détaillés
- **h, repère « Gratuit » absent de la grille et de la liste mobile.**
  - Reproduire : dashboard staging, Planning, semaine du 21 au 27/12, créneaux « Recette GYM-428 gratuit » du 23/12 (10 h et 12 h).
  - Attendu (spec) : repère « Gratuit » sur la grille, la liste mobile et le tiroir.
  - Obtenu : seul le tiroir l'affiche.
  - Cause lue dans le code : la page Planning n'utilise pas `SlotCard` (qui porte `FreeBadge`). La grille est rendue par `components/planning/PlanningCalendar.tsx` (sa propre carte, lignes 100 à 170) et la liste mobile par `MobileDayList.tsx`. Aucun des deux n'affiche `FreeBadge`. Les données sont bonnes : `slot.activity.isFree` vaut `true`, la requête du planning lit `is_free` (vérifié dans le bundle servi et par l'API).
  - Captures : grille (semaine 52) et tiroir (voir ci-dessous).

### Hors spec mais observé
- **Une activité gratuite sans coach exige un téléphone.** La règle GYM-387 (« Open Gym : téléphone exigé, gratuit ou non ») s'applique à toute activité dont la case « nécessite un coach » est décochée. Les 3 membres de recette ont reçu un numéro de test par `admin-update-member` pour continuer. À trancher : est-ce voulu pour le running du 26/12 ?
- **Scénarios c et l joués par la reprise d'un arrêt déjà fait.** L'abonnement de +r1 était déjà arrêté par la salle (`canceling`, motif `stopped_by_gym`, fin 21/12). Le nouvel appel du gérant a seulement repris l'annulation des réservations au-delà de la fin, sans écrire sur l'abonnement ni appeler Mollie. Le premier arrêt (abonnement actif → arrêté) n'a pas été rejoué : +r2 a un abonnement Mollie actif, l'arrêter l'aurait supprimé chez Mollie sans retour.
- `confirm-waitlist` ne renvoie pas `credit_debited` dans sa réponse (`{confirmed, activity}`) ; l'absence de débit de d a été vérifiée en base.
- L'activité « Running test » (gratuite, créée le 17/12 à 08h39) n'est pas de cette recette : non touchée.

### Captures
- Création, case cochée : `/var/folders/9s/dq8q6t852cl138m2t66tm_vh0000gp/T/claude-chrome-screenshots-3T653a/screenshot-1797498009451-0.jpg`
- Grille sans repère : `/var/folders/9s/dq8q6t852cl138m2t66tm_vh0000gp/T/claude-chrome-screenshots-3T653a/screenshot-1797498066103-1.jpg`
- Tiroir « Tarif : Gratuit » : `/var/folders/9s/dq8q6t852cl138m2t66tm_vh0000gp/T/claude-chrome-screenshots-3T653a/screenshot-1797498106716-2.jpg`
- Bascule vers payant, avertissement : `/var/folders/9s/dq8q6t852cl138m2t66tm_vh0000gp/T/claude-chrome-screenshots-3T653a/screenshot-1797498128449-3.jpg`
- Retour en gratuit, avertissement : `/var/folders/9s/dq8q6t852cl138m2t66tm_vh0000gp/T/claude-chrome-screenshots-3T653a/screenshot-1797498168356-4.jpg`
- Déconnexion : `/var/folders/9s/dq8q6t852cl138m2t66tm_vh0000gp/T/claude-chrome-screenshots-3T653a/screenshot-1797498182118-5.jpg`
(dossier temporaire de la machine, hors dépôt)

### Données laissées sur le staging (salle 5ba)
- Activité « Recette GYM-428 gratuit » (`4f5e2f6c-…`, gratuite, sans coach) et 5 créneaux notés « Recette GYM-428 » : F1, F2, F3 (gratuits), P1, P2 (HIIT / Hyrox, payants).
- Réservations de m1, m2, m4 et +r1 sur ces créneaux ; m2 : 2 crédits consommés sur 5 ; m4 suspendu jusqu'au 16/01/2027 ; numéros de téléphone de test sur m1, m2, m4.
