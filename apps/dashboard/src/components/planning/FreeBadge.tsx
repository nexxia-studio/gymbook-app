import { useTranslation } from 'react-i18next'

/** GYM-428 — repère « Gratuit » d'un créneau (mêmes couleurs que le badge de statut du tiroir). */
export function FreeBadge({ isFree, compact }: { isFree?: boolean; compact?: boolean }) {
  const { t } = useTranslation()
  if (!isFree) return null
  return (
    <span
      className={`inline-flex items-center rounded bg-accent-dim/15 px-1 py-0.5 font-semibold text-accent-dim ${compact ? 'text-[7px]' : 'text-[9px]'}`}
    >
      {t('planning.free_badge')}
    </span>
  )
}
