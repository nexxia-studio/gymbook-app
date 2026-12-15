# GYM-411 : inventaire du droit gérant (14/12/2026)

Lecture seule. Prod `fcjupgvmjkqztxtwymdb` et staging `buovgpokubrkejunmauq` lus par `supabase db query --linked` sous `set transaction read only` (vérifié `on`). 25 Edge Functions côté gérant téléchargées (prod et staging) et comparées au dépôt. Aucune écriture.

## 0. À traiter AVANT GYM-411 (failles en prod, indépendantes)

| # | Où | Constat | Gravité |
|---|---|---|---|
| F1 | `mollie-connect-oauth` (index.ts:146-216) | Exige seulement un profil avec `gym_id`. `profile.role` est lu mais jamais contrôlé. **Un membre** peut donc lancer `disconnect` (la connexion Mollie de sa salle passe en `revoked`, les paiements s'arrêtent) ou `authorize` + `callback` avec SON compte Mollie, qui remplace celui du gérant : les paiements des membres partent chez lui. | Critique (argent) |
| F2 | `get-progression` (index.ts:35-46) | `gym_id` et `member_id` lus dans le corps, requêtes en clé service, sans comparer à `user.id`. Tout compte connecté lit la progression (comptes de séances) de n'importe quel membre de n'importe quelle salle. | Haute (données perso) |
| F3 | RLS `activity_translations`, `gym_plan_translations`, `coach_sites` | Policy `FOR ALL USING (is_gym_admin())` sans filtre de salle, avec grants `authenticated` complets. Tout gérant écrit chez les autres salles. Tables vides en prod (0 ligne) : faille latente. | Moyenne |

Code déployé identique au dépôt pour F1 et F2. Les policies F3 sont les mêmes en prod et en staging.

## 1. Base : fonctions (prod = staging = dépôt)

| Fonction | DEFINER | EXECUTE | Ce qu'elle lit |
|---|---|---|---|
| `is_gym_admin()` | oui | anon, authenticated | `profiles.role IN ('gym_admin','super_admin')`, **sans salle** |
| `is_super_admin()` | oui | anon, authenticated | `role = 'super_admin'` |
| `get_my_gym_id()` | oui | anon, authenticated | `profiles.gym_id` (salle active) |
| `get_my_role()` | oui | anon, authenticated | `profiles.role` |
| `enforce_gym_id_immutable` (trigger profiles) | non | trigger | `OLD.role = 'gym_admin'` → 42501 `GYM_ADMIN_GYM_LOCKED` ; sinon exige `member_gyms` |
| `switch_active_gym`, `join_gym_self_serve`, `claim_app_gym` | oui | authenticated | garde GYM-409 sur `role = 'gym_admin'` (PT403) |
| `create_gym_self_serve` | oui | authenticated | pose `role = 'gym_admin'` + `gym_id` si `gym_id IS NULL` |
| `attach_profile_to_gym(member, gym, role)` | oui | service_role | 2e UPDATE : `role = p_role` **même si la salle active ≠ `p_gym_id`** (confirmé en prod) |
| `get_communication_recipients`, `get_effective_plan`, `cockpit_*` (4), `set_gym_onboarding_progress`, `get_pending_trial_reminders`, `handle_new_user` | oui | divers | lisent `role` (cockpit : `is_super_admin()`) |

Écarts prod ↔ staging : 6 corps diffèrent par des commentaires, `get_effective_plan` par la mise en forme du WHERE (même logique). Rien d'autre.

## 2. Base : policies dépendantes du rôle (48, prod = staging)

| Motif | Tables | Nb |
|---|---|---|
| `gym_id = get_my_gym_id() AND is_gym_admin()` | activities, audit_logs, bookings, coaches, credit_adjustments, gym_admin_actions, gym_communications, gym_mollie_connections, gym_plans, gym_sites, gym_transactions, member_credits, member_subscriptions, mollie_connections, mollie_customers, nexxia_gyms (UPDATE sur `id`), nexxia_invoices, nexxia_subscriptions, noshow_rules, payments, penalties, profiles, slot_series, subscriptions, time_slots | 25 |
| `is_gym_admin()` seul (F3) | activity_translations, coach_sites, gym_plan_translations | 3 |
| `is_super_admin()` seul | 17 tables (audit, RGPD, nexxia_*, profiles, medical_notes…) | 17 |
| storage `gym-media` INSERT/UPDATE/DELETE | `profiles.role = 'gym_admin'` + dossier = `profiles.gym_id` | 3 |

Conséquence : tout droit gérant suit la **salle active**. `super_admin` passe `is_gym_admin()` mais reste borné par `get_my_gym_id()` (NULL chez lui).

## 3. Edge Functions (déployé = dépôt, prod et staging, 39 = 39 = 39)

Garde commune : `auth.getUser` puis `select role, gym_id from profiles`. Pas de lecture des claims JWT, pas de helper partagé.

| Variante | Fonctions | Rôle accepté | Salle |
|---|---|---|---|
| A | admin-update-member, admin-lift-suspension, admin-book-member, mark-attendance, slot-series-op, cancel-slot, adjust-credits, create-refund, admin-sell-plan, admin-create-member, invite-team-member, team-access | gym_admin, super_admin | profil ; ressource vérifiée |
| A' | admin-stop-subscription, send-communication | gym_admin seul | profil |
| A'' | generate-invoice | gym_admin, super_admin | profil = `payment.gym_id` (super_admin sans salle refusé) |
| B | admin-send-push | gym_admin, super_admin | profil ; cible vérifiée via `member_gyms` |
| C | admin-replay-mollie-webhook | super_admin | aucune (voulu) |
| D | create-booking, cancel-booking, confirm-waitlist, create/cancel-subscription, create-payment, delete-account | membre | profil |
| ⚠ | mollie-connect-oauth (F1), get-progression (F2) | aucun contrôle | profil / corps |

`invite-team-member` et `team-access` comptent les gérants par `profiles.gym_id` (quota `max_admins`, « dernier gérant »). Seul `gym_admin` est invitable ; un coach = une ligne `coaches`.

## 4. Dashboard

| Où | Contrôle |
|---|---|
| `components/ProtectedRoute.tsx:10,63,90,95` | liste blanche `gym_admin`, `super_admin` ; `member` → espace membre ; sans salle → `/pending` |
| `stores/useAuthStore.ts:112,224,255` | seule source : `select gym_id, role from profiles` (une salle, un rôle) |
| `components/layout/Sidebar.tsx:110`, `lib/homePath.ts:36` | super_admin → menu Cockpit seul |
| `components/settings/TeamSection.tsx:157`, `hooks/useTeam.ts:128`, `InviteTeamModal.tsx:14` | dernier gérant, compte des `gym_admin` |
| ~36 `.eq('gym_id', …)` dans hooks/pages | `gym_id` du store (salle active) |

## 5. Mobile

| Où | Contrôle |
|---|---|
| `lib/ensureProfile.ts:193-199` | `gym_admin` / `super_admin` → déconnexion (`ADMIN_ACCOUNT_ERROR`). Un gérant ne peut pas utiliser l'app membre, même chez une autre salle. |
| `lib/gymRpcErrors.ts`, `gymJoin.ts`, `activeGymSession.ts`, `app/gym/join-failed.tsx` | HINT `GYM_ADMIN_GYM_LOCKED` (GYM-409) |
| `stores/useAuthStore.ts:187`, `ensureProfile.ts:156` | `role: 'member'` à l'inscription (ignoré par le trigger, GYM-248) |

## 6. Existant à réutiliser

- **Pas de table d'équipe.** Ni `gym_staff`, ni `team*`, ni `invitations`, en prod comme en staging.
- `member_gyms (member_id, gym_id, joined_at)`, PK composite, RLS SELECT `member_id = auth.uid()`. Prod : 205 lignes (Dopamine 200, Pace 2, Asana 1, Iner 1, Pulse Box 1). Staging : 30. C'est le modèle de la future table.

## 7. Données

| Rôle | Prod | Staging (actifs / total) |
|---|---|---|
| gym_admin | 7 (Dopamine 3, Asana, Iner, Pace, Pulse Box : 1 chacun) | 2 / 4 |
| super_admin | 1, sans salle active | 1, sans salle active |
| coach | 0 | 0 |
| member | 199 | 23 |

- Prod : **aucun** compte dans plusieurs salles, aucun gérant multi-salles.
- Staging : `admin-multi` (ceb2bd7f), gérant de Studio Test, membre de Studio Test, Studio Yoga Test 1 et Dopamine clone.
- Staging : 2 gérants supprimés en douceur gardent `role = gym_admin` (dont un sur Studio Yoga Test 1, alors que `docs/staging-comptes.md` dit « aucun gérant »).

## 8. Points de reprise du ticket

| Point | État |
|---|---|
| Coach (GYM-176) | CHECK `profiles.role` accepte `coach`, 0 profil, aucun droit en base. `ensureProfile` (liste noire) le laisserait entrer ; `ProtectedRoute` (liste blanche) le refuse. |
| `attach_profile_to_gym` | Confirmé : peut poser `gym_admin` sur un profil dont la salle active est autre. Service_role seul. |
| Super admin | Ne peut plus changer le `gym_id` d'un gérant par PATCH (le trigger lit `OLD.role`). Pas de RPC prévue pour ça. |

## Risques si on bascule sur `gym_staff`

1. **Salle active partout.** 25 policies + 3 storage + ~20 fonctions prennent la salle dans `profiles.gym_id`. Si `is_gym_admin()` devient `EXISTS gym_staff WHERE gym_id = get_my_gym_id()`, tout continue de marcher. En revanche, le confinement GYM-409 n'aurait plus de sens, et changer de salle active donnerait les droits gérant de la nouvelle salle.
2. **Double source pendant la transition.** `profiles.role` et `gym_staff` peuvent diverger : le trigger, `ensureProfile`, `ProtectedRoute`, `team-access` et la garde des 15 fonctions lisent `role`. Si une ligne `gym_staff` manque, Nico perd l'accès au dashboard ; si une ligne est en trop, quelqu'un obtient des droits.
3. **Garde GYM-409 contournée.** Elle vise `role = 'gym_admin'`. Un gérant défini par `gym_staff` avec `role = member` changerait de salle librement.
4. **Quotas d'équipe.** `max_admins` et « dernier gérant » sont comptés sur `profiles` : le facturé et l'effectif peuvent diverger.
5. **super_admin.** Aujourd'hui inclus dans `is_gym_admin()`. S'il n'entre pas dans `gym_staff`, le cockpit et les variantes A/A'' changent de comportement.
6. **Mobile.** Le blocage des gérants à la connexion devient faux dès qu'un gérant est membre ailleurs.

## Options de découpage

| Option | Lots | Pour | Contre |
|---|---|---|---|
| **A. Table d'abord, rôle ensuite** | L0 failles F1-F3 · L1 `gym_staff` + backfill des 7 gérants + `is_gym_admin()` réécrit sur `gym_staff` à salle active (aucun changement visible) · L2 Edge Functions sur un helper `_shared/staff.ts` · L3 dashboard multi-salle + mobile · L4 `profiles.role` réduit à member/super_admin | Chaque lot est réversible et isolé ; prod jamais sans gérant | 4-5 PR, double source pendant L1-L3 |
| B. Big bang | Migration + fonctions + fronts en un lot | Une seule bascule | Énorme `[security]`, recette lourde, risque de bloquer Nico |
| C. Minimal | L0 + `gym_staff` en simple miroir de `profiles.role` (trigger de synchro), multi-salle repoussé | Rapide | Ne règle pas GYM-409 ; on paie la table sans le bénéfice |

**Avis : A.** Le besoin multi-salles n'existe pas encore en prod (0 compte). L1 se valide à comportement constant, et L0 ne peut pas attendre : F1 touche l'argent de Nico.

## Décisions pour Antoine

1. **F1 (Mollie) et F2 :** on ouvre un ticket et on corrige tout de suite, hors GYM-411 ? (Mon avis : oui, F1 en urgence.)
2. **super_admin** : dans `gym_staff` (une ligne par salle) ou hors table avec un passe-droit explicite ?
3. **Rôles de `gym_staff`** : `admin` seul maintenant, ou `admin` + `coach` d'emblée (GYM-176) ?
4. **Salle administrée** : toujours la salle active (un gérant multi-salles bascule), ou un `gym_id` explicite par requête validé par `gym_staff` ?
5. **Mobile** : un gérant peut-il utiliser l'app membre dans les salles où il est membre ?
6. **Gérants supprimés en douceur** : remettre `role = member` à la suppression ?
