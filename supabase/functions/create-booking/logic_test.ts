// GYM-428 — BANC DES DÉCISIONS DE `create-booking`.
//
//     deno test --no-check supabase/functions/create-booking/logic_test.ts
//
// AUCUNE DÉPENDANCE, AUCUN RÉSEAU : les lectures sont remplacées par des faux qui comptent
// leurs appels. `index.ts` appelle `Deno.serve()` au chargement et n'est pas importable.
import { bookViaRpc, classifyRpcOutcome, evaluateBookingGuards, readMemberProfile, type BookingDeps } from './logic.ts'
import { bookingGuardsFor, buildCreateBookingRpcParams } from '../_shared/booking-guards.ts'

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
  gymProfil?: string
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
  const deps: BookingDeps = {
    readSlot: () => { appels.push('readSlot'); return Promise.resolve({ slot, isFree: s.isFree ?? false }) },
    findExisting: () => { appels.push('findExisting'); return Promise.resolve(s.existing ?? null) },
    getMaxActiveBookings: () => { appels.push('getMax'); return Promise.resolve(s.max ?? null) },
    countFutureConfirmed: () => { appels.push('countFuture'); return Promise.resolve(s.futur ?? 0) },
    hasAccessRights: (g, at) => { appels.push('hasRights'); droitsArgs.push([g, at]); return Promise.resolve(s.abonnement ?? false) },
    hasAvailableCredits: () => { appels.push('hasCredits'); return Promise.resolve(s.credits ?? false) },
  }
  const profile = {
    gym_id: s.gymProfil ?? 'g1',
    suspended_until: s.suspendu ? FUTUR : null,
    phone: s.phone === undefined ? '0470000000' : s.phone,
  }
  return evaluateBookingGuards({ profile, now: new Date('2026-12-16T10:00:00Z') }, deps).then((d) => ({ d, appels, droitsArgs }))
}

function refus(d: Awaited<ReturnType<typeof lancer>>['d']) {
  if (d.kind !== 'refuse') throw new Error(`refus attendu, obtenu ${d.kind}`)
  return d
}

// ─── cours gratuit ───────────────────────────────────────────────────────────────────
Deno.test('gratuit et suspendu : réservé, p_expect_free vrai, aucun p_has_subscription', async () => {
  const { d, appels } = await lancer({ isFree: true, suspendu: true })
  if (d.kind !== 'proceed') throw new Error('proceed attendu')
  const params = buildCreateBookingRpcParams({
    memberId: 'm', slotId: 's1', gymId: 'g1', hasSubscription: d.hasSubscription, existingBookingId: null, guards: d.guards,
  })
  eq(params.p_expect_free, true)
  eq(params.p_has_subscription, false)
  assert(!appels.includes('hasRights') && !appels.includes('hasCredits'), 'droits et crédits non lus')
})

Deno.test('gratuit au plafond : réservé, plafond non lu', async () => {
  const { d, appels } = await lancer({ isFree: true, max: 1, futur: 5 })
  eq(d.kind, 'proceed')
  assert(!appels.includes('getMax') && !appels.includes('countFuture'), 'plafond non lu')
})

Deno.test('gratuit sans droits : réservé, pas de PAYMENT_REQUIRED', async () => {
  const { d } = await lancer({ isFree: true, abonnement: false, credits: false })
  eq(d.kind, 'proceed')
})

Deno.test('gratuit sans téléphone sur Open Gym : PHONE_REQUIRED 400', async () => {
  const r = refus((await lancer({ isFree: true, requiresCoach: false, phone: null })).d)
  eq(r.status, 400)
  eq(r.body.code, 'PHONE_REQUIRED')
})

Deno.test('gratuit en doublon confirmé : ALREADY_BOOKED 400', async () => {
  const r = refus((await lancer({ isFree: true, existing: { id: 'b', status: 'confirmed' } })).d)
  eq(r.status, 400)
  eq(r.body.code, 'ALREADY_BOOKED')
})

Deno.test('gratuit en liste d\'attente : ALREADY_WAITLISTED 400', async () => {
  const r = refus((await lancer({ isFree: true, existing: { id: 'b', status: 'waitlisted' } })).d)
  eq(r.body.code, 'ALREADY_WAITLISTED')
})

Deno.test('gratuit : créneau annulé, passé ou inexistant restent refusés', async () => {
  const annule = refus((await lancer({
    isFree: true, slot: { id: 's1', gym_id: 'g1', status: 'cancelled', starts_at: FUTUR },
  })).d)
  const passe = refus((await lancer({
    isFree: true, slot: { id: 's1', gym_id: 'g1', status: 'open', starts_at: PASSE },
  })).d)
  const absent = refus((await lancer({ isFree: true, slot: null })).d)
  eq([annule.body.code, passe.body.code, absent.body.code], ['SLOT_CANCELLED', 'SLOT_PAST', 'SLOT_NOT_FOUND'])
  eq(absent.status, 404)
})

Deno.test('gratuit dans une autre salle : WRONG_GYM 403, aucune garde de gratuité jouée', async () => {
  const { d, appels } = await lancer({ isFree: true, gymProfil: 'g2' })
  const r = refus(d)
  eq(r.status, 403)
  eq(r.body.code, 'WRONG_GYM')
  assert(!appels.includes('findExisting'), 'rien lu après le refus de salle')
})

// ─── cours payant : non-régression ───────────────────────────────────────────────────
Deno.test('payant et suspendu : SUSPENDED 403 avec suspended_until', async () => {
  const r = refus((await lancer({ suspendu: true })).d)
  eq(r.status, 403)
  eq(r.body.code, 'SUSPENDED')
  eq(r.body.suspended_until, FUTUR)
})

Deno.test('payant au plafond : MAX_BOOKINGS_REACHED 400 avec limit', async () => {
  const r = refus((await lancer({ max: 2, futur: 2, abonnement: true })).d)
  eq(r.status, 400)
  eq(r.body.code, 'MAX_BOOKINGS_REACHED')
  eq(r.body.limit, 2)
})

Deno.test('payant sans droits ni crédits : PAYMENT_REQUIRED 402', async () => {
  const r = refus((await lancer({ abonnement: false, credits: false })).d)
  eq(r.status, 402)
  eq(r.body.code, 'PAYMENT_REQUIRED')
})

Deno.test('payant sans téléphone sur Open Gym : PHONE_REQUIRED, avant le plafond et les droits', async () => {
  const { d, appels } = await lancer({ requiresCoach: false, phone: '', max: 1 })
  eq(refus(d).body.code, 'PHONE_REQUIRED')
  assert(!appels.includes('getMax') && !appels.includes('hasRights'), 'rien lu après')
})

Deno.test('payant avec abonnement : proceed, hasSubscription vrai, gardes complètes', async () => {
  const { d } = await lancer({ abonnement: true })
  if (d.kind !== 'proceed') throw new Error('proceed attendu')
  eq(d.hasSubscription, true)
  eq(d.guards.expectFree, false)
})

Deno.test('payant avec crédits seulement : proceed, hasSubscription faux', async () => {
  const { d } = await lancer({ credits: true })
  if (d.kind !== 'proceed') throw new Error('proceed attendu')
  eq(d.hasSubscription, false)
})

Deno.test('payant : ordre de lecture inchangé (créneau, doublon, plafond, droits, crédits)', async () => {
  const { appels } = await lancer({ max: 5, futur: 0, abonnement: true })
  eq(appels, ['readSlot', 'findExisting', 'getMax', 'countFuture', 'hasRights', 'hasCredits'])
})

// ─── résultat de la RPC ──────────────────────────────────────────────────────────────
Deno.test('not_free : 409 FREE_STATUS_CHANGED, testé avant tout autre traitement', () => {
  const rpc = { status: 'not_free', booking_id: 'x' }
  const o = classifyRpcOutcome(rpc, null)
  if (o.kind !== 'refuse') throw new Error('refus attendu')
  eq(o.status, 409)
  eq(o.body.code, 'FREE_STATUS_CHANGED')
})

Deno.test('not_free prime même si rpcError est posée', () => {
  const o = classifyRpcOutcome({ status: 'not_free' }, { message: 'NO_CREDIT' })
  eq(o.kind, 'refuse')
  if (o.kind === 'refuse') eq(o.status, 409)
})

Deno.test('NO_CREDIT : 402 PAYMENT_REQUIRED ; autre erreur : 500 BOOKING_FAILED', () => {
  const a = classifyRpcOutcome(null, { message: 'NO_CREDIT' })
  const b = classifyRpcOutcome(null, { message: 'boom' })
  if (a.kind !== 'refuse' || b.kind !== 'refuse') throw new Error('refus attendus')
  eq([a.status, a.body.code, b.status, b.body.code], [402, 'PAYMENT_REQUIRED', 500, 'BOOKING_FAILED'])
})

Deno.test('full et confirmed sont distingués', () => {
  eq(classifyRpcOutcome({ status: 'full' }, null).kind, 'full')
  const confirmed = { status: 'confirmed', booking_id: 'b' }
  eq(classifyRpcOutcome(confirmed, null).kind, 'confirmed')
})

// ─── ordre des contrôles pour un membre suspendu sur un cours payant ─────────────────
Deno.test('suspendu sur un créneau payant d\'une autre salle : WRONG_GYM, pas SUSPENDED', async () => {
  const r = refus((await lancer({ suspendu: true, gymProfil: 'g2' })).d)
  eq(r.status, 403)
  eq(r.body.code, 'WRONG_GYM')
})

Deno.test('suspendu sur un créneau payant passé : SLOT_PAST, pas SUSPENDED', async () => {
  const r = refus((await lancer({
    suspendu: true, slot: { id: 's1', gym_id: 'g1', status: 'open', starts_at: PASSE },
  })).d)
  eq(r.status, 400)
  eq(r.body.code, 'SLOT_PAST')
})

// ─── profil : compte supprimé ────────────────────────────────────────────────────────
function faussePasserelleProfil(row: unknown) {
  const filtres: string[] = []
  const chaine = {
    select: () => chaine,
    eq: (c: string) => { filtres.push(`eq:${c}`); return chaine },
    is: (c: string, v: unknown) => { filtres.push(`is:${c}:${v}`); return chaine },
    single: () => Promise.resolve({ data: row }),
  }
  return { client: { from: () => chaine }, filtres }
}

Deno.test('profil : la lecture exclut les comptes supprimés (deleted_at IS NULL)', async () => {
  const { client, filtres } = faussePasserelleProfil({ id: 'u1' })
  await readMemberProfile(client, 'u1')
  assert(filtres.includes('is:deleted_at:null'), 'filtre deleted_at absent')
})

Deno.test('profil : introuvable ou supprimé : 404 PROFILE_NOT_FOUND', async () => {
  const { client } = faussePasserelleProfil(null)
  const r = await readMemberProfile(client, 'u1')
  if (!('kind' in r) || r.kind !== 'refuse') throw new Error('refus attendu')
  eq([r.status, r.body.code], [404, 'PROFILE_NOT_FOUND'])
})

// ─── cours gratuit complet : liste d'attente ─────────────────────────────────────────
Deno.test('gratuit complet : la RPC répond full, waitlist_join_atomic est appelée, waitlisted', async () => {
  const appels: { nom: string; params: Record<string, unknown> }[] = []
  const client = {
    rpc: (nom: string, params: Record<string, unknown>) => {
      appels.push({ nom, params })
      return Promise.resolve(nom === 'create_booking_atomic'
        ? { data: { status: 'full' }, error: null }
        : { data: { booking_id: 'b9', position: 3 }, error: null })
    },
  }

  const r = await bookViaRpc(client, {
    userId: 'u1', slotId: 's1', gymId: 'g1', hasSubscription: false,
    existingBooking: { id: 'old', status: 'cancelled' }, guards: bookingGuardsFor({ isFree: true }),
  })

  eq(appels.map((a) => a.nom), ['create_booking_atomic', 'waitlist_join_atomic'])
  eq(appels[0].params.p_expect_free, true)
  eq(appels[1].params.p_existing_booking_id, 'old')
  eq(r, { kind: 'waitlisted', bookingId: 'b9', position: 3 })
})

Deno.test('payant confirmé : une seule RPC, confirmed avec booking_id', async () => {
  const appels: string[] = []
  const client = {
    rpc: (nom: string) => { appels.push(nom); return Promise.resolve({ data: { status: 'confirmed', booking_id: 'b1' }, error: null }) },
  }
  const r = await bookViaRpc(client, {
    userId: 'u1', slotId: 's1', gymId: 'g1', hasSubscription: true,
    existingBooking: null, guards: bookingGuardsFor({ isFree: false }),
  })
  eq(appels, ['create_booking_atomic'])
  eq(r, { kind: 'confirmed', bookingId: 'b1' })
})

Deno.test('not_free via bookViaRpc : 409, waitlist non appelée', async () => {
  const appels: string[] = []
  const client = { rpc: (nom: string) => { appels.push(nom); return Promise.resolve({ data: { status: 'not_free' }, error: null }) } }
  const r = await bookViaRpc(client, {
    userId: 'u1', slotId: 's1', gymId: 'g1', hasSubscription: false,
    existingBooking: null, guards: bookingGuardsFor({ isFree: true }),
  })
  eq(appels, ['create_booking_atomic'])
  if (r.kind !== 'refuse') throw new Error('refus attendu')
  eq(r.status, 409)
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
