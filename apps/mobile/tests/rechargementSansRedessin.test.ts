// GYM-441 — un rechargement du planning ne redessine que les cours qui ont changé.
//
//     cd apps/mobile && npx tsx tests/rechargementSansRedessin.test.ts
//
// Le planning rend toute sa liste (~350 cartes mémorisées). Chaque lecture (30 s, temps réel,
// tirer pour actualiser) crée de nouveaux objets : sans réutilisation, `memo` ne retient rien
// et toutes les cartes se redessinent. On garde l'objet précédent d'un cours inchangé.
import { reuseUnchangedSlots } from '../lib/scheduleReuse'

let failures = 0
function check(label: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`) }
}

type Slot = { id: string; time: string; booked: number; isFree: boolean }
const slot = (id: string, booked = 3): Slot => ({ id, time: '18:00', booked, isFree: false })

console.log('Rechargement du planning')
{
  const avant = [slot('a'), slot('b')]

  const apres = reuseUnchangedSlots(avant, [slot('a'), slot('b')])

  check('rend la liste précédente si rien n\'a changé', apres === avant)
}
{
  const avant = [slot('a'), slot('b')]

  const apres = reuseUnchangedSlots(avant, [slot('a'), slot('b', 4)])

  check('garde l\'objet d\'un cours inchangé', apres[0] === avant[0])
  check('prend le nouvel objet d\'un cours modifié', apres[1] !== avant[1] && apres[1].booked === 4)
  check('rend une nouvelle liste quand un cours change', apres !== avant)
}
{
  const avant = [slot('a'), slot('b')]

  const apres = reuseUnchangedSlots(avant, [slot('b')])

  check('retire un cours disparu', apres.length === 1 && apres[0] === avant[1])
}
{
  const avant = [slot('a')]

  const apres = reuseUnchangedSlots(avant, [slot('a'), slot('c')])

  check('ajoute un nouveau cours', apres.length === 2 && apres[0] === avant[0] && apres[1].id === 'c')
}
{
  const avant = [slot('a'), slot('b')]

  const apres = reuseUnchangedSlots(avant, [slot('b'), slot('a')])

  check('suit l\'ordre de la nouvelle lecture', apres[0] === avant[1] && apres[1] === avant[0] && apres !== avant)
}

if (failures > 0) { console.log(`\n${failures} échec(s)`); process.exit(1) }
console.log('\nTout est vert')
