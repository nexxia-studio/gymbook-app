// GYM-428 — npx tsx src/tests/gym428-planning-badge.test.ts
// Repère « Gratuit » sur les cartes du calendrier du planning (vues jour, semaine, mois).
// La page Planning n'utilise PAS SlotCard pour la grille : FullCalendar rend ses propres
// cartes (PlanningEventContent). Le repère posé dans SlotCard seul n'apparaissait pas.
import { readFileSync } from 'node:fs'
import React, { createElement } from 'react'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import type { TimeSlot } from '../types/planning'

;(globalThis as { React?: unknown }).React = React
await i18next.use(initReactI18next).init({ lng: 'fr', resources: {} }) // t(clé) renvoie la clé
const { EventContent, MonthCompactEvent } = await import('../components/planning/PlanningEventContent')

let failures = 0
function check(label: string, cond: boolean): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}`) }
}

function slot(isFree: boolean): TimeSlot {
  return {
    id: 's1', date: '2099-12-23', startTime: '10:00', endTime: '11:00',
    activity: { id: 'a1', name: 'Running', color: '#45C4B0', active: true, isFree } as TimeSlot['activity'],
    coach: { id: null, name: '' } as unknown as TimeSlot['coach'],
    booked: 0, waitlisted: 0, capacity: 10, status: 'scheduled', members: [],
    seriesId: null, isSeriesException: false,
  }
}
const t = (k: string) => k
const week = (free: boolean) => renderToStaticMarkup(createElement(EventContent, { slot: slot(free), t }))
const month = (free: boolean) => renderToStaticMarkup(createElement(MonthCompactEvent, { slot: slot(free) }))

check('vue semaine/jour : repère si gratuit', week(true).includes('planning.free_badge'))
check('vue semaine/jour : rien si payant', !week(false).includes('planning.free_badge'))
check('vue mois : repère si gratuit', month(true).includes('planning.free_badge'))
check('vue mois : rien si payant', !month(false).includes('planning.free_badge'))

// Câblage : le calendrier rend bien ces cartes, la liste mobile passe par SlotCard (qui porte le repère).
const calSrc = readFileSync(new URL('../components/planning/PlanningCalendar.tsx', import.meta.url), 'utf8')
check('PlanningCalendar rend EventContent et MonthCompactEvent du module partagé',
  calSrc.includes("from './PlanningEventContent'") && calSrc.includes('<EventContent') && calSrc.includes('<MonthCompactEvent'))
const mobileSrc = readFileSync(new URL('../components/planning/MobileDayList.tsx', import.meta.url), 'utf8')
const cardSrc = readFileSync(new URL('../components/planning/SlotCard.tsx', import.meta.url), 'utf8')
check('liste mobile : SlotCard, qui porte FreeBadge', mobileSrc.includes('<SlotCard') && cardSrc.includes('<FreeBadge'))

// Libellé traduit dans les deux langues.
const fr = JSON.parse(readFileSync(new URL('../locales/fr.json', import.meta.url), 'utf8'))
const en = JSON.parse(readFileSync(new URL('../locales/en.json', import.meta.url), 'utf8'))
check('libellé FR et EN présents', !!fr.planning?.free_badge && !!en.planning?.free_badge)

console.log(failures === 0 ? '\n✅ gym428-planning-badge : tout passe' : `\n🔴 gym428-planning-badge : ${failures} échec(s)`)
process.exit(failures === 0 ? 0 : 1)
