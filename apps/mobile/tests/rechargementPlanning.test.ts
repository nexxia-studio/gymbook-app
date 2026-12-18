// GYM-441 (défaut 1) — le squelette du planning ne s'affiche qu'au premier chargement.
//
//     cd apps/mobile && npx tsx tests/rechargementPlanning.test.ts
//
// Le planning se recharge toutes les 30 s, à chaque changement temps réel de la salle et au
// tirer-pour-rafraîchir. Afficher le squelette à chaque fois détruisait la liste : le membre
// revenait en haut. Le squelette ne sert qu'à l'arrivée sur une salle dont rien n'a encore été lu.
import { showScheduleSkeleton } from '../lib/scheduleLoading'

let failures = 0
function check(label: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`) }
}

const SALLE_A = 'a0000000-0000-0000-0000-00000000000a'
const SALLE_B = 'b0000000-0000-0000-0000-00000000000b'

console.log('Squelette du planning')
{
  const affiche = showScheduleSkeleton(SALLE_A, null)

  check('affiche le squelette au premier chargement', affiche === true)
}
{
  const affiche = showScheduleSkeleton(SALLE_A, SALLE_A)

  check('garde la liste pendant un rechargement', affiche === false)
}
{
  const affiche = showScheduleSkeleton(SALLE_B, SALLE_A)

  check('réaffiche le squelette après un changement de salle', affiche === true)
}
{
  const affiche = showScheduleSkeleton(null, null)

  check("n'affiche pas de squelette sans salle active", affiche === false)
}

if (failures > 0) {
  console.log(`\n${failures} échec(s)`)
  process.exit(1)
}
console.log('\nTout est vert')
