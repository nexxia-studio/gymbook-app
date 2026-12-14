# Recette staging : GYM-426 (mollie-connect-oauth) et GYM-427 (get-progression)

Staging `buovgpokubrkejunmauq`, comptes dans `docs/staging-comptes.md`. Mot de passe hors fichier.
Jetons : se connecter avec chaque compte, récupérer l'`access_token` de la session.

```sh
F=https://buovgpokubrkejunmauq.supabase.co/functions/v1
# $ANON = clé anon staging, $TOKEN = access_token du compte testé
call() { curl -s -X POST "$F/$1" -H "Authorization: Bearer $TOKEN" -H "apikey: $ANON" -H 'Content-Type: application/json' "${@:2}"; }
```

## GYM-426 : mollie-connect-oauth

| # | Compte | Action | Attendu |
|---|---|---|---|
| 1 | membre | `call mollie-connect-oauth -H 'x-action: status'` | 403 `FORBIDDEN` |
| 2 | membre | `-H 'x-action: authorize'` | 403 `FORBIDDEN`, aucune ligne nouvelle dans `oauth_states` |
| 3 | membre | `-H 'x-action: callback' -d '{"code":"x","state":"y"}'` | 403 `FORBIDDEN` |
| 4 | membre | `-H 'x-action: disconnect'` | 403 `FORBIDDEN`, `gym_mollie_connections.status` inchangé |
| 5 | gérant | dashboard > Réglages > carte Mollie | statut affiché ; « Connecter » ouvre bien Mollie (403 absent) |
| 6 | gérant | parcours complet connexion Mollie test (si un compte test est libre) | connexion `active` |

Contrôle SQL après 2 et 4 :
`select count(*) from oauth_states where created_at > now() - interval '5 min';` et
`select status from gym_mollie_connections where gym_id = '<salle du membre>';`

## GYM-427 : get-progression

| # | Compte | Corps | Attendu |
|---|---|---|---|
| 7 | membre A | `{"gym_id":"<salle A>","member_id":"<A>"}` | 200, progression ; onglet Studio de l'app OK |
| 8 | membre A | `{"gym_id":"<salle A>","member_id":"<B, même salle>"}` | 403 `FORBIDDEN` |
| 9 | membre A | `{"gym_id":"<salle B>","member_id":"<A>"}` (salle dont A n'est pas membre) | 403 `MEMBER_NOT_IN_GYM` |
| 10 | gérant salle A | `{"gym_id":"<salle A>","member_id":"<B>"}` | 200 |
| 11 | gérant salle A | `{"gym_id":"<autre salle>","member_id":"<membre là-bas>"}` | 403 `FORBIDDEN` |

Préalable 7 : chaque profil rattaché (tous rôles) a une ligne `member_gyms` pour sa salle active, sinon il serait refusé :
`select count(*) from profiles p where p.gym_id is not null and not exists (select 1 from member_gyms m where m.member_id=p.id and m.gym_id=p.gym_id);` doit renvoyer 0 (staging ET prod avant le GO).
