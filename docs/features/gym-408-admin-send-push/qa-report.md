# QA — GYM-408, message du gérant dans la boîte de réception — 07/12/2026

**Environnement** : staging uniquement (`buovgpokubrkejunmauq`), dashboard `staging.viniz.app` (dernier déploiement de `develop`), app iOS 1.2.4 staging (téléphone d'Antoine). Rien en production.
**Fonction** : `admin-send-push` version 4, déployée le 07/12 à 09:41 UTC ; `index.ts`, `handler.ts`, `_shared/notify.ts` et `_shared/internal-auth.ts` identiques à `origin/develop` (téléchargés et comparés).
**Salle** : Dopamine (Staging Clone), `a0000000-0000-0000-0000-0000000005ba`. Gérant : compte gérant du clone (identifiants hors dépôt).
**Ordre joué** : 0, 1, 1b, 2, 4, puis 3 en dernier.

| # | Scénario | Résultat | Preuve |
|---|---|---|---|
| 0 | Modale | PASS | Voir détail ; 1 seule ligne après double clic |
| 1 | Membre avec jeton, app fermée | FAIL (GYM-407) | Push reçu, `push_sent = true`, toast « Message envoyé. » ; le toucher ouvre l'accueil, pas Messages |
| 1b | Membre avec jeton, app ouverte | PASS côté serveur | `push_sent = true`, ligne écrite ; pastille à confirmer par Antoine |
| 2 | Membre sans jeton | PASS | Toast `no_token`, `push_sent = false`, ligne écrite |
| 4 | Membre d'une autre salle (appel forgé) | PASS | 403 `MEMBER_NOT_IN_GYM`, aucune ligne |
| 3 | Offre sans notifications | PASS | Toast `plan_off`, `push_sent = false`, ligne écrite ; état restauré et revérifié |

## Détail

### Cas 0 — modale (membre `monie.ant+qa1`, sans jeton)
- Titre « Message à Test » (prénom), zone vide, « Envoyer » grisé.
- Espaces seuls : « Envoyer » reste grisé.
- Collage de 1 280 caractères : coupé à 1000, compteur 1000/1000.
- Double clic sur « Envoyer » : une seule ligne `communication` (14:11:10 UTC), corps rogné, titre = « Dopamine (Staging Clone) », `gym_id` du clone, `push_sent = false`. Toast `no_token` affiché.
- Pendant l'envoi : bouton « Envoi… », « Annuler » désactivé.
- Échap pendant l'envoi : prouvé au cas 1b (la modale reste ouverte, toujours « Envoi… »).
- Modale rouverte sur un autre membre : zone vide.

### Cas 1 — membre avec jeton, app fermée (`monie.ant+r1`)
- Toast « Message envoyé. ». Ligne écrite (14:21:09 UTC), `push_sent = true`, titre = nom de la salle.
- Téléphone (Antoine) : notification reçue « Dopamine (staging clone) — QA GYM-408 cas 1 ».
- **Échec** : le toucher, app tuée, ouvre l'accueil (cloche avec pastille), pas l'écran Messages. Rattaché à **GYM-407** (navigation au toucher des push, app 1.2.4), cause identifiée par le cockpit. Ce n'est pas un défaut de GYM-408 : la ligne est écrite et le push part.
- `read = false` après le toucher du push : **pas un défaut**. Le push ouvre la liste ; seul le toucher d'un message dans la liste le marque lu.

### Cas 1b — même membre, app ouverte
- Message « QA GYM-408 cas 1b : app ouverte, la pastille doit passer à 1. » : ligne écrite (14:33:08 UTC), `push_sent = true`.
- Échap envoyé pendant l'envoi : la modale reste ouverte, « Annuler » désactivé.
- Le toast n'a pas été capturé (disparu avant la capture).
- Pastille à 1 dans l'app : à confirmer par Antoine.

### Cas 2 — membre sans jeton (`monie.ant+qa2`)
- Toast « Message envoyé dans l'app. Ce membre n'a pas activé les notifications : il le verra à sa prochaine ouverture. »
- Ligne écrite, `push_sent = false`, titre = nom de la salle.
- Affichage dans l'app à l'ouverture : non vérifié (pas d'appareil connecté à ce compte).

### Cas 4 — appel forgé vers une autre salle
- Session du gérant du clone, `POST /functions/v1/admin-send-push` avec `member_id` = `c1000000-0000-0000-0000-000000000001` (membre de « Studio Test Staging », absent de `member_gyms` du clone).
- Réponse **403** `{"error":true,"code":"MEMBER_NOT_IN_GYM"}`.
- Aucune ligne `notifications` pour ce membre (0 avant, 0 après).

### Cas 3 — offre sans notifications (joué en dernier)
- (a) État noté : **aucune ligne** `nexxia_features` pour le clone (`notifications_enabled` absente) ; `get_effective_plan` → plan `pro`, `notifications_enabled: true`.
- (b) Ligne absente → `INSERT` `notifications_enabled = false` (id `f90e6b3c-…`).
- (c) `get_effective_plan` → `notifications_enabled: false`. Envoi à `monie.ant+r1` (avec jeton, pour que seule l'offre bloque) : toast « Message envoyé dans l'app. Ton offre n'inclut pas les notifications sur téléphone. », ligne écrite (14:33:58 UTC), `push_sent = false`.
- (d) **Restauration** : `DELETE` de la ligne ajoutée (par son id). Revérifié : 0 ligne `nexxia_features` pour le clone, `get_effective_plan` → plan `pro`, `notifications_enabled: true`. État identique à (a).

## Non bloquant
- Le compteur compte les espaces de bordure avant rognage (5 espaces → 5/1000, alors que l'envoi les retire).
- Échap pendant l'envoi : non prouvé aux cas 0 et 1 (l'envoi finissait avant la touche) ; prouvé au cas 1b.

## Données laissées sur le staging
- Lignes `communication` de test : `monie.ant+qa1` (cas 0), `monie.ant+r1` (cas 1, 1b, 3), `monie.ant+qa2` (cas 2). Ménage des comptes : prompt séparé.
- `nexxia_features` du clone : restauré (aucune ligne).
