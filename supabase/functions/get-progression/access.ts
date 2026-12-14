// GYM-427 — Qui peut lire la progression d'un membre ?
//
// `gym_id` et `member_id` viennent du CORPS et les lectures se font en service_role : sans
// cette garde, tout compte connecté lisait la progression de n'importe quel membre.
//
// Autorisé : le membre lui-même (`member_id` = auth.uid()), le gérant de `gym_id`, le
// super_admin. Dans tous les cas, `member_id` doit appartenir à `gym_id` (`member_gyms`, pas
// `profiles.gym_id` : un membre qui consulte une autre de ses salles reste lisible).
export interface ProgressionAccessDeps {
  /** Le profil de l'appelant (lu en service_role), ou null. */
  readCaller(userId: string): Promise<{ role: string | null; gym_id: string | null } | null>
  /** `member_gyms` contient-il (memberId, gymId) ? */
  isMember(memberId: string, gymId: string): Promise<boolean>
}

export interface ProgressionParams {
  gymId: string
  memberId: string
}

export type Refus = { status: 400 | 403; code: 'MISSING_PARAMS' | 'FORBIDDEN' | 'MEMBER_NOT_IN_GYM' }

const texte = (v: unknown): v is string => typeof v === 'string' && v.length > 0

export function parseProgressionBody(corps: unknown): ProgressionParams | null {
  if (typeof corps !== 'object' || corps === null || Array.isArray(corps)) return null
  const { gym_id, member_id } = corps as Record<string, unknown>
  if (!texte(gym_id) || !texte(member_id)) return null
  return { gymId: gym_id, memberId: member_id }
}

/** null = autorisé ; sinon le refus à renvoyer. Aucune lecture si le corps est invalide. */
export async function authorizeProgression(
  callerId: string,
  corps: unknown,
  deps: ProgressionAccessDeps,
): Promise<Refus | null> {
  const p = parseProgressionBody(corps)
  if (!p) return { status: 400, code: 'MISSING_PARAMS' }

  if (p.memberId !== callerId) {
    const caller = await deps.readCaller(callerId)
    const isSuperAdmin = caller?.role === 'super_admin'
    const isGymAdmin = caller?.role === 'gym_admin' && caller.gym_id === p.gymId
    if (!isSuperAdmin && !isGymAdmin) return { status: 403, code: 'FORBIDDEN' }
  }

  if (!(await deps.isMember(p.memberId, p.gymId))) return { status: 403, code: 'MEMBER_NOT_IN_GYM' }
  return null
}
