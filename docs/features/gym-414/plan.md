# GYM-414 + GYM-415 — Plan : bucket `avatars`, fin du listing public et limites

Constat (prod, 10/12/2026) : la policy « Avatar public read » (`FOR SELECT TO public USING bucket_id = 'avatars'`) permet de lister tout le bucket avec la clé anon, ce qui expose les identifiants des membres et leurs photos, toutes salles confondues. Le bucket n'a ni limite de taille ni restriction de type.

Décision d'Antoine (10/12) : **lecture par l'API limitée au propriétaire**, plutôt qu'une suppression pure. L'envoi mobile utilise `upsert: true`, qui exige une policy SELECT. Le bucket reste public : les photos s'affichent par URL publique, sans policy.

## Usages relevés (10/12)

| Usage | Fichier | Passe par la policy de lecture ? |
|---|---|---|
| Affichage profil mobile | `apps/mobile/components/profile/ProfileHeader.tsx:39`, `stores/useAuthStore.ts:276` | Non : URL publique stockée dans `profiles.avatar_url` |
| Affichage dashboard | `apps/dashboard/src/hooks/useMembers.ts:68`, `hooks/usePlanning.ts:305` | Non : URL publique |
| Envoi mobile | `apps/mobile/app/profile/edit.tsx:197` (`upsert: true`), `getPublicUrl` l. 203 | **Oui** (upsert) |
| Purge à la suppression de compte | `supabase/functions/delete-account/index.ts:200-202` | Non : client service_role |

Mesure prod (lecture seule) : 54 fichiers, 40 dossiers, tous `image/jpeg`, max 957 933 octets, p95 875 740.

## Tâches

1. **[security] [migration]** `supabase/migrations/20261210160000_gym414_avatars.sql` (idempotente) : « Avatar public read » remplacée par « Avatar owner read » (`TO authenticated`, dossier = `auth.uid()`) ; `file_size_limit` 5 Mio ; `allowed_mime_types` png, jpeg, webp. Rien d'autre.
2. **[security]** Banc `supabase/tests/gym414_avatars.sql` : catalogue, lecture seule, jouable en prod. Rouge en prod avant migration (6/8 en échec), vert sur le staging après (8/8). Le contrôle 8 compare les policies de lecture de `storage.objects` (tous rôles) à une liste blanche exacte : « Avatar owner read » et `gym_media_lecture_publique`. Les contrôles avatars de `gym348_alignement.sql` sont réduits à la présence du bucket (sinon rouge après GYM-414).
3. **[security]** Staging : migration appliquée le 10/12, registre identique au fichier (md5). Recette par l'API : 29/29 (anon ne liste rien, URL publique servie, envoi, remplacement, écrasement, cloisonnement entre membres, 5 Mio + 1 refusé, SVG/HTML/HEIC refusés, `delete-account` purge le dossier). Comptes `gym414a` et `gym414b` créés puis supprimés par `delete-account`.
4. Recette sur téléphone (11/12, Antoine) : envoi puis remplacement réels depuis l'app staging, compte `monie.ant+r1`, avec la nouvelle règle (upsert OK). Dossier r1 : 2 JPEG (42 146 et 57 532 octets), `avatar_url` pointe vers le second, servi en 200 `image/jpeg` par l'URL publique. Pas d'en-tête `X-Content-Type-Options: nosniff` sur Storage (voir points de reprise).
5. `scripts/drift-check` : seuls écarts de schéma = ceux de GYM-414 (policy, bucket, registre prod).
6. `reviewer` puis `security-auditor`, PR vers `develop`.
7. Prod : pg_dump par le cockpit, GO d'Antoine, migration, puis banc de catalogue (8/8 attendu).

## Points de reprise (hors périmètre)

- **`delete-account` peut laisser des photos après suppression du compte** (audit sécurité, 10/12) : la purge est conditionnée à `avatar_url` (`index.ts:197`). Un membre qui a retiré sa photo garde ses fichiers, servis par URL publique après l'anonymisation : effacement RGPD incomplet. De plus, `list()` s'arrête à 100 fichiers et les `{ error }` de `list`/`remove` ne sont pas lus. Correctif : purge sans condition, en boucle jusqu'à liste vide, erreur journalisée avec `member_id` seul. GYM-417 (fonction, donc déploiement séparé).
- **Idempotence de la migration par nom** : une « Avatar owner read » préexistante avec une autre expression serait gardée. Vérifié le 10/12 : elle n'existe pas en prod. Le fichier, déjà appliqué sur le staging, n'est pas modifié ; le contrôle 8 du banc la détecterait.

- **Retirer sa photo laisse le fichier dans le bucket** : `edit.tsx` remet seulement `avatar_url` à null. Remplacer sa photo laisse aussi l'ancien fichier (nouveau nom à chaque envoi). Le fichier reste servi par son URL publique tant que le compte existe. Il n'est purgé que par `delete-account`. Suivi : GYM-417.
- **Supprimer la policy de lecture** quand un build avec `upsert: false` sera la version minimale (le nom de fichier change à chaque envoi, l'upsert ne sert à rien).
- **HEIC** : refusé par le bucket. L'app n'en a jamais envoyé (recadrage `allowsEditing`, qui rend du JPEG), mais l'extension est déduite de l'URI locale : si un appareil rend un `.heic`, l'envoi échouera avec un message générique.
- **Pas de `nosniff` sur les URL publiques Storage** (relevé le 11/12) : risque faible, les navigateurs ne réinterprètent pas un `image/*` en HTML, et le bucket refuse les types non image déclarés. Le contenu réel n'est pas vérifié (un HTML déclaré `image/jpeg` passe). Non réglable par bucket côté Supabase.
- **Enregistrer la photo dès l'envoi** : GYM-418 (ouvert par le cockpit).
