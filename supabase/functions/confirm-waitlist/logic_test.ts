// GYM-428 (tâche 6 bis) — BANC DES DÉCISIONS DE `confirm-waitlist`.
//
//     deno test --no-check supabase/functions/confirm-waitlist/logic_test.ts
//
// Lectures et RPC remplacées par des faux qui comptent leurs appels.
import { decideExpiry, decidePromotion, type PromotionDeps } from './logic.ts'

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
  suspendu?: boolean | 'passe'
  profil?: { gym_id: string | null; deleted_at: string | null } | null
  profilError?: { message: string } | null
  memberId?: string
  rpc?: Record<string, unknown> | null
  rpcError?: { message: string } | null
}

async function lancer(s: Scenario) {
  const appels: string[] = []
  let params: Record<string, unknown> | null = null
  const deps: PromotionDeps = {
    readSlot: () => { appels.push('readSlot'); return Promise.resolve({ slot: { id: 's1', gym_id: 'g1' }, isFree: s.isFree ?? false }) },
    readProfile: () => {
      appels.push('readProfile')
      if (s.profilError) return Promise.resolve({ profile: null, error: s.profilError })
      const base = s.profil === undefined ? { gym_id: 'g1', deleted_at: null } : s.profil
      if (base === null) return Promise.resolve({ profile: null, error: null })
      const suspended_until = s.suspendu === 'passe' ? '2000-01-01T10:00:00Z' : s.suspendu ? FUTUR : null
      return Promise.resolve({ profile: { ...base, suspended_until }, error: null })
    },
    promote: (p) => { appels.push('rpc'); params = p; return Promise.resolve({ data: s.rpc ?? { status: 'promoted' }, error: s.rpcError ?? null }) },
  }
  const out = await decidePromotion(
    { booking: { id: 'b1', member_id: s.memberId ?? 'u1', slot_id: 's1', gym_id: 'g1' }, userId: 'u1', now: NOW },
    deps,
  )
  return { out, appels, params: params as Record<string, unknown> | null }
}

function refus(out: Awaited<ReturnType<typeof lancer>>['out']) {
  if (out.kind !== 'respond') throw new Error(`réponse d'erreur attendue, obtenu ${out.kind}`)
  return out
}

Deno.test('gratuit et suspendu : promu, p_expect_free true, suspension ignorée', async () => {
  const { out, appels, params } = await lancer({ isFree: true, suspendu: true })
  eq(out.kind, 'promoted')
  eq(params?.p_expect_free, true)
  eq(appels.includes('rpc'), true, 'RPC appelée')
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

Deno.test('payant avec suspended_until passé : RPC appelée', async () => {
  const { out, appels } = await lancer({ isFree: false, suspendu: 'passe' })
  eq(out.kind, 'promoted')
  assert(appels.includes('rpc'), 'RPC non appelée')
})

Deno.test('profil supprimé : 403 FORBIDDEN sans lecture de gratuité ni RPC', async () => {
  const { out, appels } = await lancer({ profil: { gym_id: 'g1', deleted_at: '2026-12-01T00:00:00Z' } })
  const r = refus(out)
  eq(r.status, 403)
  eq(r.body.code, 'FORBIDDEN')
  eq(r.body.message, 'Accès refusé')
  eq(appels, ['readProfile'])
})

Deno.test('membre actif dans une autre salle : 403 FORBIDDEN sans lecture de gratuité', async () => {
  const { out, appels } = await lancer({ profil: { gym_id: 'g2', deleted_at: null } })
  const r = refus(out)
  eq(r.status, 403)
  eq(r.body.code, 'FORBIDDEN')
  eq(appels, ['readProfile'])
})

Deno.test('erreur de lecture du profil : 503 PROFILE_UNAVAILABLE, journalisée, RPC non appelée', async () => {
  const erreurs: unknown[][] = []
  const orig = console.error
  console.error = (...a: unknown[]) => { erreurs.push(a) }
  try {
    const { out, appels } = await lancer({ profilError: { message: 'db down' } })
    const r = refus(out)
    eq(r.status, 503)
    eq(r.body.code, 'PROFILE_UNAVAILABLE')
    eq(appels, ['readProfile'])
  } finally {
    console.error = orig
  }
  eq(erreurs.length, 1, 'un console.error')
  eq(erreurs[0].some((x) => JSON.stringify(x).includes('db down') && JSON.stringify(x).includes('u1')), true)
})

Deno.test('profil absent : 503 PROFILE_UNAVAILABLE', async () => {
  const orig = console.error
  console.error = () => {}
  try {
    const r = refus((await lancer({ profil: null })).out)
    eq(r.status, 503)
    eq(r.body.code, 'PROFILE_UNAVAILABLE')
  } finally {
    console.error = orig
  }
})

Deno.test('skipped WAITLIST_EXPIRED : 410 même corps que le délai dépassé', async () => {
  const r = refus((await lancer({ rpc: { status: 'skipped', reason: 'WAITLIST_EXPIRED' } })).out)
  eq(r.status, 410)
  eq(r.body, { error: true, code: 'WAITLIST_EXPIRED', message: 'Délai expiré — place donnée au suivant' })
})

Deno.test('skipped BOOKING_NOT_FOUND : 404 BOOKING_NOT_FOUND comme index.ts', async () => {
  const r = refus((await lancer({ rpc: { status: 'skipped', reason: 'BOOKING_NOT_FOUND' } })).out)
  eq(r.status, 404)
  eq(r.body.code, 'BOOKING_NOT_FOUND')
})

// ── GYM-428 : branche d'expiration gardée par status = 'waitlisted' ──
Deno.test("expiration : 1 ligne annulée, on notifie le suivant (chemin nominal)", () => {
  eq(decideExpiry({ bookingId: 'b1', cancelledRows: 1, error: null, statusAfter: null }), { kind: 'notify_next' })
})

Deno.test("expiration : 0 ligne et réservation confirmée, la promotion a gagné : 400 NOT_WAITLISTED, pas de notification", () => {
  const r = decideExpiry({ bookingId: 'b1', cancelledRows: 0, error: null, statusAfter: 'confirmed' })
  eq(r, { kind: 'respond', status: 400, body: { error: true, code: 'NOT_WAITLISTED', message: 'Réservation non en attente' } })
})

Deno.test("expiration : 0 ligne et réservation déjà annulée (cron), 410 WAITLIST_EXPIRED, pas de notification", () => {
  const r = decideExpiry({ bookingId: 'b1', cancelledRows: 0, error: null, statusAfter: 'cancelled' })
  eq(r.kind, 'respond')
  if (r.kind === 'respond') { eq(r.status, 410); eq(r.body.code, 'WAITLIST_EXPIRED') }
})

Deno.test("expiration : 0 ligne et statut illisible, 500 sans notification", () => {
  const r = decideExpiry({ bookingId: 'b1', cancelledRows: 0, error: null, statusAfter: null })
  eq(r.kind, 'respond')
  if (r.kind === 'respond') {
    eq(r.status, 500); eq(r.body.code, 'EXPIRE_FAILED')
    assert(!/[—–]/.test(String(r.body.message)), 'pas de tiret long dans le message')
  }
})

Deno.test("expiration : erreur SQL, 500 sans notification", () => {
  const r = decideExpiry({ bookingId: 'b1', cancelledRows: 0, error: { message: 'boom' }, statusAfter: null })
  eq(r.kind, 'respond')
  if (r.kind === 'respond') {
    eq(r.status, 500); eq(r.body.code, 'EXPIRE_FAILED')
    assert(!String(r.body.message).includes('boom'), 'le message SQL brut ne doit pas fuiter au client')
  }
})
