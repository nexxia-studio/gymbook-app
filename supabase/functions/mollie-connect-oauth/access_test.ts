// GYM-426 — BANC DE LA GARDE DE `mollie-connect-oauth`.
//
//     deno test --no-check supabase/functions/mollie-connect-oauth/access_test.ts
//
// AUCUN RÉSEAU, AUCUNE BASE. La garde décide AVANT toute écriture (oauth_states,
// gym_mollie_connections) : un membre ne connecte, ne remplace ni ne coupe le compte Mollie
// de sa salle.
import { canManageMollie } from './access.ts'

function eq(actual: unknown, expected: unknown, message = ''): void {
  if (actual !== expected) throw new Error(`${message}\n  attendu : ${expected}\n  obtenu  : ${actual}`)
}

const SALLE = 'gym-1'

Deno.test('le gérant de la salle visée est accepté', () => {
  eq(canManageMollie({ role: 'gym_admin', gym_id: SALLE }, SALLE), true)
})

Deno.test('le super_admin est accepté', () => {
  eq(canManageMollie({ role: 'super_admin', gym_id: SALLE }, SALLE), true)
})

Deno.test('un membre de la salle est refusé', () => {
  eq(canManageMollie({ role: 'member', gym_id: SALLE }, SALLE), false)
})

Deno.test('un gérant d’une autre salle est refusé', () => {
  eq(canManageMollie({ role: 'gym_admin', gym_id: 'gym-2' }, SALLE), false)
})

Deno.test('un rôle absent ou inconnu est refusé', () => {
  eq(canManageMollie({ role: null, gym_id: SALLE }, SALLE), false)
  eq(canManageMollie({ role: 'coach', gym_id: SALLE }, SALLE), false)
})
