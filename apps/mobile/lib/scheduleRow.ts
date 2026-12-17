// GYM-435 — mappage pur d'une ligne `time_slots` en créneau du planning. Sorti de
// `useSchedule` pour être testable sans charger Supabase ni React Native.
import { formatTime, formatDateStr, toLocalTime } from '../utils/timezone'
import { isFreeActivity } from './freeCourse'
import type { ScheduleSlot } from '../hooks/useSchedule'

export function mapScheduleRow(row: Record<string, unknown>): ScheduleSlot {
  const act = row.activities as Record<string, unknown> | null
  const coach = row.coaches as Record<string, unknown> | null
  const startsAt = row.starts_at as string
  const localD = toLocalTime(startsAt)
  return {
    id: row.id as string,
    activityId: row.activity_id as string,
    startsAt: startsAt,
    date: formatDateStr(localD),
    dayOfWeek: localD.getDay(),
    time: formatTime(startsAt),
    endTime: formatTime(row.ends_at as string),
    activity: (act?.name as string) ?? 'Open Gym',
    coach: (coach?.name as string) ?? '',
    duration: (act?.duration_min as number) ?? 60,
    capacity: row.capacity as number,
    booked: (row.bookings_count as number) ?? 0,
    color: (act?.color as string) ?? '#4ECDC4',
    icon: (act?.icon as string | null) ?? null,
    requiresCoach: (act?.requires_coach as boolean | undefined) ?? true,
    isFree: isFreeActivity(act),
  }
}
