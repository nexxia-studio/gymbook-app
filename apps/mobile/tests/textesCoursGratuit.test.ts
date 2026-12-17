// GYM-435 — textes du cours gratuit (bloc free_course de fr.json et en.json).
//
//     cd apps/mobile && npx tsx tests/textesCoursGratuit.test.ts
//
// Script à corps de module, comme les autres tests de ce dossier. Code de sortie 1 si un cas rate.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

let failures = 0
function check(label: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`) }
}

const ici = dirname(fileURLToPath(import.meta.url))
const lire = (nom: string): string => readFileSync(join(ici, '..', 'locales', nom), 'utf8')
type Bloc = Record<string, string>
function charger(nom: string): { json: { free_course?: Bloc } | null } {
  try { return { json: JSON.parse(lire(nom)) } } catch { return { json: null } }
}

const fr = charger('fr.json').json
const en = charger('en.json').json

console.log('JSON valide')
check('fr.json est du JSON valide', fr !== null)
check('en.json est du JSON valide', en !== null)

const frBloc: Bloc = fr?.free_course ?? {}
const enBloc: Bloc = en?.free_course ?? {}

console.log('Clés')
check('le bloc free_course existe en fr et en en', Object.keys(frBloc).length > 0 && Object.keys(enBloc).length > 0)
const manqueEn = Object.keys(frBloc).filter((k) => !(k in enBloc))
const manqueFr = Object.keys(enBloc).filter((k) => !(k in frBloc))
check('chaque clé free_course de fr existe en en', manqueEn.length === 0, manqueEn.join(', '))
check('chaque clé free_course de en existe en fr', manqueFr.length === 0, manqueFr.join(', '))
check('aucun texte vide', [...Object.values(frBloc), ...Object.values(enBloc)].every((t) => typeof t === 'string' && t.trim() !== ''))

console.log('Typographie')
const tirets = [...Object.entries(frBloc), ...Object.entries(enBloc)].filter(([, t]) => /[—–]/.test(t)).map(([k]) => k)
check('aucun texte free_course ne contient de tiret long (— ni –)', tirets.length === 0, tirets.join(', '))

console.log('Textes validés du ticket (fr)')
const attendus: Bloc = {
  badge: 'GRATUIT',
  badge_a11y: 'Cours gratuit',
  info_a11y: 'En savoir plus sur le cours gratuit',
  sheet_title: 'Ce cours est offert',
  sheet_line_credit: 'Aucun crédit débité, même si tu en as.',
  sheet_line_open: 'Ouvert à tous les membres, avec ou sans abonnement.',
  sheet_line_penalty: 'Pas de pénalité si tu annules ou si tu es absent.',
  sheet_ok: "J'ai compris",
  price_label: 'Tarif',
  price_value: 'Gratuit, 0 crédit',
  notice_title: 'Ce cours est offert',
  notice_body: 'Aucun crédit débité. Ouvert à tous les membres, avec ou sans abonnement.',
  book_free: 'Réserver gratuitement',
  suspension_waived: "Ta suspension ne s'applique pas à ce cours.",
}
for (const [k, v] of Object.entries(attendus)) check(`fr.free_course.${k}`, frBloc[k] === v, `obtenu « ${frBloc[k]} »`)

console.log('Messages des codes serveur')
for (const k of [
  'free_status_changed_title', 'free_status_changed_message',
  'booking_state_changed_title', 'booking_state_changed_message',
  'waitlist_suspended_title', 'waitlist_suspended_message', 'waitlist_suspended_message_until',
  'profile_unavailable_title', 'profile_unavailable_message',
]) check(`${k} présent en fr et en en`, !!frBloc[k] && !!enBloc[k])
check('waitlist_suspended_message_until porte {{date}} (fr et en)',
  (frBloc.waitlist_suspended_message_until ?? '').includes('{{date}}') && (enBloc.waitlist_suspended_message_until ?? '').includes('{{date}}'))
check('waitlist_suspended_message sans {{date}}', !(frBloc.waitlist_suspended_message ?? '').includes('{{date}}') && !(enBloc.waitlist_suspended_message ?? '').includes('{{date}}'))

console.log('Libellés accentués relevés sur le build staging')
{
  const f = fr as unknown as { planning: { status: Record<string, string> }; bookings: Record<string, string> }
  check('« Terminé » (planning)', f.planning.status.completed === 'Terminé', `obtenu « ${f.planning.status.completed} »`)
  check('« Confirmé » (réservations)', f.bookings.status_confirmed === 'Confirmé', `obtenu « ${f.bookings.status_confirmed} »`)
  check('« À venir » (onglet des réservations)', f.bookings.tab_upcoming === 'À venir', `obtenu « ${f.bookings.tab_upcoming} »`)
}

if (failures > 0) { console.log(`\n${failures} cas en échec`); process.exit(1) }
console.log('\nTous les cas passent')
