# GYM-114 — Plan : historique financier en ON DELETE RESTRICT

Décision d'Antoine (10/12/2026) : 9 FK vers `profiles` passent de CASCADE à RESTRICT pour qu'un `deleteUser` (console, script) ne puisse plus effacer l'historique comptable d'un membre. Le reste ne change pas. Brief complet : ticket Linear GYM-114.

| FK passée en RESTRICT | Colonne |
|---|---|
| `payments_member_id_fkey`, `bookings_member_id_fkey`, `member_credits_member_id_fkey`, `member_subscriptions_member_id_fkey`, `credit_adjustments_member_id_fkey`, `penalties_member_id_fkey`, `mollie_customers_member_id_fkey` | `member_id` |
| `consent_history_user_id_fkey`, `gdpr_requests_user_id_fkey` | `user_id` |

Restent CASCADE : `user_devices`, `favorites`, `notifications`, `member_gyms`, `mollie_oauth_states`, `medical_notes.member_id`, `profiles.id → auth.users`. Les FK NO ACTION ne sont pas touchées.

## Tâches

1. **[security]** Lire le déployé (prod et staging) : définitions des 9 FK, `delete-account` déployé, recherche de `deleteUser` ou de `DELETE` sur profiles et auth.users dans le dépôt. Fait le 10/12 : rien d'inattendu.
2. **[security]** Banc `supabase/tests/gym114_fk_restrict.sql`, **staging uniquement** (garde au début), rouge sur l'état CASCADE. Chaque refus doit nommer sa contrainte. Banc `supabase/tests/gym114_fk_restrict_catalogue.sql` : lecture seule de `pg_constraint`, jouable en prod.
3. **[security] [migration]** `supabase/migrations/20261210100000_gym114_fk_restrict.sql` : DROP puis ADD sous le même nom, en une transaction. Elle est idempotente et contrôle le catalogue (cible, colonne, ON UPDATE, MATCH, DEFERRABLE), donc elle échoue sur tout état imprévu. Les 10 tables sont verrouillées en une fois, dans un ordre fixe (`lock_timeout` 5 s, `statement_timeout` 30 s, réglages locaux).
4. **[security]** Appliquer sur le staging, puis banc vert et appel réel de `delete-account` sur un compte neuf avec historique : compte neutralisé, historique conservé.
5. `reviewer` puis `security-auditor` sur la PR vers `develop`.
6. Prod : pg_dump par le cockpit, GO d'Antoine, application en heure creuse (verrou ACCESS EXCLUSIVE bref sur `profiles`), puis **banc de catalogue** (`gym114_fk_restrict_catalogue.sql`, 4/4 attendu). Jamais le banc complet en prod.

## Hors périmètre

- Pas de redéploiement de `delete-account` : seul son commentaire d'en-tête a changé.
- `apps/dashboard/src/types/database.ts` n'est pas régénéré : ON DELETE n'apparaît pas dans les types.

## Points d'audit hors périmètre (à ouvrir en tickets)

- **Suppression physique d'une salle** : `payments`, `bookings`, `member_credits`, `member_subscriptions`, `mollie_customers`, `penalties`, `gym_transactions` → `nexxia_gyms` sont en CASCADE par `gym_id`. Aujourd'hui la suppression de salle est logique (`deleted_at`) et aucun DELETE n'existe. C'est le même raisonnement que GYM-114, appliqué à `gym_id`.
- **Effacement RGPD total** : `delete-account` laisse `consent_history.ip_address` / `user_agent` (preuve du consentement, art. 7.1 et 17.3 RGPD, base légale à écrire) et le client Mollie (nom, email chez Mollie). Pour une demande d'effacement total, il faut une procédure manuelle sans `deleteUser`.
