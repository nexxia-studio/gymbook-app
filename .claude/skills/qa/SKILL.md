---
name: qa
description: Lance l'agent qa-tester sur les scénarios d'une feature dans un vrai navigateur et renvoie le rapport pass/fail. À lancer quand toutes les tâches du plan sont implémentées et relues, avant de merger.
argument-hint: "<nom-de-la-feature> [url de l'app, défaut : le staging]"
disable-model-invocation: true
---

Feature à tester : **$ARGUMENTS**

1. Vérifie que `docs/features/<nom>/spec.md` a une section « Scénarios utilisateur ». Sinon, dis-le et propose de la compléter d'abord : on ne teste pas sans scénarios écrits.
2. Vérifie que l'app est joignable à l'URL donnée. Sans URL : prends le staging, c'est-à-dire le dernier déploiement Vercel de `develop` (projet gymbook-app). Jamais la production. Le mot de passe staging est passé dans le prompt du `qa-tester`, jamais écrit dans un fichier.
3. Dispatche l'agent `qa-tester` avec : « Joue tous les scénarios de docs/features/<nom>/spec.md sur <url>. Écris le rapport dans docs/features/<nom>/qa-report.md. »
4. À son retour, affiche le tableau PASS/FAIL tel quel.
5. S'il y a des FAIL : pour chacun, crée une tâche de correction dans `plan.md` (section « Corrections QA ») avec les étapes de reproduction. Ne corrige rien dans cette session : chaque correction = un `implementer` à part.
6. Si tout passe : dis-le en une ligne et propose `finishing-a-development-branch` (superpowers).
