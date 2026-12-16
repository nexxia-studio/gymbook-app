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

Voir aussi : `.claude/rules/supabase.md` (base, RLS, Mollie, migrations, déploiement des fonctions) et `.claude/rules/frontend.md` (dashboard, mobile, EAS, Vercel).
