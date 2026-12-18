import { memo } from 'react'
import { useBookingStore } from '../../stores/useBookingStore'
import { SlotListCard } from './SlotListCard'
import type { ScheduleSlot } from '../../hooks/useSchedule'

interface ScheduleSlotRowProps {
  slot: ScheduleSlot
  onToggleFavorite: (slot: ScheduleSlot) => void
  onPress: (slot: ScheduleSlot) => void
  onInfoPress: () => void
}

/**
 * GYM-441 — une carte du planning, abonnée à SON état de favori.
 *
 * Le planning rend toute sa liste (lib/scheduleList). Si l'écran lisait les favoris, un
 * appui sur un cœur redessinait la liste entière (350 cellules chez Dopamine). Ici, seul le
 * booléen de CETTE carte est lu : un favori ne redessine que les cartes dont il change
 * l'état (le même cours, les autres semaines).
 */
export const ScheduleSlotRow = memo(function ScheduleSlotRow({ slot, onToggleFavorite, onPress, onInfoPress }: ScheduleSlotRowProps) {
  // `isFavorite` lit l'état courant du store, celui que zustand vient de publier ; le
  // booléen rendu ne change qu'à l'ajout ou au retrait de CE motif de favori.
  const isFavorite = useBookingStore((s) => s.isFavorite({ activityId: slot.activityId, startsAt: slot.startsAt }))
  return (
    <SlotListCard
      slot={slot}
      isFavorite={isFavorite}
      onToggleFavorite={onToggleFavorite}
      onPress={onPress}
      onInfoPress={onInfoPress}
    />
  )
})
