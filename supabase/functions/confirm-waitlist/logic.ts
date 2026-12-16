// GYM-428 (tâche 6 bis) — LA DÉCISION DE `confirm-waitlist`, séparée de ses lectures.
//
// `index.ts` appelle `Deno.serve()` au chargement : il n'est pas importable par un test.
// Banc : logic_test.ts.
//
// RÈGLES (audit sécurité) :
//   · l'appartenance de la réservation à l'appelant, puis l'état du profil (compte supprimé,
//     autre salle active), sont vérifiés AVANT toute lecture de gratuité ;
//   · `isFree` vient UNIQUEMENT de `deps.readSlot` (slot_id de la réservation, lu par le
//     serveur), jamais du body ;
//   · les paramètres RPC sont construits par `buildPromoteWaitlistRpcParams` avec les gardes
//     de `bookingGuardsFor` ;
//   · `not_free` est testé en premier, sans nouvel essai : la réservation reste en attente.
import {
  bookingGuardsFor,
  buildPromoteWaitlistRpcParams,
  FREE_STATUS_CHANGED,
  isNotFreeResult,
} from '../_shared/booking-guards.ts'

export interface PromotionDeps {
  // deno-lint-ignore no-explicit-any
  readSlot(): Promise<{ slot: any | null; isFree: boolean }>
  // Une seule lecture du profil. `error` ou `profile` null => 503 (jamais de passage en force).
  readProfile(): Promise<{
    profile: { gym_id: string | null; deleted_at: string | null; suspended_until: string | null } | null
    error: { message: string } | null
  }>
  promote(params: Record<string, unknown>): Promise<{
    // deno-lint-ignore no-explicit-any
    data: any
    error: { message: string } | null
  }>
}

export type PromotionOutcome =
  | { kind: 'respond'; status: number; body: Record<string, unknown> }
  | { kind: 'promoted' }

function respond(status: number, message: string, code: string, extra: Record<string, unknown> = {}): PromotionOutcome {
  return { kind: 'respond', status, body: { error: true, code, message, ...extra } }
}

export async function decidePromotion(
  input: { booking: { id: string; member_id: string; slot_id: string; gym_id: string }; userId: string; now?: Date },
  deps: PromotionDeps,
): Promise<PromotionOutcome> {
  const { booking, userId } = input
  const now = input.now ?? new Date()

  // Doublon volontaire du contrôle d'index.ts : il protège la règle dans les tests de logic.ts.
  if (booking.member_id !== userId) return respond(403, 'Accès refusé', 'FORBIDDEN')

  const { profile, error: profileError } = await deps.readProfile()
  if (profileError || !profile) {
    console.error({ member_id: userId, message: profileError?.message ?? 'profil introuvable' })
    return respond(503, 'Service momentanément indisponible', 'PROFILE_UNAVAILABLE')
  }
  // Compte supprimé ou membre actif d'une autre salle : même refus neutre, avant la gratuité.
  if (profile.deleted_at || profile.gym_id !== booking.gym_id) return respond(403, 'Accès refusé', 'FORBIDDEN')

  const { isFree } = await deps.readSlot()
  const guards = bookingGuardsFor({ isFree })

  // Cours payant : un membre suspendu (no-show) ne confirme pas. Gratuit : aucun contrôle.
  if (guards.suspended) {
    const suspendedUntil = profile.suspended_until
    if (suspendedUntil !== null && new Date(suspendedUntil) > now) {
      return respond(403, 'Compte suspendu pour no-show', 'SUSPENDED', { suspended_until: suspendedUntil })
    }
  }

  // GYM-70c — promotion ATOMIQUE sous verrou créneau (capacité, débit FIFO, confirmation).
  const { data: promo, error: promoError } = await deps.promote(
    buildPromoteWaitlistRpcParams({ bookingId: booking.id, guards }),
  )

  // not_free EN PREMIER : la RPC n'a rien écrit, jamais de nouvel essai.
  if (isNotFreeResult(promo)) {
    return respond(FREE_STATUS_CHANGED.status, FREE_STATUS_CHANGED.message, FREE_STATUS_CHANGED.code)
  }

  if (promoError) return respond(500, promoError.message, 'PROMOTE_FAILED')

  // Non promu → comportement actuel reproduit à l'identique : le booking reste 'waitlisted',
  // aucune avance automatique au suivant.
  if (promo?.status === 'skipped') {
    if (promo.reason === 'NO_CREDIT') {
      return respond(402, 'Abonnement ou crédit requis pour confirmer cette place', 'PAYMENT_REQUIRED')
    }
    // Délai dépassé : même corps que la 410 d'index.ts, sans annulation ni notification (le cron s'en charge).
    if (promo.reason === 'WAITLIST_EXPIRED') return respond(410, 'Délai expiré — place donnée au suivant', 'WAITLIST_EXPIRED')
    if (promo.reason === 'BOOKING_NOT_FOUND') return respond(404, 'Réservation introuvable', 'BOOKING_NOT_FOUND')
    if (promo.reason === 'NOT_WAITLISTED') return respond(400, 'Réservation non en attente', 'NOT_WAITLISTED')
    // GYM-196 — limite de réservations simultanées : le tour n'est PAS perdu.
    if (promo.reason === 'BOOKING_LIMIT_REACHED') {
      const limit = promo.limit as number | undefined
      return respond(
        409,
        limit
          ? `Vous avez déjà ${limit} réservations à venir. Annulez-en une puis reconfirmez cette place avant la fin de votre délai.`
          : 'Vous avez atteint votre limite de réservations. Annulez-en une puis reconfirmez cette place avant la fin de votre délai.',
        'MAX_BOOKINGS_REACHED',
        { limit },
      )
    }
    if (promo.reason === 'FULL') return respond(409, 'Place déjà prise par un autre membre', 'SLOT_FULL')
    // GYM-428 — salle du créneau ≠ salle du membre : réponse neutre.
    if (promo.reason === 'WRONG_GYM') return respond(403, 'Accès refusé', 'WRONG_GYM')
    return respond(404, 'Créneau introuvable', 'SLOT_NOT_FOUND')
  }

  return { kind: 'promoted' }
}

export type ExpiryOutcome =
  | { kind: 'notify_next' }
  | { kind: 'respond'; status: number; body: Record<string, unknown> }

/**
 * GYM-428 — branche d'expiration de confirm-waitlist. L'UPDATE `cancelled` est gardé par
 * status = 'waitlisted' : 0 ligne touchée = la réservation a changé d'état entre la lecture et
 * l'écriture. On ne notifie alors PAS le suivant (la place n'est pas libérée par nous).
 *   · confirmée : la promotion a gagné, 400 NOT_WAITLISTED (code déjà connu du mobile et déjà
 *     renvoyé par index.ts quand le statut n'est plus waitlisted) ;
 *   · annulée (cron ou autre) : 410 WAITLIST_EXPIRED, le suivant a déjà été notifié par le cron.
 */
export function decideExpiry(input: {
  bookingId: string
  cancelledRows: number
  error: { message: string } | null
  statusAfter: string | null
}): ExpiryOutcome {
  const fail = (status: number, code: string, message: string): ExpiryOutcome =>
    ({ kind: 'respond', status, body: { error: true, code, message } })
  // Message neutre côté client ; le détail SQL reste dans les logs.
  const EXPIRE_FAILED_MESSAGE = "Impossible d'expirer la réservation, réessayez plus tard"
  if (input.error) {
    console.error('[confirm-waitlist] expiration en échec:', JSON.stringify({ booking_id: input.bookingId, message: input.error.message }))
    return fail(500, 'EXPIRE_FAILED', EXPIRE_FAILED_MESSAGE)
  }
  if (input.cancelledRows > 0) return { kind: 'notify_next' }
  if (input.statusAfter === 'confirmed') return fail(400, 'NOT_WAITLISTED', 'Réservation non en attente')
  if (input.statusAfter === 'cancelled') return fail(410, 'WAITLIST_EXPIRED', 'Délai expiré — place donnée au suivant')
  console.error('[confirm-waitlist] expiration : état indéterminé:', JSON.stringify({ booking_id: input.bookingId, status_after: input.statusAfter }))
  return fail(500, 'EXPIRE_FAILED', EXPIRE_FAILED_MESSAGE)
}
