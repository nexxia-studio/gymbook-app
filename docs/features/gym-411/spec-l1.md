# Spec GYM-411, lot L1 : table `gym_staff` et droit gérant lu depuis elle

**Créée le** : 14/12/2026 (session de nuit autonome) · **Statut** : brouillon, à valider par Antoine · **Plan** : `plan-l1.md`
**Base** : `inventaire.md` (même dossier) + décisions d'Antoine, commentaire Linear du 14/12 sur GYM-411.

## Points bloquants

Aucun point bloquant à l'écriture. Une limite de méthode : les migrations ne peuvent pas être appliquées cette nuit. Les tests jouent donc les migrations **dans** la transaction du banc, sur le staging, puis font ROLLBACK (`supabase/tests/gym411_l1_run.sh`). Ce n'est pas une application : rien ne persiste, le registre des migrations n'est pas touché.

## Objectif

Le droit gérant d'une salle doit venir d'une ligne explicite « X est gérant de la salle Y » (`gym_staff`), et non plus du seul `profiles.role`, sans rien changer de visible pour personne. C'est le socle des lots L2 (Edge Functions), L3 (multi-salles, app membre des gérants) et L4 (nettoyage de `profiles.role`).

## Hors périmètre

- Les Edge Functions (gardes, quotas `max_admins`, « dernier gérant ») continuent de lire `profiles.role` : c'est le lot L2.
- Le dashboard et l'app mobile ne changent pas. Le blocage des gérants dans l'app mobile reste (L3).
- Les 3 policies storage `gym-media` (lisent `profiles.role` directement) : inchangées, à basculer en L2 ou L4.
- La garde GYM-409 (`enforce_gym_id_immutable`, `switch_active_gym`, `join_gym_self_serve`, `claim_app_gym`) lit toujours `profiles.role` : inchangée.
- Le cockpit super admin.
- Le rôle `coach` (GYM-176) : la colonne l'accueillera, le CHECK ne l'autorise pas encore.
- Ajouter une colonne `gym_id` aux 3 tables F3 (elles n'en ont pas, voir les hypothèses).

## Comportement attendu

1. **Table `gym_staff`** : `id`, `user_id`, `gym_id`, `role`, `created_at`, `created_by`, `revoked_at`, `revoked_by`.
   - `role` en `text` + `CHECK (role IN ('admin'))`, à étendre à `'coach'` par migration dédiée (GYM-176).
   - Une seule ligne **active** (`revoked_at IS NULL`) par `(user_id, gym_id)` : index unique partiel.
   - Une ligne n'est **jamais supprimée** : DELETE refusé par un trigger. Seule transition permise : la révocation (poser `revoked_at`, et `revoked_by` s'il est connu). Pas de « dé-révocation » : un retour = une nouvelle ligne. L'historique est donc complet.
   - RLS activée. `anon` : aucun droit. `authenticated` : SELECT seulement, sur ses propres lignes, ou sur celles de sa salle active s'il en est gérant, ou toutes s'il est super admin. Aucune écriture client. En L1, `service_role` n'a que SELECT : seul le trigger de synchronisation (SECURITY DEFINER) écrit, pour que `gym_staff` ne diverge jamais de `profiles.role`.
2. **Remplissage initial** : une ligne `admin` active par profil `role = 'gym_admin'`, `deleted_at IS NULL`, `gym_id IS NOT NULL`, sur sa salle `gym_id`. Rien pour les supprimés en douceur, rien pour le super admin. Prod attendue : 7 lignes ; staging : 2.
3. **`is_gym_admin()` réécrite** : vrai si l'appelant a une ligne `gym_staff` active `admin` pour `get_my_gym_id()` (profil non supprimé), OU `is_super_admin()`. Même signature, même `SECURITY DEFINER`, même `search_path`, mêmes grants, même valeur NULL pour un appelant sans profil. Les 25 policies `gym_id = get_my_gym_id() AND is_gym_admin()` ne changent pas.
4. **F3** : les policies `FOR ALL USING (is_gym_admin())` de `activity_translations`, `gym_plan_translations`, `coach_sites` sont remplacées par une policy par verbe (INSERT, UPDATE, DELETE) réservée au gérant de la salle active, la salle étant lue sur la table parente (`activities`, `gym_plans`, `coaches` + `gym_sites`). Les policies SELECT « visibles par les membres » existantes restent. Les droits `anon` en écriture et TRUNCATE/TRIGGER/REFERENCES sont retirés sur ces 3 tables.
5. **Double source pendant la transition (L1 à L3)** : un trigger AFTER INSERT, et AFTER UPDATE quand `role`, `gym_id` ou `deleted_at` **changent vraiment**, sur `profiles` tient `gym_staff` en miroir de « profil `gym_admin` non supprimé, avec salle ». Il couvre tous les écrivains, présents et futurs :

   | Écrivain | Ce qu'il écrit dans `profiles` | Effet sur `gym_staff` |
   |---|---|---|
   | RPC `create_gym_self_serve` | `role = 'gym_admin'`, `gym_id` | ligne créée, `created_by` = le créateur |
   | RPC `attach_profile_to_gym(…, 'gym_admin')`, appelée par l'Edge Function `invite-team-member` | `role`, `gym_id` si NULL | ligne créée sur la salle active du profil |
   | Edge Function `team-access` (revoke) | `role = 'member'` | ligne révoquée |
   | Edge Function `delete-account` | `deleted_at` | ligne révoquée |
   | `service_role` / SQL d'administration (changement de salle d'un gérant, restauration) | `gym_id`, `deleted_at`, `role` | révocation de l'ancienne ligne, création de la nouvelle |
   | `handle_new_user`, `join_gym_self_serve`, `switch_active_gym`, `claim_app_gym`, `member_gyms_autoheal` | jamais `gym_admin` ; un gérant ne change pas de salle (GYM-409) | rien |

   **Aucune Edge Function n'est modifiée en L1** : toutes passent par une écriture de `profiles` que le trigger voit.
6. **Requête de contrôle** (dans la recette) : « profils `gym_admin` actifs ↔ `gym_staff` actif » rend 0 ligne.
7. **Coexistence gérant et membre** : un même compte peut avoir une ligne `gym_staff` active et une ligne `member_gyms` pour la même salle. C'est déjà le cas de tous les gérants actuels (création de salle et invitation créent l'adhésion).

## Critères d'acceptation (banc `supabase/tests/gym411_l1_gym_staff.sql`, staging, ROLLBACK)

- [ ] `gym_staff` existe, RLS activée, CHECK du rôle (`coach` refusé, 23514), une seule ligne active par (user, salle) (23505), DELETE et dé-révocation refusés.
- [ ] ACL : `anon` n'a aucun droit sur `gym_staff` ; `authenticated` n'a que SELECT ; `is_gym_admin()` garde les grants d'avant (anon et authenticated EXECUTE).
- [ ] Remplissage : requête de contrôle = 0 écart ; les gérants supprimés n'ont aucune ligne.
- [ ] Parité : pour **chaque** profil du staging, `is_gym_admin()` joué en tant que lui rend la même valeur que l'ancienne définition.
- [ ] Gérant de référence Dopamine (admin-clone, le « Nico » du staging) : voit exactement les mêmes réservations, paiements et profils de sa salle qu'avant la migration.
- [ ] `is_gym_admin()` lit bien `gym_staff` : une ligne sur une salle qui n'est pas la salle active ne donne rien ; une ligne révoquée ne donne rien ; super admin sans ligne garde le passe-droit.
- [ ] Synchronisation : création de salle, invitation (`attach_profile_to_gym`), retrait d'accès, suppression de compte et changement de salle par le service tiennent `gym_staff` à jour, l'historique révoqué restant en base.
- [ ] Coexistence : un gérant a sa ligne `gym_staff` et sa ligne `member_gyms` pour la même salle, et peut en recevoir une nouvelle sans conflit.
- [ ] F3 : un gérant ne peut ni écrire ni lire les traductions ou affectations d'une autre salle ; il le peut chez lui ; un membre ne peut rien écrire ; `anon` n'a plus de droit d'écriture.

## Scénarios utilisateur (recette `docs/recettes/gym-411-l1.md`)

1. **Nico inchangé** : admin-clone se connecte au dashboard du staging sur Dopamine (Staging Clone), voit planning, membres, paiements, équipe ; peut modifier une formule. Rien n'a changé.
2. **Membre inchangé** : r1 se connecte à l'app, réserve et annule un cours.
3. **Cockpit inchangé** : le super admin ouvre le cockpit.
4. **Retrait d'accès** : depuis Équipe, admin-multi retire un gérant invité pour la recette ; sa ligne `gym_staff` est révoquée, pas effacée.
5. **Contrôle** : la requête de contrôle rend 0 ligne, avant et après les scénarios.

## Données et sécurité

- Tables : `gym_staff` (nouvelle), `activity_translations`, `gym_plan_translations`, `coach_sites` (policies et grants).
- Fonctions : `is_gym_admin()` (corps), `sync_gym_staff_from_profile()` et `gym_staff_guard()` (nouvelles, triggers).
- Argent : non. Accès et RLS : oui → toutes les tâches de migration sont `[security]`.

## UI

Aucune.

## Hypothèses prises cette nuit

1. **Miroir par trigger plutôt que modification de chaque écrivain.** Un trigger sur `profiles` couvre tous les chemins, y compris ceux qu'on oublierait (SQL du cockpit, futurs scripts). Modifier chaque Edge Function laissait un risque d'oubli, avec deux issues graves : Nico perd l'accès ou quelqu'un garde des droits. Le trigger disparaîtra en L4.
2. **`revoked_by` / `created_by` NULL quand l'écriture vient du `service_role`** (`team-access`, `delete-account`, `invite-team-member`) : le trigger prend `auth.uid()`, absent dans ces appels. L2 écrira l'auteur réel. `created_by` du remplissage : NULL.
3. **Le miroir suit la salle active du profil**, y compris dans la 2e branche d'`attach_profile_to_gym` (rôle posé sur un profil dont la salle active est autre que `p_gym_id`) : c'est le comportement actuel (inventaire § 8), conservé à l'identique en L1. Branche non atteinte aujourd'hui (l'invitation ne vise que des comptes neufs). À corriger en L2.
4. **Miroir strict** : un gérant a au plus une ligne active, sur sa salle active ; une ligne posée sur une autre salle est révoquée au prochain changement de rôle, de salle ou de suppression de son profil. Normal en L1 (aucun gérant multi-salles, GYM-409). Le trigger devra changer en L3.
5. **`is_gym_admin()` garde la valeur NULL** pour un appelant sans profil (comme avant), pour ne rien changer aux appelants qui font `COALESCE` ou `NOT`. Un `gym_admin` sans salle passerait de vrai à faux : il n'en existe aucun (0 en prod et en staging), et toutes les policies exigeaient déjà sa salle.
6. **F3 sans colonne `gym_id`** : la salle est lue sur la table parente. Ajouter `gym_id` à ces tables est un changement de schéma hors du besoin F3 (tables vides en prod). À ouvrir comme dette.
7. **F3, super admin** : il perd l'écriture inter-salles sur ces 3 tables (il l'avait par `is_gym_admin()` sans filtre). Même règle que les 25 autres tables, où il est déjà borné par `get_my_gym_id()` (NULL chez lui). Aucun écran cockpit n'écrit ces tables.
8. **F3, lecture inter-salles retirée** : un gérant ne lit plus les traductions des autres salles (la policy `FOR ALL` la donnait). Lecture par les policies membres existantes, sur la salle active.
9. **Grants F3** : retrait d'INSERT/UPDATE/DELETE/TRUNCATE/TRIGGER/REFERENCES pour `anon`, et de TRUNCATE/TRIGGER/REFERENCES pour `authenticated` (TRUNCATE ignore la RLS). SELECT `anon` conservé (inoffensif, la policy rend 0 ligne), pour ne pas changer ce qu'un client anonyme reçoit (liste vide plutôt qu'erreur).
10. **Clés étrangères** : `user_id` → `profiles` en RESTRICT (même logique que GYM-114 : l'historique d'équipe ne disparaît pas avec un compte) ; `gym_id` → `nexxia_gyms` en RESTRICT ; `created_by` / `revoked_by` → `profiles` en SET NULL (l'auteur est une métadonnée, il ne doit pas bloquer une suppression).
11. **SELECT `authenticated` accordé dès L1** alors qu'aucun écran ne lit la table : c'est le minimum utile pour L3, et la RLS le borne. Pas d'INSERT/UPDATE/DELETE client.
12. **Une migration pour le socle** (table, garde, miroir, remplissage, `is_gym_admin()`), atomique : `is_gym_admin()` ne peut jamais lire une table vide. **Une seconde pour F3**, indépendante.
13. **Tests sur le staging par un banc qui inclut les migrations dans sa transaction** (voir Points bloquants). Le banc refuse de tourner hors du staging.
14. **Jusqu'en L4, on révoque un gérant par `profiles.role`** (ou `deleted_at`), jamais par `gym_staff` seul : le dashboard, la garde GYM-409 et les Edge Functions lisent encore `role`. Le miroir ne se déclenche que sur un vrai changement, pour qu'un PATCH neutre de `profiles.gym_id` (colonne écrivable par le client) ne recrée pas la ligne d'un gérant révoqué (audit de sécurité T2).
15. **`service_role` en lecture seule sur `gym_staff` en L1**, et une ligne naît active, datée par le serveur (`created_at` forcé, pas de ligne déjà révoquée) : pas d'historique inventé. L'écriture service arrive en L2.
16. **Tests de sécurité complémentaires sur la base locale** : les deux auditeurs ont travaillé sur `supabase start` (leur convention), en plus du banc staging.
