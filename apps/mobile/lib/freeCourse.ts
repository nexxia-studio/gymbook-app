// GYM-435 — logique pure du cours gratuit (app membre). Aucune couleur en dur : tout vient
// des jetons du thème de la salle.
import { AA_TEXT, contrastRatio, melange, parseHex, toHex } from './theme/contrast'
import type { ThemeTokens } from './theme/resolveTheme'

/** Gratuit seulement si `is_free === true` : clé absente (base sans la colonne), null ou
 *  chaîne → payant. */
export function isFreeActivity(act: { is_free?: unknown } | null | undefined): boolean {
  return act?.is_free === true
}

/** La suspension ne s'applique pas à un cours gratuit tant qu'elle est en cours. */
export function suspensionWaived(
  isFree: boolean,
  suspendedUntil: string | null | undefined,
  now: Date,
): boolean {
  if (!isFree || !suspendedUntil) return false
  const t = Date.parse(suspendedUntil)
  return Number.isFinite(t) && t > now.getTime()
}

/** Fond de l'encart « Ce cours est offert » : l'accent dilué dans le fond ; repli sur la
 *  surface si l'encre ne tient pas AA ou si une couleur est illisible. */
export function freeNoticeColors(
  tokens: Pick<ThemeTokens, 'accent' | 'background' | 'surface' | 'onBackground'>,
): { background: string; ink: string } {
  const repli = { background: tokens.surface, ink: tokens.onBackground }
  const accent = parseHex(tokens.accent)
  const fond = parseHex(tokens.background)
  const encre = parseHex(tokens.onBackground)
  if (!accent || !fond || !encre) return repli
  const melangee = melange(accent, fond, 0.15)
  if (contrastRatio(encre, melangee) >= AA_TEXT) {
    return { background: toHex(melangee), ink: tokens.onBackground }
  }
  return repli
}
