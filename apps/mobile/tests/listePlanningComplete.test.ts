// GYM-441 (défaut 2) — la liste du planning est rendue en entier, par lots, sans fenêtre glissante.
//
//     cd apps/mobile && npx tsx tests/listePlanningComplete.test.ts
//
// Avec `windowSize={5}` et sans `getItemLayout`, la SectionList démontait et remontait les
// cartes en défilant et ESTIMAIT la hauteur de ce qu'elle ne rendait pas : la hauteur totale
// variait de 1 891 à 32 963 pt sans que la position bouge, et les en-têtes collants se
// recalaient sur des positions périmées (« Vendredi 25 » au-dessus des cours du 26).
// La fenêtre doit donc couvrir toute la liste : rien n'est jamais démonté ni estimé.
//
// Règle de VirtualizedList (VirtualizeUtils.computeWindowedRenderLimits, leadFactor fixe à
// 0,5) : la fenêtre s'étend de (windowSize - 1) / 2 hauteurs d'écran de chaque côté.
import { SCHEDULE_LIST_RENDERING, windowCoversList } from '../lib/scheduleList'

let failures = 0
function check(label: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`) }
}

/** Pire planning possible : horizon maximal accepté (366 jours, `sanitizeHorizon`). */
const PIRE = { jours: 366, coursParJour: 20, carte: 140, enTete: 60, ecran: 300 }

console.log('Liste du planning')
{
  const longueur = PIRE.jours * (PIRE.enTete + PIRE.coursParJour * PIRE.carte)

  const couvre = windowCoversList(SCHEDULE_LIST_RENDERING.windowSize, longueur, PIRE.ecran)

  check('la fenêtre couvre le pire planning sans rien démonter', couvre, `${longueur} pt sur un écran de ${PIRE.ecran} pt`)
}
{
  const couvre = windowCoversList(5, 6000, 700)

  check("l'ancien réglage (windowSize 5) ne couvrait pas un mois de planning", couvre === false)
}
{
  const premierEcran = SCHEDULE_LIST_RENDERING.initialNumToRender

  check('le premier écran est rendu d’emblée, pas toute la liste', premierEcran >= 10 && premierEcran <= 20, `${premierEcran} éléments`)
}
{
  const { maxToRenderPerBatch, updateCellsBatchingPeriod } = SCHEDULE_LIST_RENDERING

  check('le reste arrive par lots courts en arrière-plan', maxToRenderPerBatch <= 20 && updateCellsBatchingPeriod > 0, `${maxToRenderPerBatch} toutes les ${updateCellsBatchingPeriod} ms`)
}

if (failures > 0) {
  console.log(`\n${failures} échec(s)`)
  process.exit(1)
}
console.log('\nTout est vert')
