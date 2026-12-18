# ViNiZ (gymbook-app)

<!-- ≤ 100 lignes. Chaque ligne doit répondre oui à : « si je la retire, Claude se trompe ? » -->
<!-- Le détail vit dans docs/ et .claude/rules/ (chargés à la demande), pas ici. -->

## Contexte
- SaaS multi-tenant de réservation de cours pour salles de sport : app mobile membres + dashboard gérant. Premier client : Dopamine Performance Club, Neupré (gérant : Nico). Ne jamais écrire Move95.
- Produit Nexxia Studio.
- Langue : code et identifiants en anglais ; noms de tests, docs, commits et réponses en français.
- Interlocuteur : Antoine, fondateur, profil technique. Pas d'explications de base, pas de jargon corporate.

## Stack
- Monorepo : `apps/mobile` (Expo + React Native, EAS), `apps/dashboard` (React + Vite + TypeScript, Vercel), `supabase/` (Postgres + RLS + Edge Functions Deno), paiements Mollie Connect.
- npm, sans workspaces : un `package-lock.json` par app, commandes lancées depuis le dossier de l'app (`cd apps/dashboard && npm run …`).
- Clé tenant : `gym_id`.
- Prod : Supabase `fcjupgvmjkqztxtwymdb` ← branche `main`. Staging : `buovgpokubrkejunmauq` ← branche `develop`.
- Branches : feature → PR vers `develop` (staging) → PR `develop` → `main` (prod).

## Constitution (non négociable)
1. **Staging d'abord.** Rien en prod sans GO explicite d'Antoine : migration, fonction, front, build EAS.
2. **Symétrie transactionnelle.** Tout changement sur crédit, paiement, réservation ou abonnement vérifie la fonction symétrique : débit ↔ remboursement, création ↔ annulation, réservation ↔ promotion waitlist.
3. **Lire le déployé, pas le git.** Schéma via `information_schema`, valeurs réelles lues avant tout UPDATE. Le dépôt peut différer de la base.
4. **Prix toujours autoritatif côté serveur**, jamais le montant envoyé par le client.
5. Une session = une feature. Specs et plans dans `docs/features/<nom>/` (spec.md, plan.md), pas dans `docs/superpowers/`.
6. TDD (skill `test-driven-development`). Fini = `reviewer` OK + `/qa` OK sur le staging.
7. Multi-tenant : toute table métier porte `gym_id NOT NULL` + RLS. Jamais de requête sans filtre tenant.
8. Montants : deux conventions coexistent. En EUROS (numeric) : `payments.amount`, `payments.nexxia_fee`, `payments.refunded_amount`, `member_subscriptions.amount`, `subscriptions.price`. En CENTIMES (integer `_cents`) : `gym_plans.price_cents`, `gym_transactions.*_cents`, `nexxia_invoices.*_cents`, `nexxia_subscriptions.amount_cents`, `nexxia_plan_limits.*_cents`. Toute nouvelle colonne en `_cents`. Ne jamais convertir une colonne existante sans migration dédiée et décision d'Antoine. Mollie attend une chaîne en euros `"12.50"` : conversion explicite à chaque frontière. Toujours vérifier l'unité dans `information_schema` avant de lire ou écrire un montant. Statuts en `text` + CHECK.
9. Pas de nouvelle dépendance sans justification dans le plan.
10. Secrets uniquement en variables d'environnement. Jamais dans le code, les docs ou les commits.

## Workflow
1. `/feature <nom>` : `explorer` cartographie l'existant → `brainstorming` → spec → `writing-plans` → plan committé.
2. Exécution : `subagent-driven-development` en dispatchant `implementer` par tâche et `reviewer` par bloc de tâches (une par une pour `[security]` et migrations).
3. `[security]` obligatoire dans le plan pour toute tâche qui touche argent, accès, RLS, policy, auth, migration ou action serveur qui écrit → `security-auditor` après le reviewer.
4. `/qa <nom>` : `qa-tester` joue les scénarios de la spec sur le **staging**. Le mot de passe staging est passé dans le prompt de QA et n'est JAMAIS écrit dans un fichier.
5. Ordre : explorer → implementer → reviewer → security-auditor (argent, accès, RLS) → qa-tester (staging).
6. `/handoff` en fin de session : `scribe` met à jour docs/ et donne la commande de reprise.
7. Déploiement : fonctions et migrations APRÈS fusion de la PR et `git pull` de la branche cible. Prod : GO d'Antoine. Les commandes dangereuses sont bloquées dans `.claude/settings.json`.
8. Fusion : Claude Code peut fusionner une PR dont la base est develop (`gh pr merge`), après reviewer (+ security-auditor si [security]) et feu vert du cockpit, et seulement si la CI de la PR est verte (onglet Checks). Une CI rouge ou en cours = pas de fusion, jamais de contournement. Il vérifie la base de la PR avant de fusionner. Il ne fusionne JAMAIS une PR dont la base est main : c'est le GO d'Antoine.
9. Toute modification de `.claude/settings.json` passe par une PR dédiée, signalée au cockpit avant fusion.
10. main est la branche de référence. Les builds de production iOS et Android partent toujours de main à jour, jamais de develop.

## Docs (lire avant d'agir, mettre à jour après)
- État courant et file d'attente : @docs/handoff.md
- Pièges connus : @docs/gotchas.md
- Architecture : docs/architecture.md (gabarit à remplir) · Décisions : docs/decisions/ · Specs : docs/features/, docs/specs/ · Recettes : docs/recettes/
- Règles par zone de code : `.claude/rules/` (supabase, frontend, tests), chargées selon le fichier touché.
- Linear (équipe ViNiZ, GYM-xxx) : état et décisions. Les messages de commit citent le ticket.

## Design
- Écrans mobiles et dashboard : skill `nexxia-design` (se déclenche seul). Ne jamais inventer une couleur ou une police hors du thème existant.
- Textes UI : pas de tirets longs (GYM-390).

## Format des réponses
- Réponses ≤ 10 lignes hors code, vocabulaire produit ; le détail technique va dans les fichiers ou sur demande.
- Action d'abord, justification après. Pas de préambule ni de conclusion.
- Proposer 2–3 options avec un avis tranché quand un choix structure la suite. Sinon, faire.
- Signaler une incohérence de schéma ou de plan AVANT de construire dessus.

## Contexte et compaction
- Après deux corrections ratées sur le même point : `/clear`, reformuler, repartir de la spec.
- En compactant, toujours conserver : la liste des fichiers modifiés, la tâche en cours du plan, les tests rouges.
