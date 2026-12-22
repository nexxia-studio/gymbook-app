// GYM-428, GYM-432 — BANC DES DÉCISIONS de `cancel-booking` : pénalité, propriété, paramètres de
// cancel_booking_atomic, table HTTP, relance unique sur 40P01, journaux d'anomalie.
//
//     cd supabase/functions && deno test --no-check --allow-read cancel-booking/logic_test.ts
//
// Appel RPC injecté : aucun réseau. `index.ts` appelle `Deno.serve()` au
// chargement et n'est pas importable.
import * as logic from './logic.ts'
import {
  buildCancelBookingRpcParams,
  callCancelWithDeadlockRetry,
  ALREADY_CANCELLED_BODY,
  decideCancelRpcOutcome,
  decideServerReadStatus,
  missingContractFields,
  ownershipError,
  refundAnomaly,
  shouldApplyPenalty,
} from './logic.ts'

function eq(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${msg}\n  attendu : ${e}\n  obtenu  : ${a}`)
}

Deno.test('pénalité : gratuit tardif sauté, payant tardif appliqué, hors tardif jamais', () => {
  const base = { isLateCancellation: true, isSlotPassed: false, hasProfile: true }
  eq(shouldApplyPenalty({ ...base, isFree: true }), false)
  eq(shouldApplyPenalty({ ...base, isFree: false }), true)
  eq(shouldApplyPenalty({ ...base, isFree: false, isLateCancellation: false }), false)
  eq(shouldApplyPenalty({ ...base, isFree: false, isSlotPassed: true }), false)
  eq(shouldApplyPenalty({ ...base, isFree: false, hasProfile: false }), false)
})

Deno.test("réservation d'un autre membre : refus 403 inchangé, avant toute lecture de gratuité", () => {
  const b = { id: 'b1', member_id: 'm2', status: 'confirmed' }
  eq(ownershipError(b, 'm1'), { status: 403, code: 'FORBIDDEN', message: 'Accès refusé' })
  eq(ownershipError(null, 'm1'), { status: 404, code: 'BOOKING_NOT_FOUND', message: 'Réservation introuvable' })
  eq(ownershipError({ ...b, member_id: 'm1' }, 'm1'), null)
})


// ── GYM-432 : annulation atomique (cancel_booking_atomic), table HTTP de la spec ──
const CANCELLED = {
  status: 'cancelled', was_waitlisted: false, is_late_cancel: false, slot_passed: false, is_free: false,
  late_cancel_hours: 2, credit_refunded: true, refund_result: 'refunded', slot_id: 's1', gym_id: 'g1',
  starts_at: '2026-12-25T17:00:00+00:00',
}
const pgErr = (message: string, code = 'P0001') => ({ code, message })

Deno.test('GYM-432 plus aucun export runCreditRefund / decideWaitlistLeave', () => {
  const noms = Object.keys(logic)
  eq(noms.includes('runCreditRefund'), false)
  eq(noms.includes('decideWaitlistLeave'), false)
})

Deno.test('GYM-432 paramètres RPC : uniquement booking, membre du JWT et statut lu côté serveur', () => {
  eq(buildCancelBookingRpcParams({ bookingId: 'b1', memberId: 'm1', expectedStatus: 'waitlisted' }),
    { p_booking_id: 'b1', p_member_id: 'm1', p_expected_status: 'waitlisted' })
  const p = buildCancelBookingRpcParams({ bookingId: 'b1', memberId: 'm1', expectedStatus: 'confirmed' })
  eq(Object.keys(p).sort(), ['p_booking_id', 'p_expected_status', 'p_member_id'])
})

Deno.test('GYM-432 table HTTP : cancelled donne ok avec les champs typés', () => {
  eq(decideCancelRpcOutcome(CANCELLED, null), {
    kind: 'ok', wasWaitlisted: false, isLateCancel: false, slotPassed: false, isFree: false, lateCancelHours: 2,
    creditRefunded: true, refundResult: 'refunded', slotId: 's1', gymId: 'g1', startsAt: '2026-12-25T17:00:00+00:00',
  })
})

Deno.test('GYM-448 table HTTP : not_cancellable avec current_status cancelled donne already_cancelled', () => {
  eq(decideCancelRpcOutcome({ status: 'not_cancellable', current_status: 'cancelled' }, null), { kind: 'already_cancelled' })
})

Deno.test('GYM-448 table HTTP : not_cancellable attended, no_show, excused, absent ou inconnu restent 400 ALREADY_CANCELLED', () => {
  for (const current_status of ['attended', 'no_show', 'excused', undefined, null, 'CANCELLED']) {
    eq(decideCancelRpcOutcome({ status: 'not_cancellable', current_status }, null),
      { kind: 'respond', status: 400, code: 'ALREADY_CANCELLED', message: 'Réservation non annulable' }, String(current_status))
  }
})

Deno.test('GYM-448 corps de réponse already_cancelled : exactement { cancelled, noshow: null, already_cancelled }', () => {
  eq(ALREADY_CANCELLED_BODY, { cancelled: true, noshow: null, already_cancelled: true })
  eq(Object.isFrozen(ALREADY_CANCELLED_BODY), true)
})

Deno.test('GYM-448 lecture serveur : confirmed et waitlisted partent en RPC avec ce statut', () => {
  eq(decideServerReadStatus('confirmed'), { kind: 'call_rpc', expectedStatus: 'confirmed' })
  eq(decideServerReadStatus('waitlisted'), { kind: 'call_rpc', expectedStatus: 'waitlisted' })
})

Deno.test('GYM-448 lecture serveur : cancelled donne already_cancelled, sans appel RPC', () => {
  eq(decideServerReadStatus('cancelled'), { kind: 'already_cancelled' })
})

Deno.test('GYM-448 lecture serveur : attended, no_show, excused, inconnu restent 400 ALREADY_CANCELLED', () => {
  for (const s of ['attended', 'no_show', 'excused', 'pending', '', null, undefined]) {
    eq(decideServerReadStatus(s), { kind: 'respond', status: 400, code: 'ALREADY_CANCELLED', message: 'Réservation non annulable' }, String(s))
  }
})

Deno.test("GYM-448 réservation annulée d'un autre membre : 403, le statut n'est pas lu", () => {
  eq(ownershipError({ member_id: 'm2', status: 'cancelled' } as { member_id: string }, 'm1')?.status, 403)
})

Deno.test('GYM-448 index.ts contrôle la propriété avant de lire le statut', () => {
  const src = Deno.readTextFileSync(new URL('./index.ts', import.meta.url))
  const iOwner = src.indexOf('ownershipError(booking')
  const iRead = src.indexOf('decideServerReadStatus(booking')
  eq(iOwner > 0 && iRead > iOwner, true, `ownershipError ${iOwner}, decideServerReadStatus ${iRead}`)
})

Deno.test('GYM-432 table HTTP : state_changed 409 BOOKING_STATE_CHANGED', () => {
  eq(decideCancelRpcOutcome({ status: 'state_changed', current_status: 'confirmed' }, null),
    { kind: 'respond', status: 409, code: 'BOOKING_STATE_CHANGED', message: "Votre réservation vient d'être confirmée. Réessayez pour l'annuler." })
})

Deno.test('GYM-432 table HTTP : exceptions SQL BOOKING_NOT_FOUND 404, FORBIDDEN 403, SLOT_NOT_FOUND 404', () => {
  eq(decideCancelRpcOutcome(null, pgErr('BOOKING_NOT_FOUND')),
    { kind: 'respond', status: 404, code: 'BOOKING_NOT_FOUND', message: 'Réservation introuvable' })
  eq(decideCancelRpcOutcome(null, pgErr('FORBIDDEN')),
    { kind: 'respond', status: 403, code: 'FORBIDDEN', message: 'Accès refusé' })
  eq(decideCancelRpcOutcome(null, pgErr('SLOT_NOT_FOUND')),
    { kind: 'respond', status: 404, code: 'SLOT_NOT_FOUND', message: 'Créneau introuvable' })
})

Deno.test('GYM-432 table HTTP : 40P01, INVALID_EXPECTED_STATUS, erreur inconnue, retour inattendu : 500 UPDATE_FAILED sans message brut', () => {
  const brut = 'deadlock detected: Process 123 waits for ShareLock on relation 16385 of database 5'
  const casses = [
    decideCancelRpcOutcome(null, pgErr(brut, '40P01')),
    decideCancelRpcOutcome(null, pgErr('INVALID_EXPECTED_STATUS')),
    decideCancelRpcOutcome(null, pgErr('relation "bookings" does not exist', '42P01')),
    decideCancelRpcOutcome(null, null),
    decideCancelRpcOutcome({ status: 'weird' }, null),
  ]
  for (const r of casses) {
    eq(r, { kind: 'respond', status: 500, code: 'UPDATE_FAILED', message: 'Erreur lors de l\'annulation' })
  }
})

Deno.test('GYM-432 un message SQL ne se fait pas passer pour un code attendu hors P0001', () => {
  // Seules les exceptions applicatives (P0001) portent le code texte.
  eq((decideCancelRpcOutcome(null, pgErr('FORBIDDEN', '42501')) as { status: number }).status, 500)
})

// ── 40P01 : une relance, pas plus ──
Deno.test('GYM-432 40P01 puis succès : un seul rejeu, réponse du second appel', async () => {
  let n = 0
  const r = await callCancelWithDeadlockRetry(() => {
    n++
    return Promise.resolve(n === 1 ? { data: null, error: pgErr('deadlock detected', '40P01') } : { data: CANCELLED, error: null })
  })
  eq(n, 2)
  eq(decideCancelRpcOutcome(r.data, r.error).kind, 'ok')
})

Deno.test('GYM-432 40P01 puis not_cancellable : 400 ALREADY_CANCELLED', async () => {
  let n = 0
  const r = await callCancelWithDeadlockRetry(() => {
    n++
    return Promise.resolve(n === 1
      ? { data: null, error: pgErr('deadlock detected', '40P01') }
      : { data: { status: 'not_cancellable', current_status: 'attended' }, error: null })
  })
  const o = decideCancelRpcOutcome(r.data, r.error)
  eq(n, 2)
  eq(o.kind === 'respond' && [o.status, o.code], [400, 'ALREADY_CANCELLED'])
})

Deno.test('GYM-432 40P01 deux fois : exactement deux appels, 500 UPDATE_FAILED', async () => {
  let n = 0
  const r = await callCancelWithDeadlockRetry(() => { n++; return Promise.resolve({ data: null, error: pgErr('deadlock detected', '40P01') }) })
  eq(n, 2)
  const o = decideCancelRpcOutcome(r.data, r.error)
  eq(o.kind === 'respond' && [o.status, o.code], [500, 'UPDATE_FAILED'])
})

Deno.test('GYM-432 autre erreur : un seul appel, jamais rejouée', async () => {
  let n = 0
  const r = await callCancelWithDeadlockRetry(() => { n++; return Promise.resolve({ data: null, error: pgErr('FORBIDDEN') }) })
  eq(n, 1)
  eq(r.error?.message, 'FORBIDDEN')
})

Deno.test('GYM-432 succès au premier appel : un seul appel', async () => {
  let n = 0
  await callCancelWithDeadlockRetry(() => { n++; return Promise.resolve({ data: CANCELLED, error: null }) })
  eq(n, 1)
})

// ── lot introuvable : journal sans identifiant du membre ──
Deno.test('GYM-432 credit_line_missing : message avec booking_id et gym_id, sans member_id', () => {
  const m = refundAnomaly({ refundResult: 'credit_line_missing', bookingId: 'b-1', gymId: 'g-1' })
  eq(typeof m, 'string')
  eq(m!.includes('b-1') && m!.includes('g-1'), true)
  eq(m!.includes('member'), false)
})

Deno.test('GYM-432 refunded, nothing_to_refund, null : aucun message', () => {
  for (const refundResult of ['refunded', 'nothing_to_refund', 'already_refunded', null]) {
    eq(refundAnomaly({ refundResult, bookingId: 'b-1', gymId: 'g-1' }), null)
  }
})

// ── pénalité alimentée par le retour de la RPC ──
Deno.test('GYM-432 pénalité depuis le retour : gratuit tardif non, payant tardif oui, payant passé non', () => {
  const pen = (over: Record<string, unknown>) => {
    const o = decideCancelRpcOutcome({ ...CANCELLED, ...over }, null)
    if (o.kind !== 'ok') throw new Error('ok attendu')
    return shouldApplyPenalty({ isLateCancellation: o.isLateCancel, isSlotPassed: o.slotPassed, hasProfile: true, isFree: o.isFree })
  }
  eq(pen({ is_late_cancel: true, is_free: true }), false)
  eq(pen({ is_late_cancel: true, is_free: false }), true)
  eq(pen({ is_late_cancel: false, slot_passed: true, is_free: false }), false)
})

// ── relance 40P01 : rappel onRetry ──
Deno.test('GYM-432 onRetry : appelé une fois sur 40P01 (même répété), jamais sinon', async () => {
  let r = 0
  await callCancelWithDeadlockRetry(() => Promise.resolve({ data: null, error: pgErr('deadlock detected', '40P01') }), () => { r++ })
  eq(r, 1)
  r = 0
  await callCancelWithDeadlockRetry(() => Promise.resolve({ data: CANCELLED, error: null }), () => { r++ })
  await callCancelWithDeadlockRetry(() => Promise.resolve({ data: null, error: pgErr('FORBIDDEN') }), () => { r++ })
  eq(r, 0)
})

// ── contrat du retour 'cancelled' ──
Deno.test('GYM-432 contrat : retour complet, aucun champ manquant', () => {
  eq(missingContractFields(CANCELLED), [])
})

Deno.test('GYM-432 contrat : champs manquants listés (slot_id, gym_id, starts_at, late_cancel_hours)', () => {
  const { slot_id: _a, gym_id: _b, starts_at: _c, late_cancel_hours: _d, ...reste } = CANCELLED
  eq(missingContractFields(reste), ['slot_id', 'gym_id', 'starts_at', 'late_cancel_hours'])
  eq(missingContractFields({ ...CANCELLED, gym_id: null }), ['gym_id'])
})

Deno.test('GYM-432 contrat : seul un retour cancelled est contrôlé', () => {
  eq(missingContractFields({ status: 'not_cancellable', current_status: 'x' }), [])
  eq(missingContractFields(null), [])
})
