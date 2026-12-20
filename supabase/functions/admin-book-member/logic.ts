// GYM-428 — LA DÉCISION DE `admin-book-member`, séparée de ses lectures.
//
// Même découpage que create-booking/logic.ts : `index.ts` appelle `Deno.serve()` au
// chargement et n'est pas importable par un test. Banc : logic_test.ts.
//
// RÈGLES (audit sécurité) :
//   · `isFree` vient UNIQUEMENT de `deps.readSlot` (service_role, `readSlotForBooking`),
//     jamais du body ;
//   · la salle du membre ET celle du créneau (salle lue sur le profil du gérant) sont
//     contrôlées AVANT toute décision liée à la gratuité, et ne sont jamais sautées.
//     `p_gym_id` vaut la salle du profil du gérant : la garde WRONG_GYM de la RPC reste active
//     en deuxième rideau, mais le contrôle de la salle du créneau ci-dessous est indispensable ;
//   · l'appelant construit les paramètres RPC avec `buildCreateBookingRpcParams` à partir
//     des `guards` renvoyées ici ;
//   · pas de contrôle téléphone côté gérant (Q3 ne vise que create-booking).
import {
  bookingGuardsFor,
  buildCreateBookingRpcParams,
  type BookingGuards,
  FREE_STATUS_CHANGED,
  isNotFreeResult,
} from '../_shared/booking-guards.ts'
import type { AccessSlot } from '../_shared/active-subscription.ts'

export interface AdminBookingDeps {
  // deno-lint-ignore no-explicit-any
  readSlot(): Promise<{ slot: any | null; isFree: boolean }>
  findExisting(): Promise<{ id: string; status: string } | null>
  getMaxActiveBookings(gymId: string): Promise<number | null>
  countFutureConfirmed(): Promise<number>
  hasAccessRights(gymId: string, slot: AccessSlot): Promise<boolean>
  hasAvailableCredits(gymId: string): Promise<boolean>
}

export interface AdminTargetMember {
  gym_id: string | null
  role: string | null
  deleted_at: string | null
  suspended_until: string | null
}

export type Refusal = { kind: 'refuse'; status: number; body: Record<string, unknown> }

export type AdminGuardDecision =
  | Refusal
  | {
    kind: 'proceed'
    // deno-lint-ignore no-explicit-any
    slot: any
    existingBooking: { id: string; status: string } | null
    guards: BookingGuards
    hasSubscription: boolean
  }

function refuse(status: number, code: string, message: string, extra: Record<string, unknown> = {}): Refusal {
  return { kind: 'refuse', status, body: { error: true, code, message, ...extra } }
}

/**
 * Ordre : membre (introuvable, salle, rôle, supprimé), créneau (introuvable, salle),
 * SUSPENDED (si gardé), créneau annulé, créneau passé,
 * doublon, plafond (si gardé), droits ou crédits (si gardés), PAYMENT_REQUIRED (si gardé).
 * L'authentification, le rôle du gérant et la lecture du membre sont traités avant, par
 * l'appelant ; `gymId` est la salle du PROFIL du gérant.
 */
export async function evaluateAdminBookingGuards(
  input: { gymId: string; member: AdminTargetMember | null; now?: Date },
  deps: AdminBookingDeps,
): Promise<AdminGuardDecision> {
  const { gymId, member } = input
  const now = input.now ?? new Date()

  if (!member) return refuse(404, 'MEMBER_NOT_FOUND', 'Membre introuvable')
  if (member.gym_id !== gymId) return refuse(403, 'WRONG_GYM', 'Membre hors de votre salle')
  if (member.role !== 'member') return refuse(403, 'NOT_A_MEMBER', 'Seuls les comptes membres sont concernés')
  if (member.deleted_at) return refuse(409, 'MEMBER_DELETED', 'Compte supprimé')

  // Le créneau se lit AVANT SUSPENDED : c'est lui qui dit si le cours est gratuit.
  const { slot, isFree } = await deps.readSlot()
  if (!slot) return refuse(404, 'SLOT_NOT_FOUND', 'Créneau introuvable')
  // Salle AVANT toute décision liée à la gratuité : jamais sauté.
  if (slot.gym_id !== gymId) return refuse(403, 'WRONG_GYM', 'Créneau hors de votre salle')

  const guards = bookingGuardsFor({ isFree })

  if (guards.suspended) {
    if (member.suspended_until !== null && new Date(member.suspended_until) > now) {
      return refuse(403, 'SUSPENDED', 'Membre suspendu pour no-show', { suspended_until: member.suspended_until })
    }
  }

  if (slot.status === 'cancelled') return refuse(422, 'SLOT_CANCELLED', 'Créneau annulé')
  if (new Date(slot.starts_at) < now) return refuse(422, 'SLOT_PAST', 'Créneau déjà passé')

  // Q3 : PHONE_REQUIRED reste côté membre (create-booking). Le gérant n'a jamais eu ce contrôle : pas de refus ici, gratuit ou non.

  const existingBooking = await deps.findExisting()
  if (guards.duplicate) {
    if (existingBooking?.status === 'confirmed') return refuse(409, 'ALREADY_BOOKED', 'Membre déjà inscrit à ce créneau')
    if (existingBooking?.status === 'waitlisted') return refuse(409, 'ALREADY_WAITLISTED', "Membre déjà en liste d'attente")
  }

  if (guards.maxBookings) {
    const max = await deps.getMaxActiveBookings(gymId)
    if (max !== null && (await deps.countFutureConfirmed()) >= max) {
      return refuse(400, 'MAX_BOOKINGS_REACHED', `Maximum ${max} réservations simultanées`, { limit: max })
    }
  }

  let hasSubscription = false
  if (guards.accessRights) {
    hasSubscription = await deps.hasAccessRights(gymId, { starts_at: slot.starts_at, ends_at: slot.ends_at })
    const creditsAvailable = await deps.hasAvailableCredits(gymId)
    if (guards.paymentRequired && !hasSubscription && !creditsAvailable) {
      return refuse(402, 'PAYMENT_REQUIRED', 'Abonnement ou crédit requis pour réserver ce cours')
    }
  }

  return { kind: 'proceed', slot, existingBooking, guards, hasSubscription }
}

export type AdminRpcOutcome = Refusal | { kind: 'full' } | { kind: 'confirmed' }

/**
 * Lecture du résultat de `create_booking_atomic`. `not_free` est testé EN PREMIER : la RPC
 * n'a rien écrit, et on ne retente jamais avec `p_expect_free = false`.
 */
export function classifyAdminRpcOutcome(
  rpcResult: { status?: string } | null | undefined,
  rpcError: { message?: string } | null | undefined,
): AdminRpcOutcome {
  if (isNotFreeResult(rpcResult)) {
    return refuse(FREE_STATUS_CHANGED.status, FREE_STATUS_CHANGED.code, FREE_STATUS_CHANGED.message)
  }
  if (rpcError) {
    const msg = rpcError.message ?? ''
    if (msg.includes('NO_CREDIT')) return refuse(402, 'NO_CREDIT', 'Aucun crédit disponible pour ce membre')
    if (msg.includes('SLOT_NOT_FOUND')) return refuse(404, 'SLOT_NOT_FOUND', 'Créneau introuvable')
    return refuse(500, 'BOOKING_FAILED', msg)
  }
  return rpcResult?.status === 'full' ? { kind: 'full' } : { kind: 'confirmed' }
}

/**
 * Paramètres de `create_booking_atomic` pour une décision `proceed`. Passe TOUJOURS par
 * `buildCreateBookingRpcParams` avec les gardes de la décision. Seul le gérant passe
 * `p_allow_overbook`, et seulement s'il force (motif contrôlé par l'appelant) : sinon le
 * paramètre est absent (défaut false côté RPC).
 */
export function adminRpcParams(
  decision: Extract<AdminGuardDecision, { kind: 'proceed' }>,
  forcing: boolean,
  ids: { memberId: string; slotId: string; gymId: string },
): Record<string, unknown> {
  return buildCreateBookingRpcParams({
    ...ids,
    hasSubscription: decision.hasSubscription,
    existingBookingId: decision.existingBooking?.status === 'cancelled' ? decision.existingBooking.id : null,
    guards: decision.guards,
    allowOverbook: forcing ? true : undefined,
  })
}
