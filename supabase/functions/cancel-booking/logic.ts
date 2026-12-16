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
//   · cours gratuit : AUCUN remboursement de crédit, ni par `debited_credit_id`, ni par le
//     repli legacy LIFO (une ligne réutilisée sur un créneau gratuit y tombait), et aucune
//     pénalité d'annulation tardive. `is_late_cancel` reste fidèle aux faits (calculé par
//     l'appelant) ;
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
 * index.ts à l'identique pour un cours payant ; un cours gratuit ne rembourse jamais.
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

  if (isFree) {
    // Un cours gratuit ne débite rien : `debited_credit_id` devrait être NULL. S'il ne l'est
    // pas, on ne rembourse PAS (ce serait créer un crédit) et on le dit.
    if (booking.debited_credit_id) {
      console.error('[cancel-booking] debited_credit_id non NULL sur un cours gratuit : aucun remboursement',
        JSON.stringify({ booking_id: booking.id }))
    }
    return
  }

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
    } else if (booking.booked_at && new Date(booking.booked_at).getTime() < new Date(GYM70B_MIGRATION_CUTOFF).getTime()) {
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
