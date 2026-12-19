/**
 * GYM-441 — un rechargement du planning ne redessine que les cours qui ont changé.
 *
 * Le planning rend toute sa liste (lib/scheduleList) et ses cartes sont mémorisées. Chaque
 * lecture (30 s, temps réel, tirer pour actualiser) produit de NOUVEAUX objets : sans ceci,
 * `memo` ne retient rien et les ~350 cartes se redessinent à chaque fois.
 *
 * Rend l'objet précédent d'un cours dont aucun champ n'a changé, et la liste précédente
 * elle-même si rien n'a changé (les regroupements par jour ne sont alors pas recalculés).
 * Comparaison champ à champ, superficielle : les créneaux du planning ne portent que des
 * valeurs simples (`ScheduleSlot`).
 */
export function reuseUnchangedSlots<T extends { id: string }>(prev: readonly T[], next: T[]): T[] {
  const byId = new Map(prev.map((s) => [s.id, s]))
  let changed = prev.length !== next.length
  const out = next.map((s, i) => {
    const old = byId.get(s.id)
    if (old && sameFields(old, s)) {
      if (prev[i] !== old) changed = true
      return old
    }
    changed = true
    return s
  })
  return changed ? out : (prev as T[])
}

function sameFields<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(a) as (keyof T)[]
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((k) => Object.is(a[k], b[k]))
}
