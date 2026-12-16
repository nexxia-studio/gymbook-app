// GYM-428 (tâche 6 bis) — BANC DES DÉCISIONS DE `confirm-waitlist`.
//
//     deno test --no-check supabase/functions/confirm-waitlist/logic_test.ts
//
// Lectures et RPC remplacées par des faux qui comptent leurs appels.
import { decidePromotion, type PromotionDeps } from './logic.ts'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}
function eq(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${msg}\n  attendu : ${e}\n  obtenu  : ${a}`)
}

const NOW = new Date('2026-12-16T10:00:00Z')
const FUTUR = '2999-01-01T10:00:00Z'

interface Scenario {
  isFree?: boolean
  suspendu?: boolean
  memberId?: string
  rpc?: Record<string, unknown> | null
  rpcError?: { message: string } | null
}

async function lancer(s: Scenario) {
  const appels: string[] = []
  let params: Record<string, unknown> | null = null
  const deps: PromotionDeps = {
    readSlot: () => { appels.push('readSlot'); return Promise.resolve({ slot: { id: 's1', gym_id: 'g1' }, isFree: s.isFree ?? false }) },
    readSuspendedUntil: () => { appels.push('readSuspension'); return Promise.resolve(s.suspendu ? FUTUR : null) },
    promote: (p) => { appels.push('rpc'); params = p; return Promise.resolve({ data: s.rpc ?? { status: 'promoted' }, error: s.rpcError ?? null }) },
  }
  const out = await decidePromotion(
    { booking: { id: 'b1', member_id: s.memberId ?? 'u1', slot_id: 's1' }, userId: 'u1', now: NOW },
    deps,
  )
  return { out, appels, params: params as Record<string, unknown> | null }
}

function refus(out: Awaited<ReturnType<typeof lancer>>['out']) {
  if (out.kind !== 'respond') throw new Error(`réponse d'erreur attendue, obtenu ${out.kind}`)
  return out
}

Deno.test('gratuit et suspendu : promu, p_expect_free true, suspension non lue', async () => {
  const { out, appels, params } = await lancer({ isFree: true, suspendu: true })
  eq(out.kind, 'promoted')
  eq(params?.p_expect_free, true)
  assert(!appels.includes('readSuspension'), 'pas de contrôle de suspension sur un cours gratuit')
})

Deno.test('payant et suspendu : 403 SUSPENDED avant la RPC', async () => {
  const { out, appels } = await lancer({ isFree: false, suspendu: true })
  const r = refus(out)
  eq(r.status, 403)
  eq(r.body.code, 'SUSPENDED')
  eq(r.body.suspended_until, FUTUR)
  assert(!appels.includes('rpc'), 'RPC appelée malgré la suspension')
})

Deno.test('payant non suspendu : RPC avec p_expect_free false', async () => {
  const { out, appels, params } = await lancer({ isFree: false, suspendu: false })
  eq(out.kind, 'promoted')
  eq(params, { p_booking_id: 'b1', p_expect_free: false })
  assert(appels.includes('rpc'), 'RPC non appelée')
})

Deno.test('not_free : 409 FREE_STATUS_CHANGED, un seul appel RPC', async () => {
  const { out, appels } = await lancer({ isFree: true, rpc: { status: 'not_free' } })
  const r = refus(out)
  eq(r.status, 409)
  eq(r.body.code, 'FREE_STATUS_CHANGED')
  eq(appels.filter((a) => a === 'rpc').length, 1, 'aucun nouvel essai')
})

Deno.test('skipped NO_CREDIT : 402 PAYMENT_REQUIRED inchangé', async () => {
  const r = refus((await lancer({ rpc: { status: 'skipped', reason: 'NO_CREDIT' } })).out)
  eq(r.status, 402)
  eq(r.body.code, 'PAYMENT_REQUIRED')
  eq(r.body.message, 'Abonnement ou crédit requis pour confirmer cette place')
})

Deno.test('skipped BOOKING_LIMIT_REACHED : 409 MAX_BOOKINGS_REACHED inchangé', async () => {
  const r = refus((await lancer({ rpc: { status: 'skipped', reason: 'BOOKING_LIMIT_REACHED', limit: 3 } })).out)
  eq(r.status, 409)
  eq(r.body.code, 'MAX_BOOKINGS_REACHED')
  eq(r.body.limit, 3)
})

Deno.test('skipped WRONG_GYM : 403 WRONG_GYM sans fuite', async () => {
  const r = refus((await lancer({ rpc: { status: 'skipped', reason: 'WRONG_GYM' } })).out)
  eq(r.status, 403)
  eq(r.body.code, 'WRONG_GYM')
  eq(r.body.message, 'Accès refusé')
})

Deno.test('autres skipped : codes inchangés (FULL, NOT_WAITLISTED, repli 404)', async () => {
  eq(refus((await lancer({ rpc: { status: 'skipped', reason: 'FULL' } })).out).body.code, 'SLOT_FULL')
  eq(refus((await lancer({ rpc: { status: 'skipped', reason: 'NOT_WAITLISTED' } })).out).body.code, 'NOT_WAITLISTED')
  const r = refus((await lancer({ rpc: { status: 'skipped', reason: 'X' } })).out)
  eq(r.status, 404)
  eq(r.body.code, 'SLOT_NOT_FOUND')
})

Deno.test('erreur RPC : 500 PROMOTE_FAILED inchangé', async () => {
  const r = refus((await lancer({ rpc: null, rpcError: { message: 'boom' } })).out)
  eq(r.status, 500)
  eq(r.body.code, 'PROMOTE_FAILED')
})

Deno.test("réservation d'un autre membre : 403 FORBIDDEN, gratuité non lue, RPC non appelée", async () => {
  const { out, appels } = await lancer({ memberId: 'autre', isFree: true })
  const r = refus(out)
  eq(r.status, 403)
  eq(r.body.code, 'FORBIDDEN')
  eq(appels, [])
})
