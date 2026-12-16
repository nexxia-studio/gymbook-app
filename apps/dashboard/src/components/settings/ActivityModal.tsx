import { useState, useEffect, useRef, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { MediaUpload } from '@/components/ui/MediaUpload'
import { useAuthStore } from '@/stores/useAuthStore'
import { ActivityIcon, ICON_NAMES, ACTIVITY_COLORS } from './ActivityIcon'
import { ActivityFreeField } from './ActivityFreeField'
import { freeToggleChanged } from '@/lib/activityFree'
import type { ActivityItem, ActivityFormData } from '@/types/activity'

interface ActivityModalProps {
  open: boolean
  onClose: () => void
  onSubmit: (data: ActivityFormData) => void
  editActivity?: ActivityItem | null
  slugify: (text: string) => string
  /**
   * GYM-215 — persiste `image_url` TOUT DE SUITE, hors du formulaire. Absent en création :
   * le chemin de stockage contient l'identifiant de l'activité, qui n'existe pas encore.
   */
  onImageChange?: (id: string, url: string | null) => Promise<{ error?: string }>
}

const DURATION_PRESETS = [20, 45, 60, 90]

type FormErrors = Partial<Record<keyof ActivityFormData, string>>

export function ActivityModal({ open, onClose, onSubmit, editActivity, slugify, onImageChange }: ActivityModalProps) {
  const { t } = useTranslation()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const gymId = useAuthStore((s) => s.gym_id)
  const isEdit = !!editActivity
  // L'image ne passe PAS par `form` : elle se persiste à l'envoi. Cet état ne sert qu'à
  // rafraîchir l'aperçu sans attendre le rechargement de la liste.
  const [imageUrl, setImageUrl] = useState<string | null>(null)

  const [form, setForm] = useState<ActivityFormData>({
    name: '',
    slug: '',
    description: '',
    durationMin: 60,
    defaultCapacity: 16,
    level: 'all',
    icon: 'Dumbbell',
    color: '#4ECDC4',
    requiresMedicalCheck: false,
    // GYM-229 — coché par défaut : l'immense majorité des cours ont un coach, et c'est
    // le comportement historique. Décocher est la décision, pas cocher.
    requiresCoach: true,
    hiddenInPlanning: false,
    // GYM-231 — 0 par défaut : capacité DURE, comportement historique. Ouvrir une marge
    // est la décision du gérant, la fermer n'en est pas une.
    maxOverbook: 0,
    // GYM-428 — décoché par défaut : un cours est payant tant que le gérant n'en décide pas autrement.
    isFree: false,
  })
  const [errors, setErrors] = useState<FormErrors>({})
  const [slugManual, setSlugManual] = useState(false)

  useEffect(() => {
    if (!open) return
    setImageUrl(editActivity?.imageUrl ?? null)
    if (editActivity) {
      setForm({
        name: editActivity.name,
        slug: editActivity.slug,
        description: editActivity.description,
        durationMin: editActivity.durationMin,
        defaultCapacity: editActivity.defaultCapacity,
        level: editActivity.level,
        icon: editActivity.icon,
        color: editActivity.color,
        requiresMedicalCheck: editActivity.requiresMedicalCheck,
        requiresCoach: editActivity.requiresCoach,
        hiddenInPlanning: editActivity.hiddenInPlanning,
        maxOverbook: editActivity.maxOverbook,
        isFree: editActivity.isFree,
      })
      setSlugManual(true)
    } else {
      setForm({
        name: '', slug: '', description: '', durationMin: 60,
        defaultCapacity: 16, level: 'all', icon: 'Dumbbell',
        color: '#4ECDC4', requiresMedicalCheck: false, requiresCoach: true, hiddenInPlanning: false,
        maxOverbook: 0, isFree: false,
      })
      setSlugManual(false)
    }
    setErrors({})
  }, [open, editActivity])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  function handleNameChange(value: string) {
    setForm((f) => ({
      ...f,
      name: value,
      slug: slugManual ? f.slug : slugify(value),
    }))
  }

  function validate(): boolean {
    const e: FormErrors = {}
    if (!form.name.trim()) e.name = t('activities.validation.name_required')
    if (!form.slug.trim()) e.slug = t('activities.validation.slug_required')
    if (form.durationMin < 5) e.durationMin = t('activities.validation.duration_min')
    if (form.defaultCapacity < 1) e.defaultCapacity = t('activities.validation.capacity_min')
    if (form.defaultCapacity > 100) e.defaultCapacity = t('activities.validation.capacity_max')
    // GYM-231 — mêmes bornes que le CHECK en base (0..20). Les rejouer ici n'est pas une
    // duplication de règle : c'est refuser AVANT l'aller-retour serveur, où la violation
    // reviendrait en erreur PostgREST brute, illisible pour un gérant.
    if (form.maxOverbook < 0) e.maxOverbook = t('activities.validation.overbook_min')
    if (form.maxOverbook > 20) e.maxOverbook = t('activities.validation.overbook_max')
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function handleSubmit(ev: FormEvent) {
    ev.preventDefault()
    if (!validate()) return
    onSubmit(form)
  }

  const selectClass = 'w-full rounded-xl border border-border bg-card px-4 py-3 font-body text-sm text-dark outline-none transition-colors focus:border-dark'
  const labelClass = 'font-body text-sm font-medium text-dark'
  const errClass = 'text-xs text-red-500 mt-1'

  return (
    <dialog
      ref={dialogRef}
      onCancel={onClose}
      className="m-0 h-full w-full max-w-none bg-transparent p-0 backdrop:bg-black/40 md:m-auto md:h-auto md:max-w-[560px] md:rounded-2xl"
    >
      <div className="flex h-full flex-col bg-card md:h-auto md:max-h-[90vh] md:rounded-2xl md:shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border p-5">
          <h2 className="font-display text-xl font-black tracking-tight text-dark">
            {isEdit ? t('activities.edit_title') : t('activities.create_title')}
          </h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-dark/5">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5">
          <div className="flex flex-col gap-5">
            {/* Name */}
            <div>
              <label className={labelClass}>{t('activities.name')}</label>
              <input
                value={form.name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder={t('activities.name_placeholder')}
                className={selectClass}
                required
              />
              {errors.name && <p className={errClass}>{errors.name}</p>}
            </div>

            {/* Slug */}
            <div>
              <label className={labelClass}>{t('activities.slug')}</label>
              <input
                value={form.slug}
                onChange={(e) => { setSlugManual(true); setForm((f) => ({ ...f, slug: e.target.value })) }}
                className={`${selectClass} font-mono text-xs`}
              />
              {errors.slug && <p className={errClass}>{errors.slug}</p>}
            </div>

            {/* Description */}
            <div>
              <label className={labelClass}>{t('activities.description')}</label>
              <textarea
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value.slice(0, 500) }))}
                placeholder={t('activities.description_placeholder')}
                rows={3}
                className={`${selectClass} resize-none`}
              />
              <p className="mt-1 text-right font-body text-[10px] text-muted">{form.description.length}/500</p>
            </div>

            {/* 🔴 GYM-215 — L'IMAGE DU COURS, LE CHAÎNON QUI MANQUAIT.
                `activities.image_url` existe depuis l'origine et le mobile la consomme
                depuis GYM-216 — mais AUCUNE interface ne l'écrivait. Mesuré en staging le
                28/08 : 5 activités, image renseignée sur ZÉRO. Le repli aux initiales était
                donc ce que voyaient TOUS les membres, sur TOUTES les activités, sans
                qu'aucun gérant puisse y changer quoi que ce soit. */}
            {isEdit && editActivity && onImageChange ? (
              <MediaUpload
                label={t('activities.image_label')}
                value={imageUrl ?? ''}
                onChange={async (url) => {
                  const res = await onImageChange(editActivity.id, url)
                  // ⚠️ ON NE MET L'APERÇU À JOUR QUE SI LA BASE A ACCEPTÉ. L'inverse — poser
                  // l'aperçu puis écrire — montrerait une image que la base ne connaît pas :
                  // le faux succès que GYM-204 et GYM-219 ont déjà coûté deux fois.
                  if (!res.error) setImageUrl(url)
                }}
                path={`${gymId ?? ''}/activities/${editActivity.id}`}
                recommendation={t('activities.image_reco')}
                aspect="aspect-[16/9]"
                previewClassName="bg-dark/5"
                disabled={!gymId}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-[#E8E6E0] p-4">
                <p className="font-body text-sm font-medium text-dark">{t('activities.image_label')}</p>
                <p className="mt-1 font-body text-xs text-dark/40">{t('activities.image_after_save')}</p>
              </div>
            )}

            {/* Duration + presets */}
            <div>
              <label className={labelClass}>{t('activities.duration')}</label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="number"
                  value={form.durationMin}
                  min={5}
                  max={300}
                  onChange={(e) => setForm((f) => ({ ...f, durationMin: Number(e.target.value) }))}
                  className={`${selectClass} w-24`}
                />
                {DURATION_PRESETS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, durationMin: d }))}
                    className={`rounded-lg px-3 py-2 font-body text-xs font-medium transition-colors ${
                      form.durationMin === d ? 'bg-accent text-[#17102E]' : 'bg-dark/5 text-muted hover:bg-dark/10'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
              {errors.durationMin && <p className={errClass}>{errors.durationMin}</p>}
            </div>

            {/* Capacity */}
            <div>
              <label className={labelClass}>{t('activities.capacity')}</label>
              <input
                type="number"
                value={form.defaultCapacity}
                min={1}
                max={100}
                onChange={(e) => setForm((f) => ({ ...f, defaultCapacity: Number(e.target.value) }))}
                className={`${selectClass} w-32`}
              />
              {errors.defaultCapacity && <p className={errClass}>{errors.defaultCapacity}</p>}
            </div>

            {/* Level */}
            <div>
              <label className={labelClass}>{t('activities.level')}</label>
              <select
                value={form.level}
                onChange={(e) => setForm((f) => ({ ...f, level: e.target.value }))}
                className={selectClass}
              >
                <option value="all">{t('activities.level_all')}</option>
                <option value="beginner">{t('activities.level_beginner')}</option>
                <option value="intermediate">{t('activities.level_intermediate')}</option>
                <option value="advanced">{t('activities.level_advanced')}</option>
              </select>
            </div>

            {/* Icon picker */}
            <div>
              <label className={labelClass}>{t('activities.icon')}</label>
              <div className="mt-2 grid grid-cols-6 gap-2">
                {ICON_NAMES.map((iconName) => (
                  <button
                    key={iconName}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, icon: iconName }))}
                    className={`flex h-12 items-center justify-center rounded-xl transition-all ${
                      form.icon === iconName
                        ? 'border-2 border-accent-dim bg-accent-dim/10'
                        : 'border border-border bg-card hover:bg-dark/5'
                    }`}
                  >
                    <ActivityIcon name={iconName} className="h-5 w-5 text-dark" />
                  </button>
                ))}
              </div>
            </div>

            {/* Color picker */}
            <div>
              <label className={labelClass}>{t('activities.color')}</label>
              <div className="mt-2 flex flex-wrap gap-2">
                {ACTIVITY_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, color: c }))}
                    className={`h-8 w-8 rounded-full transition-all ${
                      form.color === c ? 'ring-2 ring-dark ring-offset-2' : 'hover:scale-110'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            {/* Medical check */}
            <label className="flex items-center gap-3 rounded-xl border border-border p-4">
              <input
                type="checkbox"
                checked={form.requiresMedicalCheck}
                onChange={(e) => setForm((f) => ({ ...f, requiresMedicalCheck: e.target.checked }))}
                className="h-4 w-4 rounded accent-accent"
              />
              <span className={labelClass}>{t('activities.medical_check')}</span>
            </label>

            {/* GYM-229 — encadrement.
                Demande de Nico : l'Open Gym est en accès libre par badge de 7 h à 22 h,
                sans coach sur place. Sans cette case, poser un tel créneau obligerait à
                désigner un coach qui ne sera pas là — donnée fausse, affichée au membre.
                Le texte d'aide dit QUAND décocher, pas ce que fait la case : « requires
                a coach » n'apprend rien à un gérant qui a l'Open Gym sous les yeux. */}
            <label className="flex items-start gap-3 rounded-xl border border-border p-4">
              <input
                type="checkbox"
                checked={form.requiresCoach}
                onChange={(e) => setForm((f) => ({ ...f, requiresCoach: e.target.checked }))}
                className="mt-0.5 h-4 w-4 rounded accent-accent"
              />
              <span>
                <span className={`${labelClass} block`}>{t('activities.requires_coach')}</span>
                <span className="mt-0.5 block font-body text-xs text-muted">
                  {t('activities.requires_coach_hint')}
                </span>
              </span>
            </label>

            {/* GYM-428 — cours gratuit. Avertissement (Q4) quand on bascule une activité
                existante : lecture en direct de is_free, rien n'est recalculé. */}
            <ActivityFreeField
              checked={form.isFree}
              onChange={(v) => setForm((f) => ({ ...f, isFree: v }))}
              showToggleWarning={freeToggleChanged(editActivity?.isFree ?? false, form.isFree, isEdit)}
            />

            {/* GYM-228 — 🔴 CETTE CASE MANQUAIT À L'ÉCRAN. L'état du formulaire portait
                `hiddenInPlanning`, le payload l'envoyait, l'écriture réussissait — mais rien
                ne permettait de le cocher. La valeur restait donc à `false` et était
                fidèlement enregistrée à `false`. Un champ correct de bout en bout, sauf là
                où on le manipule.

                Confort de lecture du planning GÉRANT : l'activité reste visible côté membre
                et reste réservable. Ce n'est jamais une règle métier. */}
            <label className="flex items-start gap-3 rounded-xl border border-border p-4">
              <input
                type="checkbox"
                checked={form.hiddenInPlanning}
                onChange={(e) => setForm((f) => ({ ...f, hiddenInPlanning: e.target.checked }))}
                className="mt-0.5 h-4 w-4 rounded accent-accent"
              />
              <span>
                <span className={`${labelClass} block`}>{t('activities.hidden_in_planning')}</span>
                <span className="mt-0.5 block font-body text-xs text-muted">
                  {t('activities.hidden_in_planning_hint')}
                </span>
              </span>
            </label>

            {/* GYM-231 — marge de dépassement, PAR ACTIVITÉ.
                Demande d'Antoine (12/08) : pouvoir forcer 1-2-3 places. Le réglage vit ici
                et pas dans les paramètres de la salle parce que forcer sur un cours
                collectif (place au sol, sécurité, un coach pour 15 au lieu de 12) et forcer
                sur l'Open Gym (accès libre, sans encadrement) ne sont pas le même geste.

                0 = capacité dure. Le texte d'aide dit CE QUE ÇA AUTORISE et POUR QUI — un
                gérant doit comprendre sans lire de doc que ça n'ouvre rien du côté membre.

                ⚠️ Champ posé DANS LE JSX, pas seulement dans l'état : c'est exactement ce
                qui manquait à la case ci-dessus (GYM-228), où tout était correct de bout en
                bout SAUF l'endroit où on la manipule. */}
            <div className="rounded-xl border border-border p-4">
              <label className={`${labelClass} block`} htmlFor="activity-max-overbook">
                {t('activities.max_overbook')}
              </label>
              <p className="mt-0.5 font-body text-xs text-muted">
                {t('activities.max_overbook_hint')}
              </p>
              <input
                id="activity-max-overbook"
                type="number"
                value={form.maxOverbook}
                min={0}
                max={20}
                onChange={(e) => setForm((f) => ({ ...f, maxOverbook: Number(e.target.value) }))}
                className={`${selectClass} mt-2 w-32`}
              />
              {errors.maxOverbook && <p className={errClass}>{errors.maxOverbook}</p>}
              {form.maxOverbook > 0 && (
                <p className="mt-2 font-body text-xs text-amber-700">
                  {t('activities.max_overbook_active', { count: form.maxOverbook })}
                </p>
              )}
            </div>
          </div>
        </form>

        {/* Footer */}
        <div className="flex justify-end gap-3 border-t border-border p-5">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="button" onClick={handleSubmit}>
            {isEdit ? t('common.save') : t('common.create')}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
