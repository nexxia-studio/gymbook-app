# Pièges connus

<!-- Une ligne par piège : symptôme → cause → parade. Grep avant d'ajouter. L'agent scribe alimente ce fichier. -->
<!-- Les pièges propres à une zone de code vivent dans .claude/rules/supabase.md et .claude/rules/frontend.md (sections « Pièges ViNiZ »). -->

- Edge Function appelée par un webhook Mollie renvoie 401 → le JWT est vérifié par défaut → `verify_jwt=false` pour ce webhook et vérification de l'événement dans la fonction (relecture via l'API Mollie).
- Montant faux de quelques centimes après calcul → float côté JS → stocker et calculer en entiers `_cents`, formater seulement à l'affichage.
- Enum Postgres impossible à modifier sans migration lourde → utiliser `text` + `CHECK (col IN (...))`.
- Lecture d'une grosse Edge Function par MCP (`get_edge_function`) qui déborde → chercher un mot-clé plutôt que tout lire.

Voir aussi : `.claude/rules/supabase.md` (base, RLS, Mollie, migrations, déploiement des fonctions) et `.claude/rules/frontend.md` (dashboard, mobile, EAS, Vercel).
