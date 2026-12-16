// LOT A — BANC DES GARDES DE RÉSERVATION, CÔTÉ TYPESCRIPT.
//
//     deno test --no-check supabase/functions/_shared/booking-guards_test.ts
//
// ⚠️ AUCUNE DÉPENDANCE, AUCUN RÉSEAU, comme les autres bancs `_shared` (GYM-313/319/336/346)
// et pour la même raison : le dépôt n'a ni `import_map` ni `deno.json` côté functions.
// Le client Supabase est REMPLACÉ par un faux qui enregistre ce qu'on lui demande — c'est
// ce qui permet de vérifier la REQUÊTE, pas seulement la valeur rendue.
//
// Le haut du fichier est un script de module (il lève en cas d'échec) ; la suite `Deno.test`
// GYM-428 suit. Voir docs/ops/preuves-controle-de-types.md §4.
//
// ╔═══════════════════════════════════════════════════════════════════════════════════════╗
// ║  CE QUE CE BANC PROTÈGE                                                               ║
// ╚═══════════════════════════════════════════════════════════════════════════════════════╝
// Le banc SQL (supabase/tests/gym_booking_quota.sql) prouve le COMPORTEMENT en base : une
// salle au-delà de sa limite laisse réserver ses membres et refuse un nouveau venu. Il ne
// peut pas, lui, exécuter le TypeScript des Edge Functions.
//
// C'est ce que fait ce banc-ci, et c'est sa seule raison d'être : il exécute le module
// réellement importé par create-booking et admin-book-member, et il vérifie
//   · que le quota de MEMBRES n'y est plus — l'export a disparu, pas seulement son appel ;
//   · que `getMaxActiveBookings` ne lit QUE `max_active_bookings`, sur la BONNE salle ;
//   · qu'il ne rend JAMAIS de verdict — aucune valeur de retour ne peut refuser quoi que
//     ce soit, c'est un entier ou rien.
import * as guards from './booking-guards.ts'
import { getMaxActiveBookings, telephoneRequisManquant } from './booking-guards.ts'
import {
  activityIsFree,
  bookingGuardsFor,
  buildCreateBookingRpcParams,
  buildPromoteWaitlistRpcParams,
  countFutureConfirmedBookings,
  FREE_STATUS_CHANGED,
  isNotFreeResult,
  readSlotForBooking,
} from './booking-guards.ts'

let failures = 0
function check(label: string, cond: boolean, detail = ''): void {
  if (cond) {
    console.log(`  ✓ ${label}`)
  } else {
    failures++
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

/**
 * Faux client : il note la table, les colonnes et le filtre, puis rend ce qu'on lui a dit
 * de rendre. Assez pour attester la requête ; rien de plus, pour ne rien attester de faux.
 */
interface Trace { table?: string; columns?: string; eqColumn?: string; eqValue?: unknown }
// deno-lint-ignore no-explicit-any
function fauxClient(retour: { data: unknown }, trace: Trace): any {
  return {
    from(table: string) {
      trace.table = table
      return {
        select(columns: string) {
          trace.columns = columns
          return {
            eq(column: string, value: unknown) {
              trace.eqColumn = column
              trace.eqValue = value
              return { single: () => Promise.resolve(retour) }
            },
          }
        },
      }
    },
  }
}

console.log('\nCAS 1 — le quota de MEMBRES a disparu du module, export compris')
{
  const exports = Object.keys(guards).sort()
  check('`checkMemberQuota` n\'est plus exporté', !('checkMemberQuota' in guards),
    exports.join(', '))
  check('`getMaxActiveBookings` l\'a remplacé', typeof guards.getMaxActiveBookings === 'function')
  check('les trois autres gardes sont intactes',
    typeof guards.hasAccessRights === 'function'
    && typeof guards.hasAvailableCredits === 'function'
    && typeof guards.countFutureConfirmedBookings === 'function',
    exports.join(', '))
  // 🔴 LE POINT QUI COMPTE : le module n'exporte plus AUCUNE fonction capable de dire
  // « cette salle est pleine ». S'il en réapparaissait une, elle serait ici, et ce banc
  // le dirait — c'est la seule façon d'empêcher la garde de revenir par la fenêtre.
  check('aucun export ne parle de quota ni de membres',
    !exports.some((e) => /quota|member(?!Gyms)/i.test(e) && e !== 'countFutureConfirmedBookings'),
    exports.join(', '))
}

console.log('\nCAS 2 — la lecture porte sur la BONNE salle, et sur une seule colonne')
{
  const trace: Trace = {}
  const cap = await getMaxActiveBookings(
    fauxClient({ data: { max_active_bookings: 3 } }, trace), 'gym-42')
  check('table nexxia_gyms', trace.table === 'nexxia_gyms', String(trace.table))
  check('colonne max_active_bookings, et elle seule',
    trace.columns === 'max_active_bookings', String(trace.columns))
  // ⚠️ `plan` NE DOIT PLUS ÊTRE LU. C'était la lecture qui ignorait l'essai (défaut n°2) :
  // si elle revenait, elle reviendrait par ce `select`.
  check('la colonne `plan` n\'est plus lue', !String(trace.columns).includes('plan'),
    String(trace.columns))
  check('filtre sur l\'identifiant de la salle du créneau',
    trace.eqColumn === 'id' && trace.eqValue === 'gym-42',
    `${trace.eqColumn}=${String(trace.eqValue)}`)
  check('rend le plafond tel quel', cap === 3, String(cap))
}

console.log('\nCAS 3 — aucune valeur de retour ne peut refuser une réservation')
{
  const t1: Trace = {}
  const nul = await getMaxActiveBookings(fauxClient({ data: { max_active_bookings: null } }, t1), 'g')
  check('plafond NULL → null (aucune limite)', nul === null, String(nul))

  // 🔴 LE CŒUR DE LA DÉCISION PRODUIT DU 21/09. Salle introuvable, panne de lecture,
  // réponse vide : AUCUN de ces cas ne doit refuser la réservation d'un membre qui a payé.
  // Avant, la même panne rendait `PLAN_NOT_FOUND` et le membre était bloqué.
  const t2: Trace = {}
  const absente = await getMaxActiveBookings(fauxClient({ data: null }, t2), 'g')
  check('salle introuvable → null, PAS un refus', absente === null, String(absente))

  const t3: Trace = {}
  const vide = await getMaxActiveBookings(fauxClient({ data: {} }, t3), 'g')
  check('ligne sans la colonne → null, PAS un refus', vide === null, String(vide))

  const t4: Trace = {}
  const zero = await getMaxActiveBookings(fauxClient({ data: { max_active_bookings: 0 } }, t4), 'g')
  // ⚠️ 0 EST UNE VALEUR, PAS UN VIDE. Une salle qui règle son plafond à 0 interdit toute
  // réservation à venir — c'est son droit, et `?? null` ne doit pas l'écraser en « aucune
  // limite ». C'est exactement le piège que `||` aurait posé.
  check('un plafond de 0 est conservé, pas confondu avec « aucune limite »', zero === 0, String(zero))
}

console.log('\nCAS 4 — GYM-387 : Open Gym ET téléphone vide')
{
  const openGym = { name: 'Open Gym', requires_coach: false }
  const hiit = { name: 'HIIT', requires_coach: true }
  check('Open Gym + phone null → requis', telephoneRequisManquant(openGym, null) === true)
  check('Open Gym + phone vide → requis', telephoneRequisManquant(openGym, '') === true)
  check('Open Gym + phone en espaces → requis', telephoneRequisManquant(openGym, '   ') === true)
  check('Open Gym + phone absent (undefined) → requis', telephoneRequisManquant(openGym, undefined) === true)
  check('Open Gym + téléphone présent → passe', telephoneRequisManquant(openGym, '+32470123456') === false)
  check('Open Gym + numéro ancien non normalisé → passe', telephoneRequisManquant(openGym, '0470 12 34 56') === false)
  check('cours avec coach + phone null → passe', telephoneRequisManquant(hiit, null) === false)
  check('cours avec coach + téléphone → passe', telephoneRequisManquant(hiit, '+32470123456') === false)
  // L'embed est typé en tableau par le client généré : les deux formes sont lues.
  check('embed en tableau, Open Gym + phone null → requis', telephoneRequisManquant([openGym], null) === true)
  check('embed en tableau, cours avec coach → passe', telephoneRequisManquant([hiit], null) === false)
  // 🔴 Une lecture manquante ne refuse personne.
  check('embed null → passe', telephoneRequisManquant(null, null) === false)
  check('embed tableau vide → passe', telephoneRequisManquant([], null) === false)
  check('requires_coach non lu → passe', telephoneRequisManquant({ name: 'Open Gym' }, null) === false)
  check('requires_coach null → passe', telephoneRequisManquant({ requires_coach: null }, null) === false)
}

console.log(failures === 0 ? '\n✅ banc complet — 0 échec\n' : `\n❌ ${failures} échec(s)\n`)
if (failures > 0) throw new Error(`${failures} échec(s)`)

// ════════════════════════════════════════════════════════════════════════════════════════
// GYM-428 — COURS GRATUIT. Suite `Deno.test` (la partie ci-dessus est un script de module).
//     deno test --no-check supabase/functions/_shared/booking-guards_test.ts
// ════════════════════════════════════════════════════════════════════════════════════════
function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}
function assertEq(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${msg} — attendu ${e}, reçu ${a}`)
}
function assertThrows(fn: () => unknown, msg: string): void {
  try { fn() } catch { return }
  throw new Error(`${msg} — aurait dû lever`)
}

type Call = { table: string; chain: [string, unknown[]][] }
/** Faux client enregistreur : une réponse par table, chaîne d'appels consignée. */
// deno-lint-ignore no-explicit-any
function enregistreur(reponses: Record<string, any>, calls: Call[]): any {
  return {
    from(table: string) {
      const call: Call = { table, chain: [] }
      calls.push(call)
      // deno-lint-ignore no-explicit-any
      const b: any = new Proxy({}, {
        get(_t, name: string) {
          if (name === 'then') {
            return (res: (v: unknown) => unknown) => res(reponses[table])
          }
          return (...args: unknown[]) => {
            call.chain.push([name, args])
            if (name === 'single' || name === 'maybeSingle') return Promise.resolve(reponses[table])
            return b
          }
        },
      })
      return b
    },
  }
}

Deno.test('activityIsFree : gratuit seulement si is_free vaut true ET la salle correspond', () => {
  assert(activityIsFree({ is_free: true, gym_id: 'g1' }, 'g1') === true, 'gratuit, même salle')
  assert(activityIsFree({ is_free: true, gym_id: 'g2' }, 'g1') === false, 'autre salle = payant')
  assert(activityIsFree({ is_free: false, gym_id: 'g1' }, 'g1') === false, 'false = payant')
  assert(activityIsFree({ is_free: null, gym_id: 'g1' }, 'g1') === false, 'null = payant')
  assert(activityIsFree({ gym_id: 'g1' }, 'g1') === false, 'colonne non lue = payant')
  assert(activityIsFree(null, 'g1') === false, 'activité absente = payant')
  assert(activityIsFree([{ is_free: true, gym_id: 'g1' }], 'g1') === true, 'embed en tableau')
  assert(activityIsFree({ is_free: 'true', gym_id: 'g1' }, 'g1') === false, 'pas de truthy : strictement true')
})

Deno.test('readSlotForBooking : lit le caractère gratuit sur l\'activité filtrée par la salle du créneau', async () => {
  const calls: Call[] = []
  const slotRow = { id: 's1', gym_id: 'g1', activity_id: 'a1', starts_at: 'x' }
  const client = enregistreur({
    time_slots: { data: slotRow },
    activities: { data: { id: 'a1', gym_id: 'g1', is_free: true } },
  }, calls)

  const r = await readSlotForBooking(client, 's1', 'starts_at')

  assertEq(r.slot, slotRow, 'slot rendu tel quel')
  assert(r.isFree === true, 'gratuit')
  const act = calls.find((c) => c.table === 'activities')!
  assert(act.chain.some(([n, a]) => n === 'eq' && a[0] === 'id' && a[1] === 'a1'), 'filtre id activité')
  assert(act.chain.some(([n, a]) => n === 'eq' && a[0] === 'gym_id' && a[1] === 'g1'), 'filtre gym_id = salle du créneau')
  const selAct = act.chain.find(([n]) => n === 'select')![1][0] as string
  assert(/\bis_free\b/.test(selAct) && /\bgym_id\b/.test(selAct), `select activities sans is_free et gym_id : ${selAct}`)
  const sel = calls.find((c) => c.table === 'time_slots')!.chain.find(([n]) => n === 'select')![1][0] as string
  assert(/\bgym_id\b/.test(sel) && /\bactivity_id\b/.test(sel) && /starts_at/.test(sel), 'colonnes minimales + celles de l\'appelant')
})

const SLOT_ROW = { id: 's1', gym_id: 'g1', activity_id: 'a1' }

Deno.test('readSlotForBooking : activité absente = payant', async () => {
  const r = await readSlotForBooking(enregistreur({
    time_slots: { data: SLOT_ROW }, activities: { data: null },
  }, []), 's1')

  assert(r.isFree === false, 'activité absente')
})

Deno.test('readSlotForBooking : activité d\'une autre salle = payant', async () => {
  const r = await readSlotForBooking(enregistreur({
    time_slots: { data: SLOT_ROW }, activities: { data: { id: 'a1', gym_id: 'g2', is_free: true } },
  }, []), 's1')

  assert(r.isFree === false, 'activité d\'une autre salle')
})

Deno.test('readSlotForBooking : lecture de l\'activité en échec = payant', async () => {
  const r = await readSlotForBooking(enregistreur({
    time_slots: { data: SLOT_ROW }, activities: { data: { id: 'a1', gym_id: 'g1', is_free: true }, error: { message: 'boom' } },
  }, []), 's1')

  assert(r.isFree === false, 'lecture en échec')
})

Deno.test('readSlotForBooking : créneau introuvable → slot null, payant, aucune lecture d\'activité', async () => {
  const calls: Call[] = []
  const r = await readSlotForBooking(enregistreur({ time_slots: { data: null } }, calls), 's1')

  assert(r.slot === null && r.isFree === false, 'rien')
  assert(!calls.some((c) => c.table === 'activities'), 'pas de lecture activité')
})

Deno.test('bookingGuardsFor : un cours gratuit saute SUSPENDED, plafond, droits et PAYMENT_REQUIRED', () => {
  const g = bookingGuardsFor({ isFree: true })

  assertEq(
    [g.suspended, g.maxBookings, g.accessRights, g.paymentRequired],
    [false, false, false, false],
  )
  assert(g.expectFree === true, 'expectFree')
})

Deno.test('bookingGuardsFor : un cours gratuit garde téléphone et doublon', () => {
  const g = bookingGuardsFor({ isFree: true })

  assert(g.phone === true && g.duplicate === true, 'phone + doublon')
})

Deno.test('bookingGuardsFor : un cours payant garde toutes les gardes, expectFree false', () => {
  const g = bookingGuardsFor({ isFree: false })

  assertEq(
    [g.suspended, g.maxBookings, g.accessRights, g.paymentRequired, g.phone, g.duplicate],
    [true, true, true, true, true, true],
  )
  assert(g.expectFree === false, 'expectFree')
})

Deno.test('bookingGuardsFor : un isFree non strictement true est traité comme payant', () => {
  // deno-lint-ignore no-explicit-any
  const g = bookingGuardsFor({ isFree: undefined as any })

  assert(g.suspended === true && g.expectFree === false, 'payant')
})

Deno.test('invariant : toute garde sautée implique p_expect_free === true dans les paramètres RPC', () => {
  for (const isFree of [true, false]) {
    const guards = bookingGuardsFor({ isFree })
    const sauteeAuMoinsUne = !guards.suspended || !guards.maxBookings || !guards.accessRights || !guards.paymentRequired

    const create = buildCreateBookingRpcParams({
      memberId: 'm', slotId: 's', gymId: 'g', hasSubscription: false, existingBookingId: null, guards,
    })
    const promote = buildPromoteWaitlistRpcParams({ bookingId: 'b', guards })

    if (sauteeAuMoinsUne) {
      assert(create.p_expect_free === true, 'create : garde sautée ⇒ p_expect_free true')
      assert(promote.p_expect_free === true, 'promote : garde sautée ⇒ p_expect_free true')
    }
    assert(create.p_expect_free === guards.expectFree, 'create reflète expectFree')
    assert(promote.p_expect_free === guards.expectFree, 'promote reflète expectFree')
  }
})

Deno.test('buildCreateBookingRpcParams : refuse des gardes incohérentes (garde sautée sans expectFree)', () => {
  const incoherent = { ...bookingGuardsFor({ isFree: false }), suspended: false }

  assertThrows(() => buildCreateBookingRpcParams({
    memberId: 'm', slotId: 's', gymId: 'g', hasSubscription: false, existingBookingId: null, guards: incoherent,
  }), 'create')
  assertThrows(() => buildPromoteWaitlistRpcParams({ bookingId: 'b', guards: incoherent }), 'promote')
})

Deno.test('buildCreateBookingRpcParams : paramètres historiques conservés, allowOverbook seulement si fourni', () => {
  const guards = bookingGuardsFor({ isFree: false })

  const membre = buildCreateBookingRpcParams({
    memberId: 'm', slotId: 's', gymId: 'g', hasSubscription: true, existingBookingId: 'old', guards,
  })
  const gerant = buildCreateBookingRpcParams({
    memberId: 'm', slotId: 's', gymId: 'g', hasSubscription: true, existingBookingId: null, guards, allowOverbook: true,
  })

  assertEq(membre, {
    p_member_id: 'm', p_slot_id: 's', p_gym_id: 'g', p_has_subscription: true,
    p_existing_booking_id: 'old', p_expect_free: false,
  })
  assert(!('p_allow_overbook' in membre), 'pas de p_allow_overbook côté membre')
  assert(gerant.p_allow_overbook === true && gerant.p_existing_booking_id === null, 'gérant')
})

Deno.test('isNotFreeResult / FREE_STATUS_CHANGED : not_free → 409 FREE_STATUS_CHANGED', () => {
  assert(isNotFreeResult({ status: 'not_free' }) === true, 'not_free')
  assert(isNotFreeResult({ status: 'confirmed' }) === false, 'confirmed')
  assert(isNotFreeResult(null) === false && isNotFreeResult(undefined) === false, 'vide')
  assertEq([FREE_STATUS_CHANGED.status, FREE_STATUS_CHANGED.code], [409, 'FREE_STATUS_CHANGED'])
  assert(!FREE_STATUS_CHANGED.message.includes('—'), 'pas de tiret long')
})

Deno.test('countFutureConfirmedBookings : mêmes filtres qu\'avant (membre, confirmed, à venir) et exclut les cours gratuits de la salle', async () => {
  const calls: Call[] = []
  const rows = [
    { time_slots: { gym_id: 'g1', activities: { is_free: false, gym_id: 'g1' } } },
    { time_slots: { gym_id: 'g1', activities: { is_free: true, gym_id: 'g1' } } },
    { time_slots: { gym_id: 'g1', activities: [{ is_free: true, gym_id: 'g1' }] } },
    // gratuit déclaré par une activité d'une autre salle : ne compte pas comme gratuit
    { time_slots: { gym_id: 'g1', activities: { is_free: true, gym_id: 'g2' } } },
    // embed absent : payant
    { time_slots: { gym_id: 'g1', activities: null } },
  ]
  const client = enregistreur({ bookings: { data: rows, error: null } }, calls)

  const n = await countFutureConfirmedBookings(client, 'm1')

  assertEq(n, 3, 'payant + autre salle + embed absent')
  const chain = calls[0].chain
  assert(calls[0].table === 'bookings', 'table')
  assert(chain.some(([c, a]) => c === 'eq' && a[0] === 'member_id' && a[1] === 'm1'), 'filtre membre')
  assert(chain.some(([c, a]) => c === 'eq' && a[0] === 'status' && a[1] === 'confirmed'), 'filtre statut')
  assert(chain.some(([c, a]) => c === 'gte' && a[0] === 'time_slots.starts_at' && typeof a[1] === 'string'), 'filtre date')
  const sel = chain.find(([c]) => c === 'select')![1][0] as string
  assert(sel.includes('time_slots!inner('), `jointure inner : ${sel}`)
  const embedSlot = sel.slice(sel.indexOf('time_slots!inner(')).replace(/activities\([^)]*\)/, '')
  assert(/\bgym_id\b/.test(embedSlot), `gym_id au niveau de l'embed time_slots : ${sel}`)
  assert(sel.includes('activities(is_free, gym_id)'), `activities(is_free, gym_id) : ${sel}`)
})

Deno.test('countFutureConfirmedBookings : lecture en échec → 0 (même repli que l\'ancien count ?? 0)', async () => {
  const n = await countFutureConfirmedBookings(
    enregistreur({ bookings: { data: null, error: { message: 'x' } } }, []), 'm1',
  )

  assertEq(n, 0)
})

Deno.test('buildCreateBookingRpcParams : p_has_subscription forcé à false quand accessRights est false', () => {
  const gratuit = buildCreateBookingRpcParams({
    memberId: 'm', slotId: 's', gymId: 'g', hasSubscription: true, existingBookingId: null,
    guards: bookingGuardsFor({ isFree: true }),
  })
  const payant = buildCreateBookingRpcParams({
    memberId: 'm', slotId: 's', gymId: 'g', hasSubscription: true, existingBookingId: null,
    guards: bookingGuardsFor({ isFree: false }),
  })

  assert(gratuit.p_has_subscription === false, 'gratuit : false même si l\'appelant passe true')
  assert(payant.p_has_subscription === true, 'payant : valeur de l\'appelant conservée')
})
