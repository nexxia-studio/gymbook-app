# GYM-440 — Imports des fonctions serveur : du CDN esm.sh au registre npm, version exacte

Ticket : GYM-440 (absorbe GYM-436). Branche `fix/gym-440-imports-fonctions`, depuis `origin/develop` (3a46c97).

## Problème

La CI « Edge Functions » échoue en « Integrity check failed for remote specifier » sur
`https://esm.sh/tslib@2.8.1/denonext/tslib.mjs` : esm.sh a reconstruit ce fichier (même URL,
même version, autre contenu). `deno.lock` (racine du dépôt) attend `c38da5dd…`, esm.sh sert
`ebce3cd5…`. L'échec est stable : la relance unique de la CI reçoit le même contenu.

## Contrôle préalable de la chaîne d'approvisionnement (fait le 18/12, avant tout changement)

- Tarball npm `tslib-2.8.1.tgz` : sha512 recalculé = `integrity` publiée par le registre
  (`sha512-oJFu94HQ…S/2w==`).
- Nouveau `tslib.mjs` d'esm.sh (`ebce3cd5…`, 11 220 octets) : en-tête `/* esm.sh - tslib@2.8.1 */`,
  code minifié, ligne `sourceMappingURL`. Aucune URL, aucun `fetch`, `eval`, `Deno`, `process`
  ni `import()`.
- Ancien `tslib.mjs` (`c38da5dd…`, 11 226 octets), retrouvé dans le cache Deno local
  (téléchargé le 19/08/2026) : diffère du nouveau par **6 parenthèses** seulement, autour de
  trois expressions `function` dans des ternaires. Aucun autre octet.
- `tslib.es6.mjs` du paquet npm, minifié localement par esbuild 0.27.7 : identique au code
  d'esm.sh au renommage près de trois identifiants minifiés (`g`/`j`/`O`) et à ces mêmes
  parenthèses. Le code de tslib n'a pas changé ; seule la sortie de l'outil d'esm.sh a bougé.

## Décision

Importer depuis le registre npm, en version exacte :

- `https://esm.sh/@supabase/supabase-js@2` → `npm:@supabase/supabase-js@2.110.7`
- `https://esm.sh/standardwebhooks@1.0.0` → `npm:standardwebhooks@1.0.0`

**Pas une nouvelle dépendance (règle 9).** Ce sont les mêmes paquets, aux mêmes versions que
celles que `deno.lock` résolvait déjà (`@2` → 2.110.7 ; standardwebhooks 1.0.0). Seul le canal
change : le tarball publié sur npm, dont l'empreinte `integrity` est immuable (npm interdit de
republier une version), au lieu d'un fichier reconstruit à la demande par un CDN.

Gains : empreintes stables dans `deno.lock` ; plus de plage `@2` qui pouvait embarquer deux
versions différentes selon la date de déploiement (staging et prod non garantis identiques).

Risque : l'empaquetage des fonctions Supabase doit accepter les spécifiants `npm:`. À vérifier
sur le staging avec une fonction peu critique (choix du cockpit), avant toute fusion.

## Tâches

0. **[security]** `deno.json` racine (voir l'écart ci-dessous), condition des tâches 2 à 5.
1. **[security]** Garde-fou : `_shared/remote_imports_test.ts` échoue si un import
   `https://esm.sh` (ou tout autre import `http(s)://`) apparaît dans `supabase/functions`, ou
   si un spécifiant `npm:` n'a pas de version exacte. Écrit d'abord, rouge sur l'état actuel.
2. **[security]** Remplacer les 54 imports supabase-js (51 fichiers, 3 fichiers en ont deux) et
   l'import standardwebhooks (1 fichier). Le garde-fou passe au vert.
3. **[security]** Régénérer `deno.lock` : plus aucune entrée esm.sh, entrées `npm` avec
   `integrity` sha512 du registre. Vérifier l'`integrity` de supabase-js et standardwebhooks
   contre `registry.npmjs.org`.
4. **[security]** CI : retirer la relance unique sur « Integrity check failed » de l'étape
   « Bancs Deno » (elle masquait la dérive), et le commentaire esm.sh devenu faux.
5. Bancs Deno verts en local : `cd supabase/functions && deno test --no-check --allow-read`,
   plus `deno check` de toutes les fonctions.
6. `docs/gotchas.md` : piège « imports npm à version exacte ».
7. PR vers `develop`, résultat de la CI rapporté. Arrêt : ni déploiement ni fusion.

## Écart découvert en cours de route : `deno.json` racine (18/12)

Le `package.json` de la racine (scripts npm du dashboard) fait passer Deno 2 en mode
« node_modules manuel » : tout import `npm:` échoue (« Could not find a matching package …
in the node_modules directory »), y compris la commande de banc
`cd supabase/functions && deno test --no-check --allow-read`.

Ajout d'un `deno.json` minimal à la racine, sans dépendance ni table d'imports :

```json
{ "nodeModulesDir": "none", "lock": { "path": "./deno.lock", "frozen": true } }
```

- `nodeModulesDir: none` : les paquets npm viennent du cache global de Deno, vérifiés contre
  `deno.lock` ; aucun `node_modules` créé.
- `lock.frozen: true` : un import absent du lock fait échouer `deno check` / `deno test` au lieu
  de réécrire le lock en silence. Ajouter ou changer une version = commande explicite
  (`deno cache --frozen=false <fichiers>`) et diff du lock relu dans la PR.
- Le lock reste à la racine, les commandes de la CI et des bancs sont inchangées.

À vérifier au déploiement staging : que l'empaquetage Supabase (CLI) accepte les `npm:` et
n'est pas gêné par le `package.json` ou le `deno.json` de la racine. Limite à connaître : le CLI
cherche a priori un `deno.json` dans le dossier de la fonction, pas à la racine du dépôt ;
`deno.lock` protège donc la CI et le poste local, pas forcément l'empaquetage. Les versions
directes restent exactes (écrites dans l'import), mais les dépendances indirectes (tslib,
iceberg-js, phoenix) sont résolues par l'empaquetage selon les plages déclarées par supabase-js.
Lire les journaux du déploiement staging sur ce point.

## Hors périmètre

- Aucun déploiement, staging ou prod. Les fonctions en prod gardent leur empaquetage actuel ;
  chacune prendra les imports npm à son prochain déploiement normal, sur GO d'Antoine.
- Pas de table d'imports : la version reste écrite dans chaque import, comme aujourd'hui.
