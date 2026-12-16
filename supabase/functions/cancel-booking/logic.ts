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
//   · cours gratuit : le remboursement CIBLÉ par `debited_credit_id` est gardé (cas légitime :
//     cours payant débité, puis passé en gratuit, puis annulé tôt ; symétrie avec
//     mark_attendance excused et cancel_slot_atomic), avec les mêmes conditions qu'un cours
//     payant. Le repli legacy LIFO est BLOQUÉ (une ligne réutilisée sur un créneau gratuit y
//     tombait). Aucune pénalité d'annulation tardive. `is_late_cancel` reste fidèle aux faits
//     (calculé par l'appelant) ;
//   · cours payant : comportement strictement inchangé.

// GYM-70c — horodatage d'application de la migration gym70b_credit_symmetry.
// Un booking créé AVANT ce cutoff n'a pas de debited_credit_id (traçage absent) → fallback legacy
// LIFO. Créé APRÈS sans traçage → réservé sous abonnement → aucun remboursement crédit.
// Valeur = version RÉELLE de gym70b dans schema_migrations de PROD (fcjupgvmjkqztxtwymdb),
// re-stampée par le MCP au déploiement du train n°1 : 20260708184950 → 2026-07-08T18:49:50Z.
export const GYM70B_MIGRATION_CUTOFF = '2026-07-08T18:49:50Z'

export interface CancelBookingRow {
  id: string
  member_id: string
  gym_id: string
  debited_credit_id: string | null
  booked_at: string | null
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
  hasActiveSubscription(): Promise<boolean>
  readCredit(id: string): Promise<{ id: string; credits_used: number } | null>
  setCreditUsed(id: string, creditsUsed: number): Promise<void>
  clearDebitedCredit(): Promise<void>
  findLegacyCredit(): Promise<{ id: string; credits_used: number } | null>
}

/**
 * GYM-64/69/70b — remboursement du crédit si l'annulation est éligible. Section extraite de
 * index.ts à l'identique pour un cours payant ; un cours gratuit ne rembourse que par ciblage.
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
  const { booking, isFree, wasWaitlisted, isLateCancellation, isSlotPassed } = input

  // Cours gratuit sans crédit tracé : rien n'a été débité, rien à rembourser, aucune lecture.
  if (isFree && !booking.debited_credit_id) return

  const activeSubscription = await deps.hasActiveSubscription()
  // GYM-70b — remboursement CIBLÉ sur la ligne réellement débitée (tracée à la réservation).
  // Éligibilité GYM-64 INCHANGÉE : jamais 'waitlisted', ni late cancel, ni slot passé, ni abonnement actif.
  const shouldRefund = !wasWaitlisted && !isLateCancellation && !isSlotPassed

  if (!activeSubscription && shouldRefund) {
    if (booking.debited_credit_id) {
      // Ciblage exact : la ligne débitée à la réservation.
      const dc = await deps.readCredit(booking.debited_credit_id)
      if (dc) await deps.setCreditUsed(dc.id, Math.max(0, dc.credits_used - 1))
      // debited_credit_id → NULL : empêche tout double remboursement (idempotence de l'annulation).
      await deps.clearDebitedCredit()
      console.log('[cancel-booking] Crédit remboursé (ligne débitée tracée):', booking.debited_credit_id)
    } else if (!isFree && booking.booked_at && new Date(booking.booked_at).getTime() < new Date(GYM70B_MIGRATION_CUTOFF).getTime()) {
      // Legacy (booking d'AVANT le cutoff GYM-70b, jamais tracé) : ligne la plus récente credits_used > 0 (LIFO).
      const legacy = await deps.findLegacyCredit()
      if (legacy) {
        await deps.setCreditUsed(legacy.id, Math.max(0, legacy.credits_used - 1))
        console.log('[cancel-booking] Crédit remboursé (fallback legacy LIFO):', legacy.id)
      } else {
        console.warn('[cancel-booking] Aucune ligne crédit à rembourser (legacy sans crédit utilisé) — annulation poursuivie')
      }
    } else {
      // Post-cutoff SANS traçage → réservation payée par abonnement → AUCUN remboursement crédit.
      console.log('[cancel-booking] Pas de remboursement crédit (réservation sous abonnement post-migration)')
    }
  } else if (!activeSubscription) {
    console.log('[cancel-booking] Crédit non remboursé:',
      wasWaitlisted ? '(waitlist)' : isSlotPassed ? '(slot passé)' : isLateCancellation ? '(désistement tardif < 2h)' : '(non éligible)')
  }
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
