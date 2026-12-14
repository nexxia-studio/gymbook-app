// GYM-426 — Qui peut toucher la connexion Mollie d'une salle ?
//
// Le gérant de CETTE salle (`profiles.role = 'gym_admin'` et `profiles.gym_id` = la salle
// visée) ou le super_admin. Personne d'autre : un membre pouvait couper la connexion
// (`disconnect`) ou la remplacer par SON compte Mollie (`authorize` + `callback`), et les
// paiements de la salle partaient chez lui.
//
// Contrôle minimal, cohérent avec le confinement GYM-409. L'aide commune `requireGymAdmin`
// viendra avec GYM-411, pas ici.
export interface CallerProfile {
  role: string | null
  gym_id: string | null
}

export function canManageMollie(caller: CallerProfile, gymId: string): boolean {
  if (caller.role === 'super_admin') return true
  return caller.role === 'gym_admin' && caller.gym_id === gymId
}
