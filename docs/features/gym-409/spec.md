# GYM-409 : gérant d'une salle, membre des autres

## Étape 0 : confinement (cette PR)

**Problème.** `is_gym_admin()` ne lit que `profiles.role`. La salle où un `gym_admin` est actif est donc celle qu'il administre. Un compte pouvait devenir gérant d'une salle étrangère : `create_gym_self_serve` (devient `gym_admin`), puis `join_gym_self_serve('<slug deviné>')`, puis `switch_active_gym` ou un PATCH de `profiles.gym_id`.

**Règle.** Un profil `role = 'gym_admin'` ne change jamais de salle active par le client et ne rejoint aucune autre salle en self-serve. `super_admin` n'est pas concerné. `service_role` et `postgres` restent libres (admin, autoheal, `attach_profile_to_gym`).

**Refus.** HINT `GYM_ADMIN_GYM_LOCKED` : SQLSTATE `42501` sur le PATCH (trigger), `PT403` sur les RPC. Le client lit le HINT avant le SQLSTATE (PT403 a déjà deux autres sens).

**Scénarios (staging).**
1. `admin-multi` (gérant de Studio Test, membre des 3 salles) : bascule, PATCH `gym_id`, adhésion self-serve → refusés. PATCH d'une autre colonne → OK.
2. `r1` (membre) : adhésion self-serve, bascule aller-retour, PATCH vers une salle où il est membre → OK. PATCH vers une salle étrangère → refusé (GYM-338).
3. Compte neuf : `create_gym_self_serve` OK, puis `join_gym_self_serve('dopamine-staging')` refusé, aucune adhésion Dopamine.
4. App mobile, gérant : message propre (bascule, lien profond, échec de rattachement), pas d'erreur brute ; à l'ouverture, le serveur garde la main sans annonce « pas membre ».

**Hors périmètre.** Laisser un gérant consulter ses autres salles en tant que membre : étapes suivantes de GYM-409.

## Points de reprise (audit sécurité, 09/12)
- **Coach (GYM-176).** La garde vise `role = 'gym_admin'` (liste noire, conforme au brief). Le CHECK de `profiles.role` autorise aussi `coach`, sans droit attaché aujourd'hui. Le jour où un coach aura des droits liés à sa salle active, étendre la garde (ou passer en liste blanche `member` / `super_admin`).
- **`attach_profile_to_gym`** (service_role) pose `role = p_role` même si la salle active diffère de `p_gym_id`. Pas atteignable aujourd'hui (comptes neufs seulement, autoheal passe NULL). Défense en profondeur possible : ne poser le rôle que `WHERE gym_id = p_gym_id`.
- **Super admin** : déplacer le `gym_id` d'un gérant par un PATCH client est désormais refusé (le trigger lit `OLD.role` de la ligne). Passer par une RPC `SECURITY DEFINER` ou le service.
- **Banc** : joué sur le staging (demande du brief), pas en local comme le veut `.claude/rules/tests.md`.
