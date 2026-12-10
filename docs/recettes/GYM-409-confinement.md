# Recette GYM-409, étape 0 : confinement du gérant

**Date** : 09/12/2026 · **Environnement** : staging (`buovgpokubrkejunmauq`) · **Prod** : non touchée.

Banc : `supabase/tests/gym409_confinement.sql` (BEGIN … ROLLBACK, joué en `authenticated` + `request.jwt.claims`).

## Déployé relu avant la migration (prod et staging)
- `enforce_gym_id_immutable` : hash différent prod/staging, **écart = commentaires seulement** (staging a 2 blocs de commentaires en plus). La migration repart du corps PROD.
- `join_gym_self_serve` : écart de mise en forme seulement.
- `create_gym_self_serve` (non modifiée) : écart = commentaires seulement.
- `claim_app_gym` : écart = commentaires seulement. 4e fonction `SECURITY DEFINER` exécutable par `authenticated` qui écrit `profiles.gym_id` : garde ajoutée en défense en profondeur (après le retour `already_attached`).
- `switch_active_gym` : identique.
- `role` n'est pas dans les colonnes modifiables par `authenticated` : pas de contournement par auto-rétrogradation.
- Prod : aucun `gym_admin` n'a plus d'une adhésion → aucun compte réel bloqué par la règle.

## ACL (avant = après, staging)
`switch_active_gym`, `join_gym_self_serve`, `claim_app_gym` : `postgres`, `authenticated`, `service_role` ; `anon` exclu. ACL de `enforce_gym_id_immutable` (trigger) inchangées ; sa définition reçoit la garde. Prouvé par le banc pour `anon` (cas ACL).

## Rouge (avant migration 20261209100000)
La chaîne d'attaque aboutissait : compte neuf → `create_gym_self_serve` → `join_gym_self_serve('dopamine-staging')` OK → `switch_active_gym` OK → actif chez Dopamine avec le rôle `gym_admin`. 11 cas rouges sur 22.

## Revue : course create ∥ join (GYM-409b)
Le reviewer a montré que la garde lisait `profiles.role` sans verrou : `create_gym_self_serve` et `join_gym_self_serve` lancés en parallèle par un compte neuf contournaient la règle. Seconde migration `20261209110000_gym409_confinement_verrou` : rôle lu `FOR UPDATE` dans les trois gardes (switch, join, claim). La course ne se rejoue pas dans une seule session : le banc vérifie le verrou dans le déployé (cas 24). Rouge avant cette migration (cas 24), vert après.

## Audit sécurité (GYM-409c)
Aucun bloquant. Corrigé : un gérant supprimé en douceur (`deleted_at`) passait la garde (rôle lu NULL). Troisième migration `20261209120000_gym409_garde_profil_supprime` : rôle lu sans filtre `deleted_at`. Rouge avant (cas 24 et 25), vert après. Points notés sans correction ici : voir la spec (coach / GYM-176, `attach_profile_to_gym`, super_admin par PATCH).

## Vert (staging, après les trois migrations) : 27 / 27
```
n,ok,cas,attendu
1,true,admin-multi : switch_active_gym → Yoga (membre),ERR PT403 GYM_ADMIN_GYM_LOCKED
2,true,admin-multi : switch_active_gym → Dopamine (membre),ERR PT403 GYM_ADMIN_GYM_LOCKED
3,true,admin-multi : PATCH profiles.gym_id → Yoga,ERR 42501 GYM_ADMIN_GYM_LOCKED
4,true,admin-multi : PATCH profiles.gym_id → NULL,ERR 42501 GYM_ADMIN_GYM_LOCKED
5,true,admin-multi : join_gym_self_serve(studio-yoga-test-1),ERR PT403 GYM_ADMIN_GYM_LOCKED
6,true,admin-multi : join_gym_self_serve(dopamine-staging),ERR PT403 GYM_ADMIN_GYM_LOCKED
7,true,admin-multi : PATCH first_name (autre colonne),OK 1
8,true,admin-multi : salle active inchangée,11111111-1111-1111-1111-111111111111
9,true,r1 : join_gym_self_serve(studio-yoga-test-1),OK {
10,true,r1 : switch_active_gym → Yoga,"OK {""gym_id"""
11,true,r1 : switch_active_gym → Dopamine (retour),"OK {""gym_id"""
12,true,r1 : PATCH gym_id → Yoga (membre),OK 1
13,true,r1 : PATCH gym_id → Studio Test (non membre),ERR 42501
14,true,"gym409 : profil neuf, sans salle"
15,true,gym409 : create_gym_self_serve,OK {
16,true,gym409 : join_gym_self_serve(dopamine-staging),ERR PT403 GYM_ADMIN_GYM_LOCKED
17,true,gym409 : switch_active_gym → Dopamine,ERR PT403 GYM_ADMIN_GYM_LOCKED
18,true,gym409 : PATCH gym_id → Dopamine,ERR 42501 GYM_ADMIN_GYM_LOCKED
19,true,gym409 : claim_app_gym(Dopamine) reste un no-op,"OK {""status"": ""already_attached""}"
20,true,gym409 : aucune adhésion à Dopamine,0
21,true,gym409 : reste dans SA salle,gym409-banc
22,true,gym409 sans salle : claim_app_gym(Dopamine),ERR PT403 GYM_ADMIN_GYM_LOCKED
23,true,gym409 sans salle : ni salle active ni adhésion Dopamine,NULL 0
24,true,déployé : rôle lu FOR UPDATE dans les 3 gardes,"claim_app_gym
25,true,admin-multi supprimé : switch_active_gym → Yoga,ERR PT403 GYM_ADMIN_GYM_LOCKED
26,true,ACL : anon sans EXECUTE sur les 3 RPC,aucune
27,true,postgres : UPDATE gym_id d'un gérant,96294d6f-9b91-4e65-803c-a610547d0aaa
```

Après le banc : aucun compte `gym409`, aucune salle `gym409-*`, `admin-multi` toujours actif sur Studio Test. Migrations inscrites dans `supabase_migrations.schema_migrations` du staging (`gym409_confinement`, `gym409_confinement_verrou`, `gym409_garde_profil_supprime`).

## Mobile
- `npx tsx tests/gymRpcErrors.test.ts` : 6/6.
- `node scripts/verify-course-salle-active.mjs` : vert, scénario gérant ajouté (`server_wins` / `gym_admin_locked`, slug réaligné, aucune annonce).
- `npx tsc --noEmit` : OK.
