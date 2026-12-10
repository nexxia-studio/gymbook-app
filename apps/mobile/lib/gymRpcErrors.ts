// GYM-409 — LE REFUS « GÉRANT CONFINÉ À SA SALLE », LU PAR SON HINT.
//
// ⚠️ LE SQLSTATE NE SUFFIT PLUS. `switch_active_gym` et `join_gym_self_serve` lèvent déjà
// PT403 pour d'autres raisons (pas membre, email non confirmé). Un gérant refusé y serait
// lu comme « tu n'es pas membre » ou « confirme ton email » : un faux motif. Le HINT, lui,
// est propre à ce refus, et il est lu AVANT le SQLSTATE.
//
// Module SANS import : testable seul (`npx tsx tests/gymRpcErrors.test.ts`).

export const GYM_ADMIN_GYM_LOCKED = 'GYM_ADMIN_GYM_LOCKED'

export type RpcErrorLike = { code?: string; message?: string; hint?: string } | null | undefined

/** Le serveur refuse à un gérant de changer de salle (bascule, adhésion, PATCH). */
export function isGymAdminLocked(error: RpcErrorLike): boolean {
  return error?.hint === GYM_ADMIN_GYM_LOCKED
}
