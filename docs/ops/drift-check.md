# Contrôle de dérive prod ↔ staging ↔ dépôt (GYM-348, GYM-361)

```
scripts/drift-check                     # tout (≈ 15 s)
scripts/drift-check --skip-functions    # schéma et registre seulement
scripts/drift-check --out /tmp/drift.md # rapport aussi dans un fichier
```

Prérequis : `supabase login`. Lecture seule partout : SELECT préfixés par
`set transaction read only`, téléchargement des Edge Functions dans un dossier temporaire
hors du dépôt, supprimé à la fin.
Nuances : `supabase db query --linked` prépare un rôle de connexion temporaire via l'API
Supabase (« Initialising login role… »), hors transaction, comme pour toute requête CLI. Les
requêtes du script sont fixes, sans entrée extérieure. Un rapport passé à `--out` contient des
extraits du code déployé : ne pas l'écrire dans le dépôt.

## Quand le lancer
- **Après chaque mise en prod** (migration, fonction) : le rapport doit revenir à 0, ou ne
  montrer que ce qui attend encore son GO.
- **En fin de session** : la sortie (ou « 0 dérive ») va dans `docs/handoff.md`.

## Ce qu'il compare
1. Schéma prod ↔ staging : colonnes, policies (public + storage), RLS, triggers (public +
   auth), index, contraintes, fonctions (corps sans commentaires ni mise en forme, ACL,
   SECURITY DEFINER, search_path), droits anon / authenticated / PUBLIC (tables, colonnes,
   droits par défaut), buckets, crons (nom, horaire, actif).
2. Registre : tout fichier de `supabase/migrations/` à partir de `20261209100000` doit être
   enregistré avec la même version et le même nom des deux côtés. Avant : rapport
   informatif, l'historique est figé (décision du 10/12 : la référence est l'état du schéma).
   Convention : on enregistre la version exacte du fichier, jamais une version réestampillée.
3. Edge Functions : code déployé (prod, staging) ↔ `supabase/functions/` du dépôt, `_shared`
   compris, fichier par fichier, et `verify_jwt` déployé ↔ `supabase/config.toml`.
   `ezbr_sha256` n'est pas utilisé (il change même à code identique). L'étiquette
   « commentaires seulement » aide à trier, ce n'est pas une excuse : l'écart reste compté.

Lancé depuis `develop`, l'écart prod ↔ dépôt inclut ce qui attend sa mise en prod.

## Exceptions
`scripts/drift-check.exceptions`, une ligne par exception : `<catégorie> <clé> # raison`.
La raison est obligatoire. Une exception qui ne correspond plus à rien est signalée : la
retirer. Ne jamais y mettre une dérive pour faire passer le contrôle.

## Code de sortie
0 aucune dérive hors exceptions · 1 dérive · 2 erreur technique (CLI, réseau, connexion).
