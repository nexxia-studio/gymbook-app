## QA — GYM-432 lot 1 (annulation atomique) — 21/12/2026

Staging `buovgpokubrkejunmauq` uniquement (workdir forcé sur le staging pour le SQL, URL de l'API du staging). Mêmes appels que l'app membre : `auth/v1/token` (clé anon) puis `functions/v1/create-booking` et `functions/v1/cancel-booking` avec le JWT du membre. Fonction déployée : `cancel-booking` v44 (branche), migration `20261221120000` appliquée. Comptes vérifiés par comparaison d'identifiant (r1, r2 et gérant distincts, sans affichage). Aucune application mobile lancée : les scénarios sont joués au niveau HTTP, la « variante mobile » du scénario 1 n'a pas été rejouée sur un écran.

Données de recette : lot de crédit de recette de r1 (6 crédits, `credits_used` 0 au départ, seul lot disponible de r1) et 7 créneaux neufs dans la salle Clone (`late_cancel_hours = 2`, règles `warning_1_at = 1`, `suspension_at = 2`), sans aucune ligne préalable du membre. Les réservations sont posées par `create-booking` : r1 n'a plus d'abonnement actif sur ces dates (le sien est `canceling`, fin le 21/12 23:00 UTC), donc le débit est réel. r2 n'a pas été utilisé pour le débit (abonnement actif).

| # | Scénario | Résultat | Preuve |
|---|---|---|---|
| 1 | Annulation dans les délais avec crédit (r1, créneau payant à +3 j) | PASS | réservation 200 `confirmed`, `credits_used` du lot 0 -> 1, solde de r1 6 -> 5, lien posé sur le lot. Annulation 200 `{cancelled:true, noshow:null}` : `status=cancelled`, lien gardé, `credit_refunded_at` posé (remboursé = true), `is_late_cancel=false`, `credits_used` 1 -> 0, solde 5 -> 6 |
| 2 | Double appui HTTP, 10 passes (r2, débit réel sur lot de fixture) | PASS (rejoué avant, non rejoué ici) | v44 : 10/10 vertes, 200 + 400 `ALREADY_CANCELLED`, delta -1 à chaque passe, fixtures nettoyées (`http_v44.txt`). Sur v43 : 10/10 rouges (`http_v43.txt`) |
| 3 | Annulation tardive (payante débitée, cours dans 1 h) | PASS | 200 `{cancelled:true, noshow:{level:"warning",count:1}}`. Réservation `cancelled`, `is_late_cancel=true`, lien gardé, `credit_refunded_at` NULL, `credits_used` inchangé (2 -> 2), solde 4 -> 4. Profil : `noshow_count` 0 -> 1, `suspended_until` NULL avant et après (avertissement, seuil de suspension à 2) |
| 4 | Sortie de liste d'attente (créneau capacité 1) | PASS | file avant : H confirmé, r1 pos 1, X pos 2, r2 pos 3 (`waitlist_count` 3). r1 quitte : 200 `{cancelled:true, noshow:null}`, `cancelled`, `cancel_reason=member_left_waitlist`, position NULL. File après : X pos 1, r2 pos 2 (`waitlist_count` 2), aucun crédit touché (`credits_used` 2 -> 2), aucun lien. Rappel de la même annulation : 400 `ALREADY_CANCELLED` |
| 5a | Cours gratuit, sans débit, dans les délais | PASS | réservation sans lien ; annulation 200, `cancelled`, aucun lien ni `credit_refunded_at`, `credits_used` 0 -> 0, `noshow:null` |
| 5b | Cours gratuit tardif, sans débit | PASS | 200, `is_late_cancel=true`, aucun remboursement, `noshow:null`, profil inchangé (`noshow_count` 0), aucune pénalité |
| 5c | Payant débité passé en gratuit, dans les délais | PASS | débit 0 -> 1 ; annulation 200, crédit rendu (1 -> 0), lien gardé, `credit_refunded_at` posé |
| 5d | Payant débité passé en gratuit, tardif | PASS | 200, `is_late_cancel=true`, `credits_used` inchangé (1 -> 1), lien gardé, `credit_refunded_at` NULL, `noshow:null`, profil et pénalités inchangés |

Convention « remboursé » = `debited_credit_id` non nul ET `credit_refunded_at` non nul, appliquée à chaque relevé. Scripts et sorties : `/private/tmp/claude-502/s/758010624176/scratchpad/qa432/` (`play.mjs`, `play4.mjs`, `run1.txt`, `run4.txt`).

### Échecs détaillés
Aucun.

### Hors spec mais observé
- Scénario 3 : la ligne `penalties` de l'avertissement (`warning_1`) n'est pas rattachée à un identifiant de réservation de recette (filtre sur `booking_id` de recette vide, ligne retrouvée par date). Sans effet sur le comportement, mais un nettoyage par `booking_id` seul ne la retrouve pas.
- `cancel_reason` reste NULL sur une annulation confirmée (seule la sortie de file pose `member_left_waitlist`), conforme au contrat.
- Un tiers hors comptes de test (deux membres actifs de la salle Clone, H et X) a servi de titulaire et de deuxième en file, par insertion SQL de réservations de recette. Aucune notification de file n'est partie (sortie de file seule).
- Scénario 3 : un seul membre (r1) a reçu une pénalité ; pas de test de seuil de suspension (aucun risque couru : seuil à 2, compteur à 1).
- Des notifications `booking_confirmed` (6) et des emails « Réservation annulée » sont partis vers r1 et r2 (annoncé). Les notifications ne sont pas supprimées.

### État laissé sur le staging
- Créneaux, réservations et lot de crédit de recette : supprimés (10 réservations, 7 créneaux, 1 lot, tous à identifiants `d4320000-0000-00e0-…`) ; contrôle final : 0 ligne restante. Aucun créneau « cancelled » n'est laissé : suppression plutôt qu'annulation, ces lignes étant les miennes.
- Profil de r1 remis à l'identique : `noshow_count` 0, `suspended_until` NULL. La pénalité `warning_1` créée par le scénario 3 est supprimée.
- Lots de r1 et r2 existants, abonnements, profils du gérant et de r2 : non touchés. Fixtures du banc `d4320000-0000-00c0-…` : 0 ligne (vérifié par le script de double appui).
- Restent : 6 notifications `booking_confirmed` (r1, r2), des emails déjà envoyés.
