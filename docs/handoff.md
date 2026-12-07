# Handoff — état courant

<!-- Remplacé intégralement par l'agent scribe à chaque /handoff. -->
<!-- Référencer, ne pas recopier : spec, plan, ADR, commits sont la source. Zéro secret, zéro donnée personnelle. -->
<!-- Le live (base, MCP, Linear) prime toujours sur ce fichier. -->

**Dernière mise à jour** : 04/12/2026 — reprise de l'ancien HANDOFF cockpit (état au 03/12) lors de l'intégration du kit (PR chore/claude-kit).

## Où on en est
- Prod = `main` du 03/12 (PR #366). `develop` = `main`.
- GYM-190 C (arrêt d'abonnement par le gérant) en PROD le 03/12 (migration + PR #366 + 8 fonctions), embarque GYM-315. Recette : `docs/features/gym-190-arret-gerant/qa-report.md`. Finitions non bloquantes : GYM-403, GYM-395.
- GYM-190 option B (gel = annuler puis recréer l'abonnement Mollie) : étude `docs/specs/gym-190-gel-abonnement.md`, attend les 6 réponses de Nico (questions du 25/11).
- Communications : l'envoi fonctionne, mais en 1.2.3 la cloche n'ouvre aucun écran. L'écran Messages (sur `develop`) part avec la 1.2.4. Suite : GYM-404.
- KB Move à 10 places partout depuis le 02/12 ; la capacité de l'activité ne change pas les créneaux existants → GYM-405.
- Offre annuelle à 75 €/mois : conseil = nouvelle formule « Illimité 12 mois · Offre » + désactiver celle à 90 € pendant la promo. Nico n'arrive pas à la créer (cause inconnue, capture demandée). 3 membres en attente ont reçu 20 crédits, à retirer après souscription si c'était pour patienter.
- App 1.2.3 : 71 % des actifs au 27/11 ; deux membres encore en 1.0.5, relance ciblée par Nico.
- Resend en gratuit (100 emails/jour). Supabase en Free : AUCUNE sauvegarde (GYM-101).
- Staging : 2 créneaux de test (15/12, 28/12) gardés ; abonnements de test arrêtés, Mollie test nettoyé.

## Prochaine étape (copier dans la prochaine session)
`Lis docs/handoff.md et reprends la file d'attente : build 1.2.4 (GYM-391).`

## File d'attente
| Priorité | Sujet | Où |
|---|---|---|
| Urgent | Build 1.2.4 (écran Messages), past_due dans le prédicat mobile, navigation au toucher des push (/session/undefined, ticket à créer), portrait ; puis min_version à 1.2.3 | GYM-391, GYM-370 |
| Haute | Offre annuelle à 75 € : débloquer la création de formule chez Nico | à ouvrir avec sa capture |
| Haute | Supabase Pro (sauvegardes), 5 min, Antoine | GYM-101 |
| Haute | Décision de Nico sur les abonnements 3 mois à reconduction automatique | GYM-327 |
| Haute | Suppression de compte différée pendant un engagement | GYM-402 |
| Haute | Graphify (PR séparée) | — |
| Moyenne | Finitions GYM-190 C | GYM-403 |
| Moyenne | Accusés de livraison push + affichage | GYM-404 |
| Moyenne | Avertissement sur la capacité de l'activité | GYM-405 |
| Moyenne | GYM-190 option B (gel) | docs/specs/gym-190-gel-abonnement.md |
| Moyenne | Spec « fins d'abonnement et churn » | GYM-401 |
| Moyenne | Fiche membre du dashboard (membre précédent, rechargement tardif, erreur) | GYM-395, GYM-396, GYM-398 |
| Moyenne | Plans 3 mois de fin août : vérifier les dates de fin d'accès | avec GYM-327 |
| Moyenne | Rappel 24h en push seulement : vérifier dans le code | — |
| Moyenne | Écart code / déployé (ex. migration gym_385 en prod, absente du dépôt) | GYM-348, GYM-361 |
| Moyenne | 79 erreurs eslint existantes dans apps/dashboard (bloquent le hook de lint) | ticket à ouvrir |
| Basse | WhatsApp (étude, après 1.2.4) | GYM-406 |
| Basse | cancel-booking doit utiliser l'aide d'annulation partagée | GYM-394 |
| Basse | admin-stop-subscription : reprise partielle affichée « déjà arrêté » | GYM-397 |
| Basse | Tirets longs dans les textes | GYM-390 |
| Basse | FK CASCADE sur les tables financières | GYM-114 |

## Skills et agents pour la suite
1. `/feature <nom>` avec `explorer` avant toute spec.
2. `subagent-driven-development` avec `implementer` / `reviewer` ; `security-auditor` sur les tâches `[security]`.
3. `/qa <nom>` sur le staging (identifiants passés dans le prompt, jamais écrits).

## Où trouver quoi
- Linear (équipe ViNiZ, GYM-xxx) : état et décisions ; chaque mise en prod y est commentée.
- Projet claude.ai : ne garde que ses instructions et VINIZ-COCKPIT.md ; la passation vit ici.
- Dépôt : `docs/features/<feature>/` (spec, plan, qa-report), `docs/specs/` (études), `docs/recettes/`.
- Comptes staging : liste, rôles et usages dans `docs/staging-comptes.md` (5 comptes actifs, ménage du 07/12). Mots de passe dans le gestionnaire d'Antoine. Nouveau compte de test = alias `monie.ant+…` ou `nexxia.studio+…`.
- Dashboard staging : dernier déploiement Vercel de `develop` (projet gymbook-app).
- Mollie test : annuler un abonnement de test par l'API (`DELETE /v2/customers/<cst>/subscriptions/<sub>`) avec la clé de test, jamais la clé live. Le tableau de bord Mollie est en lecture seule pour les abonnements.
- Build staging iOS : `git checkout develop && git pull`, puis depuis `apps/mobile` : `EXPO_NO_DOTENV=1 eas build --profile preview-staging --platform ios` (dans un vrai terminal).
- Fonctions : `supabase functions deploy <fn> --project-ref <ref>` depuis `develop` (staging) ou `main` (prod, GO d'Antoine) à jour, APRÈS la fusion de la PR.

## Attention
- Tests rouges : eslint du dashboard (79 erreurs existantes, hors périmètre).
- Questions ouvertes pour Antoine : —
