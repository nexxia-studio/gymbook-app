# GYM-424 — Plus aucune base neuve n'appelle la prod

## Inventaire des occurrences de `fcjupgvmjkqztxtwymdb` (16/12/2026)

| Fichier | Nature | Suite |
|---|---|---|
| `migrations/00000000000000_baseline_prod.sql` l.3 | Commentaire (source du dump) | Conservé |
| baseline, `expire_waitlist_confirmations` (~l.300) | **Appel réseau** (notify-waitlist) | URL lue dans le coffre-fort (`notify_waitlist_url`), sinon aucun appel |
| baseline, cron `send-booking-reminders` (~l.5074) | **Appel réseau** toutes les 15 min | `project_url` + `internal_functions_secret` du coffre-fort, sinon aucun appel |
| baseline, cron `process-no-shows` (~l.5082) | **Appel réseau** toutes les 30 min | idem |
| `migrations/…gym108_notify_next_in_waitlist.sql` l.150 | Commentaire (mode d'emploi du coffre-fort) | Conservé |
| `migrations/…gym409`, `…gym114`, `…gym231`, `…gym345b` | Commentaires (« lu en prod ») | Conservés |
| `_history/20260518201416_expire_waitlist_calls_notify.sql` | Appel réseau, archive **non rejouée** par `supabase start` | Conservé |
| `functions/cancel-booking/index.ts` l.16 | Commentaire | Conservé |
| `functions/_shared/posthog.ts` l.81 | Détection d'environnement légitime (`PROD_PROJECT_REF`) | Conservé |
| `scripts/drift-check` l.52 | Ref par défaut pour un contrôle en lecture (surchargeable) | Conservé |
| `.claude/settings.json` | Garde-fou (interdit le déploiement prod) | Conservé |
| `.github/` | Aucune occurrence | — |

Hors prod mais même défaut : `gym252` (process-failed-renewals), `gym116` (send-subscription-reminders), `gym334` (send-sepa-prenotifications) créaient sur une base neuve une tâche vers `https://${PROJECT_REF}.supabase.co` avec un faux secret. Alignées sur le même mécanisme.

## Mécanisme

Prod et staging (lu le 16/12) : chaque tâche HTTP vise sa propre URL en dur et lit `internal_functions_secret` dans le coffre-fort. Rien ne change sur ces bases : les fichiers modifiés y sont déjà appliqués.

Base neuve : la commande lit `project_url` (ex. `https://<ref>.supabase.co`) et `internal_functions_secret` dans le coffre-fort ; s'il en manque un, le `SELECT` ne renvoie aucune ligne et `net.http_post` n'est jamais appelé. Pour activer les tâches sur un nouvel environnement : poser ces deux entrées.

## Preuve (base locale neuve, 16/12)

`supabase/tests/gym424_aucun_appel_prod.sql` : 8 contrôles verts (refus de tourner si le coffre-fort contient déjà un secret). Tâches de 16:00 (`send-booking-reminders`, `process-no-shows`) : `succeeded`, `0 rows`, `net._http_response` vide. Base arrêtée (`supabase stop --no-backup`).
