// GYM-428 — LES DÉCISIONS DE `cancel-booking` liées à la gratuité, séparées de ses lectures.
//
// Même découpage que mark-attendance/logic.ts : `index.ts` appelle `Deno.serve()` au
// chargement et n'est pas importable par un test. Banc : logic_test.ts.
//
// RÈGLES (audit sécurité) :
//   · `isFree` vient UNIQUEMENT du serveur : le retour de `cancel_booking_atomic` (activité du
//     créneau, filtrée sur la salle du créneau, lue sous verrou). Un retour sans `is_free`
//     vaut « payant » (`=== true`) : jamais une garde levée sur un doute ;
//   · l'identité (`ownershipError`) est contrôlée AVANT toute décision liée à la gratuité ;
//   · remboursement (GYM-443, GYM-432) : décidé et écrit en base par cancel_booking_atomic,
//     sous verrou, sur `debited_credit_id` seul, payant comme gratuit. Aucune pénalité
//     d'annulation tardive sur un cours gratuit. `is_late_cancel` reste fidèle aux faits
//     (calculé par la fonction SQL) ;
//   · cours payant : pénalité inchangée.

export interface OwnershipError { status: number; code: string; message: string }

/** Réservation introuvable (404) ou d'un autre membre (403). Aucune lecture de gratuité ici. */
export function ownershipError(
  booking: { member_id: string } | null | undefined,
  userId: string,
): OwnershipError | null {
  if (!booking) return { status: 404, code: 'BOOKING_NOT_FOUND', message: 'Réservation introuvable' }
  if (booking.member_id !== userId) return { status: 403, code: 'FORBIDDEN', message: 'Accès refusé' }
  return null
}

/** Pénalité d'annulation tardive : jamais sur un cours gratuit (Q2). Payant : condition d'avant. */
export function shouldApplyPenalty(input: {
  isLateCancellation: boolean
  isSlotPassed: boolean
  hasProfile: boolean
  isFree: boolean
}): boolean {
  if (input.isFree) return false
  return input.isLateCancellation && !input.isSlotPassed && input.hasProfile
}

// ── GYM-432 : annulation atomique ──
// Le remboursement, le passage en 'cancelled' et la sortie de file sont UNE transaction en base
// (cancel_booking_atomic). Cette section ne contient que les décisions pures autour de l'appel.

export type ExpectedStatus = 'confirmed' | 'waitlisted'

/**
 * Paramètres de `cancel_booking_atomic`. `memberId` vient du JWT et `expectedStatus` de la lecture
 * serveur de la réservation : jamais du corps de la requête (garde-fou : rpc_callsites_test.ts).
 */
export function buildCancelBookingRpcParams(input: {
  bookingId: string
  memberId: string
  expectedStatus: ExpectedStatus
}): { p_booking_id: string; p_member_id: string; p_expected_status: ExpectedStatus } {
  return {
    p_booking_id: input.bookingId,
    p_member_id: input.memberId,
    p_expected_status: input.expectedStatus,
  }
}

export interface RpcError { code?: string; message: string }
export interface RpcResult { data: unknown; error: RpcError | null }

/**
 * Interblocage 40P01 (annulation x pointage, ou cron d'expiration de la file) : Postgres a annulé
 * notre transaction sans écriture. L'appel est rejoué UNE fois ; un second 40P01 remonte tel quel
 * (500). Toute autre erreur n'est pas rejouée.
 */
export async function callCancelWithDeadlockRetry(
  call: () => Promise<RpcResult>,
  onRetry?: () => void,
): Promise<RpcResult> {
  const first = await call()
  if (first.error?.code === '40P01') {
    onRetry?.()
    return await call()
  }
  return first
}

// ── GYM-448 : réservation déjà annulée = succès sans effet ──
// L'app envoie parfois deux requêtes pour une annulation : la seconde trouve la réservation déjà
// 'cancelled'. Elle répond 200 avec ce corps, sans écriture, mail, sanction ni notification de file.
// Seul le statut 'cancelled' est concerné : présent, absent ou excusé restent 400 ALREADY_CANCELLED.
export const ALREADY_CANCELLED_BODY = Object.freeze({ cancelled: true, noshow: null, already_cancelled: true } as const)

const NOT_CANCELLABLE = Object.freeze({ kind: 'respond', status: 400, code: 'ALREADY_CANCELLED', message: 'Réservation non annulable' } as const)

export type ServerReadDecision =
  | { kind: 'call_rpc'; expectedStatus: ExpectedStatus }
  | { kind: 'already_cancelled' }
  | typeof NOT_CANCELLABLE

/** Statut de la lecture serveur (après ownershipError) : appel RPC, déjà annulée, ou 400. */
export function decideServerReadStatus(status: unknown): ServerReadDecision {
  if (status === 'confirmed' || status === 'waitlisted') return { kind: 'call_rpc', expectedStatus: status }
  if (status === 'cancelled') return { kind: 'already_cancelled' }
  return NOT_CANCELLABLE
}

export type CancelRpcOutcome =
  | { kind: 'respond'; status: number; code: string; message: string }
  | { kind: 'already_cancelled' }
  | {
    kind: 'ok'
    wasWaitlisted: boolean
    isLateCancel: boolean
    slotPassed: boolean
    isFree: boolean
    lateCancelHours: number
    creditRefunded: boolean
    refundResult: string | null
    slotId: string
    gymId: string
    startsAt: string
  }

const respond = (status: number, code: string, message: string): CancelRpcOutcome => ({ kind: 'respond', status, code, message })

// Exceptions applicatives de la fonction SQL : arrivent avec code 'P0001' et message = le code texte.
const SQL_EXCEPTIONS: Record<string, [number, string]> = {
  BOOKING_NOT_FOUND: [404, 'Réservation introuvable'],
  FORBIDDEN: [403, 'Accès refusé'],
  SLOT_NOT_FOUND: [404, 'Créneau introuvable'],
}

/**
 * Table HTTP de la spec GYM-432. AUCUN message Postgres brut ne part vers le client : message fixe
 * en 500, le détail va dans console.error côté appelant.
 */
export function decideCancelRpcOutcome(data: unknown, error: RpcError | null): CancelRpcOutcome {
  const FAILED = respond(500, 'UPDATE_FAILED', "Erreur lors de l'annulation")
  if (error) {
    const known = error.code === 'P0001' ? SQL_EXCEPTIONS[error.message] : undefined
    return known ? respond(known[0], error.message, known[1]) : FAILED
  }
  const r = data as Record<string, unknown> | null
  if (!r || typeof r !== 'object') return FAILED
  switch (r.status) {
    case 'not_cancellable':
      // GYM-448 — annulée entre la lecture serveur et le verrou (double requête) : succès sans effet.
      if (r.current_status === 'cancelled') return { kind: 'already_cancelled' }
      return respond(400, 'ALREADY_CANCELLED', 'Réservation non annulable')
    case 'state_changed':
      return respond(409, 'BOOKING_STATE_CHANGED', "Votre réservation vient d'être confirmée. Réessayez pour l'annuler.")
    case 'cancelled':
      return {
        kind: 'ok',
        wasWaitlisted: r.was_waitlisted === true,
        isLateCancel: r.is_late_cancel === true,
        slotPassed: r.slot_passed === true,
        isFree: r.is_free === true,
        lateCancelHours: Number(r.late_cancel_hours),
        creditRefunded: r.credit_refunded === true,
        refundResult: typeof r.refund_result === 'string' ? r.refund_result : null,
        slotId: String(r.slot_id),
        gymId: String(r.gym_id),
        startsAt: String(r.starts_at),
      }
    default:
      return FAILED
  }
}

/** Message à journaliser quand le lot du débit est introuvable (booking_id et gym_id, jamais le membre). */
export function refundAnomaly(input: { refundResult: string | null; bookingId: string; gymId: string }): string | null {
  if (input.refundResult !== 'credit_line_missing') return null
  return `[cancel-booking] credit_line_missing: crédit non rendu, lot introuvable ou déjà à zéro ${JSON.stringify({ booking_id: input.bookingId, gym_id: input.gymId })}`
}

/**
 * Champs du contrat du retour 'cancelled' absents ou NULL (slot_id, gym_id, starts_at,
 * late_cancel_hours). Sert à journaliser, sans changer la réponse. Vide pour tout autre retour.
 */
export function missingContractFields(data: unknown): string[] {
  const r = data as Record<string, unknown> | null
  if (!r || typeof r !== 'object' || r.status !== 'cancelled') return []
  return ['slot_id', 'gym_id', 'starts_at', 'late_cancel_hours'].filter((k) => r[k] === undefined || r[k] === null)
}
