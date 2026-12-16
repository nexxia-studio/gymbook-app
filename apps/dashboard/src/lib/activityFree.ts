// GYM-428 — logique pure du cours gratuit côté dashboard (testée sans réseau ni React).

/**
 * Q4 — la bascule gratuit ↔ payant d'une activité EXISTANTE appelle un avertissement :
 * les réservations déjà prises ne sont pas recalculées, et les incidents passés changent de
 * traitement (lecture en direct de activities.is_free). En création, rien à avertir.
 */
export function freeToggleChanged(initialIsFree: boolean, currentIsFree: boolean, isEdit: boolean): boolean {
  return isEdit && initialIsFree !== currentIsFree
}

interface IncidentRow {
  status?: string | null
  is_late_cancel?: boolean | null
  time_slots?: unknown
}

function one<T>(raw: unknown): T | null {
  return ((Array.isArray(raw) ? raw[0] : raw) ?? null) as T | null
}

/**
 * Date du dernier incident qui ancre la remise à zéro du compteur. Aligné sur
 * `reset_noshow_counters` (migration 20261217140000) : no_show OU annulation tardive,
 * sur un cours PAYANT seulement (activité absente = payante). Sans lien avec la pénalité.
 */
export function lastIncidentAt(rows: IncidentRow[]): string | null {
  let best: string | null = null
  for (const r of rows) {
    if (!(r.status === 'no_show' || r.is_late_cancel === true)) continue
    const ts = one<{ starts_at?: string; activities?: unknown }>(r.time_slots)
    const at = ts?.starts_at
    if (!at) continue
    if (one<{ is_free?: boolean }>(ts.activities)?.is_free === true) continue
    if (best === null || new Date(at).getTime() > new Date(best).getTime()) best = at
  }
  return best
}
