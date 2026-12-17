// GYM-435 (variante C) — panneau du bas qui explique ce qu'un cours gratuit change.
// Modèle exact de FilterSheet : même voile, même surface, fermeture par le fond et le retour Android.
import { View, Text, Modal, Pressable } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Check } from 'lucide-react-native'
import { useTheme } from '../../lib/theme/ThemeProvider'
import { Button } from '../ui/Button'
import { FreeBadge } from './FreeBadge'

interface FreeCourseSheetProps {
  visible: boolean
  onClose: () => void
}

const LINE_KEYS = [
  'free_course.sheet_line_credit',
  'free_course.sheet_line_open',
  'free_course.sheet_line_penalty',
] as const

export function FreeCourseSheet({ visible, onClose }: FreeCourseSheetProps) {
  const { t } = useTranslation()
  const { tokens } = useTheme()

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('common.close')}
        className="flex-1 bg-black/40"
      />
      {/* `bg-black/40` reste : un voile à 40 % n'est nommé par aucun jeton (comme FilterSheet). */}
      <View className="rounded-t-3xl pb-8" style={{ backgroundColor: tokens.page }}>
        <View className="items-center pt-3">
          <View className="h-1 w-10 rounded-full" style={{ backgroundColor: tokens.border }} />
        </View>

        <View className="px-5 pb-2 pt-4">
          <View className="flex-row flex-wrap items-center gap-2">
            <FreeBadge size="md" />
            <Text style={{ fontFamily: 'BarlowCondensed_900Black', fontSize: 22, color: tokens.onSurface }}>
              {t('free_course.sheet_title').toUpperCase()}
            </Text>
          </View>

          <View className="mt-4 gap-3">
            {LINE_KEYS.map((key) => (
              <View key={key} className="flex-row items-start gap-3">
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  className="pt-0.5"
                >
                  <Check size={18} color={tokens.onBackground} />
                </View>
                <Text className="flex-1 font-dmsans text-[15px]" style={{ color: tokens.onSurface }}>
                  {t(key)}
                </Text>
              </View>
            ))}
          </View>
        </View>

        <View className="px-5 pt-4">
          <Button title={t('free_course.sheet_ok')} onPress={onClose} />
        </View>
      </View>
    </Modal>
  )
}
