import { contrastRatio, melange, parseHex, prefersDarkInk, SEUIL_SURFACE, SEUIL_TEXTE, toHex } from '../theme/contrast'
import type { ThemeTokens } from '../theme/resolveTheme'

/**
 * GYM-391 (finition, option « fond teinté + trait + gras », décisions cockpit du 07/12) —
 * LA CARTE NON LUE.
 *
 * 🔴 PAS L'ACCENT BRUT. Le cockpit demandait l'accent « lisible sur la surface » du garde-fou
 * GYM-290. Ce jeton N'EXISTE PAS : `accent`, `accentDim` et `ramp` sont validés sur le fond
 * de page (`background`/`page`), jamais sur `surface`. Mesuré : le lime de Dopamine fait
 * 1,32:1 sur sa carte blanche. Repli décidé : l'ENCRE PRINCIPALE de la carte (`onSurface`),
 * qui tient 4,5:1 sur la surface par construction, donc ≥ 3:1 (WCAG 1.4.11) pour le trait.
 * La teinte part de la même encre : elle reste dans la famille de la carte.
 *
 * Texte d'une carte non lue : titre, corps ET date en `onSurface`. Le fond est donc mesuré
 * contre cette seule encre (≥ 4,5:1). Dosage selon la clarté de la CARTE, pas `tokens.mode` :
 * chez Dopamine le mode est sombre mais la carte blanche. Si l'encre ne tient plus, la
 * teinte recule par pas de 1 % ; sinon la surface nue. Banc : `tests/messagesNonLu.test.ts`.
 */
export const TEINTE_NON_LU = { claire: 0.08, sombre: 0.14 } as const

type CarteNonLue = Pick<ThemeTokens, 'surface' | 'onSurface'>

/** Le trait de 3 px : l'encre principale de la carte (aucun jeton d'accent n'est validé sur `surface`). */
export function traitNonLu(t: CarteNonLue): string {
  return t.onSurface
}

/** L'encre de TOUT le texte d'une carte non lue (titre, corps, date). */
export function encreNonLu(t: CarteNonLue): string {
  return t.onSurface
}

export function fondNonLu(t: CarteNonLue): string {
  const surface = parseHex(t.surface)
  const encre = parseHex(encreNonLu(t))
  const trait = parseHex(traitNonLu(t))
  if (!surface || !encre || !trait) return t.surface

  const depart = prefersDarkInk(surface) ? TEINTE_NON_LU.claire : TEINTE_NON_LU.sombre
  for (let pas = Math.round(depart * 100); pas > 0; pas--) {
    const fond = melange(encre, surface, pas / 100)
    // Le trait est aujourd'hui la même encre que le texte : sa condition est une garde, pour le
    // jour où il changerait d'encre (il doit alors tenir 3:1 sur ce fond).
    if (contrastRatio(encre, fond) >= SEUIL_TEXTE && contrastRatio(trait, fond) >= SEUIL_SURFACE) return toHex(fond)
  }
  return t.surface
}
