// GYM-428 — LA DÉCISION DU WALK-IN de `mark-attendance`, séparée de ses lectures.
//
// Même découpage que admin-book-member/logic.ts : `index.ts` appelle `Deno.serve()` au
// chargement et n'est pas importable par un test. Banc : logic_test.ts.
//
// RÈGLES (audit sécurité) :
//   · `isFree` vient UNIQUEMENT de `deps.readSlot` (service_role, `readSlotForBooking`),
//     jamais du body ;
//   · le rôle du gérant est contrôlé par l'appelant ; la salle du membre puis celle du
//     créneau sont contrôlées ICI (puis rôle membre et compte non supprimé), avant toute décision liée à la gratuité ;
//   · les paramètres de `create_booking_atomic` passent par `buildCreateBookingRpcParams`
//     avec les gardes de `bookingGuardsFor` ;
//   · `not_free` (409) est testé en premier, sans nouvelle tentative ;
//   · sur un cours gratuit : pas de lecture des droits, `hasSubscription` = false, pas de
//     402 NO_CREDIT ; aucun contrôle de téléphone côté gérant (Q3). Sur un cours payant le
//     comportement d'avant est conservé à l'identique (aucun plafond, aucun surbooking :
//     `p_allow_overbook` n'est jamais passé).
import {
  bookingGuardsFor,
  buildCreateBookingRpcParams,
  FREE_STATUS_CHANGED,
  isNotFreeResult,
} from '../_shared/booking-guards.ts'
import type { AccessSlot } from '../_shared/active-subscription.ts'

type RpcOut = { data: Record<string, unknown> | null; error: { message?: string } | null }

export interface WalkinDeps {
  // deno-lint-ignore no-explicit-any
  readSlot(): Promise<{ slot: any | null; isFree: boolean }>
  findExisting(): Promise<{ id: string; status: string } | null>
  hasAccessRights(slot: AccessSlot): Promise<boolean>
  createBooking(params: Record<string, unknown>): PromiseLike<RpcOut>
  markAttended(bookingId: string): PromiseLike<RpcOut>
}

export interface WalkinResult { status: number; body: Record<string, unknown> }

function fail(status: number, code: string, message: string): WalkinResult {
  return { status, body: { error: true, code, message } }
}

export async function runWalkin(
  input: { gymId: string; memberId: string; slotId: string; member: { gym_id: string | null; role: string | null; deleted_at: string | null } | null; now?: Date },
  deps: WalkinDeps,
): Promise<WalkinResult> {
  const { gymId, memberId, slotId, member } = input
  const now = input.now ?? new Date()

  // 1. Le membre doit appartenir à la salle de l'appelant (avant toute lecture du créneau).
  if (!member || member.gym_id !== gymId) return fail(403, 'WRONG_GYM', 'Membre hors de votre salle')
  // Mêmes refus que admin-book-member/logic.ts. Sur un cours gratuit, l'absence de crédit ne bloque plus ces
  // comptes ; le refus est explicite, et ce contrôle précède le re-pointage.
  if (member.role !== 'member') return fail(403, 'NOT_A_MEMBER', 'Seuls les comptes membres sont concernés')
  if (member.deleted_at) return fail(409, 'MEMBER_DELETED', 'Compte supprimé')

  // 2. Le créneau : appartenance AVANT toute décision liée à la gratuité, non annulé, pas trop ancien.
  const { slot, isFree } = await deps.readSlot()
  if (!slot) return fail(404, 'SLOT_NOT_FOUND', 'Créneau introuvable')
  if (slot.gym_id !== gymId) return fail(403, 'WRONG_GYM', 'Créneau hors de votre salle')
  if (slot.status === 'cancelled') return fail(422, 'SLOT_CANCELLED', 'Créneau annulé')
  if (new Date(slot.ends_at) < new Date(now.getTime() - 24 * 60 * 60 * 1000)) {
    return fail(422, 'SLOT_TOO_OLD', 'Créneau terminé depuis trop longtemps')
  }

  // 3. Réservation existante ? confirmed/waitlisted → déjà inscrit ; cancelled → réactiver.
  const existing = await deps.findExisting()
  if (existing?.status === 'confirmed' || existing?.status === 'waitlisted') {
    return fail(409, 'ALREADY_BOOKED', 'Membre déjà inscrit à ce créneau')
  }
  // Déjà pointé (attended/no_show/excused) → on repointe simplement présent (is_free lu côté SQL).
  if (existing && ['attended', 'no_show', 'excused'].includes(existing.status)) {
    const { data: remark, error: remarkErr } = await deps.markAttended(existing.id)
    if (remarkErr) return fail(500, 'MARK_FAILED', remarkErr.message ?? '')
    return { status: 200, body: { status: 'walkin', booking_id: existing.id, attendance: remark, reused: true } }
  }

  // 4. Abonnement actif ? (détermine le débit crédit dans la RPC). Gratuit : jamais lu.
  const guards = bookingGuardsFor({ isFree })
  const hasSubscription = guards.accessRights ? await deps.hasAccessRights({ starts_at: slot.starts_at, ends_at: slot.ends_at }) : false

  // GYM-196 — OMISSION VOLONTAIRE, NE PAS « CORRIGER » : le plafond max_active_bookings
  // n'est pas appliqué au walk-in (le membre est physiquement au comptoir).
  //
  // 5. Création atomique (capacité + débit crédit, sauf gratuit).
  const { data: created, error: createErr } = await deps.createBooking(buildCreateBookingRpcParams({
    memberId,
    slotId,
    gymId,
    hasSubscription,
    existingBookingId: existing?.status === 'cancelled' ? existing.id : null,
    guards,
  }))

  // not_free d'abord : la RPC n'a rien écrit, on ne retente jamais avec p_expect_free = false.
  if (isNotFreeResult(created)) {
    return fail(FREE_STATUS_CHANGED.status, FREE_STATUS_CHANGED.code, FREE_STATUS_CHANGED.message)
  }
  if (createErr) {
    if ((createErr.message ?? '').includes('NO_CREDIT')) {
      return fail(402, 'NO_CREDIT', 'Aucun crédit disponible pour ce membre')
    }
    console.error('[mark-attendance] create_booking_atomic failed:', createErr)
    return fail(500, 'BOOKING_FAILED', createErr.message ?? '')
  }
  if (created?.status === 'full') return fail(409, 'FULL', 'Créneau complet')

  // 6. Pointer présent immédiatement.
  const bookingId = created?.booking_id as string
  const { data: attendance, error: markErr } = await deps.markAttended(bookingId)
  if (markErr) {
    console.error('[mark-attendance] walk-in mark failed:', markErr)
    return fail(500, 'MARK_FAILED', markErr.message ?? '')
  }
  return { status: 200, body: { status: 'walkin', booking_id: bookingId, attendance } }
}
