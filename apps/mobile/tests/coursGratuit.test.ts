// GYM-435 — logique pure du cours gratuit côté app membre.
//
//     cd apps/mobile && npx tsx tests/coursGratuit.test.ts
//
// Script à corps de module, comme les autres tests de ce dossier. Les hex ci-dessous sont des
// DONNÉES DE TEST, pas des couleurs de l'app.
import { freeNoticeColors, isFreeActivity, suspensionWaived } from '../lib/freeCourse'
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

console.log('Levée de la suspension')
const now = new Date('2026-12-17T12:00:00Z')
check('gratuit + suspension future → levée', suspensionWaived(true, '2026-12-20T00:00:00Z', now) === true)
check('gratuit + suspension passée → faux', suspensionWaived(true, '2026-12-10T00:00:00Z', now) === false)
check('gratuit + pas de suspension → faux', suspensionWaived(true, null, now) === false)
check('gratuit + date illisible → faux', suspensionWaived(true, 'pas une date', now) === false)
check('gratuit + suspension à l’instant exact → faux', suspensionWaived(true, now.toISOString(), now) === false)
check('payant + suspension future → faux', suspensionWaived(false, '2026-12-20T00:00:00Z', now) === false)

console.log('Couleurs de l’encart')
function lisible(label: string, accent: string, background: string, onBackground: string, surface = '#FFFFFF'): void {
  const c = freeNoticeColors({ accent, background, surface, onBackground })
  const fond = parseHex(c.background), encre = parseHex(c.ink)
  const ratio = fond && encre ? contrastRatio(encre, fond) : 0
  check(label, ratio >= AA_TEXT, `contraste ${ratio.toFixed(2)}`)
}
lisible('accent clair, thème clair', '#C8F000', '#F5F4F0', '#111111')
lisible('accent sombre, thème clair', '#1E3A8A', '#FFFFFF', '#111111')
lisible('thème sombre', '#C8F000', '#111111', '#FFFFFF', '#1A1A1A')
const repli = freeNoticeColors({ accent: 'zzz', background: '#FFFFFF', surface: '#EEEEEE', onBackground: '#111111' })
check('couleur illisible → repli surface', repli.background === '#EEEEEE' && repli.ink === '#111111')
const repli2 = freeNoticeColors({ accent: '#C8F000', background: 'nope', surface: '#EEEEEE', onBackground: '#111111' })
check('fond illisible → repli surface', repli2.background === '#EEEEEE')

console.log(failures === 0 ? '\n✅ coursGratuit : tout passe' : `\n🔴 coursGratuit : ${failures} échec(s)`)
process.exit(failures === 0 ? 0 : 1)
