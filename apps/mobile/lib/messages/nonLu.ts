import { contrastRatio, melange, parseHex, prefersDarkInk, SEUIL_TEXTE, toHex } from '../theme/contrast'
import type { ThemeTokens } from '../theme/resolveTheme'

/**
 * GYM-391 (finition, option « fond teinté + trait + gras ») — LE FOND D'UNE CARTE NON LUE.
 *
 * L'accent de la salle, mélangé à la surface de la carte. Dosage selon la CARTE, pas selon
 * `tokens.mode` : chez Dopamine le mode est « sombre » (bande d'en-tête #111111) mais les
 * cartes sont blanches. Sur une carte sombre, 8 % d'accent ne se voit presque pas : la teinte
 * y est plus forte.
 *
 * 🔴 LE CONTRASTE EST MESURÉ, PAS ESTIMÉ. Le titre (`onSurface`), le corps et la date
 * (`onSurfaceSecondary`) sont posés sur ce fond : chacun doit tenir `SEUIL_TEXTE` (4,5:1).
 * Si une encre ne tient plus, la teinte recule par pas de 1 % ; si elle ne tient pas même sur
 * la surface nue, la carte garde la surface (le défaut n'est pas celui de ce fond). Banc :
 * `tests/messagesNonLu.test.ts`, sur Dopamine, Viniz clair et sombre, et des salles résolues.
 *
 * Aucune couleur littérale : tout dérive des jetons de la salle.
 */
export const TEINTE_NON_LU = { claire: 0.08, sombre: 0.14 } as const

export function fondNonLu(t: Pick<ThemeTokens, 'surface' | 'accent' | 'onSurface' | 'onSurfaceSecondary'>): string {
  const surface = parseHex(t.surface)
  const accent = parseHex(t.accent)
  const encres = [parseHex(t.onSurface), parseHex(t.onSurfaceSecondary)]
  if (!surface || !accent || encres.some((e) => !e)) return t.surface

  const depart = prefersDarkInk(surface) ? TEINTE_NON_LU.claire : TEINTE_NON_LU.sombre
  for (let pas = Math.round(depart * 100); pas > 0; pas--) {
    const fond = melange(accent, surface, pas / 100)
    if (encres.every((e) => contrastRatio(e!, fond) >= SEUIL_TEXTE)) return toHex(fond)
  }
  return t.surface
}
