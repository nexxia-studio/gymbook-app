# Plan GYM-348 + GYM-361

1. Lire le déployé des deux côtés (buckets, policies storage, contraintes, droits, ACL, crons,
   registre) et l'usage dans le code (gym-assets, member_gyms, oauth_states, rate_limits).
2. `scripts/drift-check` (Python stdlib, aucune dépendance) + `scripts/test_drift_check.py`
   (normalisation SQL et TS, rouge puis vert) + `scripts/drift-check.exceptions`.
   Lancer avant migration : rapport « avant ».
3. **[security]** Migration `20261210140000_gym348_alignement.sql` (droits, policies storage,
   contraintes, bucket). Test catalogue `supabase/tests/gym348_alignement.sql` rouge sur les
   deux bases, application sur le STAGING avec la ligne de registre en version exacte, dans une
   seule transaction ; test vert ; second passage en ROLLBACK.
4. Lancer le script après migration : rapport « après ».
5. Doc : `docs/ops/drift-check.md`, checklist de `docs/deployment.md`, `docs/handoff.md`.
6. reviewer, puis security-auditor (tâche 3), corrections sur le staging, PR vers develop.
   Prod : rien. Le cockpit fait le pg_dump et demande le GO.

## Résultat des contrôles (10/12, staging)
- Avant migration : 62 dérives (19 schéma et registre, 43 Edge Functions).
- Après : 49 = 6 qui se règlent en prod au GO (horizon, ACL `public_gym_schedule`, droits
  `member_gyms` ×2, `gym-assets`, registre prod) + 43 Edge Functions : bundles prod ET staging
  plus anciens que le dépôt (`_shared/notify.ts`, `gym-branding.ts`, `active-subscription.ts`,
  `mollie-token.ts`, `get-progression`), 3 fichiers à écart de commentaires seulement.
  Hors périmètre de la migration : redéploiement à décider.
