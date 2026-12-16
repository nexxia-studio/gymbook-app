# Recette staging : GYM-428 (cours gratuit)

Staging `buovgpokubrkejunmauq` uniquement. Jamais la prod avant le GO d'Antoine (prévue le 22/12). Mot de passe hors fichier.
Spec : `docs/features/gym-428-cours-gratuit/spec.md` · Plan : `plan.md` (tâche 12).

## Prérequis staging
- Salle de test : `a0000000-0000-0000-0000-0000000005ba`.
- Comptes de test (liste dans `docs/staging-comptes.md`), désignés par rôle :
  - gérant de la salle de test ;
  - membre 1 sans abonnement ni crédit ;
  - membre 2 avec crédits (solde noté avant chaque scénario) ;
  - membre 3 sous abonnement actif ;
  - membre 4 suspendu (`suspended_until` futur).
- Une activité gratuite et une activité payante, avec des créneaux à venir ; un cours gratuit à capacité 1 pour la liste d'attente.
- Tests des fonctions, commande unique depuis la racine du dépôt (361 tests au dernier passage, tous verts) :
  `cd supabase/functions && deno test --no-check --allow-read`
  puis `deno check <fonction>/index.ts` pour chaque fonction modifiée.

## Contrôles avant migration
Sur la base cible, exactement une ligne attendue par requête :
```sql
SELECT oid::regprocedure FROM pg_proc WHERE proname = 'create_booking_atomic';
SELECT oid::regprocedure FROM pg_proc WHERE proname = 'promote_waitlist_atomic'; -- une seule surcharge, (uuid)
SELECT oid::regprocedure FROM pg_proc WHERE proname = 'mark_attendance_atomic';
```
Noter aussi `obj_description` de chacune pour comparer après la migration.

## Ordre de déploiement (staging)
1. Fusionner la PR dans `develop`, puis `git pull` sur `develop`.
2. Appliquer les migrations dans l'ordre, jamais par `supabase db push` : 20261217100000, 20261217110000, 20261217120000, 20261217130000, 20261217140000.
3. Déployer les fonctions, dans cet ordre : `confirm-waitlist`, `create-booking`, `admin-book-member`, `mark-attendance`, `cancel-booking`, `admin-stop-subscription`.

Pourquoi les migrations d'abord : les fonctions passent `p_expect_free` à la RPC. L'ancienne RPC à 6 paramètres de `create_booking_atomic` (et celle de `promote_waitlist_atomic` à 1 paramètre) refuse ce paramètre inconnu, donc une fonction déployée avant la migration échoue. L'inverse est sûr : après la migration, l'ancien code reste compatible car `p_expect_free` a un défaut `false`.

## Contrôles après
- Relire `obj_description` des 3 RPC : commentaire déployé conservé, phrase GYM-428 ajoutée.
- Signatures attendues : `create_booking_atomic(..., p_expect_free boolean DEFAULT false)` (7 paramètres, une seule surcharge) ; `promote_waitlist_atomic(p_booking_id uuid, p_expect_free boolean DEFAULT false)` ; `mark_attendance_atomic` et `reset_noshow_counters` une seule surcharge.
- ACL des 4 fonctions SQL (create_booking_atomic, promote_waitlist_atomic, mark_attendance_atomic, reset_noshow_counters) : `has_function_privilege` vrai pour `service_role`, faux pour `anon` et `authenticated`.
- `activities.is_free` : NOT NULL, défaut false, toutes les activités existantes à false.
- Régénérer les types du dashboard : diff nul attendu sur le fichier de types (sinon, le signaler avant de continuer).

## Scénarios (spec a à h)
| # | Préparation | Actions | Attendu |
|---|---|---|---|
| a | Cours gratuit, membre 1 | Réserver | 200, `confirmed`, `debited_credit_id` NULL |
| b | Cours gratuit, membre 2, solde noté | Réserver, puis annuler (avant le délai, puis tardivement) | `credits_used` inchangé aux deux étapes, aucune pénalité |
| c | Membre 3 abonné, réservation gratuite après la future fin | Le gérant arrête l'abonnement avec une date de fin avant le cours | Réservation gratuite conservée ; réservation payante sous abonnement annulée comme avant |
| d | Cours gratuit plein (capacité 1, membre 2 inscrit), membre 1 en liste d'attente | Annuler le membre 2 puis confirmer côté membre 1 (`confirm-waitlist`) | Membre 1 promu, `credit_debited:false`, aucun débit |
| e | Membre 4 suspendu | Réserver le cours gratuit, puis un cours payant | Gratuit : 200. Payant : 403 `SUSPENDED` |
| f | Membre 2 inscrit au cours gratuit | Le gérant marque `no_show`, puis repasse en `attended` | `noshow_count` inchangé aux deux étapes, aucune ligne `penalties` |
| g | Cours payant | Membre 1 sans droits ; membre 2 à crédits | 402 `PAYMENT_REQUIRED` ; 1 crédit débité |
| h | Gérant | Dashboard : cocher « Cours gratuit (0 crédit) », enregistrer | Repère « Gratuit » sur le créneau du planning (grille, liste mobile, tiroir) |

Scénarios de la tâche 12 :
| # | Préparation | Actions | Attendu |
|---|---|---|---|
| i | Cours PAYANT, réservation `waitlisted` notifiée d'un membre à crédits, solde noté | Deux appels parallèles de `confirm-waitlist` sur la même réservation | Un seul crédit débité (`credits_used` +1), `debited_credit_id` cohérent, l'autre appel sans effet |
| j | Cours gratuit puis payant (même activité), réservations à venir | Le gérant bascule l'option dans la fenêtre d'activité | Avertissement affiché avant l'enregistrement ; traitement aval aligné sur l'état courant (limite Q4 de la spec) |
| k | Walk-in sur cours gratuit, membre 1 sans droits | `mark-attendance` action `walkin` | Inscrit et pointé, aucun débit, pas de 402 `NO_CREDIT` ; un gérant ou un compte supprimé est refusé (`NOT_A_MEMBER`, `MEMBER_DELETED`) |
| l | Membre 3 abonné, une réservation gratuite et une sous abonnement après la fin | Arrêt d'abonnement par le gérant | La réservation gratuite reste confirmée, l'autre est annulée |

### Reset des compteurs, cas 61, 62, 63 du banc
Attention : un appel manuel de `reset_noshow_counters()` écrit pour de vrai dans TOUTES les salles du staging (équivalent du passage quotidien du cron). À ne lancer qu'en connaissance de cause, hors des moments où d'autres recettes tournent.
Préparation commune : un membre de test de la salle `5ba` à `noshow_count` = 1, avec un no_show payant ancien (créneau à plus de `reset_after_days` jours).
- Cas 61 : ajouter un no_show gratuit récent, lancer `reset_noshow_counters()` : compteur à 0.
- Cas 62 : remplacer le no_show gratuit par un no_show payant récent : le compteur reste à 1.
- Cas 63 : remplacer par une annulation tardive gratuite récente : compteur à 0.

## Retour arrière
Si un scénario échoue sur le staging :
- Arrêter la recette et ne rien déployer en prod.
- Colonne `is_free` : additive (défaut false), elle peut rester en place, aucun effet tant que personne ne coche la case. Décocher la case sur les activités concernées via le dashboard.
- Fonctions : redéployer l'ancienne version depuis le dépôt à l'état de `develop` avant la fusion, après avoir relu le corps déployé (`get_edge_function`). Ne pas se fier au git seul.
- RPC : repartir des corps déployés relus avec `pg_get_functiondef` avant la migration (à noter dans les contrôles avant), puis préparer une nouvelle migration corrective. Une migration déjà appliquée ne se modifie pas.
- Consigner l'échec dans le plan (section Corrections QA).

## Écart avec `.claude/rules/tests.md`
Les tests SQL du banc `supabase/tests/gym428_cours_gratuit.sql` ont été joués sur le staging, en transaction annulée (BEGIN ... ROLLBACK), avec l'accord d'Antoine, à titre exceptionnel pour ce lot. Jamais sur la prod. Les cas 61 à 63 ne sont pas jouables ainsi (voir ci-dessus).

## Défauts antérieurs relevés, hors lot
- Crédit écrasé par une annulation concurrente : `setCreditUsed` écrit une valeur absolue.
- Remboursement non atomique.
- `debited_credit_id` hérité sur une ligne réactivée.
- Notification manquante à la sortie de liste d'attente.
- Interblocage possible entre le cron et la promotion.
- Messages d'erreur bruts renvoyés au client sur d'autres fonctions.
- Contrôle `deleted_at` côté gérant : GYM-411.
- Policy INSERT membre sur `bookings` : GYM-430.
