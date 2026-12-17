// GYM-435 (variante C) — pastille « GRATUIT » d'un cours offert.
// Fond `accent`, encre `onAccent` : la paire est garantie à 4,5:1 par resolveTheme.
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../../lib/theme/ThemeProvider'

interface FreeBadgeProps {
  size?: 'sm' | 'md'
}

export function FreeBadge({ size = 'sm' }: FreeBadgeProps) {
  const { t } = useTranslation()
  const { tokens } = useTheme()
  const md = size === 'md'

  return (
    <View
      accessible
      accessibilityLabel={t('free_course.badge_a11y')}
      className="self-start rounded-full"
      style={{
        backgroundColor: tokens.accent,
        paddingVertical: md ? 4 : 3,
        paddingHorizontal: md ? 10 : 9,
      }}
    >
      <Text
        className="font-dmsans-bold"
        style={{ color: tokens.onAccent, fontSize: md ? 11 : 10, letterSpacing: 0.6 }}
      >
        {t('free_course.badge')}
      </Text>
    </View>
  )
}
