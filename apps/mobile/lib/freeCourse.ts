// GYM-435 — logique pure du cours gratuit (app membre). Aucune couleur en dur : tout vient
// des jetons du thème de la salle.
import { AA_TEXT, contrastRatio, melange, parseHex, toHex } from './theme/contrast'
import type { ThemeTokens } from './theme/resolveTheme'
import type { DisplayStatus } from '../utils/slotStatus'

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

/** Fond de l'encart « Ce cours est offert », posé sur la PAGE de la fiche (`tokens.page`).
 *
 *  ⚠️ `page` ET `onSurface`, PAS `background` ET `onBackground`. `background` porte la
 *  bande d'en-tête (sombre chez Dopamine) et `onBackground` n'est garanti que sur elle :
 *  fondre l'accent dedans donnerait un bloc sombre sur une page claire. `onSurface` est
 *  l'encre garantie sur `surface` et `page` (resolveTheme).
 *
 *  L'accent est dilué à 15 % dans la page ; si `onSurface` n'y tient plus 4,5:1, ou si une
 *  couleur est illisible, repli sur la carte (`surface` + `onSurface`). */
export function freeNoticeColors(
  tokens: Pick<ThemeTokens, 'accent' | 'page' | 'surface' | 'onSurface'>,
): { background: string; ink: string } {
  const repli = { background: tokens.surface, ink: tokens.onSurface }
  const accent = parseHex(tokens.accent)
  const fond = parseHex(tokens.page)
  const encre = parseHex(tokens.onSurface)
  if (!accent || !fond || !encre) return repli
  const melangee = melange(accent, fond, 0.15)
  if (contrastRatio(encre, melangee) >= AA_TEXT) {
    return { background: toHex(melangee), ink: tokens.onSurface }
  }
  return repli
}

/** GYM-435 (retours staging) — la pastille « GRATUIT » et le bouton info ne s'affichent que
 *  sur un cours gratuit NON terminé : un cours passé n'a plus rien à expliquer. Seule
 *  exception voulue : l'historique des réservations, qui montre le caractère gratuit
 *  d'un cours passé. */
export function showFreeBadge(isFree: boolean, displayStatus: DisplayStatus): boolean {
  return isFree && displayStatus !== 'completed'
}

/** Carte groupée « Accès libre » : pastille si l'activité est gratuite et qu'au moins un
 *  créneau du jour n'est pas terminé. */
export function showFreeBadgeOnGroup(isFree: boolean, statuses: DisplayStatus[]): boolean {
  return statuses.some((st) => showFreeBadge(isFree, st))
}
