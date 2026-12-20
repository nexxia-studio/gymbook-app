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
- [ ] **3. Acteur membre dans le banc d'isolation** [security] (écrit, `tsc` et `eslint` propres ; à jouer après la migration)
  - Fichiers : `apps/dashboard/src/tests/rls-isolation.test.ts`
  - Test : membre (r1, variables `STAGING_MEMBER_CLONE_EMAIL` / `STAGING_MEMBER_CLONE_PASSWORD` dans `.env.test`, gitignoré) : INSERT sur sa salle et sur un créneau Yoga → 42501 ; UPDATE de sa dernière réservation confirmée → 0 ligne ; lecture sans erreur. Assertions à vide marquées.
  - Fini quand : `tsc` et `eslint` propres ; `npm run test:rls` vert sur le staging après la migration. GYM-366 n'avait pas ajouté d'acteur membre.
- [ ] **4. Application sur le staging et banc vert** [security] (fait : registre, `pg_policies`, banc vert ; reste `test:rls`, en attente de `.env.test`)
  - Fini quand : registre relu, `pg_policies` relu, banc SQL vert, `test:rls` vert.
- [ ] **5. /qa sur le staging** (scénarios 1 à 6 de la spec, appels de l'app 1.2.5 et du dashboard)
  - Fini quand : réserver, annuler, liste d'attente, favoris et pointage OK ; écriture directe refusée.

Prod : rien dans ce lot. La migration partira avec la prochaine mise en prod, sur GO d'Antoine.

## Corrections QA

## Terminé
