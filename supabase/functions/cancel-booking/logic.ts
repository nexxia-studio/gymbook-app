// GYM-428 — LES DÉCISIONS DE `cancel-booking` liées à la gratuité, séparées de ses lectures.
//
// Même découpage que mark-attendance/logic.ts : `index.ts` appelle `Deno.serve()` au
// chargement et n'est pas importable par un test. Banc : logic_test.ts.
//
// RÈGLES (audit sécurité) :
//   · `isFree` vient UNIQUEMENT du serveur (`readSlotForBooking` : activité du créneau,
//     filtrée sur la salle du créneau). Une lecture manquante vaut « payant » : le
//     comportement d'avant est alors rendu, jamais une garde levée sur un doute ;
//   · l'identité (`ownershipError`) est contrôlée AVANT toute décision liée à la gratuité ;
//   · remboursement (GYM-443) : règle unique, `debited_credit_id` renseigné + annulation
//     éligible, payant comme gratuit (cas légitime du gratuit : cours payant débité, puis
//     passé en gratuit, puis annulé tôt). Aucun repli sur l'abonnement ni sur le dernier
//     crédit utilisé. Aucune pénalité d'annulation tardive sur un cours gratuit.
//     `is_late_cancel` reste fidèle aux faits (calculé par l'appelant) ;
//   · cours payant : pénalité inchangée.

export interface CancelBookingRow {
  id: string
  member_id: string
  gym_id: string
  debited_credit_id: string | null
}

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

export interface RefundDeps {
  readCredit(id: string): Promise<{ id: string; credits_used: number } | null>
  setCreditUsed(id: string, creditsUsed: number): Promise<void>
  clearDebitedCredit(): Promise<void>
}

/**
 * GYM-443 — remboursement du crédit : règle UNIQUE. Un crédit est rendu SI ET SEULEMENT SI
 * `booking.debited_credit_id` est renseigné ET l'annulation est éligible (ni liste d'attente,
 * ni tardive, ni cours passé). `debited_credit_id` est la trace exacte du débit : aucune lecture
 * d'abonnement (le fait qu'un abonnement existe ou non à l'annulation ne dit rien de ce qui a
 * été débité), aucun repli « dernier crédit utilisé ». Même règle que cancel_slot_atomic et
 * mark_attendance_atomic (pointage « excusé »).
 *
 * Après remboursement, `debited_credit_id` est remis à NULL : une annulation rejouée ne rend
 * rien deux fois. Les réactivations le remettent à NULL (aucun débit) ou au NOUVEAU crédit.
 */
export async function runCreditRefund(
  input: {
    booking: CancelBookingRow
    isFree: boolean
    wasWaitlisted: boolean
    isLateCancellation: boolean
    isSlotPassed: boolean
  },
  deps: RefundDeps,
): Promise<void> {
  const { booking, wasWaitlisted, isLateCancellation, isSlotPassed } = input

  // Rien de tracé : rien n'a été débité, rien à rembourser, aucune lecture.
  if (!booking.debited_credit_id) return

  const shouldRefund = !wasWaitlisted && !isLateCancellation && !isSlotPassed
  if (!shouldRefund) {
    console.log('[cancel-booking] Crédit non remboursé:',
      wasWaitlisted ? '(waitlist)' : isSlotPassed ? '(slot passé)' : '(désistement tardif)')
    return
  }

  // Ciblage exact : la ligne débitée à la réservation.
  const dc = await deps.readCredit(booking.debited_credit_id)
  if (dc) await deps.setCreditUsed(dc.id, Math.max(0, dc.credits_used - 1))
  // debited_credit_id → NULL : empêche tout double remboursement (idempotence de l'annulation).
  await deps.clearDebitedCredit()
  console.log('[cancel-booking] Crédit remboursé (ligne débitée tracée):', booking.debited_credit_id)
}

export type WaitlistLeaveOutcome =
  | { kind: 'left' }
  | { kind: 'respond'; status: number; code: string; message: string }

/**
 * GYM-428 — sortie de la liste d'attente. L'UPDATE est gardé par status = 'waitlisted' : si 0 ligne
 * est touchée, la réservation a été promue (confirmée) entre la lecture et l'écriture. On ne
 * l'annule PAS comme member_left_waitlist (elle est maintenant confirmée, avec un éventuel débit à
 * rembourser selon les règles) : 409, le membre réessaie et passe alors par l'annulation confirmée.
 */
export function decideWaitlistLeave(input: {
  updatedRows: number
  error: { message: string } | null
}): WaitlistLeaveOutcome {
  if (input.error) return { kind: 'respond', status: 500, code: 'UPDATE_FAILED', message: input.error.message }
  if (input.updatedRows === 0) {
    return {
      kind: 'respond',
      status: 409,
      code: 'BOOKING_STATE_CHANGED',
      message: "Votre réservation vient d'être confirmée. Réessayez pour l'annuler.",
    }
  }
  return { kind: 'left' }
}
