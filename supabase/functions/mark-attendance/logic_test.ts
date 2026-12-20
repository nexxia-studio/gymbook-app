// GYM-428 — BANC DU WALK-IN de `mark-attendance`.
//
//     deno test --no-check supabase/functions/mark-attendance/logic_test.ts
//
// Aucune dépendance, aucun réseau : les lectures et les RPC sont des faux qui comptent leurs appels.
// `index.ts` appelle `Deno.serve()` au chargement et n'est pas importable.
import { runWalkin, type WalkinDeps } from './logic.ts'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}
function eq(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${msg}\n  attendu : ${e}\n  obtenu  : ${a}`)
}

const NOW = new Date('2026-12-16T10:00:00Z')

interface Scenario {
  isFree?: boolean
  slot?: Record<string, unknown> | null
  member?: { gym_id: string | null; role: string | null; deleted_at: string | null } | null
  existing?: { id: string; status: string } | null
  abonnement?: boolean
  markError?: { message: string }
  create?: { data: Record<string, unknown> | null; error: { message: string } | null }
}

async function lancer(s: Scenario) {
  const appels: string[] = []
  const rpcs: Record<string, unknown>[] = []
  const droitsArgs: unknown[] = []
  const slot = s.slot === undefined
    ? { id: 's1', gym_id: 'g1', status: 'open', starts_at: '2026-12-16T10:00:00Z', ends_at: '2026-12-16T11:00:00Z' }
    : s.slot
  const deps: WalkinDeps = {
    readSlot: () => { appels.push('readSlot'); return Promise.resolve({ slot, isFree: s.isFree ?? false }) },
    findExisting: () => { appels.push('findExisting'); return Promise.resolve(s.existing ?? null) },
    hasAccessRights: (slot) => { appels.push('hasRights'); droitsArgs.push(slot); return Promise.resolve(s.abonnement ?? false) },
    createBooking: (p) => {
      appels.push('create'); rpcs.push(p)
      return Promise.resolve(s.create ?? { data: { status: 'confirmed', booking_id: 'b1' }, error: null })
    },
    markAttended: (id) => { appels.push(`mark:${id}`); return Promise.resolve(s.markError ? { data: null, error: s.markError } : { data: { ok: true }, error: null }) },
  }
  const member = s.member === undefined ? { gym_id: 'g1', role: 'member', deleted_at: null } : s.member
  const r = await runWalkin({ gymId: 'g1', memberId: 'm1', slotId: 's1', member, now: NOW }, deps)
  return { r, appels, rpcs, droitsArgs }
}

Deno.test('gratuit, membre sans droits : réservé et pointé, p_expect_free vrai, droits non lus', async () => {
  const { r, appels, rpcs } = await lancer({ isFree: true, abonnement: false })
  eq(r.status, 200)
  eq((r.body as { booking_id: string }).booking_id, 'b1')
  eq(rpcs[0].p_expect_free, true)
  eq(rpcs[0].p_has_subscription, false)
  assert(!appels.includes('hasRights'), 'droits non lus sur un cours gratuit')
  assert(appels.includes('mark:b1'), 'pointé présent')
})

Deno.test('gratuit, membre abonné : p_has_subscription reste faux', async () => {
  const { rpcs } = await lancer({ isFree: true, abonnement: true })
  eq(rpcs[0].p_has_subscription, false)
})

Deno.test('succès : corps complet {status, booking_id, attendance}', async () => {
  const { r } = await lancer({ isFree: true })
  eq(r.status, 200)
  eq(r.body, { status: 'walkin', booking_id: 'b1', attendance: { ok: true } })
})

Deno.test('pointage en échec après une création réussie : 500 MARK_FAILED', async () => {
  const orig = console.error
  console.error = () => {}
  try {
    const { r, appels } = await lancer({ isFree: true, markError: { message: 'mark boom' } })
    eq(r.status, 500)
    eq(r.body, { error: true, code: 'MARK_FAILED', message: 'mark boom' })
    assert(appels.includes('create') && appels.includes('mark:b1'), 'création puis pointage tentés')
  } finally {
    console.error = orig
  }
})

Deno.test('payant sans crédit : 402 NO_CREDIT inchangé', async () => {
  const { r, rpcs } = await lancer({ isFree: false, create: { data: null, error: { message: 'NO_CREDIT' } } })
  eq(r.status, 402)
  eq(r.body, { error: true, code: 'NO_CREDIT', message: 'Aucun crédit disponible pour ce membre' })
  eq(rpcs[0].p_expect_free, false)
})

Deno.test('payant avec abonnement : p_expect_free faux, p_has_subscription vrai', async () => {
  const { r, rpcs, appels } = await lancer({ isFree: false, abonnement: true })
  eq(r.status, 200)
  eq(rpcs[0].p_expect_free, false)
  eq(rpcs[0].p_has_subscription, true)
  assert(appels.includes('hasRights'), 'droits lus sur un cours payant')
})

Deno.test('not_free : 409 FREE_STATUS_CHANGED, une seule tentative, pas de pointage', async () => {
  const { r, appels, rpcs } = await lancer({ isFree: true, create: { data: { status: 'not_free' }, error: null } })
  eq(r.status, 409)
  eq((r.body as { code: string }).code, 'FREE_STATUS_CHANGED')
  eq(rpcs.length, 1)
  assert(!appels.some((a) => a.startsWith('mark:')), 'rien pointé')
})

Deno.test('not_free prime sur une erreur RPC', async () => {
  const { r } = await lancer({ isFree: true, create: { data: { status: 'not_free' }, error: { message: 'NO_CREDIT' } } })
  eq(r.status, 409)
})

Deno.test('membre d\'une autre salle : 403 WRONG_GYM, créneau non lu', async () => {
  const { r, appels } = await lancer({ isFree: true, member: { gym_id: 'g2', role: 'member', deleted_at: null } })
  eq(r.status, 403)
  eq((r.body as { message: string }).message, 'Membre hors de votre salle')
  eq(appels, [])
})

Deno.test('membre introuvable : 403 WRONG_GYM', async () => {
  const { r, appels } = await lancer({ member: null })
  eq(r.status, 403)
  eq(appels, [])
})

Deno.test('créneau d\'une autre salle : 403 WRONG_GYM, avant toute réservation, même gratuit', async () => {
  const { r, appels } = await lancer({ isFree: true, slot: { id: 's1', gym_id: 'g2', status: 'open', ends_at: '2999-01-01T00:00:00Z' } })
  eq(r.status, 403)
  eq((r.body as { message: string }).message, 'Créneau hors de votre salle')
  assert(!appels.includes('create') && !appels.includes('findExisting'), 'rien écrit ni lu ensuite')
})

Deno.test('créneau introuvable, annulé, trop ancien : codes inchangés', async () => {
  eq((await lancer({ slot: null })).r.status, 404)
  const annule = await lancer({ isFree: true, slot: { id: 's1', gym_id: 'g1', status: 'cancelled', ends_at: '2999-01-01T00:00:00Z' } })
  eq((annule.r.body as { code: string }).code, 'SLOT_CANCELLED')
  const vieux = await lancer({ isFree: true, slot: { id: 's1', gym_id: 'g1', status: 'open', ends_at: '2026-12-10T00:00:00Z' } })
  eq((vieux.r.body as { code: string }).code, 'SLOT_TOO_OLD')
  eq(vieux.r.status, 422)
})

Deno.test('déjà confirmé ou en liste d\'attente : 409 ALREADY_BOOKED, même gratuit', async () => {
  for (const status of ['confirmed', 'waitlisted']) {
    const { r, appels } = await lancer({ isFree: true, existing: { id: 'x', status } })
    eq(r.status, 409)
    eq((r.body as { code: string }).code, 'ALREADY_BOOKED')
    assert(!appels.includes('create'), 'pas de RPC')
  }
})

Deno.test('déjà pointé : repointage présent, RPC de création non appelée', async () => {
  const { r, appels } = await lancer({ isFree: true, existing: { id: 'x', status: 'no_show' } })
  eq(r.status, 200)
  eq((r.body as { reused: boolean }).reused, true)
  assert(!appels.includes('create') && appels.includes('mark:x'), 'repointé sans création')
})

Deno.test('réservation annulée réutilisée : p_existing_booking_id passé à la RPC', async () => {
  const { rpcs } = await lancer({ isFree: true, existing: { id: 'old', status: 'cancelled' } })
  eq(rpcs[0].p_existing_booking_id, 'old')
  const payant = await lancer({ isFree: false, existing: { id: 'old', status: 'cancelled' } })
  eq(payant.rpcs[0].p_existing_booking_id, 'old')
})

Deno.test('créneau complet : 409 FULL, rien pointé', async () => {
  const { r, appels } = await lancer({ create: { data: { status: 'full' }, error: null } })
  eq(r.status, 409)
  eq((r.body as { code: string }).code, 'FULL')
  assert(!appels.some((a) => a.startsWith('mark:')), 'rien pointé')
})

Deno.test('échec RPC autre : 500 BOOKING_FAILED', async () => {
  const { r } = await lancer({ create: { data: null, error: { message: 'boom' } } })
  eq(r.status, 500)
  eq((r.body as { code: string }).code, 'BOOKING_FAILED')
})

Deno.test('aucune clé p_allow_overbook : le walk-in ne force jamais', async () => {
  const { rpcs } = await lancer({ isFree: true })
  assert(!('p_allow_overbook' in rpcs[0]), 'pas de surbooking')
})

Deno.test('compte supprimé, cours gratuit : 409 MEMBER_DELETED sans lecture de gratuité ni RPC', async () => {
  const { r, appels } = await lancer({ isFree: true, member: { gym_id: 'g1', role: 'member', deleted_at: '2026-12-01T00:00:00Z' } })
  eq(r.status, 409)
  eq(r.body, { error: true, code: 'MEMBER_DELETED', message: 'Compte supprimé' })
  eq(appels, [])
})

Deno.test('coach ou gérant : 403 NOT_A_MEMBER sans lecture de gratuité ni RPC', async () => {
  for (const role of ['coach', 'gym_admin', 'super_admin']) {
    const { r, appels } = await lancer({ isFree: true, member: { gym_id: 'g1', role, deleted_at: null } })
    eq(r.status, 403)
    eq(r.body, { error: true, code: 'NOT_A_MEMBER', message: 'Seuls les comptes membres sont concernés' })
    eq(appels, [])
  }
})

Deno.test('compte supprimé avec une réservation déjà pointée : refus avant le re-pointage', async () => {
  const { r, appels } = await lancer({
    isFree: true,
    member: { gym_id: 'g1', role: 'member', deleted_at: '2026-12-01T00:00:00Z' },
    existing: { id: 'x', status: 'no_show' },
  })
  eq(r.status, 409)
  assert(!appels.some((a) => a.startsWith('mark:')), 'aucun re-pointage')
})

// GYM-443 — les droits se lisent POUR LE CRÉNEAU DU COURS, pas maintenant.
Deno.test('GYM-443 : hasAccessRights reçoit exactement { starts_at, ends_at } du créneau', async () => {
  const { droitsArgs } = await lancer({ abonnement: true })
  eq(droitsArgs, [{ starts_at: '2026-12-16T10:00:00Z', ends_at: '2026-12-16T11:00:00Z' }])
})

Deno.test('GYM-443 : cours gratuit, hasAccessRights jamais appelé', async () => {
  const { droitsArgs } = await lancer({ isFree: true })
  eq(droitsArgs, [])
})
