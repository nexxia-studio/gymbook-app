# GYM-348 + GYM-361 : contrôle de dérive et alignement prod ↔ staging

Source : brief d'Antoine du 10/12 (comparaison du cockpit). Prod en lecture seule ; écritures sur
le staging uniquement ; la prod attend le pg_dump du cockpit puis le GO d'Antoine.

## Décision
On ne réécrit pas l'historique du registre. La référence est l'ÉTAT du schéma ; le contrôle
compare des états. En prod, chaque migration est enregistrée avec la version exacte de son
fichier (à partir de 20261209100000).

## A. `scripts/drift-check` (lecture seule partout)
1. Schéma prod ↔ staging par catégorie, avec le détail : colonnes, policies (public + storage),
   triggers, index, contraintes, fonctions (corps normalisé, ACL, SECURITY DEFINER), droits
   anon/authenticated, buckets, crons (nom, horaire, actif).
2. Registre : fichiers ≥ 20261209100000 = même version et même nom des deux côtés. Avant :
   informatif.
3. Edge Functions : code téléchargé (dossier temporaire hors dépôt) ↔ `supabase/functions/`,
   `_shared` compris. Pas d'`ezbr_sha256`.
4. Exceptions commentées dans `scripts/drift-check.exceptions` (crons d'alertes prod seulement).
5. Markdown + code de sortie non nul si dérive non listée. Doc : `docs/ops/drift-check.md`.

## B. Migration d'alignement, idempotente, jouable sur les deux bases
- Bucket avatars + 4 policies en staging, identiques à la prod.
- `nexxia_subscriptions_plan_check` = free, starter, pro, premium (aucune ligne `pro_plus`).
- `nexxia_gyms_booking_horizon_check` 1..366 ajoutée en prod (toutes les salles à 30).
- `gym-assets` : inutilisé par le code (seul le logo Dopamine, un PNG, y est lu par URL
  publique) → 2 Mo + png/jpeg/webp des deux côtés, policies staging retirées (y compris la
  lecture, absente en prod, qui ne servait qu'à lister). Pas de SVG (script possible).
- Droits : `member_gyms` = SELECT pour authenticated seulement ; `oauth_states`, `rate_limits` :
  aucun droit anon/authenticated.
- `public_gym_schedule` : EXECUTE retiré à PUBLIC, gardé pour anon et authenticated.

## Critères d'acceptation
- `supabase/tests/gym348_alignement.sql` : `ok` vrai partout sur le staging après application.
- Second passage de la migration sans erreur ni effet.
- `scripts/drift-check` sur le staging aligné : ne restent que les écarts qui se règlent en prod.
