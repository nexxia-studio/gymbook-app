import type { ToastVariant } from '../hooks/useToast'

// GYM-408 — ce que le dashboard dit après un message du gérant à un membre.
//
// La boîte de réception est la vérité : dès que `admin-send-push` rend `ok: true`, le
// message est dans l'app du membre. Le push n'est qu'un bonus, dont on dit honnêtement le
// sort. Toutes ces issues sont des SUCCÈS (pas de toast d'erreur). Exception GYM-410 :
// `already_sent` (doublon refusé) n'est pas journalisé et s'affiche en avertissement.

export const PUSH_OUTCOMES = ['sent', 'no_token', 'plan_off', 'push_failed', 'already_sent'] as const
export type PushOutcome = (typeof PUSH_OUTCOMES)[number]

/**
 * Lit une réponse `ok: true` de `admin-send-push`.
 * ⚠️ `{ ok: true }` seul vient d'une fonction antérieure à GYM-408, qui ne le rendait
 * qu'après un push accepté : il vaut 'sent'.
 */
export function pushOutcome(data: unknown): PushOutcome {
  const d = (typeof data === 'object' && data !== null ? data : {}) as {
    code?: unknown
    push_sent?: unknown
    push_refus?: unknown
  }
  // GYM-410 : le serveur a refusé un message identique parti il y a moins de 30 s. Le
  // premier envoi est dans l'app du membre : c'est un succès, sans second message.
  if (d.code === 'ALREADY_SENT_RECENTLY') return 'already_sent'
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

/** Longueur maximale du texte saisi : la même borne que `admin-send-push` (BODY_MAX). */
export const ADMIN_PUSH_BODY_MAX = 1000

/**
 * Le corps à envoyer, à partir de la saisie de la modale : espaces de bordure rognés.
 * null = rien d'envoyable (vide, espaces seuls, ou au-delà de la borne du serveur).
 */
export function pushMessageBody(saisie: string): string | null {
  const texte = saisie.trim()
  if (texte === '' || texte.length > ADMIN_PUSH_BODY_MAX) return null
  return texte
}


/** GYM-410 — un doublon refusé par le serveur n'a rien envoyé : il ne se journalise pas
 *  (le journal ne doit pas affirmer un envoi qui n'a pas eu lieu). */
export function shouldLogPush(outcome: PushOutcome): boolean {
  return outcome !== 'already_sent'
}

/** GYM-410 (recette) — « déjà envoyé » en avertissement : même couleur que « envoyé », le
 *  gérant croyait avoir envoyé un second message. Variante existante du thème, pas de
 *  nouvelle couleur. */
export function pushOutcomeToastVariant(outcome: PushOutcome): ToastVariant {
  return outcome === 'already_sent' ? 'warning' : 'success'
}
