# GYM-348 — Alignement des Edge Functions sur le dépôt (11/12/2026)

Branche `chore/gym-348-edge-functions`, depuis `develop` 91e3699. Aucun changement de code :
ce document est le seul livrable versionné.

## Constat de départ

`scripts/drift-check` : 43 écarts Edge Functions (21 prod, 22 staging), 0 écart de schéma,
0 écart `verify_jwt`. Prod et staging portent exactement le même code pour chaque fichier en
écart (mêmes empreintes git).

## Correctif fait en direct ? Non

Chaque fichier déployé en écart a été comparé, par empreinte git (`git hash-object`), à tout
l'historique du fichier dans le dépôt. **Les 8 contenus distincts correspondent tous à un
commit existant** : la prod n'embarque que d'anciennes versions du dépôt, aucun code absent
du dépôt.

| Contenu déployé | Version du dépôt correspondante | Commits manquants jusqu'à `develop` |
|---|---|---|
| `_shared/active-subscription.ts` | 15fc09d (24/08, GYM-252) | 6bcc02a (GYM-190) |
| `_shared/notify.ts` (a) | dd54f54 (23/11, GYM-391) | ba5ce1c (GYM-190), 7ac4294 + 116a73d (GYM-408) |
| `_shared/notify.ts` (b) | ba5ce1c (25/11, GYM-190) | 7ac4294 + 116a73d (GYM-408) |
| `_shared/gym-branding.ts` | 5a346c4 (26/08, GYM-284) | bf4fa49 (essai 14 jours) |
| `_shared/mollie-token.ts` | 074e299 (26/05, GYM-66) | ceacfa0 (GYM-346) |
| `delete-account/index.ts` | 19b35f4 (25/11, GYM-190) | 77da191 (GYM-114) |
| `get-progression/index.ts` | 4d6dbfb (26/05, GYM-57) | 2bd2085 (GYM-350) |
| `invite-team-member/index.ts` (staging seul) | 4763f33 (11/09, GYM-338) | 7b31cb6 (GYM-330) |

## Ce que chaque écart change

### a. Écarts dans `_shared` seulement

| Module | Ce qui change dans le code | Effet pour le membre ou le gérant | La prod change de comportement ? |
|---|---|---|---|
| `active-subscription.ts` | `PURCHASE_BLOCKING_STATUSES` gagne `paused` | Aucun : les 3 fonctions concernées (admin-book-member, create-booking, mark-attendance) n'utilisent que `ACCESS_SUBSCRIPTION_STATUSES` et `notExpiredFilter`, inchangés | Non |
| `notify.ts` | Champ `push_refus` dans le résultat de `notifier` ; une lecture de `profiles.push_token` en erreur lève au lieu de valoir « pas de jeton » ; types et texte `abonnementArrete` ajoutés | Aucun : sur erreur de lecture, le push reste écarté et la ligne de boîte Messages reste écrite, comme avant. Seul ajout : une ligne de log « push en erreur ». Aucune valeur exposée ne change (`notify-waitlist` renvoie `push_sent`, `admin-stop-subscription` lit `inbox_written` : identiques avant et après, y compris sur erreur de lecture du jeton) | Non (log seulement) |
| `gym-branding.ts` | Ajouts purs (54 lignes, 0 retirée) : `VINIZ_*`, `DASHBOARD_URL`, `VINIZ_BRANDING` | Aucun : les 5 fonctions concernées n'importent que `loadGymBranding`, `emailSender`, `emailShell` | Non |
| `mollie-token.ts` | `getMollieToken` (résultat détaillé) ; `getValidMollieToken` devient une enveloppe | Aucun : create-refund appelle `getValidMollieToken`, mêmes retours (`null` dans les mêmes cas). Ajout d'un log si le RPC échoue | Non (log seulement) |

### b. Écarts dans le code propre de la fonction

| Fonction | Ce qui change | Effet | La prod change ? |
|---|---|---|---|
| `delete-account` | Commentaire d'en-tête (RESTRICT depuis GYM-114) | Aucun | Non |
| `get-progression` | Cast `as unknown as` (TypeScript), effacé à la compilation | Aucun | Non |
| `invite-team-member` (staging seul) | Commentaire GYM-330 | Aucun | Non |

## `verify_jwt`

Déployé = `config.toml` pour les 19 fonctions, en prod comme en staging. Webhooks Mollie et
tâches planifiées (`mollie-webhook`, `mollie-subscription-webhook`, `notify-waitlist`,
`process-failed-renewals`, `send-sepa-prenotifications`, `send-subscription-reminders`) :
`false`. `create-booking`, `create-refund`, `create-payment`, `create-subscription`,
`delete-account` et les autres : `true`. Rien changé.

## Tableau des fonctions

| Fonction | Écart | Nature | Impact | Déployée staging | Retour arrière prod |
|---|---|---|---|---|---|
| admin-book-member | prod + staging | _shared : active-subscription, notify | aucun | oui | 6927f0c |
| admin-stop-subscription | prod + staging | _shared : notify | aucun | oui | e064416 |
| cancel-booking | prod + staging | _shared : gym-branding | aucun | oui | f62fb74 |
| cancel-slot | prod + staging | _shared : notify | aucun | oui | 61a3e70 |
| confirm-waitlist | prod + staging | _shared : gym-branding | aucun | oui | f62fb74 |
| create-booking | prod + staging | _shared : active-subscription, notify | aucun | oui | 6927f0c |
| create-refund | prod + staging | _shared : mollie-token | aucun (log en plus) | oui | 2bd2085 |
| delete-account | prod + staging | code propre, commentaires | aucun | oui | 4164c90 |
| get-progression | prod + staging | code propre, cast TS | aucun | oui | 7b31cb6 |
| invite-team-member | staging seul | code propre, commentaires | aucun | oui | sans objet (prod alignée) |
| mark-attendance | prod + staging | _shared : active-subscription, notify | aucun | oui | 6927f0c |
| mollie-subscription-webhook | prod + staging | _shared : notify | aucun | oui | e064416 |
| mollie-webhook | prod + staging | _shared : notify | aucun | oui | 61a3e70 |
| notify-waitlist | prod + staging | _shared : notify | aucun | oui | 61a3e70 |
| process-failed-renewals | prod + staging | _shared : gym-branding | aucun | oui | f62fb74 |
| send-communication | prod + staging | _shared : notify (`jetonsAcceptes` seul utilisé) | aucun | oui | 61a3e70 |
| send-sepa-prenotifications | prod + staging | _shared : gym-branding | aucun | oui | f62fb74 |
| send-subscription-reminders | prod + staging | _shared : gym-branding | aucun | oui | f62fb74 |
| slot-series-op | prod + staging | _shared : notify | aucun | oui | 61a3e70 |

## Déploiement staging

`supabase functions deploy <fn> --project-ref buovgpokubrkejunmauq --use-api` pour les 19,
depuis 91e3699 (= `origin/develop`) : 19 OK.

`scripts/drift-check` après : **0 écart staging ↔ dépôt**. Restent 21 écarts, tous côté
prod, ceux listés plus haut, en attente du GO.

## Recette staging

Fait :
- Démarrage des 19 fonctions (appel sans session, clé anon) : toutes répondent, aucune erreur
  de démarrage. Fonctions membre et gérant : 401 `UNAUTHORIZED`. Tâches planifiées : 401
  sans `X-Internal-Secret`. Webhooks Mollie : 200 « OK » rejeté par le garde du secret d'URL,
  sans écriture (comportement voulu, pas de relance Mollie).

- Suppression de compte (14/12, 09:35 UTC), sur un compte neuf avec historique, comme pour
  GYM-114 : `monie.ant+gym348@gmail.com` créé par l'API admin (mot de passe aléatoire, jamais
  écrit), 1 réservation passée et 1 paiement de 10 € ajoutés, puis `delete-account` appelé avec
  la session du membre : 200 `{"success":true}`. Après : email `deleted-371c382c-…@deleted.invalid`
  (auth et profil), banni jusqu'en 2126, `deleted_at` posé, nom « Compte supprimé », jeton push
  effacé ; la réservation, le paiement (10,00 €) et l'adhésion sont conservés. Logs : lus par
  le cockpit (verdict ci-dessous : aucune erreur).

Parcours faits à la main par Antoine sur le staging le 14/12, logs lus par le cockpit (pas
d'identifiants dans les prompts, au lieu du blocage du 11/12).

**Verdict du cockpit (14/12) : recette staging VALIDÉE, aucune erreur dans les logs.**

| Heure (14/12) | Parcours | Résultat |
|---|---|---|
| 09:26 / 09:27 | Réservation, annulation | create-booking 200 ; cancel-booking 200. Second appel d'annulation 1,5 s après : 400 « déjà annulée » (double envoi côté app, sans effet, hors périmètre) |
| 09:32 | Message du gérant | admin-send-push + send-notification 200, notification et écran Messages vus |
| 09:35:49 | Suppression de compte (membre 371c382c…) | delete-account 200, aucune erreur |
| 09:39 | Pack 10 séances (carte, paiement test) | create-payment 200 ; mollie-webhook paid : 10 crédits, e-mail, facture INV-2026-0026 |
| 09:41 / 09:51 | Remboursement | create-refund 200 ; second appel 09:42 refusé par Mollie (doublon), 502 côté gérant (ergonomie, GYM-421) ; webhook du remboursement 09:51 : paiement `refunded` 170 €, crédits retirés |
| 09:49 | Abonnement (paiement test + webhook) | create-subscription 200 ; mollie-subscription-webhook first paid : mandat activé, abonnement actif jusqu'au 14/03/2027, facture INV-2026-0027 |
| 10:20-10:24 | Liste d'attente (r1, r2) | create-booking r1 200, create-booking r2 en liste d'attente 200, cancel-booking r1 200 (1 notifié), notify-waitlist + send-notification 200, confirm-waitlist r2 200. Deux cancel-booking 403 à 10:22 depuis l'onglet Planning : l'app a envoyé la réservation de r2 en étant connectée en r1 (état local non vidé au changement de compte), refus serveur correct, hors périmètre (GYM-423) |
| 14/12 | Tâches planifiées (rappels, absences, rappels d'abonnement, essais, SEPA) | 200, aucune erreur |


Hors périmètre ouverts : GYM-421 (remboursement en double : 502 côté gérant), GYM-422 (secret
du webhook visible dans les logs de la plateforme), GYM-423 (état local non vidé au
changement de compte).

Vu l'inventaire (aucun changement de comportement, uniquement des logs en plus), la recette
porte surtout sur le bon empaquetage : chaque fonction doit démarrer et aller au bout de son
parcours nominal.

## Commandes de déploiement prod (non lancées, GO d'Antoine)

Pré-requis : recette staging des parcours ci-dessus faite et logs relus (`/qa` OK, constitution n°6), security-auditor OK, PR `develop` → `main` fusionnée (seul écart de fonctions entre les deux : le
commentaire de `delete-account`), puis depuis le dépôt :

```
git checkout main && git pull --ff-only
# Arrêter si l'une de ces deux lignes échoue : deploy --use-api envoie le DISQUE, pas le commit.
test -z "$(git status --porcelain -- supabase/)" || { echo "arbre non propre"; exit 1; }
git diff --quiet 91e3699 HEAD -- supabase/functions supabase/config.toml || { echo "code différent de celui recetté"; exit 1; }

# 1. Sans effet sur l'exécution
supabase functions deploy get-progression --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy delete-account --project-ref fcjupgvmjkqztxtwymdb --use-api

# 2. Courriers (gym-branding, ajouts purs)
supabase functions deploy cancel-booking --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy confirm-waitlist --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy send-subscription-reminders --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy send-sepa-prenotifications --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy process-failed-renewals --project-ref fcjupgvmjkqztxtwymdb --use-api

# 3. Notifications et réservations (notify, active-subscription)
supabase functions deploy notify-waitlist --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy send-communication --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy cancel-slot --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy slot-series-op --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy mark-attendance --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy admin-book-member --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy create-booking --project-ref fcjupgvmjkqztxtwymdb --use-api

# 4. Argent et Mollie, en dernier, un par un, logs lus entre chaque
supabase functions deploy admin-stop-subscription --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy create-refund --project-ref fcjupgvmjkqztxtwymdb --use-api
supabase functions deploy mollie-webhook --project-ref fcjupgvmjkqztxtwymdb --use-api
curl -s -X POST https://fcjupgvmjkqztxtwymdb.supabase.co/functions/v1/mollie-webhook   # attendu : OK (garde du secret, verify_jwt=false). 401 = retour arrière immédiat
supabase functions deploy mollie-subscription-webhook --project-ref fcjupgvmjkqztxtwymdb --use-api
curl -s -X POST https://fcjupgvmjkqztxtwymdb.supabase.co/functions/v1/mollie-subscription-webhook   # attendu : OK (garde du secret, verify_jwt=false). 401 = retour arrière immédiat

# 5. Contrôle
scripts/drift-check   # attendu : 0 écart Edge Functions
```

`invite-team-member` n'est pas dans la liste : la prod est déjà alignée.
Retour arrière d'une fonction : redéployer depuis le commit de la colonne « Retour arrière prod »
(paquet complet identique à la prod d'avant, vérifié fichier par fichier, tous dans `main`),
dans un worktree, jamais en modifiant `main`. Pas depuis les commits du tableau « Correctif
fait en direct ? » : ils sont par fichier, et ramèneraient d'autres fichiers plus anciens.
