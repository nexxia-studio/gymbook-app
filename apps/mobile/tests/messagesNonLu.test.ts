// GYM-391 (finition) — carte NON LUE de l'écran Messages : contraste MESURÉ, outil GYM-290.
//
//     cd apps/mobile && npx tsx tests/messagesNonLu.test.ts
//
// ⚠️ SCRIPT À CORPS DE MODULE, comme les autres tests de ce dossier.
//
// Carte non lue : titre, corps et date en encre principale (≥ 4,5:1 sur le fond non lu) ;
// trait ≥ 3:1 (WCAG 1.4.11) sur la surface ET sur le fond non lu. Thèmes : Dopamine
// (DOPAMINE_THEME, lue dans ThemeProvider.tsx, qui tire React Native), Viniz sombre et
// clair, deux salles résolues.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { contrastRatio, parseHex, SEUIL_SURFACE, SEUIL_TEXTE } from '../lib/theme/contrast'
import { resolveTheme, VINIZ, VINIZ_THEME, type ThemeTokens } from '../lib/theme/resolveTheme'
import { encreNonLu, fondNonLu, traitNonLu } from '../lib/messages/nonLu'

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

console.log('1. Mesures (texte ≥ 4,5:1 sur le fond non lu, trait ≥ 3:1)')
for (const [nom, t] of THEMES) {
  const fond = fondNonLu(t)
  const texte = ratio(encreNonLu(t), fond)
  const traitFond = ratio(traitNonLu(t), fond)
  const traitSurface = ratio(traitNonLu(t), t.surface)
  console.log(`     ${nom.padEnd(36)} fond ${fond}  texte ${texte.toFixed(2)}:1  trait/fond ${traitFond.toFixed(2)}:1  trait/surface ${traitSurface.toFixed(2)}:1  (accent brut/surface ${ratio(t.accent, t.surface).toFixed(2)}:1)`)
  check(`${nom} : titre, corps et date ≥ 4,5:1`, texte >= SEUIL_TEXTE, texte.toFixed(2))
  check(`${nom} : trait ≥ 3:1 sur le fond non lu`, traitFond >= SEUIL_SURFACE, traitFond.toFixed(2))
  check(`${nom} : trait ≥ 3:1 sur la surface`, traitSurface >= SEUIL_SURFACE, traitSurface.toFixed(2))
  check(`${nom} : fond non lu distinct de la carte lue`, fond.toUpperCase() !== t.surface.toUpperCase(), fond)
}

console.log('2. Replis')
check('couleur illisible : surface rendue', fondNonLu({ surface: '#FFFFFF', onSurface: 'rouge' }) === '#FFFFFF')
const juste = { surface: '#FFFFFF', onSurface: '#767676' }
const fondJuste = fondNonLu(juste)
check('encre juste (#767676 sur blanc, 4,54:1) : la teinte recule mais existe, et tient 4,5:1',
  fondJuste !== '#FFFFFF' && ratio(juste.onSurface, fondJuste) >= SEUIL_TEXTE, fondJuste)
check('encre déjà sous le seuil sur la carte nue (#777777) : carte rendue telle quelle',
  fondNonLu({ surface: '#FFFFFF', onSurface: '#777777' }) === '#FFFFFF')

if (failures > 0) { console.log(`\n${failures} échec(s)`); process.exit(1) }
console.log('\n✅ messagesNonLu : tout passe')
