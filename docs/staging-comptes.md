# Comptes staging

Projet Supabase staging `buovgpokubrkejunmauq`. État au 07/12/2026, après le ménage.
Les mots de passe sont dans le gestionnaire d'Antoine, jamais dans le dépôt. Les comptes `gym428m*` n'ont jamais reçu de mot de passe : sessions par lien magique (API admin).

## Les comptes actifs

| Compte | Rôle | Salle | Membre de | Sert à |
|---|---|---|---|---|
| `monie.ant+admin-clone@gmail.com` | gérant | Dopamine (Staging Clone) | Dopamine (Staging Clone) | Gérant de référence du clone Dopamine (dashboard, envois, recettes gérant) |
| `monie.ant+admin-multi@gmail.com` | gérant | Studio Test Staging | les trois salles | Cas GYM-409 : gérant d'une salle, simple membre des deux autres (mode multi-salles, bascule de salle, droits) |
| `monie.ant+r1@gmail.com` | membre | Dopamine (Staging Clone) | Dopamine (Staging Clone) | Membre de recette n°1 (réservation, paiement test, messages) |
| `monie.ant+r2@gmail.com` | membre | Dopamine (Staging Clone) | Dopamine (Staging Clone) | Membre de recette n°2 (scénarios à deux membres : liste d'attente, promotion, capacité) |
| `nexxia.studio+cockpit@gmail.com` | super admin | aucune | aucune | Vue Nexxia transverse (cockpit, toutes salles) |
| `monie.ant+admin-yoga@gmail.com` | gérant | Studio Yoga Test 1 | Studio Yoga Test 1 | Gérant de la salle sacrifiable de `test:rls` (invité le 17/12 par le parcours normal, décision d'Antoine) |
| `monie.ant+gym428m1@gmail.com` | membre | Dopamine (Staging Clone) | Dopamine (Staging Clone) | Membre **sans droits** (ni abonnement ni crédit), recette GYM-428 |
| `monie.ant+gym428m4@gmail.com` | membre | Dopamine (Staging Clone) | Dopamine (Staging Clone) | Membre **suspendu** (`suspended_until` posé jusqu'au 16/01/2027), recette GYM-428 |

Autre compte conservé : `chui.sam.01@gmail.com` (membre, Dopamine Staging Clone), gardé sur décision d'Antoine (08/12).

Compte neutralisé gardé volontairement : `monie.ant+gym114@gmail.com` (id `65bbe02c-e8bb-4646-8ad3-59ccc2c44ab7`, Studio Test Staging), supprimé par `delete-account` le 10/12/2026 pour la recette GYM-114. Son email est devenu `deleted-65bbe02c-…@deleted.invalid`. Il garde 1 réservation passée et 1 paiement de 10 € : c'est la preuve que la suppression conserve l'historique. Ne pas le nettoyer.

Compte de recette GYM-428 `monie.ant+gym428m2@gmail.com` (id `443da7c1-1208-4ef4-9c69-b578bfe51699`, membre à crédits, Dopamine Staging Clone) : supprimé par `delete-account` le 18/12/2026 sur demande d'Antoine, sans formule (pas de 409). Ses 2 réservations confirmées ont été annulées par le parcours normal, ses crédits remis à 0 ; l'historique reste.

Comptes de recette GYM-414 (10/12/2026) : `monie.ant+gym414a@gmail.com` (id `3474030e-6686-4367-bac4-54236679502d`) et `monie.ant+gym414b@gmail.com` (id `dd8ac410-8890-49e6-bf9e-ec37f7f20968`), Dopamine (Staging Clone), créés pour la recette du bucket avatars puis supprimés par `delete-account` le jour même. Aucun historique. Le dossier avatars de `gym414a` a été purgé.

Compte de recette GYM-348 (14/12/2026) : `monie.ant+gym348@gmail.com` (id `371c382c-dc50-45f7-941b-330eb4f40cb4`, Dopamine (Staging Clone)), créé par l'API admin avec un mot de passe aléatoire jamais écrit, puis supprimé par `delete-account` après le redéploiement des Edge Functions. Il garde 1 réservation passée (créneau du 27/11) et 1 paiement de 10 € inséré à la main (`plan_id` `recette-gym348`, sans Mollie). Même rôle que `gym114` : ne pas le nettoyer.

Compte de recette GYM-411 L1 (16/12/2026) : `monie.ant+gym411r@gmail.com` (id `51662458-478f-4cc4-89be-137facd5ac92`, Studio Test Staging), invité comme gérant par `admin-multi` (scénario 6 de `docs/recettes/gym-411-l1.md`), accès retiré (scénario 7), puis supprimé par `delete-account` le jour même (session obtenue par lien magique admin, aucun mot de passe écrit). Aucune réservation ni paiement. Il garde sa ligne `gym_staff` révoquée sur Studio Test Staging : c'est la preuve que la révocation n'efface pas l'historique. Ne pas la nettoyer.

Les comptes `deleted-…@deleted.invalid` sont des comptes supprimés : profil anonymisé, connexion bannie. Ne pas les réutiliser.

## Salles

- **Dopamine (Staging Clone)** : gérant `admin-clone`.
- **Studio Test Staging** : gérant `admin-multi`.
- **Studio Yoga Test 1** : gérant `admin-yoga` depuis le 17/12 (décision d'Antoine, pour `test:rls`). `admin-multi` n'y est que membre (cas GYM-409).

## Règles

- **Tout nouveau compte de test = alias `monie.ant+…@gmail.com` ou `nexxia.studio+…@gmail.com`.** Les mails arrivent, la récupération de mot de passe fonctionne. Plus de `@staging.test` ni d'autre domaine inventé : ces mails n'arrivent nulle part.
- Ajouter le compte à ce tableau dans la même PR que la recette qui le crée.
- Supprimer un compte de test : même traitement que la fonction `delete-account` déployée (anonymisation et bannissement). Jamais de `DELETE` sur `auth.users` : depuis GYM-114 il est refusé (23503) dès que le membre a un historique (paiements, réservations, crédits, abonnements, pénalités, consentements) ; sans historique, il effacerait le compte sans trace.
- Abonnement Mollie de test à arrêter : par l'API avec la clé de test, jamais la clé live.

## Ménage du 07/12/2026

- Trois comptes `@staging.test` convertis en alias, sans changer leur mot de passe, leur rôle ni leurs salles : `admin.dopamine` → `admin-multi`, `member.dopamine` → `r2`, `admin.cockpit` → `cockpit`.
- 16 comptes de test supprimés selon la méthode `delete-account`, sans réservation à venir ni abonnement Mollie.
- Deux formules « Illimité 12 mois, paiement unique » encore actives (`qa4`, `admintest`) ont d'abord été clôturées : statut `cancelled`, motif « nettoyage staging ». Rien n'a été écrit dans les paiements, et aucun email ni push n'est parti.
