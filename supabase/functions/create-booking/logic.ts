// GYM-428 — LA DÉCISION DE `create-booking`, séparée de ses lectures.
//
// `index.ts` appelle `Deno.serve()` au chargement : il n'est pas importable par un test.
// Tout ce qui décide (ordre des gardes, gratuité, lecture du résultat de la RPC) vit ici,
// derrière des lectures injectées. Banc : logic_test.ts.
//
// RÈGLES (audit sécurité) :
//   · `isFree` vient UNIQUEMENT de `deps.readSlot` (service_role, `readSlotForBooking`),
//     jamais du body ;
//   · le contrôle de salle précède toute décision liée à la gratuité ;
//   · les gardes sautées sont celles de `bookingGuardsFor`, et l'appelant construit les
//     paramètres RPC avec `buildCreateBookingRpcParams` à partir de `guards` renvoyées ici.
import {
  bookingGuardsFor,
  buildCreateBookingRpcParams,
  type BookingGuards,
  FREE_STATUS_CHANGED,
  isNotFreeResult,
  telephoneRequisManquant,
} from '../_shared/booking-guards.ts'
import type { AccessSlot } from '../_shared/active-subscription.ts'

export interface BookingDeps {
  // deno-lint-ignore no-explicit-any
  readSlot(): Promise<{ slot: any | null; isFree: boolean }>
  findExisting(): Promise<{ id: string; status: string } | null>
  getMaxActiveBookings(gymId: string): Promise<number | null>
  countFutureConfirmed(): Promise<number>
  hasAccessRights(gymId: string, slot: AccessSlot): Promise<boolean>
  hasAvailableCredits(gymId: string): Promise<boolean>
}

export interface BookingProfile {
  gym_id: string | null
  suspended_until: string | null
  phone: unknown
}

export type Refusal = { kind: 'refuse'; status: number; body: Record<string, unknown> }

export type GuardDecision =
  | Refusal
  | {
    kind: 'proceed'
    // deno-lint-ignore no-explicit-any
    slot: any
    existingBooking: { id: string; status: string } | null
    guards: BookingGuards
    hasSubscription: boolean
  }

function refuse(status: number, message: string, code: string, extra: Record<string, unknown> = {}): Refusal {
  return { kind: 'refuse', status, body: { error: true, code, message, ...extra } }
}

/**
 * Ordre : créneau, contrôles du créneau et de la salle, SUSPENDED (si gardée), téléphone,
 * doublon, plafond (si gardé), droits ou crédits (si gardés), PAYMENT_REQUIRED (si gardé).
 * L'authentification et le profil sont traités avant, par l'appelant.
 */
export async function evaluateBookingGuards(
  input: { profile: BookingProfile; now?: Date },
  deps: BookingDeps,
): Promise<GuardDecision> {
  const { profile } = input
  const now = input.now ?? new Date()

  const { slot, isFree } = await deps.readSlot()
  if (!slot) return refuse(404, 'Créneau introuvable', 'SLOT_NOT_FOUND')
  if (slot.status === 'cancelled') return refuse(400, 'Créneau annulé', 'SLOT_CANCELLED')
  if (new Date(slot.starts_at) < now) return refuse(400, 'Créneau déjà passé', 'SLOT_PAST')
  // Salle AVANT toute décision liée à la gratuité : jamais sauté.
  if (slot.gym_id !== profile.gym_id) return refuse(403, 'Accès refusé', 'WRONG_GYM')

  const guards = bookingGuardsFor({ isFree })

  if (guards.suspended) {
    const isSuspended = profile.suspended_until !== null && new Date(profile.suspended_until) > now
    if (isSuspended) {
      return refuse(403, 'Compte suspendu pour no-show', 'SUSPENDED', { suspended_until: profile.suspended_until })
    }
  }

  // GYM-387 (suite) — Open Gym : téléphone exigé, gratuit ou non.
  if (guards.phone && telephoneRequisManquant(slot.activities, profile.phone)) {
    return refuse(
      400,
      "Ajoute ton numéro de téléphone dans Profil → Mes informations pour réserver l'Open Gym : la salle doit pouvoir te joindre pour ton accès.",
      'PHONE_REQUIRED',
    )
  }

  const existingBooking = await deps.findExisting()
  if (guards.duplicate) {
    if (existingBooking?.status === 'confirmed') return refuse(400, 'Déjà inscrit à ce créneau', 'ALREADY_BOOKED')
    if (existingBooking?.status === 'waitlisted') return refuse(400, "Déjà en liste d'attente", 'ALREADY_WAITLISTED')
  }

  // GYM-196 — plafond de réservations à venir (NULL = aucune limite).
  if (guards.maxBookings) {
    const max = await deps.getMaxActiveBookings(slot.gym_id)
    if (max !== null && (await deps.countFutureConfirmed()) >= max) {
      return refuse(400, `Maximum ${max} réservations simultanées`, 'MAX_BOOKINGS_REACHED', { limit: max })
    }
  }

  // GYM-63 / GYM-94 / GYM-191 / GYM-195 — abonnement ouvrant OU crédit disponible.
  let hasSubscription = false
  if (guards.accessRights) {
    hasSubscription = await deps.hasAccessRights(slot.gym_id, { starts_at: slot.starts_at, ends_at: slot.ends_at })
    const creditsAvailable = await deps.hasAvailableCredits(slot.gym_id)
    if (guards.paymentRequired && !hasSubscription && !creditsAvailable) {
      return refuse(402, 'Abonnement ou crédit requis pour réserver ce cours', 'PAYMENT_REQUIRED')
    }
  }

  return { kind: 'proceed', slot, existingBooking, guards, hasSubscription }
}

export type RpcOutcome = Refusal | { kind: 'full' } | { kind: 'confirmed' }

/**
 * Lecture du résultat de `create_booking_atomic`. `not_free` est testé EN PREMIER : la RPC
 * n'a rien écrit, et on ne retente jamais avec `p_expect_free = false`.
 */
export function classifyRpcOutcome(
  rpcResult: { status?: string } | null | undefined,
  rpcError: { message?: string } | null | undefined,
): RpcOutcome {
  if (isNotFreeResult(rpcResult)) {
    return refuse(FREE_STATUS_CHANGED.status, FREE_STATUS_CHANGED.message, FREE_STATUS_CHANGED.code)
  }
  if (rpcError) {
    // Course rare : crédit consommé entre le guard GYM-63 et la RPC.
    if (rpcError.message?.includes('NO_CREDIT')) {
      return refuse(402, 'Abonnement ou crédit requis pour réserver ce cours', 'PAYMENT_REQUIRED')
    }
    return refuse(500, rpcError.message ?? 'booking failed', 'BOOKING_FAILED')
  }
  return rpcResult?.status === 'full' ? { kind: 'full' } : { kind: 'confirmed' }
}

// deno-lint-ignore no-explicit-any
type Chain = any

/**
 * Profil du membre. `deleted_at IS NULL` : un compte supprimé est traité comme absent
 * (404 PROFILE_NOT_FOUND). Sur un cours gratuit, plus aucun 402 ne le bloquerait ensuite.
 */
export async function readMemberProfile(
  client: { from(table: string): Chain },
  userId: string,
  // deno-lint-ignore no-explicit-any
): Promise<any | Refusal> {
  const { data: profile } = await client
    .from('profiles')
    .select('id, gym_id, noshow_count, suspended_until, push_token, first_name, email, phone')
    .eq('id', userId)
    .is('deleted_at', null)
    .single()
  return profile ?? refuse(404, 'Profil introuvable', 'PROFILE_NOT_FOUND')
}

export type BookOutcome =
  | Refusal
  | { kind: 'confirmed'; bookingId: string }
  | { kind: 'waitlisted'; bookingId: string; position: unknown }

/**
 * Les deux appels RPC : `create_booking_atomic` (paramètres via le constructeur), puis, si
 * le créneau est plein, `waitlist_join_atomic` (aucun débit, position attribuée sous verrou).
 */
export async function bookViaRpc(
  client: { rpc(name: string, params: Record<string, unknown>): PromiseLike<{ data: Chain; error: Chain }> },
  input: {
    userId: string
    slotId: string
    gymId: string
    hasSubscription: boolean
    existingBooking: { id: string; status: string } | null
    guards: BookingGuards
  },
): Promise<BookOutcome> {
  const existingBookingId = input.existingBooking?.status === 'cancelled' ? input.existingBooking.id : null
  const { data: rpcResult, error: rpcError } = await client.rpc(
    'create_booking_atomic',
    buildCreateBookingRpcParams({
      memberId: input.userId,
      slotId: input.slotId,
      gymId: input.gymId,
      hasSubscription: input.hasSubscription,
      existingBookingId,
      guards: input.guards,
    }),
  )

  const outcome = classifyRpcOutcome(rpcResult, rpcError)
  if (outcome.kind === 'refuse') return outcome

  if (outcome.kind === 'full') {
    const { data: wl, error: wlError } = await client.rpc('waitlist_join_atomic', {
      p_member_id: input.userId,
      p_slot_id: input.slotId,
      p_gym_id: input.gymId,
      p_existing_booking_id: existingBookingId,
    })
    if (wlError || !wl?.booking_id) return refuse(500, wlError?.message ?? 'waitlist join failed', 'INSERT_FAILED')
    return { kind: 'waitlisted', bookingId: wl.booking_id as string, position: wl.position }
  }

  return { kind: 'confirmed', bookingId: rpcResult.booking_id as string }
}
