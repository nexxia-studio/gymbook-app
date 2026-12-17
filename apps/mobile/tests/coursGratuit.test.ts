// GYM-435 — logique pure du cours gratuit côté app membre.
//
//     cd apps/mobile && npx tsx tests/coursGratuit.test.ts
//
// Script à corps de module, comme les autres tests de ce dossier. Les hex ci-dessous sont des
// DONNÉES DE TEST, pas des couleurs de l'app.
import { freeNoticeColors, isFreeActivity, showFreeBadge, showFreeBadgeOnGroup, suspensionWaived } from '../lib/freeCourse'
import { mapScheduleRow } from '../lib/scheduleRow'
import { AA_TEXT, contrastRatio, parseHex } from '../lib/theme/contrast'

let failures = 0
function check(label: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`) }
}

console.log('Mappage d’une ligne du planning')
const ligne = (activities: Record<string, unknown> | null): Record<string, unknown> => ({
  id: 's1', activity_id: 'a1', starts_at: '2026-12-18T17:00:00Z', ends_at: '2026-12-18T18:00:00Z',
  capacity: 12, bookings_count: 3, activities, coaches: { name: 'Marie' },
})
const base = { name: 'Yoga', color: '#123456', duration_min: 45, icon: 'Leaf', requires_coach: true }
const gratuit = mapScheduleRow(ligne({ ...base, is_free: true }))
check('is_free true → isFree true', gratuit.isFree === true)
const prod = mapScheduleRow(ligne(base))
check('base prod (sans is_free) → isFree false', prod.isFree === false)
check('autres champs inchangés', prod.activity === 'Yoga' && prod.duration === 45 && prod.color === '#123456'
  && prod.icon === 'Leaf' && prod.requiresCoach === true && prod.coach === 'Marie'
  && prod.capacity === 12 && prod.booked === 3 && prod.id === 's1' && prod.activityId === 'a1')
const sans = mapScheduleRow(ligne(null))
check('activities null → isFree false, Open Gym', sans.isFree === false && sans.activity === 'Open Gym')

console.log('Activité gratuite')
check('clé is_free absente → payante', isFreeActivity({}) === false)
check('is_free null → payante', isFreeActivity({ is_free: null }) === false)
check("is_free 'true' (chaîne) → payante", isFreeActivity({ is_free: 'true' }) === false)
check('activité absente → payante', isFreeActivity(null) === false && isFreeActivity(undefined) === false)
check('is_free false → payante', isFreeActivity({ is_free: false }) === false)
check('is_free true → gratuite', isFreeActivity({ is_free: true }) === true)

console.log('Pastille et bouton info selon l’état du cours')
check('gratuit à venir → affichés', showFreeBadge(true, 'scheduled') === true)
check('gratuit en cours → affichés', showFreeBadge(true, 'in_progress') === true)
check('gratuit terminé → masqués', showFreeBadge(true, 'completed') === false)
check('payant à venir → masqués', showFreeBadge(false, 'scheduled') === false)
check('accès libre gratuit, un créneau encore à venir → pastille', showFreeBadgeOnGroup(true, ['completed', 'completed', 'scheduled']) === true)
check('accès libre gratuit, tous les créneaux terminés → pas de pastille', showFreeBadgeOnGroup(true, ['completed', 'completed']) === false)
check('accès libre payant → pas de pastille', showFreeBadgeOnGroup(false, ['scheduled']) === false)

console.log('Levée de la suspension')
const now = new Date('2026-12-17T12:00:00Z')
check('gratuit + suspension future → levée', suspensionWaived(true, '2026-12-20T00:00:00Z', now) === true)
check('gratuit + suspension passée → faux', suspensionWaived(true, '2026-12-10T00:00:00Z', now) === false)
check('gratuit + pas de suspension → faux', suspensionWaived(true, null, now) === false)
check('gratuit + date illisible → faux', suspensionWaived(true, 'pas une date', now) === false)
check('gratuit + suspension à l’instant exact → faux', suspensionWaived(true, now.toISOString(), now) === false)
check('payant + suspension future → faux', suspensionWaived(false, '2026-12-20T00:00:00Z', now) === false)

console.log('Couleurs de l’encart (posé sur la page de la fiche)')
type Jetons = { accent: string; page: string; surface: string; onSurface: string }
function ratioDe(c: { background: string; ink: string }): number {
  const fond = parseHex(c.background), encre = parseHex(c.ink)
  return fond && encre ? contrastRatio(encre, fond) : 0
}
function lisible(label: string, j: Jetons): void {
  const c = freeNoticeColors(j)

  const ratio = ratioDe(c)

  check(label, ratio >= AA_TEXT, `contraste ${ratio.toFixed(2)}`)
}
lisible('couleurs de Dopamine (page claire, cartes blanches, encre sombre)',
  { accent: '#C8F000', page: '#F5F4F0', surface: '#FFFFFF', onSurface: '#111111' })
lisible('accent sombre, page claire', { accent: '#1E3A8A', page: '#FFFFFF', surface: '#FFFFFF', onSurface: '#111111' })
lisible('thème sombre', { accent: '#C8F000', page: '#111111', surface: '#1A1A1A', onSurface: '#FFFFFF' })

const dopamine = freeNoticeColors({ accent: '#C8F000', page: '#F5F4F0', surface: '#FFFFFF', onSurface: '#111111' })
check('Dopamine : encart teinté, pas le repli', dopamine.background !== '#FFFFFF' && dopamine.ink === '#111111')

// Page de ton moyen, encre blanche juste au-dessus de 4,5:1 : l'accent blanc fondu à 15 %
// éclaircit le fond et fait passer l'encre sous le seuil → repli surface + onSurface.
const limite = freeNoticeColors({ accent: '#FFFFFF', page: '#767676', surface: '#595959', onSurface: '#FFFFFF' })
check('mélange sous 4,5:1 → repli sur la surface', limite.background === '#595959' && limite.ink === '#FFFFFF')
check('mélange sous 4,5:1 → le repli reste lisible', ratioDe(limite) >= AA_TEXT, `contraste ${ratioDe(limite).toFixed(2)}`)

const repli = freeNoticeColors({ accent: 'zzz', page: '#FFFFFF', surface: '#EEEEEE', onSurface: '#111111' })
check('accent illisible → repli surface et encre onSurface', repli.background === '#EEEEEE' && repli.ink === '#111111')
const repli2 = freeNoticeColors({ accent: '#C8F000', page: 'nope', surface: '#EEEEEE', onSurface: '#111111' })
check('page illisible → repli surface', repli2.background === '#EEEEEE' && repli2.ink === '#111111')

console.log(failures === 0 ? '\n✅ coursGratuit : tout passe' : `\n🔴 coursGratuit : ${failures} échec(s)`)
process.exit(failures === 0 ? 0 : 1)
