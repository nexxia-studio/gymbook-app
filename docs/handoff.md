# Handoff — état courant

**Dernière mise à jour** : 08/12/2026. Prod = `main` 42504e5 (PR #374, 07/12). File d'attente complète : Linear.

## Où on en est
- 1.2.4 (écran Messages GYM-391, toucher des push GYM-407, push gérant GYM-408) : en prod côté code et dashboard, en examen chez Apple (build 34) et Google (versionCode 17, déposé à la main en piste production ; l'envoi automatique vers internal a échoué en 403, rien n'y est arrivé) depuis le 07/12.
- `admin-send-push` v4 en prod, testée en réel le 07/12. GYM-407 recetté sur le staging le 07/12 (commentaire Linear).
- Comptes staging : `docs/staging-comptes.md` (ménage du 07/12).
- Supabase en Free : AUCUNE sauvegarde (GYM-101).

## Prochaine étape (copier dans la prochaine session)
`Lis docs/handoff.md. Après publication de la 1.2.4 : min_version 1.2.3, texte Communications, GYM-391/407/408 en Done, message à Nico. Sinon : GYM-101 puis GYM-409.`

## File d'attente (extrait, le reste dans Linear)
| Priorité | Sujet | Où |
|---|---|---|
| Urgent | Après publication 1.2.4 : min_version 1.2.3, texte Communications, tickets en Done, message à Nico | GYM-370, GYM-391/407/408 |
| Haute | Supabase Pro (sauvegardes), 5 min, Antoine | GYM-101 |
| Haute | Gérant d'une salle, membre des autres (compte `admin-multi`) | GYM-409 |
| Haute | Offre annuelle à 75 € : débloquer la création de formule chez Nico | à ouvrir avec sa capture |
| Haute | Suppression de compte différée pendant un engagement | GYM-402 |

## Skills et agents pour la suite
1. `scribe` après publication (Linear, handoff). 2. `/feature gym-409` avec `explorer` avant toute spec.

## Où trouver quoi
- Builds prod : profil `production` = Dopamine (`production-viniz` = app Viniz, non concernée), depuis `main` à jour, dans un vrai terminal. Android : l'envoi automatique échoue (403, clé de publication Google absente), déposer l'AAB à la main en piste production dans la Play Console.
- Fonctions : `supabase functions deploy <fn> --project-ref <ref>` après fusion ; prod sur GO d'Antoine. Les 10 fonctions qui importent `_shared/notify.ts` embarquent l'ancienne version : à redéployer au prochain changement qui les concerne.
- Dérive prod ↔ staging ↔ dépôt : `scripts/drift-check` après chaque mise en prod et en fin de session, sortie résumée ici (`docs/ops/drift-check.md`).
- Mollie test : annulation par l'API avec la clé de test, jamais la clé live.
