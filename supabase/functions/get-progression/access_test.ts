// GYM-427 — BANC DE LA GARDE DE `get-progression`.
//
//     deno test --no-check supabase/functions/get-progression/access_test.ts
//
// AUCUN RÉSEAU, AUCUNE BASE. `gym_id` et `member_id` viennent du corps : la garde prouve que
// l'appelant a le droit de lire CE membre, et que ce membre est bien de CETTE salle
// (`member_gyms`), avant toute requête en service_role.
import { authorizeProgression, type ProgressionAccessDeps } from './access.ts'

function eq(actual: unknown, expected: unknown, message = ''): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${message}\n  attendu : ${e}\n  obtenu  : ${a}`)
}

const SALLE = 'gym-1'
const MOI = 'membre-1'
const AUTRE = 'membre-2'

function monde(o: {
  caller?: { role: string | null; gym_id: string | null } | null
  membres?: string[]
} = {}) {
  const appels: string[] = []
  const deps: ProgressionAccessDeps = {
    readCaller(id) {
      appels.push(`readCaller:${id}`)
      return Promise.resolve(o.caller === undefined ? { role: 'member', gym_id: SALLE } : o.caller)
    },
    isMember(memberId, gymId) {
      appels.push(`isMember:${memberId}:${gymId}`)
      return Promise.resolve(gymId === SALLE && (o.membres ?? [MOI, AUTRE]).includes(memberId))
    },
  }
  return { deps, appels }
}

Deno.test('un membre qui lit sa propre progression est accepté', async () => {
  const m = monde()

  const r = await authorizeProgression(MOI, { gym_id: SALLE, member_id: MOI }, m.deps)

  eq(r, null)
})

Deno.test('un membre qui lit la progression d’un autre est refusé (403 FORBIDDEN)', async () => {
  const m = monde()

  const r = await authorizeProgression(MOI, { gym_id: SALLE, member_id: AUTRE }, m.deps)

  eq(r, { status: 403, code: 'FORBIDDEN' })
})

Deno.test('le gérant de la salle lit la progression d’un de ses membres', async () => {
  const m = monde({ caller: { role: 'gym_admin', gym_id: SALLE } })

  const r = await authorizeProgression('gerant-1', { gym_id: SALLE, member_id: AUTRE }, m.deps)

  eq(r, null)
})

Deno.test('le gérant d’une autre salle est refusé', async () => {
  const m = monde({ caller: { role: 'gym_admin', gym_id: 'gym-2' } })

  const r = await authorizeProgression('gerant-2', { gym_id: SALLE, member_id: AUTRE }, m.deps)

  eq(r, { status: 403, code: 'FORBIDDEN' })
})

Deno.test('le super_admin est accepté', async () => {
  const m = monde({ caller: { role: 'super_admin', gym_id: null } })

  const r = await authorizeProgression('sa-1', { gym_id: SALLE, member_id: AUTRE }, m.deps)

  eq(r, null)
})

Deno.test('un membre qui n’appartient pas à la salle visée est refusé (403 MEMBER_NOT_IN_GYM)', async () => {
  const m = monde({ caller: { role: 'gym_admin', gym_id: SALLE }, membres: [MOI] })

  const r = await authorizeProgression('gerant-1', { gym_id: SALLE, member_id: AUTRE }, m.deps)

  eq(r, { status: 403, code: 'MEMBER_NOT_IN_GYM' })
})

Deno.test('sa propre progression dans une salle dont on n’est pas membre est refusée', async () => {
  const m = monde()

  const r = await authorizeProgression(MOI, { gym_id: 'gym-2', member_id: MOI }, m.deps)

  eq(r, { status: 403, code: 'MEMBER_NOT_IN_GYM' })
})

Deno.test('appelant sans profil, pour un autre membre : refusé', async () => {
  const m = monde({ caller: null })

  const r = await authorizeProgression(MOI, { gym_id: SALLE, member_id: AUTRE }, m.deps)

  eq(r, { status: 403, code: 'FORBIDDEN' })
})

Deno.test('corps invalide : 400 MISSING_PARAMS, aucune lecture', async () => {
  const m = monde()

  const r1 = await authorizeProgression(MOI, null, m.deps)
  const r2 = await authorizeProgression(MOI, { gym_id: SALLE }, m.deps)
  const r3 = await authorizeProgression(MOI, { gym_id: 42, member_id: MOI }, m.deps)

  eq([r1, r2, r3], [
    { status: 400, code: 'MISSING_PARAMS' },
    { status: 400, code: 'MISSING_PARAMS' },
    { status: 400, code: 'MISSING_PARAMS' },
  ])
  eq(m.appels, [])
})
