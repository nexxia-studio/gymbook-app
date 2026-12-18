import { memo } from 'react'
import { View, Text, TouchableOpacity } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Heart, ChevronRight, Info } from 'lucide-react-native'
import { resolveActivityIcon } from '../../lib/activityIcons'
import { useTheme } from '../../lib/theme/ThemeProvider'
import { SEMANTIC } from '../../lib/theme/semantic'
import { CapacityBadge } from '../home/CapacityBadge'
import { FreeBadge } from './FreeBadge'
import { getDisplayStatus } from '../../utils/slotStatus'
import { SLOT_CARD } from '../../lib/slotCardLayout'
import { showFreeBadge } from '../../lib/freeCourse'
import type { ScheduleSlot } from '../../hooks/useSchedule'

interface SlotListCardProps {
  slot: ScheduleSlot
  isFavorite: boolean
  /**
   * GYM-441 — rappels qui reçoivent le créneau, STABLES chez l'appelant (`useCallback`) :
   * une fermeture par carte casserait `memo` et redessinerait toute la liste du planning.
   */
  onToggleFavorite: (slot: ScheduleSlot) => void
  onPress: (slot: ScheduleSlot) => void
  /** GYM-435 — ouvre le panneau d'explication d'un cours gratuit. */
  onInfoPress: () => void
}

/**
 * GYM-441 — MÉMORISÉE. Le planning rend toute sa liste (lib/scheduleList) : un nouveau rendu
 * de l'écran (lot de cartes, rechargement, favori) ne doit pas redessiner les 350 cartes
 * déjà montées. Cela tient à deux conditions : un rechargement rend le MÊME objet pour un
 * cours inchangé (lib/scheduleReuse), et le favori arrive par `ScheduleSlotRow`, abonné à
 * la seule carte concernée.
 */
export const SlotListCard = memo(function SlotListCard({ slot, isFavorite, onToggleFavorite, onPress, onInfoPress }: SlotListCardProps) {
  const { t } = useTranslation()
  const { tokens } = useTheme()

  // ⚠️ TABLE DESCENDUE DANS LE COMPOSANT : hors de lui elle ne pouvait pas lire le thème.
  // GYM-286 — `bg-gray-400` #9CA3AF reste : gris de la palette Tailwind, hors des huit
  // gris d'A-6, et aucun jeton ne le vaut.
  // ⚠️ `SEMANTIC.onSignal` ET NON `tokens.onBackground` : l'encre est posée sur une
  // pastille de SIGNAL, dont la couleur ne bouge pas. Chez une salle claire,
  // `onBackground` vaut une encre SOMBRE — illisible sur le vert comme sur le rouge.
  const STATUS_STYLES: Record<string, { bg: string; text: string }> = {
    in_progress: { bg: SEMANTIC.success, text: SEMANTIC.onSignal },
    completed: { bg: '#9CA3AF', text: SEMANTIC.onSignal },
    cancelled: { bg: SEMANTIC.danger, text: SEMANTIC.onSignal },
  }
  // GYM-220 — icône choisie par le gérant (activities.icon), plus déduite du nom.
  const Icon = resolveActivityIcon(slot.icon)
  const displayStatus = getDisplayStatus(slot)
  // GYM-435 (retours staging) — un cours terminé n'a plus rien à expliquer : ni pastille
  // « GRATUIT » ni bouton info.
  const showFree = showFreeBadge(slot.isFree, displayStatus)
  const hasStatus = displayStatus !== 'scheduled' && STATUS_STYLES[displayStatus] !== undefined

  return (
    <TouchableOpacity
      onPress={() => onPress(slot)}
      activeOpacity={0.7}
      className="mb-2 flex-row items-center overflow-hidden rounded-2xl"
      style={{ backgroundColor: tokens.surface }}
      // GYM-435 — VoiceOver regroupe la carte touchable en UN élément : le bouton info
      // imbriqué n'y est pas atteignable. On l'expose donc aussi en action de la carte.
      // Cours payant : props absentes, carte inchangée.
      accessibilityActions={showFree
        ? [{ name: 'activate' }, { name: 'info', label: t('free_course.info_a11y') }]
        : undefined}
      onAccessibilityAction={showFree
        ? (e) => { if (e.nativeEvent.actionName === 'info') onInfoPress(); else onPress(slot) }
        : undefined}
    >
      {/* Color band */}
      <View className="self-stretch" style={{ width: SLOT_CARD.band, backgroundColor: slot.color }} />

      {/* Time */}
      <View className="items-center justify-center py-4" style={{ width: SLOT_CARD.timeColumn }}>
        <Text style={{ fontFamily: 'BarlowCondensed_900Black', fontSize: 20, color: tokens.onSurface }}>
          {slot.time}
        </Text>
        <Text className="font-dmsans text-[11px]" style={{ color: tokens.onBackgroundMuted }}>
          {slot.endTime}
        </Text>
      </View>

      {/* Activity + Coach + pastilles */}
      {/* GYM-435 (retours staging, option 3 validée le 17/12). Le titre est SEUL sur sa ligne,
          en `flexShrink: 1` (deux lignes au plus, puis « … »). En dessous : le coach, puis une
          ligne de pastilles qui passe à la ligne si besoin (flexWrap) au lieu de chevaucher.
          - Cours gratuit non terminé : « GRATUIT », puis les places, puis l'état éventuel.
          - Autres cours : l'état seul (les places restent à droite).
          Correctif à part, toutes cartes : l'état (« Terminé », « En cours », « Annulé ») a
          quitté la ligne du titre, où il chevauchait le cœur en prod sur un titre long. */}
      <View className="flex-1 py-3" style={{ minWidth: 0 }}>
        <View className="flex-row items-center" style={{ gap: SLOT_CARD.titleGap }}>
          <Icon size={SLOT_CARD.icon} color={tokens.onSurface} />
          <Text
            className="font-dmsans-bold text-[15px]"
            numberOfLines={2}
            style={{ color: tokens.onSurface, flexShrink: 1 }}
          >
            {slot.activity}
          </Text>
        </View>
        {/* GYM-229 — une activité en accès libre (Open Gym) n'a pas de coach.
          Masquer la ligne plutôt que rendre une chaîne vide, qui laisserait un blanc
          dans la mise en page. Ternaire explicite vers `null` et non `coach && …` :
          en React Native, une chaîne vide rendue hors d'un <Text> déclenche un
          avertissement « text strings must be rendered within a <Text> ». */}
        {slot.coach ? (
          <Text className="mt-0.5 font-dmsans text-[13px]" numberOfLines={1} style={{ color: tokens.onSurfaceSecondary }}>
            {slot.coach}
          </Text>
        ) : null}
        {showFree || hasStatus ? (
          <View
            className="flex-row flex-wrap items-center"
            style={{ marginTop: SLOT_CARD.badgesMarginTop, gap: SLOT_CARD.badgesGap }}
          >
            {showFree ? <FreeBadge size="sm" /> : null}
            {showFree ? <CapacityBadge booked={slot.booked} capacity={slot.capacity} /> : null}
            {hasStatus ? (
              <View
                className="rounded-full py-0.5"
                style={{ backgroundColor: STATUS_STYLES[displayStatus].bg, paddingHorizontal: SLOT_CARD.statusPaddingX }}
              >
                <Text
                  className="font-dmsans-bold"
                  numberOfLines={1}
                  style={{ color: STATUS_STYLES[displayStatus].text, fontSize: SLOT_CARD.statusFontSize }}
                >
                  {t(`planning.status.${displayStatus}`)}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      {/* Right: [places, sauf cours gratuit] + info + fav + chevron. Colonne qui ne rétrécit
          jamais ; ses largeurs sont vérifiées par tests/largeursCartes.test.ts. */}
      <View
        className="flex-row items-center"
        style={{ gap: SLOT_CARD.rightGap, paddingRight: SLOT_CARD.rightPadding, flexShrink: 0 }}
      >
        {showFree ? null : <CapacityBadge booked={slot.booked} capacity={slot.capacity} />}

        {/* GYM-435 — bouton info, cours gratuit non terminé seulement. Le TouchableOpacity interne capte le
            toucher : il n'ouvre pas la fiche (même mécanisme que le coeur des favoris). */}
        {showFree ? (
          <TouchableOpacity
            onPress={onInfoPress}
            accessibilityRole="button"
            accessibilityLabel={t('free_course.info_a11y')}
            className="items-center justify-center"
            style={{ minWidth: SLOT_CARD.infoTouch, minHeight: SLOT_CARD.infoTouch }}
          >
            {/* `onSurface` : la carte est sur `surface` ; `onBackground` n'est garanti que sur la
                bande (chez Dopamine : blanc sur carte blanche). */}
            <Info size={20} color={tokens.onSurface} />
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity onPress={() => onToggleFavorite(slot)} hitSlop={8}>
          <Heart
            size={SLOT_CARD.heart}
            color={isFavorite ? SEMANTIC.danger : tokens.onBackgroundMuted}
            fill={isFavorite ? SEMANTIC.danger : 'none'}
          />
        </TouchableOpacity>

        <ChevronRight size={SLOT_CARD.chevron} color={tokens.onBackgroundMuted} />
      </View>
    </TouchableOpacity>
  )
})
