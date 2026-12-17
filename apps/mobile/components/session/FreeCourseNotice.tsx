// GYM-435 (variante D) — encart « Ce cours est offert » de la fiche du cours.
// Couleurs : freeNoticeColors (accent dilué dans la page, encre onSurface, repli sur la carte).
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Info } from 'lucide-react-native'
import { useTheme } from '../../lib/theme/ThemeProvider'
import { freeNoticeColors } from '../../lib/freeCourse'

interface FreeCourseNoticeProps {
  /** Membre suspendu : la suspension ne s'applique pas à ce cours (lui seul voit la ligne). */
  showSuspensionWaived?: boolean
}

export function FreeCourseNotice({ showSuspensionWaived = false }: FreeCourseNoticeProps) {
  const { t } = useTranslation()
  const { tokens } = useTheme()
  const { background, ink } = freeNoticeColors(tokens)

  return (
    <View
      className="mx-5 mb-2 flex-row gap-3"
      style={{ backgroundColor: background, borderRadius: 14, padding: 14 }}
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Info size={20} color={ink} />
      </View>
      <View className="flex-1">
        <Text className="font-dmsans-bold" style={{ color: ink, fontSize: 15 }}>
          {t('free_course.notice_title')}
        </Text>
        <Text className="mt-1 font-dmsans" style={{ color: ink, fontSize: 14 }}>
          {t('free_course.notice_body')}
        </Text>
        {showSuspensionWaived ? (
          <Text className="mt-2 font-dmsans-bold" style={{ color: ink, fontSize: 14 }}>
            {t('free_course.suspension_waived')}
          </Text>
        ) : null}
      </View>
    </View>
  )
}
