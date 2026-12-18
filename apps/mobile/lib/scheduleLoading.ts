/**
 * GYM-441 (défaut 1) — quand le planning affiche-t-il son squelette ?
 *
 * Seulement tant qu'AUCUNE lecture n'a abouti pour la salle active. Le planning se recharge
 * toutes les 30 s, à chaque changement temps réel de la salle (créneau ou réservation de
 * n'importe quel membre) et au tirer-pour-rafraîchir : remplacer la liste par le squelette
 * à chaque fois la détruisait, et le membre revenait en haut en plein défilement.
 *
 * Un changement de salle réaffiche le squelette : la liste en mémoire est celle de l'autre salle.
 *
 * @param gymId salle active (`null` : pas encore résolue, rien à lire, pas de squelette)
 * @param loadedGymId salle dont une lecture a abouti en dernier (`null` : aucune)
 */
export function showScheduleSkeleton(gymId: string | null, loadedGymId: string | null): boolean {
  return gymId !== null && loadedGymId !== gymId
}
