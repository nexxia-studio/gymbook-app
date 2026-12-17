// GYM-435 — codes serveur du cours gratuit : décision d'affichage et classement Sentry.
//
//     cd apps/mobile && npx tsx tests/codesCoursGratuit.test.ts
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { outcomeForCode, formatSuspensionDate } from '../lib/bookingOutcome'
import { isExpectedEdgeFailure } from '../lib/edgeExpected'

let failures = 0
function check(label: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`) }
}

const ici = dirname(fileURLToPath(import.meta.url))
const charger = (nom: string) => JSON.parse(readFileSync(join(ici, '..', 'locales', nom), 'utf8'))
const fr = charger('fr.json')
const en = charger('en.json')
type Arbre = { [cle: string]: Arbre | string | undefined }
const lire = (o: Arbre, cle: string): unknown =>
  cle.split('.').reduce<unknown>((a, k) => (a as Arbre | undefined)?.[k], o)

console.log('Décision d\'affichage')
const cas: Array<[string, string, string | null]> = [
  ['FREE_STATUS_CHANGED', 'free_status_changed', 'slot'],
  ['BOOKING_STATE_CHANGED', 'booking_state_changed', 'booking'],
  ['SUSPENDED', 'waitlist_suspended', null],
  ['PROFILE_UNAVAILABLE', 'profile_unavailable', null],
]
for (const [code, base, reload] of cas) {
  const o = outcomeForCode(code)
  check(`${code} : clés et rechargement`, !!o && o.titleKey === `free_course.${base}_title`
    && o.messageKey === `free_course.${base}_message` && o.reload === reload, JSON.stringify(o))
  for (const [nom, loc] of [['fr', fr], ['en', en]] as const) {
    check(`${code} : clés présentes en ${nom}`,
      !!o && typeof lire(loc, o.titleKey) === 'string' && typeof lire(loc, o.messageKey) === 'string')
  }
}
const u = outcomeForCode('SUSPENDED', '2026-12-30T00:00:00Z')
check('SUSPENDED avec date : clé _until et params.date',
  u?.messageKey === 'free_course.waitlist_suspended_message_until' && !!u.params?.date, JSON.stringify(u))
check('clé _until présente en fr et en', typeof lire(fr, u!.messageKey) === 'string' && typeof lire(en, u!.messageKey) === 'string')
check('code inconnu : null', outcomeForCode('SLOT_FULL') === null)
check('code vide ou absent : null', outcomeForCode('') === null && outcomeForCode(null) === null && outcomeForCode(undefined) === null)

console.log('Date de fin de suspension')
check('null : null', formatSuspensionDate(null) === null)
check('chaîne vide : null', formatSuspensionDate('') === null)
check('date invalide : null', formatSuspensionDate('pas une date') === null)
const f = formatSuspensionDate('2026-12-31T08:30:00Z')
check('date valide : heure de la salle (09:30)', !!f && f.length > 0 && f.includes('09:30'), String(f))

console.log('Classement Sentry')
check('un 409 FREE_STATUS_CHANGED est attendu', isExpectedEdgeFailure(409, 'FREE_STATUS_CHANGED'))
check('un 409 BOOKING_STATE_CHANGED est attendu', isExpectedEdgeFailure(409, 'BOOKING_STATE_CHANGED'))
check('un 503 PROFILE_UNAVAILABLE reste envoyé', !isExpectedEdgeFailure(503, 'PROFILE_UNAVAILABLE'))
check('un 403 SUSPENDED est attendu', isExpectedEdgeFailure(403, 'SUSPENDED'))
check('un 500 portant un code connu reste envoyé', !isExpectedEdgeFailure(500, 'FREE_STATUS_CHANGED'))
check('un 4xx de code inconnu reste envoyé', !isExpectedEdgeFailure(409, 'INCONNU'))

if (failures) { console.log(`\n${failures} échec(s)`); process.exit(1) }
console.log('\nOK')
