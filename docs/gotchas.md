# Pièges connus

<!-- Une ligne par piège : symptôme → cause → parade. Grep avant d'ajouter. L'agent scribe alimente ce fichier. -->
<!-- Les pièges propres à une zone de code vivent dans .claude/rules/supabase.md et .claude/rules/frontend.md (sections « Pièges ViNiZ »). -->

- Edge Function appelée par un webhook Mollie renvoie 401 → le JWT est vérifié par défaut → `verify_jwt=false` pour ce webhook et vérification de l'événement dans la fonction (relecture via l'API Mollie).
- Montant ×100 ou ÷100 → colonne en euros lue comme des centimes (ou l'inverse) → vérifier l'unité de la colonne dans `information_schema` (deux conventions coexistent, voir `.claude/rules/supabase.md`).
- Enum Postgres impossible à modifier sans migration lourde → utiliser `text` + `CHECK (col IN (...))`.
- Lecture d'une grosse Edge Function par MCP (`get_edge_function`) qui déborde → chercher un mot-clé plutôt que tout lire.
- `delete-account` refuse un compte de test sans Mollie (409 `SUBSCRIPTION_ENGAGED`) → une formule active a `ends_at` futur, même à paiement unique → clôturer la formule avant de supprimer le compte.
- `set -- $var` en zsh ne découpe pas les mots (pas de word-splitting), la liste reste un seul argument → appels explicites, ou `${=var}` pour forcer le découpage.
- `supabase start` réutilise le volume Docker de la session précédente : les migrations ne sont PAS rejouées, l'ancienne base (et ses crons) repart → pour une base neuve, `supabase stop --no-backup` avant `supabase start` (GYM-424).
- Migration enregistrée sous une version qui n'est pas celle du fichier (ex. `gym410_admin_push_claims` en 20261216231154 au lieu de 20261216120000) → `apply_migration` du MCP Supabase horodate lui-même l'entrée du registre → ne jamais l'utiliser pour une migration du dépôt ; jouer le fichier et insérer `(version exacte du fichier, nom)` dans `supabase_migrations.schema_migrations` dans la MÊME transaction (convention GYM-361), puis relire le registre.
- `DROP FUNCTION` + `CREATE` pour changer une signature → ACL et `COMMENT` perdus → rejouer REVOKE (PUBLIC, anon, authenticated) / GRANT service_role et le COMMENT dans la même migration.
- PostgREST ne filtre ni ne trie les lignes parentes sur une colonne embarquée (`time_slots.starts_at` depuis `bookings`) → lecture séparée ou tri sur une colonne propre (`bookings.updated_at`, posé par `trg_bookings_updated`).
- Une Edge Function dont `index.ts` appelle `Deno.serve` n'est pas importable dans un test → sortir la décision dans `logic.ts` avec lectures injectées.
- Retrait de commentaires par regex dans un scan de sources → un `/*` dans un `//` ou une chaîne (`'image/*'`) avale le code suivant → scanner qui connaît les chaînes (`_shared/rpc_callsites_test.ts`).
- Tests dashboard lancés par `npx tsx` → l'alias `@/` n'est pas résolu et le JSX est en mode classique → composant testé sans alias, `globalThis.React` posé avant `await import`.
- Tests des Edge Functions : `cd supabase/functions && deno test --no-check --allow-read` (sans `--allow-read`, le garde-fou des sites d'appel RPC échoue).
- `. ./.env.test` (zsh) casse sur une apostrophe dans une valeur ou un commentaire (`unmatched '`) → charger le fichier au format dotenv : `node --env-file=.env.test --import tsx src/tests/rls-isolation.test.ts`.
- Repère ajouté à `SlotCard` invisible sur la grille du planning → la grille (FullCalendar, `PlanningCalendar.tsx`) a ses propres cartes dans `PlanningEventContent.tsx` ; `SlotCard` ne sert qu'à la liste mobile, et `WeekGrid.tsx` n'est plus importé nulle part → tout ajout sur une carte de créneau se fait dans les deux, et la relecture part de `pages/Planning.tsx` (GYM-428).
- Imports des fonctions serveur : `npm:<paquet>@<x.y.z>`, version exacte, jamais d'URL (`https://esm.sh/…`, plage `@2`) → esm.sh reconstruit ses fichiers sous la même URL (tslib@2.8.1 le 17/12) et `deno.lock` refuse l'empreinte, CI rouge stable (GYM-440). Le garde-fou `_shared/remote_imports_test.ts` l'impose. Le lock est figé par `deno.json` (racine) : une nouvelle dépendance ou version échoue en « lockfile is out of date » → `deno cache --frozen=false <fichiers>` depuis la racine, puis vérifier les `integrity` du diff contre `registry.npmjs.org`. Sans `deno.json`, le `package.json` racine met Deno en mode node_modules manuel et tout `npm:` échoue.

- Déploiement de fonctions vers la prod refusé pour Claude Code (MCP ou CLI) → `.claude/settings.json` interdit `supabase functions deploy` sur la prod → Antoine lance la commande lui-même depuis le worktree de release ; ne pas contourner par le connecteur MCP.
- Requête sur `bookings.created_at` en erreur (colonne absente) → la table n'a que `booked_at` ; `notifications` se filtre par `member_id` → lire les colonnes dans `information_schema` avant d'écrire la requête.
- Banc SQL joué par le connecteur MCP Supabase qui doit tout annuler → pas de BEGIN/ROLLBACK possible par cet outil → tout en une seule requête (transaction implicite) et bloc `DO` qui finit par `RAISE EXCEPTION` portant le relevé ; les requêtes destructives demandent la confirmation de l'utilisateur, qui expire au bout de 10 minutes (GYM-430).
- Banc qui pose une réservation de référence : la ligne existante est réactivée ou l'insert échoue → `bookings` a un index unique total (slot_id, member_id) : une réservation annulée occupe la paire, et create-booking la réactive (`booked_at` d'origine conservé) → viser un créneau sans aucune ligne du membre ; aucun garde de date à l'insertion, donc créneau passé ou futur possible (GYM-430).
- Lecture de `.env.test` refusée par l'auto-mode, même pour `ls` ou `grep` qui nomment le fichier → charger les variables sans les afficher avec `node --env-file=.env.test …` ; ne lire que les noms.

Voir aussi : `.claude/rules/supabase.md` (base, RLS, Mollie, migrations, déploiement des fonctions) et `.claude/rules/frontend.md` (dashboard, mobile, EAS, Vercel).
