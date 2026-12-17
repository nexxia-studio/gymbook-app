// GYM-435 — que dire au membre quand le serveur répond par un de ces codes. Module pur,
// sans React Native ni Supabase. Les écrans gardent leur traitement pour tout autre code.

import { toLocalTime } from '../utils/timezone'

/** Date de fin de suspension, formatée comme SuspensionModal (fr-BE, fuseau de la salle). */
export function formatSuspensionDate(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = toLocalTime(iso)
  if (Number.isNaN(d.getTime())) return null
  return `${d.toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' })} \u00e0 ${d.toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })}`
}

export type BookingOutcome = {
  titleKey: string
  messageKey: string
  /** Quoi recharger après le message : le créneau, la réservation, rien. */
  reload: 'slot' | 'booking' | null
  params?: { date: string }
}

export function outcomeForCode(
  code: string | null | undefined,
  suspendedUntil?: string | null,
): BookingOutcome | null {
  switch (code) {
    case 'FREE_STATUS_CHANGED':
      return { titleKey: 'free_course.free_status_changed_title', messageKey: 'free_course.free_status_changed_message', reload: 'slot' }
    case 'BOOKING_STATE_CHANGED':
      return { titleKey: 'free_course.booking_state_changed_title', messageKey: 'free_course.booking_state_changed_message', reload: 'booking' }
    case 'SUSPENDED':
      return suspendedUntil
        ? { titleKey: 'free_course.waitlist_suspended_title', messageKey: 'free_course.waitlist_suspended_message_until', reload: null, params: { date: suspendedUntil } }
        : { titleKey: 'free_course.waitlist_suspended_title', messageKey: 'free_course.waitlist_suspended_message', reload: null }
    case 'PROFILE_UNAVAILABLE':
      return { titleKey: 'free_course.profile_unavailable_title', messageKey: 'free_course.profile_unavailable_message', reload: null }
    default:
      return null
  }
}
