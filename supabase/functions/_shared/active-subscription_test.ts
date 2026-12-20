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

Deno.test('accessBoundsAt : bornes en instants ISO exacts', () => {
  eq(accessBoundsAt('2026-12-23T19:00:00+01:00'), {
    iso: '2026-12-23T18:00:00.000Z',
    endsOr: 'ends_at.is.null,ends_at.gt.2026-12-23T18:00:00.000Z',
  })
})

Deno.test('accessBoundsAt : date invalide, vide ou absente, erreur (jamais un repli sur maintenant)', () => {
  leve(() => accessBoundsAt('pas une date'), 'date invalide acceptée')
  leve(() => accessBoundsAt(''), 'chaîne vide acceptée')
  leve(() => accessBoundsAt(undefined as unknown as string), 'undefined accepté')
})

Deno.test('accessFilterAt : pose les DEUX moitiés, starts_at <= at ET ends_at nul ou > at', () => {
  const calls: unknown[][] = []
  const q = {
    lte(col: string, v: string) { calls.push(['lte', col, v]); return q },
    or(f: string) { calls.push(['or', f]); return q },
  }
  const out = accessFilterAt(q, '2026-12-23T18:00:00Z')
  eq(out, q)
  eq(calls, [
    ['lte', 'starts_at', '2026-12-23T18:00:00.000Z'],
    ['or', 'ends_at.is.null,ends_at.gt.2026-12-23T18:00:00.000Z'],
  ])
})

Deno.test('accessFilterAt : date invalide, erreur avant toute requête', () => {
  const q = { lte() { throw new Error('ne doit pas être appelé') }, or() { throw new Error('ne doit pas être appelé') } }
  leve(() => accessFilterAt(q, 'nope'), 'date invalide acceptée')
})
