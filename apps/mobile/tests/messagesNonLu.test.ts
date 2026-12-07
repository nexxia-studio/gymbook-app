// GYM-391 (finition) — carte NON LUE de l'écran Messages : fond teinté par l'accent, contraste mesuré.
//
//     cd apps/mobile && npx tsx tests/messagesNonLu.test.ts
//
// ⚠️ SCRIPT À CORPS DE MODULE, comme les autres tests de ce dossier.
//
// Mesure avec l'outil du design system (GYM-290, lib/theme/contrast.ts) : chaque encre de texte
// de la carte (titre `onSurface`, corps et date `onSurfaceSecondary`) doit tenir SEUIL_TEXTE
// (4,5:1) sur le fond non lu. Thèmes mesurés : Dopamine (constante DOPAMINE_THEME, lue dans
// ThemeProvider.tsx comme le fait verify-theme-parity : le fichier tire React Native), Viniz
// sombre (VINIZ_THEME), Viniz clair et deux salles résolues (sombre, clair).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { contrastRatio, melange, parseHex, SEUIL_TEXTE, toHex } from '../lib/theme/contrast'
import { resolveTheme, VINIZ, VINIZ_THEME, type ThemeTokens } from '../lib/theme/resolveTheme'
import { fondNonLu, TEINTE_NON_LU } from '../lib/messages/nonLu'

let failures = 0
function check(label: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`) }
}

type Carte = Pick<ThemeTokens, 'surface' | 'accent' | 'onSurface' | 'onSurfaceSecondary'>

function dopamine(): Carte {
  const src = readFileSync(join(__dirname, '../lib/theme/ThemeProvider.tsx'), 'utf8')
  const bloc = src.slice(src.indexOf('export const DOPAMINE_THEME'))
  const lire = (cle: string): string => {
    const m = bloc.match(new RegExp(`\\b${cle}:\\s*'(#[0-9A-Fa-f]{6})'`))
    if (!m) throw new Error(`DOPAMINE_THEME.${cle} introuvable`)
    return m[1]
  }
  return { surface: lire('surface'), accent: lire('accent'), onSurface: lire('onSurface'), onSurfaceSecondary: lire('onSurfaceSecondary') }
}

const THEMES: Array<[string, Carte]> = [
  ['Dopamine', dopamine()],
  ['Viniz sombre', VINIZ_THEME],
  ['Viniz clair', resolveTheme(VINIZ.lime, VINIZ.light).tokens],
  ['salle sombre (orange sur bleu nuit)', resolveTheme('#FF8E53', '#0B1F3A').tokens],
  ['salle claire (corail sur crème)', resolveTheme('#E2543F', '#FFF5E1').tokens],
]

const ratio = (a: string, b: string): number => contrastRatio(parseHex(a)!, parseHex(b)!)

console.log('1. Chaque encre de la carte non lue tient 4,5:1 (mesuré)')
for (const [nom, t] of THEMES) {
  const fond = fondNonLu(t)
  const titre = ratio(t.onSurface, fond)
  const corps = ratio(t.onSurfaceSecondary, fond)
  console.log(`     ${nom.padEnd(38)} fond ${fond}  titre ${titre.toFixed(2)}:1  corps/date ${corps.toFixed(2)}:1`)
  check(`${nom} : titre ≥ 4,5:1`, titre >= SEUIL_TEXTE, titre.toFixed(2))
  check(`${nom} : corps et date ≥ 4,5:1`, corps >= SEUIL_TEXTE, corps.toFixed(2))
}

console.log('2. Le fond non lu se distingue de la carte lue, sauf si l\'encre n\'a aucune marge')
for (const [nom, t] of THEMES) {
  const fond = fondNonLu(t)
  // Marge : l'encre secondaire tient-elle encore 4,5:1 sur 1 % d'accent ?
  const unPourcent = toHex(melange(parseHex(t.accent)!, parseHex(t.surface)!, 0.01))
  const marge = ratio(t.onSurfaceSecondary, unPourcent) >= SEUIL_TEXTE && ratio(t.onSurface, unPourcent) >= SEUIL_TEXTE
  if (marge) check(`${nom} : fond teinté`, fond.toUpperCase() !== t.surface.toUpperCase(), fond)
  else check(`${nom} : aucune marge (corps ${ratio(t.onSurfaceSecondary, t.surface).toFixed(2)}:1 sur la carte nue) → surface, le trait et le gras portent l'état`, fond === t.surface, fond)
}

console.log('2b. Trait de 3 px (accent plein) sur le fond non lu — mesuré, non bloquant (décoratif)')
for (const [nom, t] of THEMES) {
  console.log(`     ${nom.padEnd(38)} trait/fond ${ratio(t.accent, fondNonLu(t)).toFixed(2)}:1`)
}

console.log('3. Dosage : ~8 % sur une carte claire, plus fort sur une carte sombre')
check('8 % en clair', TEINTE_NON_LU.claire === 0.08)
check('sombre au-dessus du clair', TEINTE_NON_LU.sombre > TEINTE_NON_LU.claire)

console.log('4. Encre trop juste : la teinte recule jusqu\'à tenir le seuil, jamais en dessous')
const juste: Carte = { surface: '#FFFFFF', accent: '#000000', onSurface: '#111111', onSurfaceSecondary: '#767676' }
const fondJuste = fondNonLu(juste)
check('corps tient 4,5:1 malgré un accent noir', ratio(juste.onSurfaceSecondary, fondJuste) >= SEUIL_TEXTE, fondJuste)
const impossible: Carte = { surface: '#FFFFFF', accent: '#000000', onSurface: '#111111', onSurfaceSecondary: '#777777' }
check('encre déjà sous le seuil sur la surface : pas de teinte (surface rendue)', fondNonLu(impossible) === '#FFFFFF', fondNonLu(impossible))
check('couleur illisible : surface rendue', fondNonLu({ ...juste, accent: 'rouge' }) === '#FFFFFF')

if (failures > 0) { console.log(`\n${failures} échec(s)`); process.exit(1) }
console.log('\n✅ messagesNonLu : tout passe')
