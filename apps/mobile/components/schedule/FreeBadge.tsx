// GYM-435 (variante C) — pastille « GRATUIT » d'un cours offert.
// Fond `accent`, encre `onAccent` : la paire est garantie à 4,5:1 par resolveTheme.
// Dimensions dans lib/slotCardLayout : le test des largeurs les relit.
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../../lib/theme/ThemeProvider'
import { FREE_BADGE } from '../../lib/slotCardLayout'

interface FreeBadgeProps {
  size?: 'sm' | 'md'
}

export function FreeBadge({ size = 'sm' }: FreeBadgeProps) {
  const { t } = useTranslation()
  const { tokens } = useTheme()
  const dims = FREE_BADGE[size]

  return (
    <View
      accessible
      accessibilityLabel={t('free_course.badge_a11y')}
      className="rounded-full"
      style={{
        // Pas d'`alignSelf` : dans une ligne, la pastille suit le centrage de la ligne ; dans
        // une colonne, l'appelant pose `items-start` pour qu'elle ne s'étire pas.
        // La pastille ne rétrécit jamais : c'est le titre qui cède la place.
        flexShrink: 0,
        backgroundColor: tokens.accent,
        paddingVertical: dims.paddingY,
        paddingHorizontal: dims.paddingX,
      }}
    >
      <Text
        className="font-dmsans-bold"
        numberOfLines={1}
        style={{ color: tokens.onAccent, fontSize: dims.fontSize, letterSpacing: FREE_BADGE.letterSpacing }}
      >
        {t('free_course.badge')}
      </Text>
    </View>
  )
}
