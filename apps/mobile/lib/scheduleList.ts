/**
 * GYM-441 (défaut 2) — réglages de rendu de la liste du planning (`app/(tabs)/schedule.tsx`).
 *
 * 🔴 TOUTE LA LISTE EST RENDUE, ET RIEN N'EST JAMAIS DÉMONTÉ. Avec `windowSize={5}` et sans
 * `getItemLayout`, la SectionList démontait et remontait les cartes en défilant et ESTIMAIT
 * la hauteur de ce qu'elle ne rendait pas (moyenne des cartes mesurées). Mesuré sur
 * simulateur le 18/12 : hauteur totale entre 1 891 et 32 963 pt à position constante, et
 * en-têtes collants recalés sur des positions périmées (« Vendredi 25 » au-dessus des cours
 * du 26, en-tête posé sur une carte). La carte d'un cours gratuit, plus haute, creusait
 * l'écart, mais des cartes toutes de même hauteur ne suffisaient pas : seule une liste
 * entièrement rendue (ou sans en-têtes collants) supprimait le défaut.
 *
 * ⚠️ PAS DE `getItemLayout` : la hauteur d'une carte dépend de la taille de texte du
 * téléphone et du retour à la ligne des pastilles. Une hauteur déclarée fausse recréerait
 * exactement le décalage corrigé ici.
 *
 * Coût : Dopamine, horizon 30 jours, environ 350 cours. Le premier écran est rendu tout de
 * suite (3 ms après les données), le reste par lots en arrière-plan ; une fois tout rendu,
 * la hauteur est exacte et stable. Limite : une salle à l'horizon maximal (366 jours)
 * rendrait plusieurs milliers de cartes.
 */
export const SCHEDULE_LIST_RENDERING = {
  /** Premier écran, rendu avant tout le reste : de quoi remplir un grand téléphone. */
  initialNumToRender: 12,
  /**
   * Le reste par petits lots, à chaque image, sans bloquer le défilement. Mesuré en build
   * Release sur simulateur (353 cours) : lots de 3 toutes les 16 ms, blocage maximal du fil
   * JS 33 à 46 ms (32 ms avant correctif), liste complète en 4,5 s ; lots de 10 toutes les
   * 50 ms, 84 à 99 ms ; lots de 40, 570 ms. Chaque lot coûte un passage sur tout ce qui est
   * déjà monté (en-têtes collants compris) : petits lots fréquents plutôt que gros lots.
   */
  maxToRenderPerBatch: 3,
  updateCellsBatchingPeriod: 16,
  /**
   * En hauteurs d'écran. Assez grand pour couvrir le pire planning (voir
   * `windowCoversList` et `tests/listePlanningComplete.test.ts`) : la fenêtre ne glisse
   * jamais, rien n'est démonté.
   */
  windowSize: 10_001,
} as const

/**
 * La fenêtre de rendu couvre-t-elle toute la liste, où que soit le membre ?
 * VirtualizedList (`computeWindowedRenderLimits`, `leadFactor` fixe à 0,5) l'étend de
 * (windowSize - 1) / 2 hauteurs d'écran de chaque côté de la zone visible.
 */
export function windowCoversList(windowSize: number, listLength: number, viewportLength: number): boolean {
  return ((windowSize - 1) / 2) * viewportLength >= listLength
}
