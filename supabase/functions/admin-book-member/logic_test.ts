// GYM-428 — BANC DES DÉCISIONS DE `admin-book-member`.
//
//     deno test --no-check supabase/functions/admin-book-member/logic_test.ts
//
// AUCUNE DÉPENDANCE, AUCUN RÉSEAU : les lectures sont des faux qui comptent leurs appels.
// `index.ts` appelle `Deno.serve()` au chargement et n'est pas importable.
import { adminRpcParams, classifyAdminRpcOutcome, evaluateAdminBookingGuards, type AdminBookingDeps, type AdminTargetMember } from './logic.ts'
import { buildCreateBookingRpcParams } from '../_shared/booking-guards.ts'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}
function eq(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${msg}\n  attendu : ${e}\n  obtenu  : ${a}`)
}

const FUTUR = '2999-01-01T10:00:00Z'
const FUTUR_FIN = '2999-01-01T11:00:00Z'
const PASSE = '2000-01-01T10:00:00Z'

interface Scenario {
  isFree?: boolean
  slot?: Record<string, unknown> | null
  member?: AdminTargetMember | null
  suspendu?: boolean
  phone?: string | null
  requiresCoach?: boolean
  existing?: { id: string; status: string } | null
  max?: number | null
  futur?: number
  abonnement?: boolean
  credits?: boolean
}

function lancer(s: Scenario) {
  const appels: string[] = []
  const droitsArgs: unknown[][] = []
  const slot = s.slot === undefined
    ? { id: 's1', gym_id: 'g1', status: 'open', starts_at: FUTUR, ends_at: FUTUR_FIN, activities: { requires_coach: s.requiresCoach ?? true } }
    : s.slot
  const member = s.member === undefined
    ? {
      gym_id: 'g1', role: 'member', deleted_at: null,
      suspended_until: s.suspendu ? FUTUR : null,
      phone: s.phone === undefined ? '0470000000' : s.phone,
    }
    : s.member
  const deps: AdminBookingDeps = {
    readSlot: () => { appels.push('readSlot'); return Promise.resolve({ slot, isFree: s.isFree ?? false }) },
    findExisting: () => { appels.push('findExisting'); return Promise.resolve(s.existing ?? null) },
    getMaxActiveBookings: () => { appels.push('getMax'); return Promise.resolve(s.max ?? null) },
    countFutureConfirmed: () => { appels.push('countFuture'); return Promise.resolve(s.futur ?? 0) },
    hasAccessRights: (g, at) => { appels.push('hasRights'); droitsArgs.push([g, at]); return Promise.resolve(s.abonnement ?? false) },
    hasAvailableCredits: () => { appels.push('hasCredits'); return Promise.resolve(s.credits ?? false) },
  }
  return evaluateAdminBookingGuards({ gymId: 'g1', member, now: new Date('2026-12-16T10:00:00Z') }, deps)
    .then((d) => ({ d, appels, droitsArgs }))
}

function refus(d: Awaited<ReturnType<typeof lancer>>['d']) {
  if (d.kind !== 'refuse') throw new Error(`refus attendu, obtenu ${d.kind}`)
  return d
}

// ─── cours gratuit ───────────────────────────────────────────────────────────────────
Deno.test('gratuit et membre suspendu : réservé, p_expect_free vrai, p_has_subscription faux', async () => {
  const { d, appels } = await lancer({ isFree: true, suspendu: true })
  if (d.kind !== 'proceed') throw new Error('proceed attendu')
  const params = buildCreateBookingRpcParams({
    memberId: 'm', slotId: 's1', gymId: 'g1', hasSubscription: d.hasSubscription, existingBookingId: null, guards: d.guards,
  })
  eq(params.p_expect_free, true)
  eq(params.p_has_subscription, false)
  assert(!appels.includes('hasRights') && !appels.includes('hasCredits'), 'droits et crédits non lus')
})

Deno.test('gratuit et membre au plafond : réservé, plafond non lu', async () => {
  const { d, appels } = await lancer({ isFree: true, max: 1, futur: 5 })
  eq(d.kind, 'proceed')
  assert(!appels.includes('getMax') && !appels.includes('countFuture'), 'plafond non lu')
})

Deno.test('gratuit et membre sans droits : réservé, pas de PAYMENT_REQUIRED, droits non lus', async () => {
  const { d, appels } = await lancer({ isFree: true, abonnement: false, credits: false })
  if (d.kind !== 'proceed') throw new Error('proceed attendu')
  eq(d.hasSubscription, false)
  assert(!appels.includes('hasRights') && !appels.includes('hasCredits'), 'droits non lus')
})

Deno.test('gratuit avec surbooking du gérant : paramètres RPC avec p_allow_overbook et p_expect_free', async () => {
  const { d } = await lancer({ isFree: true })
  if (d.kind !== 'proceed') throw new Error('proceed attendu')
  const params = buildCreateBookingRpcParams({
    memberId: 'm', slotId: 's1', gymId: 'g1', hasSubscription: d.hasSubscription, existingBookingId: null,
    guards: d.guards, allowOverbook: true,
  })
  eq(params.p_allow_overbook, true)
  eq(params.p_expect_free, true)
})

Deno.test('sans demande de surbooking, p_allow_overbook n\'est pas transmis', async () => {
  const { d } = await lancer({ isFree: false, abonnement: true })
  if (d.kind !== 'proceed') throw new Error('proceed attendu')
  const params = buildCreateBookingRpcParams({
    memberId: 'm', slotId: 's1', gymId: 'g1', hasSubscription: d.hasSubscription, existingBookingId: null, guards: d.guards,
  })
  assert(!('p_allow_overbook' in params), 'p_allow_overbook absent')
  eq(params.p_expect_free, false)
})

Deno.test('gratuit, membre sans téléphone, inscrit par le gérant : réservé', async () => {
  const { d } = await lancer({ isFree: true, requiresCoach: false, phone: null })
  eq(d.kind, 'proceed')
})

Deno.test('gratuit : doublon, créneau annulé, passé et créneau introuvable restent refusés', async () => {
  eq(refus((await lancer({ isFree: true, existing: { id: 'b', status: 'confirmed' } })).d).body.code, 'ALREADY_BOOKED')
  eq(refus((await lancer({ isFree: true, existing: { id: 'b', status: 'waitlisted' } })).d).body.code, 'ALREADY_WAITLISTED')
  const annule = { id: 's1', gym_id: 'g1', status: 'cancelled', starts_at: FUTUR, activities: {} }
  eq(refus((await lancer({ isFree: true, slot: annule })).d).body.code, 'SLOT_CANCELLED')
  const passe = { id: 's1', gym_id: 'g1', status: 'open', starts_at: PASSE, activities: {} }
  const r = refus((await lancer({ isFree: true, slot: passe })).d)
  eq(r.body.code, 'SLOT_PAST')
  eq(r.status, 422)
  eq(refus((await lancer({ isFree: true, slot: null })).d).body.code, 'SLOT_NOT_FOUND')
})

// ─── cours payant : gardes inchangées ────────────────────────────────────────────────
Deno.test('payant et membre suspendu : refusé SUSPENDED avec suspended_until', async () => {
  const r = refus((await lancer({ suspendu: true })).d)
  eq(r.status, 403)
  eq(r.body.code, 'SUSPENDED')
  eq(r.body.suspended_until, FUTUR)
})

Deno.test('payant au plafond : refusé MAX_BOOKINGS_REACHED', async () => {
  const r = refus((await lancer({ max: 2, futur: 2, abonnement: true })).d)
  eq(r.status, 400)
  eq(r.body.code, 'MAX_BOOKINGS_REACHED')
  eq(r.body.limit, 2)
})

Deno.test('payant sans droits ni crédit : refusé PAYMENT_REQUIRED 402', async () => {
  const r = refus((await lancer({ abonnement: false, credits: false })).d)
  eq(r.status, 402)
  eq(r.body.code, 'PAYMENT_REQUIRED')
})

Deno.test('payant avec abonnement : réservé, hasSubscription vrai, p_expect_free faux', async () => {
  const { d } = await lancer({ abonnement: true })
  if (d.kind !== 'proceed') throw new Error('proceed attendu')
  eq(d.hasSubscription, true)
  eq(d.guards.expectFree, false)
})

Deno.test('payant Open Gym sans téléphone : réservé comme avant', async () => {
  const { d } = await lancer({ requiresCoach: false, phone: null, abonnement: true })
  eq(d.kind, 'proceed')
})

Deno.test('payant : ordre SUSPENDED avant doublon avant plafond avant droits', async () => {
  const r = refus((await lancer({
    suspendu: true, existing: { id: 'b', status: 'confirmed' }, max: 1, futur: 1,
  })).d)
  eq(r.body.code, 'SUSPENDED')
  eq(refus((await lancer({ existing: { id: 'b', status: 'confirmed' }, max: 1, futur: 1 })).d).body.code, 'ALREADY_BOOKED')
  eq(refus((await lancer({ max: 1, futur: 1 })).d).body.code, 'MAX_BOOKINGS_REACHED')
})

// ─── salle : jamais sautée, avant toute décision de gratuité ─────────────────────────
Deno.test('créneau d\'une autre salle, même gratuit : WRONG_GYM, aucune lecture de gardes', async () => {
  const autre = { id: 's1', gym_id: 'g2', status: 'open', starts_at: FUTUR, activities: {} }
  const { d, appels } = await lancer({ isFree: true, slot: autre, suspendu: true })
  const r = refus(d)
  eq(r.status, 403)
  eq(r.body.code, 'WRONG_GYM')
  assert(!appels.includes('findExisting') && !appels.includes('hasRights'), 'aucune garde lue')
})

Deno.test('membre d\'une autre salle : WRONG_GYM avant même la lecture du créneau', async () => {
  const { d, appels } = await lancer({
    isFree: true,
    member: { gym_id: 'g2', role: 'member', deleted_at: null, suspended_until: null },
  })
  eq(refus(d).body.code, 'WRONG_GYM')
  assert(!appels.includes('readSlot'), 'créneau non lu')
})

Deno.test('membre introuvable, non membre, supprimé : mêmes refus qu\'avant', async () => {
  eq(refus((await lancer({ member: null })).d).body.code, 'MEMBER_NOT_FOUND')
  const base = { gym_id: 'g1', suspended_until: null }
  eq(refus((await lancer({ member: { ...base, role: 'coach', deleted_at: null } })).d).body.code, 'NOT_A_MEMBER')
  const r = refus((await lancer({ member: { ...base, role: 'member', deleted_at: PASSE } })).d)
  eq(r.body.code, 'MEMBER_DELETED')
  eq(r.status, 409)
})

// ─── résultat de la RPC ──────────────────────────────────────────────────────────────
Deno.test('RPC not_free : 409 FREE_STATUS_CHANGED, testé avant l\'erreur', () => {
  const r = classifyAdminRpcOutcome({ status: 'not_free' }, { message: 'NO_CREDIT' })
  if (r.kind !== 'refuse') throw new Error('refus attendu')
  eq(r.status, 409)
  eq(r.body.code, 'FREE_STATUS_CHANGED')
})

Deno.test('RPC : NO_CREDIT 402, SLOT_NOT_FOUND 404, autre erreur 500, full, confirmed', () => {
  const nc = classifyAdminRpcOutcome(null, { message: 'NO_CREDIT: x' })
  if (nc.kind !== 'refuse') throw new Error('refus attendu')
  eq([nc.status, nc.body.code], [402, 'NO_CREDIT'])
  const nf = classifyAdminRpcOutcome(null, { message: 'SLOT_NOT_FOUND' })
  if (nf.kind !== 'refuse') throw new Error('refus attendu')
  eq([nf.status, nf.body.code], [404, 'SLOT_NOT_FOUND'])
  const ko = classifyAdminRpcOutcome(null, { message: 'boom' })
  if (ko.kind !== 'refuse') throw new Error('refus attendu')
  eq([ko.status, ko.body.code, ko.body.message], [500, 'BOOKING_FAILED', 'boom'])
  eq(classifyAdminRpcOutcome({ status: 'full' }, null).kind, 'full')
  eq(classifyAdminRpcOutcome({ status: 'confirmed' }, null).kind, 'confirmed')
})

// ─── paramètres RPC ──────────────────────────────────────────────────────────────────
Deno.test('adminRpcParams : forcing vrai transmet p_allow_overbook, faux le laisse absent', async () => {
  const { d } = await lancer({ isFree: true })
  if (d.kind !== 'proceed') throw new Error('proceed attendu')
  const ids = { memberId: 'm', slotId: 's1', gymId: 'g1' }
  const force = adminRpcParams(d, true, ids)
  eq(force.p_allow_overbook, true)
  eq(force.p_expect_free, true)
  eq(force.p_has_subscription, false)
  assert(!('p_allow_overbook' in adminRpcParams(d, false, ids)), 'p_allow_overbook absent')
})

Deno.test('adminRpcParams : une réservation annulée est réactivée via p_existing_booking_id', async () => {
  const { d } = await lancer({ abonnement: true, existing: { id: 'b9', status: 'cancelled' } })
  if (d.kind !== 'proceed') throw new Error('proceed attendu')
  const p = adminRpcParams(d, false, { memberId: 'm', slotId: 's1', gymId: 'g1' })
  eq(p.p_existing_booking_id, 'b9')
  eq(p.p_has_subscription, true)
  eq(p.p_expect_free, false)
})

// ─── cours payant : ordre SUSPENDED / créneau ────────────────────────────────────────
Deno.test('payant, membre suspendu et créneau d\'une autre salle : WRONG_GYM', async () => {
  const autre = { id: 's1', gym_id: 'g2', status: 'open', starts_at: FUTUR, activities: {} }
  eq(refus((await lancer({ suspendu: true, slot: autre })).d).body.code, 'WRONG_GYM')
})

Deno.test('payant, membre suspendu et créneau annulé : toujours SUSPENDED', async () => {
  const annule = { id: 's1', gym_id: 'g1', status: 'cancelled', starts_at: FUTUR, activities: {} }
  eq(refus((await lancer({ suspendu: true, slot: annule })).d).body.code, 'SUSPENDED')
})

// GYM-443 — les droits se lisent POUR LE CRÉNEAU DU COURS, pas maintenant.
Deno.test('GYM-443 : hasAccessRights reçoit exactement { starts_at, ends_at } du créneau', async () => {
  const { droitsArgs } = await lancer({ credits: true })
  eq(droitsArgs, [['g1', { starts_at: FUTUR, ends_at: FUTUR_FIN }]])
})

Deno.test('GYM-443 : cours gratuit, hasAccessRights jamais appelé', async () => {
  const { droitsArgs } = await lancer({ isFree: true })
  eq(droitsArgs, [])
})
