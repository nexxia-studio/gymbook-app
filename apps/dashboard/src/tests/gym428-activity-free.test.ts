// GYM-428 — npx tsx src/tests/gym428-activity-free.test.ts
// Cours gratuit côté dashboard : lecture/écriture de is_free, avertissement de bascule (Q4),
// repère gratuit, codes d'erreur, et lastNoShowAt aligné sur reset_noshow_counters.
import { readFileSync } from 'node:fs'
import React, { createElement } from 'react'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { mapActivityRow, activityWritePayload } from '../lib/activityMapping'
import { freeToggleChanged, lastIncidentAt } from '../lib/activityFree'
import { KNOWN_EDGE_ERROR_CODES } from '../lib/edgeErrors'
import fr from '../locales/fr.json'
import en from '../locales/en.json'

// tsx compile le JSX en mode classique : React doit exister avant l'import des composants.
;(globalThis as { React?: unknown }).React = React
await i18next.use(initReactI18next).init({ lng: 'fr', resources: {} }) // t(clé) renvoie la clé
const { FreeBadge } = await import('../components/planning/FreeBadge')
const { ActivityFreeField } = await import('../components/settings/ActivityFreeField')

let failures = 0
function check(label: string, cond: boolean): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}`) }
}

const base = {
  id: 'a1', name: 'Open', slug: 'open', duration_min: 60, default_capacity: 10,
}
const form = {
  name: 'x', slug: 'x', description: '', durationMin: 60, defaultCapacity: 10, level: 'all',
  icon: 'Dumbbell', color: '#000', requiresMedicalCheck: false, requiresCoach: true,
  hiddenInPlanning: false, maxOverbook: 0, isFree: true,
}

// useActivities : lecture et écriture
check('is_free lu', mapActivityRow({ ...base, is_free: true }).isFree === true)
check('is_free absent → payant', mapActivityRow(base).isFree === false)
check('is_free écrit', activityWritePayload({ ...form, isFree: true }).is_free === true)
check('payant écrit', activityWritePayload({ ...form, isFree: false }).is_free === false)

// ActivityModal : case visible, cochée selon l'état, et avertissement à la bascule
const noop = () => {}
const html = (isFree: boolean, warn: boolean) =>
  renderToStaticMarkup(createElement(ActivityFreeField, { checked: isFree, onChange: noop, showToggleWarning: warn }))
check('case visible', html(false, false).includes('type="checkbox"') && html(false, false).includes('activities.is_free'))
check('case cochée', /checked/.test(html(true, false)))
check('case non cochée', !/checked/.test(html(false, false)))
check('pas d’avertissement sans bascule', !html(false, false).includes('activities.is_free_warning'))
check('avertissement à la bascule', html(true, true).includes('activities.is_free_warning'))
check('bascule détectée sur activité existante', freeToggleChanged(true, false, true) && freeToggleChanged(false, true, true))
check('pas de bascule si inchangé', !freeToggleChanged(true, true, true))
check('pas d’avertissement en création', !freeToggleChanged(false, true, false))

// Repère gratuit
check('badge rendu si gratuit', renderToStaticMarkup(createElement(FreeBadge, { isFree: true })).includes('planning.free_badge'))
check('pas de badge si payant', renderToStaticMarkup(createElement(FreeBadge, { isFree: false })) === '')

// Tiroir : « Gratuit » en ligne « Tarif » de la grille, plus dans l'en-tête (confusion avec la pastille de statut)
const { SlotTariffRow } = await import('../components/planning/FreeBadge')
const tariff = (isFree: boolean) => renderToStaticMarkup(createElement(SlotTariffRow, { isFree }))
check('ligne Tarif si gratuit', tariff(true).includes('planning.tariff') && tariff(true).includes('planning.free_badge'))
check('pas de ligne Tarif si payant', tariff(false) === '')
const drawerSrc = readFileSync(new URL('../components/planning/SlotDrawer.tsx', import.meta.url), 'utf8')
check('tiroir : ligne Tarif dans la grille, plus de badge en en-tête', drawerSrc.includes('<SlotTariffRow') && !drawerSrc.includes('<FreeBadge'))

// Erreurs et textes
check('FREE_STATUS_CHANGED connu', (KNOWN_EDGE_ERROR_CODES as readonly string[]).includes('FREE_STATUS_CHANGED'))
type Dict = { edge_errors: Record<string, string>; activities: Record<string, string>; planning: Record<string, string> }
for (const [lang, d] of [['fr', fr], ['en', en]] as unknown as Array<[string, Dict]>) {
  check(`${lang} : edge_errors.FREE_STATUS_CHANGED`, !!d.edge_errors.FREE_STATUS_CHANGED)
  check(`${lang} : textes de la case`, !!d.activities.is_free && !!d.activities.is_free_warning && !!d.planning.free_badge)
  check(`${lang} : aide de la case (spec + absences)`, d.activities.is_free_hint === (lang === 'fr'
    ? 'Réservable par tout membre de la salle, sans abonnement ni crédit. Les absences et annulations tardives ne comptent pas.'
    : 'Bookable by any member of the gym, with no plan or credit. No-shows and late cancellations do not count.'))
  check(`${lang} : libellé tarif`, !!d.planning.tariff)
  const lift = (d as unknown as { members: { lift: { summary: Record<string, string> } } }).members.lift.summary
  check(`${lang} : dernier incident (et plus dernière absence)`, lift.last_incident.includes('{{date}}') && lift.last_absence === undefined
    && (lang === 'fr' ? lift.last_incident.startsWith('Dernier incident le') : lift.last_incident.startsWith('Last incident on')))
  const all = [d.edge_errors.FREE_STATUS_CHANGED, d.activities.is_free, d.activities.is_free_hint, d.activities.is_free_warning, d.planning.free_badge].join('')
  check(`${lang} : aucun tiret long`, !/[—–]/.test(all))
}

// lastNoShowAt : no_show OU annulation tardive, cours payants seulement
const row = (status: string, late: boolean, at: string, free: boolean | null) =>
  ({ status, is_late_cancel: late, time_slots: { starts_at: at, activities: free === null ? null : { is_free: free } } })
check('no_show payant retenu', lastIncidentAt([row('no_show', false, '2026-01-10T10:00:00Z', false)]) === '2026-01-10T10:00:00Z')
check('annulation tardive retenue', lastIncidentAt([row('cancelled', true, '2026-02-10T10:00:00Z', false)]) === '2026-02-10T10:00:00Z')
check('incident gratuit ignoré', lastIncidentAt([row('no_show', false, '2026-03-10T10:00:00Z', true)]) === null)
check('le plus récent des payants', lastIncidentAt([
  row('no_show', false, '2026-01-10T10:00:00Z', false),
  row('cancelled', true, '2026-02-10T10:00:00Z', false),
  row('no_show', false, '2026-03-10T10:00:00Z', true),
]) === '2026-02-10T10:00:00Z')
check('activité absente = payante', lastIncidentAt([row('no_show', false, '2026-01-10T10:00:00Z', null)]) === '2026-01-10T10:00:00Z')
check('annulation normale ignorée', lastIncidentAt([row('cancelled', false, '2026-01-10T10:00:00Z', false)]) === null)

console.log(failures === 0 ? '\n✅ gym428-activity-free : tout passe' : `\n🔴 gym428-activity-free : ${failures} échec(s)`)
process.exit(failures === 0 ? 0 : 1)
