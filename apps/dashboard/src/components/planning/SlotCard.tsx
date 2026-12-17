import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCheck } from 'lucide-react'
import type { TimeSlot, DisplayStatus } from '@/types/planning'
import { getDisplayStatus, hasAttendanceMarked, needsCoachReassignment } from '@/types/planning'
import { FreeBadge } from './FreeBadge'
import { fillPercent, isOverbooked } from '@/lib/capacity'

interface SlotCardProps {
  slot: TimeSlot
  onClick: () => void
  compact?: boolean
  style?: CSSProperties
}

const statusBadge: Record<DisplayStatus, string> = {
  cancelled: 'bg-red-500/90 text-white',
  completed: 'bg-black/40 text-white',
  in_progress: 'bg-green-500 text-white',
  scheduled: '',
}

export function SlotCard({ slot, onClick, compact = false, style }: SlotCardProps) {
  const { t } = useTranslation()
  // GYM-231 — la barre est bornée (géométrie), le compteur ne l'est pas (information).
  const fill = fillPercent(slot.booked, slot.capacity)
  const over = isOverbooked(slot.booked, slot.capacity)
  const displayStatus = getDisplayStatus(slot)
  const isLive = displayStatus === 'in_progress'

  const isActivitySuspended = slot.activity.active === false
  // GYM-376 — 🔴 UN COACH DÉSACTIVÉ NE GÈLE PLUS LE CRÉNEAU.
  //
  // Le gel (grisé, non cliquable, compteur d'inscrits masqué) faisait lire au gérant un
  // cours ANNULÉ, alors que le créneau restait `scheduled` et réservable dans l'app
  // membre. Le 27/10, Nico a annulé le cours vide en croyant l'autre déjà annulé : 3
  // membres étaient inscrits sur celui qu'il voyait gelé. Le planning doit dire ce que
  // vivent les membres : le cours a lieu, il faut seulement lui trouver un coach.
  const isFrozen = isActivitySuspended

  // GYM-174 — marqueur discret "Pointé" : au moins une réservation a un statut ≠ confirmed.
  const isMarked = hasAttendanceMarked(slot)

  return (
    <button
      type="button"
      onClick={isFrozen ? undefined : onClick}
      style={{
        ...style,
        backgroundColor: `${slot.activity.color}20`,
        borderLeft: `3px solid ${slot.activity.color}`,
        ...(isLive && !isFrozen ? { outline: '2px solid #22C55E', outlineOffset: '-2px' } : {}),
      }}
      className={`group relative box-border h-full w-full overflow-hidden rounded-xl text-left transition-shadow duration-150 ${
        compact ? 'p-1.5' : 'p-2'
      } ${
        isFrozen
          ? 'cursor-not-allowed opacity-40 grayscale'
          : 'cursor-pointer hover:shadow-md'
      }`}
    >
      <div className="flex items-start justify-between gap-1">
        <div className="min-w-0 flex-1">
          <p className={`truncate font-body font-semibold text-dark ${compact ? 'text-[10px] leading-tight' : 'text-xs'}`}>
            {slot.activity.name}
          </p>
          <p className={`font-body text-secondary ${compact ? 'text-[9px]' : 'text-[10px]'}`}>
            {slot.startTime} — {slot.endTime}
          </p>
          {/* GYM-229 — masquer plutôt qu'afficher creux. Un créneau en accès libre (Open Gym)
n'a pas de coach : ni « Coach : — », ni ligne vide qui décale la mise en page.
Le test porte sur la PRÉSENCE du coach, pas sur activity.requiresCoach — les deux
ne coïncident pas (un créneau posé avant la bascule garde le sien). */}
          {!compact && slot.coach.name && (
            <p className="mt-0.5 truncate font-body text-[10px] text-muted">{slot.coach.name}</p>
          )}
          <FreeBadge isFree={slot.activity.isFree} compact={compact} />
          {needsCoachReassignment(slot) && (
            <span
              title={t('planning.status.coach_inactive_hint')}
              className={`mt-0.5 inline-flex max-w-full items-center rounded bg-orange-500 px-1 py-0.5 font-semibold text-white ${compact ? 'text-[7px]' : 'text-[8px]'}`}
            >
              <span className="truncate">{t('planning.status.coach_inactive')}</span>
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {isMarked && !isFrozen && (
            <span
              title={t('attendance.marked_badge')}
              className={`inline-flex items-center gap-0.5 rounded bg-green-500/90 px-1 py-0.5 font-semibold text-white ${compact ? 'text-[7px]' : 'text-[9px]'}`}
            >
              <CheckCheck className={compact ? 'h-2 w-2' : 'h-2.5 w-2.5'} />
              {!compact && t('attendance.marked_badge')}
            </span>
          )}
          {displayStatus !== 'scheduled' && !isFrozen && (
            <span className={`inline-flex items-center gap-1 rounded px-1 py-0.5 font-semibold ${statusBadge[displayStatus]} ${compact ? 'text-[7px]' : 'text-[9px]'}`}>
              {isLive && (
                <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
              )}
              {t(`planning.status.${displayStatus}`)}
            </span>
          )}
        </div>
      </div>

      {!compact && !isFrozen && (
        <div className="mt-1 flex items-center gap-1">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-dark/10">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${fill}%`, backgroundColor: over ? '#B45309' : slot.activity.color }}
            />
          </div>
          {/* « 13/12 » tel quel : un compteur qui plafonnerait cacherait le dépassement. */}
          <span className={`font-body text-[9px] ${over ? 'font-bold text-amber-700' : 'font-medium text-muted'}`}>
            {slot.booked}/{slot.capacity}
          </span>
        </div>
      )}

      {/* Freeze overlay badges */}
      {isFrozen && !compact && (
        <div className="absolute inset-0 flex items-center justify-center rounded-xl">
          <span className="rounded-full bg-indigo-500 px-2 py-0.5 text-[8px] font-semibold text-white shadow">
            {t('planning.status.suspended')}
          </span>
        </div>
      )}
    </button>
  )
}
