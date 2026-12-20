# Plan — GYM-430 lot 1 : réservations écrites par les fonctions serveur seulement

**Spec** : `spec.md` · **Branche** : `feat/gym-430-reservations-api` (depuis develop cd1468f, GYM-440 fusionné) · **Créé le** : 20/12/2026

Décisions d'Antoine (19/12) :
1. Lot 1 = retrait des deux règles membre sur `bookings`, et rien d'autre.
2. **Lot 2, PR séparée, PAS dans celle-ci** : réduction des droits de table. `anon` perd tout ; `authenticated` garde la lecture, et l'écriture seulement sur `favorites` et `user_devices` ; `TRUNCATE` en priorité (non filtré par la RLS). Tables : `bookings`, `member_credits`, `member_subscriptions`, `payments`, `penalties`, `subscriptions`, `credit_adjustments`, `favorites`, `user_devices`.
3. Règle « tout faire » du gérant (`FOR ALL` sur `bookings`, `member_credits`, `payments`, `penalties`, `member_subscriptions`) : ticket séparé.

Écart de méthode, même précédent que GYM-409 et GYM-428 : le banc SQL se joue sur le staging en BEGIN/ROLLBACK (ou bloc qui s'annule), données réelles de la salle Clone, jamais sur la prod. Une base locale `supabase start` n'a ni comptes ni créneaux, et le banc serait à vide.

## Tâches
- [x] **1. Banc SQL du lot** [security] (20/12 sur le staging : rouge avant la migration, 5 KO dont l'INSERT de r1 sur un créneau de Yoga ; vert après, 11/11)
  - Fichiers : `supabase/tests/gym430_reservations_api.sql`
  - Test : r1 (membre) INSERT sur sa salle, sur un créneau Yoga (gym_id Clone, puis Yoga) → 42501 ; UPDATE → cancelled et DELETE de sa réservation → 0 ligne ; lecture membre et gérant intactes ; écriture postgres (chemin des RPC) intacte ; aucune RPC écrivant `bookings` ouverte à `anon`/`authenticated` ni en INVOKER ; il ne reste que deux règles.
  - Fini quand : rouge sur le staging avant la migration (cas membre), vert après.
- [x] **2. Migration : DROP des deux règles** [security] (appliquée sur le staging le 20/12, registre relu ; prod : rien)
  - Fichiers : `supabase/migrations/20261220100000_gym430_drop_member_booking_write_policies.sql`
  - Test : banc de la tâche 1.
  - Fini quand : appliquée sur le STAGING (fichier joué + ligne `(20261220100000, gym430_drop_member_booking_write_policies)` au registre dans la même transaction, jamais `apply_migration` du MCP), registre relu, banc vert. Aucun type à régénérer (aucune colonne).
- [x] **3. Acteur membre dans le banc d'isolation** [security] (`test:rls` vert sur le staging le 20/12 : 36/36, dont les 4 cas membre)
  - Fichiers : `apps/dashboard/src/tests/rls-isolation.test.ts`
  - Test : membre (r1, variables `STAGING_MEMBER_CLONE_EMAIL` / `STAGING_MEMBER_CLONE_PASSWORD` dans `.env.test`, gitignoré) : INSERT sur sa salle et sur un créneau Yoga → 42501 ; UPDATE de sa dernière réservation confirmée → 0 ligne ; lecture sans erreur. Assertions à vide marquées.
  - Fini quand : `tsc` et `eslint` propres ; `npm run test:rls` vert sur le staging après la migration. GYM-366 n'avait pas ajouté d'acteur membre.
- [x] **4. Application sur le staging et banc vert** [security] (20/12 : registre, `pg_policies`, banc SQL 11/11, `test:rls` 36/36)
  - Fini quand : registre relu, `pg_policies` relu, banc SQL vert, `test:rls` vert.
- [x] **5. /qa sur le staging** (20/12, scénarios 1 à 6 réussis, appels de l'app 1.2.5 et du dashboard ; détail ci-dessous)
  - Fini quand : réserver, annuler, liste d'attente, favoris et pointage OK ; écriture directe refusée.

Prod : GO d'Antoine le 20/12 pour la migration seule (aucun banc, aucune donnée de test en prod).

### Retour arrière (prod, NE PAS jouer sans décision d'Antoine)
Recopié de `pg_policies` en prod (fcjupgvmjkqztxtwymdb) le 20/12, avant la migration. Rouvre la faille : à ne jouer que si un parcours membre casse en prod.

```sql
BEGIN;
CREATE POLICY "Créer ses propres réservations" ON public.bookings
  AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ((member_id = auth.uid()) AND (gym_id = get_my_gym_id()));
CREATE POLICY "Annuler ses propres réservations" ON public.bookings
  AS PERMISSIVE FOR UPDATE TO public
  USING ((member_id = auth.uid()) AND (status = ANY (ARRAY['confirmed'::text, 'waitlist'::text])))
  WITH CHECK ((member_id = auth.uid()) AND (gym_id = get_my_gym_id()) AND (status = 'cancelled'::text));
DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261220100000';
COMMIT;
```

## Corrections QA
Recette du 20/12 sur le staging, aucune correction nécessaire :
1. r1 réserve « HIIT / Hyrox » du 23/12 17:00 par `create-booking` : 200, `confirmed` (réservation annulée existante réactivée).
2. r1 l'annule par `cancel-booking` : 200, `cancelled`, place rendue (compteur 0/10).
3. r2 remplit le cours du 23/12 19:00 (1 place) ; r1 s'inscrit : `waitlisted`, position 1 ; r2 annule : r1 prévenu (délai 30 min) ; r1 confirme par `confirm-waitlist` : 200, `confirmed`.
4. r1 ajoute puis retire un favori dans `favorites` : visible 1 puis 0, sans erreur.
5. r1 en direct : INSERT sur un créneau de sa salle et sur un créneau de Yoga refusés en 42501 ; UPDATE de sa réservation : 0 ligne.
6. admin-clone pointe r1 présent par `mark-attendance` : 200, `attended`, pointage `manual`.

État laissé sur le staging : r1 `attended` sur le cours du 23/12 19:00 (scénario 6), r2 `cancelled` sur ce cours, r1 `cancelled` sur celui de 17:00.

## Terminé
