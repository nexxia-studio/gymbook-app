---
paths:
  - "supabase/**"
  - "**/*.sql"
---
# Règles Supabase / Postgres

- Toute table métier : `id uuid default gen_random_uuid()`, `gym_id uuid NOT NULL REFERENCES nexxia_gyms(id)`, `created_at timestamptz default now()`.
- `ALTER TABLE … ENABLE ROW LEVEL SECURITY` dans la même migration que `CREATE TABLE`. Une policy par verbe (SELECT / INSERT / UPDATE / DELETE), pas de NOUVELLE policy `FOR ALL` (11 existent déjà dans `supabase/`).
- Policies : filtrer sur le `gym_id` du tenant via les fonctions d'aide existantes en base (les lire dans `pg_proc` avant d'en écrire une nouvelle). Jamais `user_metadata` (modifiable par l'utilisateur), jamais `USING (true)`.
- Montants : deux conventions coexistent. En EUROS (numeric) : `payments.amount`, `payments.nexxia_fee`, `payments.refunded_amount`, `member_subscriptions.amount`, `subscriptions.price`. En CENTIMES (integer `_cents`) : `gym_plans.price_cents`, `gym_transactions.*_cents`, `nexxia_invoices.*_cents`, `nexxia_subscriptions.amount_cents`, `nexxia_plan_limits.*_cents`. Toute nouvelle colonne en `_cents`. Ne jamais convertir une colonne existante sans migration dédiée et décision d'Antoine. Mollie attend une chaîne en euros `"12.50"` : conversion explicite à chaque frontière. Toujours vérifier l'unité dans `information_schema` avant de lire ou écrire un montant.
- Statuts : `text` + `CHECK (status IN (...))`, pas d'enum Postgres (migration pénible).
- Index : sur chaque FK, sur `(gym_id, <colonne filtrée>)` pour les listes. Unique partiel pour « un seul actif » : `CREATE UNIQUE INDEX … WHERE status = 'active'`.
- Migrations : un fichier par changement, nommé `YYYYMMDDHHMMSS_<verbe>_<objet>.sql`, jamais modifié après application. Rollback = nouvelle migration.
- Edge Functions (Deno) : valider le body avec zod, vérifier le JWT sauf endpoint public déclaré `--no-verify-jwt` et justifié dans un commentaire d'en-tête. Webhooks : vérifier la signature avant tout.
- Après une migration : régénérer `apps/dashboard/src/types/database.ts` à partir du STAGING (pas du local).

## Pièges ViNiZ

- Abonnements membres : table `member_subscriptions`, colonne `member_id` (pas `subscriptions`). Coachs : `coaches.name` (pas `first_name` / `last_name`).
- `time_slots.starts_at` est en `timestamptz` UTC ; jour et heure locaux via `AT TIME ZONE nexxia_gyms.timezone`. Tout ce qui est récurrent (favoris, échéances, rappels) stocke et compare en heure LOCALE de la salle : piège DST du 25/10. `favorites` = `activity_id` + `day_of_week` (DOW Postgres 0-6) + `local_time`.
- `bookings.booked_at` est immuable (trigger).
- Écritures argent et sièges : RPC atomiques `SECURITY DEFINER` avec `FOR UPDATE` (`create_booking_atomic`, `debit_credit_fifo`, `promote_waitlist_atomic`), `EXECUTE` réservé à `service_role`. `REVOKE` en nommant `PUBLIC`, `anon` et `authenticated` séparément (les DEFAULT PRIVILEGES les accordent). Test : `has_function_privilege('anon', 'public.fn(type)', 'EXECUTE')` doit renvoyer false.
- `verify_jwt=true` n'est PAS une autorisation (la clé anon passe). Webhooks Mollie en `verify_jwt=false` (signature / relecture API), fonctions `create-*` en `true` + contrôle explicite du rôle et du `gym_id`.
- Une fonction en clé service qui lit member_id ou gym_id du corps vérifie l'appartenance via member_gyms, et le rôle de l'appelant, avant toute lecture (GYM-427).
- Mollie : `startDate` toujours explicite (sinon prélèvement dès J0), `profileId` obligatoire, `metadata.plan_id` (UUID). Ne JAMAIS passer un abonnement récurrent en `expired` par SQL : l'annulation passe par l'API Mollie, sinon Mollie continue de prélever.
- Migrations : vérifier la présence par `supabase_migrations.schema_migrations.name` (le MCP réestampille la version). Un commentaire « NON DÉPLOYÉE » peut mentir : vérifier en base.
- Fonctions : déployer APRÈS la fusion de la PR et un `git pull` de la branche cible. Sinon c'est l'ancienne version qui part.
