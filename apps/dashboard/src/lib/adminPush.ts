// GYM-408 — ce que le dashboard dit après un message du gérant à un membre.
//
// La boîte de réception est la vérité : dès que `admin-send-push` rend `ok: true`, le
// message est dans l'app du membre. Le push n'est qu'un bonus, dont on dit honnêtement le
// sort. Toutes ces issues sont des SUCCÈS (pas de toast d'erreur, action journalisée).

export const PUSH_OUTCOMES = ['sent', 'no_token', 'plan_off', 'push_failed'] as const
export type PushOutcome = (typeof PUSH_OUTCOMES)[number]

/**
 * Lit une réponse `ok: true` de `admin-send-push`.
 * ⚠️ `{ ok: true }` seul vient d'une fonction antérieure à GYM-408, qui ne le rendait
 * qu'après un push accepté : il vaut 'sent'.
 */
export function pushOutcome(data: unknown): PushOutcome {
  const d = (typeof data === 'object' && data !== null ? data : {}) as {
    push_sent?: unknown
    push_refus?: unknown
  }
  if (!('push_sent' in d) && !('push_refus' in d)) return 'sent'
  if (d.push_sent === true) return 'sent'
  if (d.push_refus === 'no_token') return 'no_token'
  // Code rendu par `send-notification` (déployé, lu sur le staging le 04/12) quand l'offre
  // de la salle n'inclut pas les notifications : `skipped: 'notifications_disabled'`.
  if (d.push_refus === 'notifications_disabled') return 'plan_off'
  return 'push_failed'
}

export function pushOutcomeKey(outcome: PushOutcome): string {
  return `members.push_outcome.${outcome}`
}
