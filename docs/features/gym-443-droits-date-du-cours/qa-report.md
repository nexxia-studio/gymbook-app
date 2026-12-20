## QA — GYM-443 — 20/12/2026

Staging `buovgpokubrkejunmauq`. Mêmes appels que l'app membre et le dashboard : `create-booking`, `cancel-booking`, `admin-book-member`, avec le JWT du compte, comme la recette GYM-430. Fonctions déployées depuis la branche : `create-booking` v51, `admin-book-member` v20, `mark-attendance` v18, `cancel-booking` v43.

Compte `r1` (Dopamine Staging Clone) : abonnement réel `canceling`, fin le 21/12 23:00 UTC, aucun crédit (situation du ticket). Trois créneaux payants « HIIT / Hyrox » créés pour la recette : S1 le 21/12 17:00 UTC (avant la fin), S2 le 24/12 et S3 le 25/12 17:00 UTC (après la fin).

| # | Scénario | Résultat | Preuve |
|---|---|---|---|
| 1 | r1 réserve S1 (avant la fin) | PASS | 200 `confirmed`, `debited_credit_id` NULL, aucun crédit touché |
| 2 | r1 réserve S2 (après la fin), sans crédit | PASS | 402 `PAYMENT_REQUIRED` « Abonnement ou crédit requis pour réserver ce cours », 0 ligne écrite |
| 3 | r1 réserve S2 avec 1 crédit, puis annule dans les délais | PASS | 200 `confirmed`, crédit débité et tracé ; annulation 200, `credits_used` revenu à 0, trace NULL |
| 4 | Le gérant `admin-clone` inscrit r1 sur S3, sans crédit | PASS | 402 `PAYMENT_REQUIRED`, 0 ligne écrite |
| 5 | M1 : r1 avec un abonnement `active` fini le 22/12 00:00 et 1 crédit réserve S3, puis annule | PASS | 200 `confirmed`, crédit débité ; annulation 200, crédit rendu (`credits_used` 0), trace NULL |

### Échecs détaillés
Aucun.

### Hors spec mais observé
- Le refus du gérant (scénario 4) porte le même message que celui du membre (« Abonnement ou crédit requis… »), et non « crédit requis ». Le refus est correct ; seul le libellé diffère de la spec.

### État laissé sur le staging
- Les trois créneaux de recette sont `cancelled`. Les réservations de r1 sur ces créneaux sont `cancelled`.
- L'abonnement `active` de recette (238432de…) est passé `expired`.
- Le crédit de recette (28c91970…) est épuisé (1/1).
- L'abonnement réel de r1 est inchangé (`canceling`).
