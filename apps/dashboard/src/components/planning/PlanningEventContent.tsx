// Cartes des créneaux rendues par FullCalendar dans PlanningCalendar (vues jour, semaine, mois).
// Module à part pour être testées sans charger FullCalendar (src/tests/gym428-planning-badge.test.ts) ;
// imports relatifs : tsx ne résout pas l'alias @/ dans les tests.
// GYM-428 — ces cartes ne passent PAS par SlotCard : tout repère ajouté à SlotCard doit l'être ici aussi.
import { getDisplayStatus, needsCoachReassignment, type TimeSlot, type DisplayStatus } from '../../types/planning'
import { fillPercent, isOverbooked } from '../../lib/capacity'
import { FreeBadge } from './FreeBadge'

const STATUS_BADGE: Record<DisplayStatus, string> = {
  cancelled: 'bg-red-500/90 text-white',
  completed: 'bg-black/40 text-white',
  in_progress: 'bg-green-500 text-white',
  scheduled: '',
}

export function MonthCompactEvent({ slot }: { slot: TimeSlot }) {
  return (
    <div
      className="flex w-full items-center gap-1 overflow-hidden px-1 py-0.5"
      style={{ minWidth: 0 }}
    >
      <span
        className="shrink-0 rounded-full"
        style={{ width: 8, height: 8, backgroundColor: slot.activity.color }}
      />
      <span className="shrink-0 font-body text-[11px] text-secondary">
        {slot.startTime}
      </span>
      <span className="overflow-hidden text-ellipsis whitespace-nowrap font-body text-[11px] font-semibold text-dark">
        {slot.activity.name}
      </span>
      {slot.activity.isFree && (
        <span className="shrink-0">
          <FreeBadge isFree compact />
        </span>
      )}
    </div>
  )
}

export function EventContent({ slot, t }: { slot: TimeSlot; t: (key: string) => string }) {
  // GYM-231 — cf. lib/capacity : barre bornée, compteur fidèle.
  const fill = fillPercent(slot.booked, slot.capacity)
  const over = isOverbooked(slot.booked, slot.capacity)
  const displayStatus = getDisplayStatus(slot)
  const isLive = displayStatus === 'in_progress'
  const isActivitySuspended = slot.activity.active === false
  // GYM-376 — un coach désactivé ne gèle plus le créneau : cf. SlotCard pour l'incident.
  // Ce rendu-ci est celui de la vue SEMAINE, la plus utilisée ; corriger la seule carte
  // aurait laissé l'écran principal tel quel.
  const isFrozen = isActivitySuspended

  return (
    <div
      className={`group relative box-border h-full w-full overflow-hidden rounded-xl p-1.5 text-left ${
        isFrozen ? 'opacity-40 grayscale' : ''
      }`}
      style={{
        backgroundColor: `${slot.activity.color}20`,
        borderLeft: `3px solid ${slot.activity.color}`,
        ...(isLive && !isFrozen ? { outline: '2px solid #22C55E', outlineOffset: '-2px' } : {}),
      }}
    >
      <div className="flex items-start justify-between gap-1">
        <div className="min-w-0 flex-1">
          <p className="truncate font-body text-xs font-semibold text-dark">{slot.activity.name}</p>
          <p className="font-body text-[10px] text-secondary">
            {slot.startTime} — {slot.endTime}
          </p>
          {/* GYM-229 — masquer plutôt qu'afficher creux. Un créneau en accès libre (Open Gym)
n'a pas de coach : ni « Coach : — », ni ligne vide qui décale la mise en page.
Le test porte sur la PRÉSENCE du coach, pas sur activity.requiresCoach — les deux
ne coïncident pas (un créneau posé avant la bascule garde le sien). */}
          {slot.coach.name && (
            <p className="mt-0.5 truncate font-body text-[10px] text-muted">{slot.coach.name}</p>
          )}
          {slot.activity.isFree && (
            <div className="mt-0.5">
              <FreeBadge isFree />
            </div>
          )}
          {needsCoachReassignment(slot) && (
            <span
              title={t('planning.status.coach_inactive_hint')}
              className="mt-0.5 inline-flex max-w-full items-center rounded bg-orange-500 px-1 py-0.5 text-[8px] font-semibold text-white"
            >
              <span className="truncate">{t('planning.status.coach_inactive')}</span>
            </span>
          )}
        </div>
        {displayStatus !== 'scheduled' && !isFrozen && (
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded px-1 py-0.5 text-[9px] font-semibold ${STATUS_BADGE[displayStatus]}`}
          >
            {isLive && <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-white" />}
            {t(`planning.status.${displayStatus}`)}
          </span>
        )}
      </div>

      {!isFrozen && (
        <div className="mt-1 flex items-center gap-1">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-dark/10">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${fill}%`, backgroundColor: over ? '#B45309' : slot.activity.color }}
            />
          </div>
          <span className={`font-body text-[9px] ${over ? 'font-bold text-amber-700' : 'font-medium text-muted'}`}>
            {slot.booked}/{slot.capacity}
          </span>
        </div>
      )}

      {isFrozen && (
        <div className="absolute inset-0 flex items-center justify-center rounded-xl">
          <span className="rounded-full bg-indigo-500 px-2 py-0.5 text-[8px] font-semibold text-white shadow">
            {t('planning.status.suspended')}
          </span>
        </div>
      )}
    </div>
  )
}
