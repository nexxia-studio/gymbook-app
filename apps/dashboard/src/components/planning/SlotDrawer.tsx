import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { X, Pencil, Trash2, XCircle, UserPlus } from 'lucide-react'
import type { TimeSlot, DisplayStatus, AttendanceStatus } from '@/types/planning'
import { getDisplayStatus, canTrackAttendance, canBookFutureSlot, needsCoachReassignment } from '@/types/planning'
import { Button } from '@/components/ui/Button'
import { AttendanceSection } from '@/components/planning/AttendanceSection'
import type { MarkAttendanceResult, MemberSearchResult } from '@/hooks/usePlanning'
import { FreeBadge } from '@/components/planning/FreeBadge'
import { fillPercent, isOverbooked, overbookedBy } from '@/lib/capacity'

interface SlotDrawerProps {
  slot: TimeSlot | null
  onClose: () => void
  onEdit: (slot: TimeSlot) => void
  onCancel: (slot: TimeSlot) => void
  onDelete: (slot: TimeSlot) => void
  // GYM-174 — pointage des présences.
  onMarkAttendance: (bookingId: string, status: AttendanceStatus) => Promise<MarkAttendanceResult>
  onWalkIn: (slotId: string, memberId: string) => Promise<{ ok: boolean; code?: string }>
  searchMembers: (query: string, excludeIds: string[]) => Promise<MemberSearchResult[]>
  onOpenAddMember: () => void
  // GYM-226 — inscription à un cours futur (réservation seule, SANS pointage).
  onOpenBookMember: (slot: TimeSlot) => void
}

const statusColors: Record<DisplayStatus, string> = {
  scheduled: 'bg-accent-dim/15 text-accent-dim',
  completed: 'bg-dark/5 text-muted',
  cancelled: 'bg-red-50 text-red-500',
  in_progress: 'bg-green-500/15 text-green-600',
}

export function SlotDrawer({
  slot, onClose, onEdit, onCancel, onDelete,
  onMarkAttendance, onWalkIn, searchMembers, onOpenAddMember, onOpenBookMember,
}: SlotDrawerProps) {
  const { t } = useTranslation()

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    if (slot) {
      document.addEventListener('keydown', handleKey)
      return () => document.removeEventListener('keydown', handleKey)
    }
  }, [slot, onClose])

  const canDelete = slot ? slot.booked === 0 : false

  return (
    <>
      {/* Overlay */}
      <div
        className={`fixed inset-0 z-40 bg-black/30 transition-opacity duration-200 ${
          slot ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={onClose}
      />

      {/* Drawer */}
      <aside
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col bg-card shadow-2xl transition-transform duration-300 ease-out ${
          slot ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {slot && (
          <>
            {/* Header */}
            <div className="flex items-center justify-between border-b border-border p-5">
              <h2 className="font-display text-xl font-black tracking-tight text-dark">
                {t('planning.slot_detail')}
              </h2>
              <button onClick={onClose} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-dark/5">
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-5">
              {/* Activity header */}
              <div className="mb-6 flex items-center gap-3">
                <div
                  className="h-12 w-12 rounded-xl"
                  style={{ backgroundColor: `${slot.activity.color}30` }}
                />
                <div>
                  <h3 className="font-display text-2xl font-black tracking-tight text-dark">
                    {slot.activity.name}
                  </h3>
                  {slot.activity.isFree && (
                    <span className="mr-1.5 inline-block align-middle"><FreeBadge isFree /></span>
                  )}
                  {(() => {
                    const ds = getDisplayStatus(slot)
                    return (
                      <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold ${statusColors[ds]}`}>
                        {ds === 'in_progress' && (
                          <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-green-500" />
                        )}
                        {t(`planning.status.${ds}`)}
                      </span>
                    )
                  })()}
                </div>
              </div>

              {/* Info grid */}
              <div className="mb-6 grid grid-cols-2 gap-4">
                <div>
                  <p className="font-body text-xs text-muted">{t('planning.date')}</p>
                  <p className="font-body text-sm font-medium text-dark">{slot.date}</p>
                </div>
                <div>
                  <p className="font-body text-xs text-muted">{t('planning.time')}</p>
                  <p className="font-body text-sm font-medium text-dark">
                    {slot.startTime} — {slot.endTime}
                  </p>
                </div>
                {/* GYM-229 — masquer plutôt qu'afficher creux. Un créneau en accès libre (Open Gym)
n'a pas de coach : ni « Coach : — », ni ligne vide qui décale la mise en page.
Le test porte sur la PRÉSENCE du coach, pas sur activity.requiresCoach — les deux
ne coïncident pas (un créneau posé avant la bascule garde le sien). */}
                {slot.coach.name ? (
                  <div>
                    <p className="font-body text-xs text-muted">{t('planning.coach')}</p>
                    <p className="font-body text-sm font-medium text-dark">{slot.coach.name}</p>
                    {/* GYM-376 — dit ce que vivent les membres, et ce qu'il reste à faire. */}
                    {needsCoachReassignment(slot) && (
                      <p className="mt-1 rounded-lg bg-orange-50 px-2 py-1.5 font-body text-xs text-orange-700">
                        {t('planning.status.coach_inactive_hint')}
                      </p>
                    )}
                  </div>
                ) : (
                  <div>
                    <p className="font-body text-xs text-muted">{t('planning.coach')}</p>
                    <p className="font-body text-sm font-medium text-muted">{t('planning.no_coach')}</p>
                  </div>
                )}
                <div>
                  <p className="font-body text-xs text-muted">{t('planning.capacity')}</p>
                  {/* GYM-231 — « 13 / 12 » tel quel, et signalé : le gérant doit voir
                      d'un coup d'œil qu'il a surchargé ce cours. */}
                  <p className={`font-body text-sm font-medium ${
                    isOverbooked(slot.booked, slot.capacity) ? 'font-bold text-amber-700' : 'text-dark'
                  }`}>
                    {slot.booked} / {slot.capacity}
                    {isOverbooked(slot.booked, slot.capacity) && (
                      <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        {t('planning.overbooked_by', { count: overbookedBy(slot.booked, slot.capacity) })}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              {/* Fill bar */}
              <div className="mb-6 h-2 overflow-hidden rounded-full bg-dark/5">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${fillPercent(slot.booked, slot.capacity)}%`,
                    backgroundColor: isOverbooked(slot.booked, slot.capacity)
                      ? '#B45309'
                      : slot.activity.color,
                  }}
                />
              </div>

              {/* GYM-174 — Pointage des présences (cours du jour + passés) ou, pour un
                  cours futur, liste des inscrits en lecture seule. */}
              {canTrackAttendance(slot) ? (
                <AttendanceSection
                  slot={slot}
                  onMark={onMarkAttendance}
                  onWalkIn={(memberId) => onWalkIn(slot.id, memberId)}
                  searchMembers={searchMembers}
                  onOpenAddMember={onOpenAddMember}
                />
              ) : (
                <div>
                  <h4 className="mb-3 font-body text-sm font-semibold text-dark">
                    {t('planning.members_enrolled')}
                  </h4>
                  {slot.members.length === 0 ? (
                    <p className="font-body text-sm text-muted">{t('planning.no_members')}</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {slot.members.map((member) => {
                        const fullName = `${member.firstName} ${member.lastName}`.trim() || member.email || '—'
                        const initials = `${member.firstName[0] ?? ''}${member.lastName[0] ?? ''}`.toUpperCase() || (member.email[0] ?? '?').toUpperCase()
                        return (
                          <div key={member.bookingId} className="flex items-center gap-3">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent-dim/10 font-body text-xs font-bold text-accent-dim">
                              {member.avatarUrl ? (
                                <img src={member.avatarUrl} alt={fullName} className="h-full w-full object-cover" />
                              ) : (
                                initials
                              )}
                            </div>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-body text-sm text-dark">{fullName}</span>
                              {/* GYM-387 — le numéro, pour joindre l'inscrit (Open Gym). */}
                              {member.phone && (
                                <a href={`tel:${member.phone}`} className="block truncate font-body text-xs text-muted hover:underline">
                                  {member.phone}
                                </a>
                              )}
                            </span>
                            {member.noshowCount > 0 && (
                              <span className="rounded-md bg-red-50 px-1.5 py-0.5 font-body text-[10px] font-semibold text-red-500">
                                {t('planning.noshow_count', { count: member.noshowCount })}
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Actions */}
            {getDisplayStatus(slot) !== 'cancelled' && (
              <div className="flex flex-col gap-2 border-t border-border p-5">
                {/* GYM-226 — « Inscrire un membre » : UNIQUEMENT sur un créneau qui n'a pas
                    commencé. Sur un cours passé ou en cours, c'est le walk-in du bloc
                    « Présences » qui sert (inscription + pointage présent) ; proposer les
                    deux au même endroit ferait choisir au hasard entre deux gestes qui ne
                    produisent pas la même chose. Action de tête : au comptoir, inscrire est
                    plus fréquent que modifier le créneau. */}
                {canBookFutureSlot(slot) && (
                  <div className="flex gap-3">
                    <Button className="flex-1" onClick={() => onOpenBookMember(slot)}>
                      <UserPlus className="h-4 w-4" />
                      {t('book_member.open')}
                    </Button>
                  </div>
                )}
                <div className="flex gap-3">
                  <Button variant="secondary" className="flex-1" onClick={() => onEdit(slot)}>
                    <Pencil className="h-4 w-4" />
                    {t('planning.edit_slot')}
                  </Button>
                </div>
                <div className="flex gap-3">
                  {/* Cancel button — GYM-143 : uniquement pour les créneaux futurs (non commencés) */}
                  {getDisplayStatus(slot) === 'scheduled' && (
                    <Button
                      variant="ghost"
                      className="flex-1 text-orange-500 hover:bg-orange-50 hover:text-orange-600"
                      onClick={() => onCancel(slot)}
                    >
                      <XCircle className="h-4 w-4" />
                      {t('planning.cancel_slot')}
                    </Button>
                  )}

                  {/* Delete button — only if 0 members */}
                  <div className="group relative flex-1">
                    <Button
                      variant="ghost"
                      className="w-full text-red-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                      disabled={!canDelete}
                      onClick={() => onDelete(slot)}
                    >
                      <Trash2 className="h-4 w-4" />
                      {t('slots.permanently_delete')}
                    </Button>
                    {!canDelete && (
                      <div className="invisible absolute bottom-full left-1/2 z-10 mb-2 w-56 -translate-x-1/2 rounded-lg bg-dark px-3 py-2 font-body text-xs text-white shadow-lg group-hover:visible">
                        {t('slots.permanently_delete_disabled', { count: slot.booked })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </aside>
    </>
  )
}
