import { useTranslation } from 'react-i18next'

interface Props {
  checked: boolean
  onChange: (checked: boolean) => void
  /** Vrai quand la case diffère de la valeur enregistrée (activité existante). */
  showToggleWarning: boolean
}

/** GYM-428 — case « Cours gratuit (0 crédit) » et avertissement de bascule (Q4). */
export function ActivityFreeField({ checked, onChange, showToggleWarning }: Props) {
  const { t } = useTranslation()
  return (
    <div>
      <label className="flex items-start gap-3 rounded-xl border border-border p-4">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded accent-accent"
        />
        <span>
          <span className="block font-body text-sm font-medium text-dark">{t('activities.is_free')}</span>
          <span className="mt-0.5 block font-body text-xs text-muted">{t('activities.is_free_hint')}</span>
        </span>
      </label>
      {showToggleWarning && (
        <p role="alert" className="mt-2 rounded-xl bg-amber-50 p-3 font-body text-xs text-amber-800">
          {t('activities.is_free_warning')}
        </p>
      )}
    </div>
  )
}
