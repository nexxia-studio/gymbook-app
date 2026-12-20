// GYM-443 — BANC DE `accessFilterAt` : les droits d'accès à la DATE d'un cours.
//
//     deno test --no-check supabase/functions/_shared/active-subscription_test.ts
//
// Aucun réseau : la requête PostgREST est un faux qui note les filtres posés.
import { accessBoundsAt, accessFilterAt } from './active-subscription.ts'

function eq(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${msg}\n  attendu : ${e}\n  obtenu  : ${a}`)
}
function leve(fn: () => unknown, msg: string): void {
  try { fn() } catch { return }
  throw new Error(msg)
}

const CRENEAU = { starts_at: '2026-12-23T19:00:00+01:00', ends_at: '2026-12-23T20:00:00+01:00' }

Deno.test('accessBoundsAt : bornes en instants ISO exacts (début et fin du cours)', () => {
  eq(accessBoundsAt(CRENEAU), {
    slotStartIso: '2026-12-23T18:00:00.000Z',
    slotEndIso: '2026-12-23T19:00:00.000Z',
    endsOr: 'ends_at.is.null,ends_at.gt.2026-12-23T18:00:00.000Z',
  })
})

Deno.test('accessBoundsAt : date invalide, vide, absente ou fin <= début, erreur (jamais un repli sur maintenant)', () => {
  leve(() => accessBoundsAt({ starts_at: 'pas une date', ends_at: CRENEAU.ends_at }), 'début invalide accepté')
  leve(() => accessBoundsAt({ starts_at: CRENEAU.starts_at, ends_at: 'nope' }), 'fin invalide acceptée')
  leve(() => accessBoundsAt({ starts_at: '', ends_at: CRENEAU.ends_at }), 'début vide accepté')
  leve(() => accessBoundsAt({ starts_at: CRENEAU.starts_at, ends_at: undefined as unknown as string }), 'fin absente acceptée')
  leve(() => accessBoundsAt(undefined as unknown as { starts_at: string; ends_at: string }), 'créneau absent accepté')
  leve(() => accessBoundsAt({ starts_at: CRENEAU.starts_at, ends_at: CRENEAU.starts_at }), 'fin = début acceptée')
  leve(() => accessBoundsAt({ starts_at: CRENEAU.ends_at, ends_at: CRENEAU.starts_at }), 'fin < début acceptée')
})

Deno.test('accessFilterAt : starts_at < fin du cours ET ends_at nul ou > début du cours', () => {
  const calls: unknown[][] = []
  const q = {
    lt(col: string, v: string) { calls.push(['lt', col, v]); return q },
    or(f: string) { calls.push(['or', f]); return q },
  }
  const out = accessFilterAt(q, CRENEAU)
  eq(out, q)
  eq(calls, [
    ['lt', 'starts_at', '2026-12-23T19:00:00.000Z'],
    ['or', 'ends_at.is.null,ends_at.gt.2026-12-23T18:00:00.000Z'],
  ])
})

Deno.test('accessFilterAt : créneau invalide, erreur avant toute requête', () => {
  const q = { lt() { throw new Error('ne doit pas être appelé') }, or() { throw new Error('ne doit pas être appelé') } }
  leve(() => accessFilterAt(q, { starts_at: 'nope', ends_at: 'nope' }), 'créneau invalide accepté')
})
