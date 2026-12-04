# Plan — [Nom de la feature]

**Spec** : `spec.md` · **Branche** : `feat/[nom]` · **Créé le** : [date]

<!-- Une tâche = 1–2 h max, un seul implementer, un seul commit. Si une tâche dépasse, découpe-la. -->
<!-- [security] obligatoire si la tâche touche une migration (`supabase/migrations/`), la RLS ou une policy, l'auth ou la session, une action du registre, une action serveur qui écrit, ou les paiements. Tâche relue seule, puis security-auditor après le reviewer. -->

## Tâches
- [ ] **1. [Verbe + objet]**
  - Fichiers : `[chemin]`, `[chemin]`
  - Test à écrire d'abord : `[fichier.test.ts]` — « [comportement] »
  - Fini quand : [critère observable]
- [ ] **2. [Verbe + objet]** [security]
  - Fichiers : `supabase/migrations/[…].sql`
  - Test : [test RLS : un autre tenant ne voit rien]
  - Fini quand : migration appliquée en local, types régénérés, test vert
- [ ] **3. …**

## Corrections QA
<!-- Alimenté par /qa. Même format que les tâches. -->

## Terminé
<!-- scribe déplace ici les tâches cochées avec la date. -->
