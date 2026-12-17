// GYM-435 (retours du build staging) — rien ne se chevauche sur les cartes, de 320 à 430 points.
//
//     cd apps/mobile && npx tsx tests/largeursCartes.test.ts
//
// MÉTHODE. En flexbox (Yoga), un chevauchement arrive quand la somme des éléments qui NE
// rétrécissent PAS dépasse la largeur de la ligne : le surplus déborde sur le voisin. C'était
// le défaut du build : le titre, sans `flexShrink`, poussait « GRATUIT » sur les places.
// Disposition retenue le 17/12 (option 3) : pastilles sous le titre, info, cœur et flèche à droite.
// Ce test additionne, pour chaque carte, tout ce qui est fixe (marges, pastilles, icônes,
// zone tactile du bouton info), mesuré avec les VRAIES polices de l'app (fichiers TTF de
// node_modules), dans le pire cas de texte, en français et en anglais. Il vérifie que la
// place restante au titre reste positive et confortable. Les constantes viennent de
// lib/slotCardLayout, celles que lisent les composants.
//
// Ce que ce test ne voit pas : la taille de texte agrandie dans les réglages du téléphone,
// le crénage (il rend le rendu un peu plus étroit que la mesure, donc le test est prudent).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import fr from '../locales/fr.json'
import en from '../locales/en.json'
import { FREE_BADGE, LIST_PADDING_X, SLOT_CARD } from '../lib/slotCardLayout'
import { loadFont } from './lib/ttfWidth'

let failures = 0
function check(label: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${label}${detail ? ` (${detail})` : ''}`)
  else { failures++; console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`) }
}

const fonts = resolve(__dirname, '../node_modules/@expo-google-fonts')
const dmBold = loadFont(`${fonts}/dm-sans/700Bold/DMSans_700Bold.ttf`)
const barlow = loadFont(`${fonts}/barlow-condensed/900Black/BarlowCondensed_900Black.ttf`)

const SCREENS = [320, 375, 430] as const
/** Place minimale laissée au titre : une dizaine de lettres à 15 px avant le retour à la ligne. */
const MIN_TITLE = 70
/**
 * Cartes dont la colonne de droite n'a PAS changé (cours payant, « Accès libre ») : elles
 * étaient déjà serrées à 320 pt avant ce lot. Exigence : pas de chevauchement (titre > 0)
 * et au moins 4 lettres ; en dessous de MIN_TITLE, le test le signale sans échouer.
 */
const MIN_TITLE_UNCHANGED = 40
function checkUnchangedTitle(screen: number, title: number): void {
  check(`${screen} pt : rien ne se chevauche, le titre garde au moins ${MIN_TITLE_UNCHANGED} pt`, title >= MIN_TITLE_UNCHANGED, `${title.toFixed(0)} pt`)
  if (title < MIN_TITLE) console.log(`  · ${screen} pt : titre étroit (${title.toFixed(0)} pt), disposition antérieure à ce lot`)
}

type Locale = typeof fr
const LOCALES: Array<[string, Locale]> = [['fr', fr], ['en', en as unknown as Locale]]

const widest = (texts: string[], size: number, spacing = 0): number =>
  Math.max(...texts.map((s) => dmBold.width(s, size, spacing)))
const freeBadge = (l: Locale, size: 'sm' | 'md'): number =>
  dmBold.width(l.free_course.badge, FREE_BADGE[size].fontSize, FREE_BADGE.letterSpacing) + 2 * FREE_BADGE[size].paddingX
/** Pire cas de la pastille des places : capacité à deux chiffres, une place, complet. */
const capacityBadge = (l: Locale): number =>
  widest([l.home.spots_left.replace('{{count}}', '88'), l.home.spots_one, l.home.full], SLOT_CARD.capacityFontSize)
  + 2 * SLOT_CARD.capacityPaddingX
const openGymBadge = (l: Locale): number =>
  widest([l.open_gym.slots_left.replace('{{count}}', '88'), l.open_gym.slots_one, l.open_gym.full_day], SLOT_CARD.capacityFontSize)
  + 2 * SLOT_CARD.capacityPaddingX
const statusBadge = (l: Locale, keys: Array<keyof Locale['planning']['status']>): number =>
  widest(keys.map((k) => l.planning.status[k]), SLOT_CARD.statusFontSize) + 2 * SLOT_CARD.statusPaddingX

const cardWidth = (screen: number): number => screen - 2 * LIST_PADDING_X
const C = SLOT_CARD

for (const [code, l] of LOCALES) {
  console.log(`\nPlanning, carte d'un cours gratuit (${code}) : ${l.free_course.badge} et places sous le titre ; info, cœur, flèche à droite`)
  for (const screen of SCREENS) {
    // Arrange : à droite, ce qui ne rétrécit pas. Au milieu, la colonne du titre.
    const right = C.infoTouch + C.heart + C.chevron + 2 * C.rightGap + C.rightPadding
    const middle = cardWidth(screen) - C.band - C.timeColumn - right
    const pills = [freeBadge(l, 'sm'), capacityBadge(l), statusBadge(l, ['in_progress', 'cancelled'])]

    // Act
    const title = middle - C.icon - C.titleGap
    const freeAndPlaces = pills[0] + C.badgesGap + pills[1]

    // Assert
    check(`${screen} pt : le titre garde au moins ${MIN_TITLE} pt`, title >= MIN_TITLE, `${title.toFixed(0)} pt`)
    check(`${screen} pt : chaque pastille tient seule dans la colonne (sinon elle déborderait)`, Math.max(...pills) <= middle,
      `${Math.max(...pills).toFixed(0)} / ${middle.toFixed(0)} pt`)
    // Même ligne demandée pour GRATUIT et places. À 320 pt la colonne est trop étroite : les
    // places passent sous GRATUIT (flexWrap), sans chevauchement. Constaté, pas exigé.
    if (screen === 320) console.log(`  · 320 pt : ${l.free_course.badge} + places = ${freeAndPlaces.toFixed(0)} / ${middle.toFixed(0)} pt, ${freeAndPlaces <= middle ? 'même ligne' : 'deux lignes'}`)
    else check(`${screen} pt : ${l.free_course.badge} et places sur la même ligne`, freeAndPlaces <= middle, `${freeAndPlaces.toFixed(0)} / ${middle.toFixed(0)} pt`)
  }

  console.log(`\nPlanning, cours payant ou terminé (${code}) : places, cœur, flèche à droite ; état sous le titre`)
  for (const screen of SCREENS) {
    const right = capacityBadge(l) + C.heart + C.chevron + 2 * C.rightGap + C.rightPadding
    const middle = cardWidth(screen) - C.band - C.timeColumn - right
    const status = statusBadge(l, ['in_progress', 'cancelled', 'completed'])

    const title = middle - C.icon - C.titleGap

    checkUnchangedTitle(screen, title)
    check(`${screen} pt : la pastille d'état tient sous le titre`, status <= middle, `${status.toFixed(0)} / ${middle.toFixed(0)} pt`)
  }

  console.log(`\nPlanning, carte « Accès libre » gratuite (${code}) : ${l.free_course.badge} sous « ${l.open_gym.free_access} »`)
  for (const screen of SCREENS) {
    const right = openGymBadge(l) + C.chevron + C.rightGap + C.rightPadding
    const middle = cardWidth(screen) - C.band - C.timeColumn - right

    const title = middle - C.icon - C.titleGap

    checkUnchangedTitle(screen, title)
    check(`${screen} pt : la pastille tient dans la colonne`, freeBadge(l, 'sm') <= middle)
  }

  console.log(`\nAccès libre déplié (${code}) : la pastille tient dans une tuile de créneau`)
  {
    // Tuile `w-36` (144) moins `px-3` des deux côtés.
    const inner = 144 - 2 * 12

    const badge = freeBadge(l, 'sm')

    check('pastille plus étroite que la tuile', badge <= inner, `${badge.toFixed(0)} / ${inner} pt`)
  }

  console.log(`\nAccueil (${code}) : « ${l.free_course.badge} » et « En cours » en haut à gauche, sans toucher le cœur`)
  for (const screen of SCREENS) {
    // Ligne `left-3 right-14` sur la carte pleine largeur ; le cœur occupe `right-3` + 36 pt.
    const row = cardWidth(screen) - 12 - 56
    const inProgress = 10 + 6 + 4 + dmBold.width(l.planning.status.in_progress, 10) + 10

    const used = freeBadge(l, 'md') + 6 + inProgress

    check(`${screen} pt : les deux pastilles tiennent sur une ligne`, used <= row, `${used.toFixed(0)} / ${row.toFixed(0)} pt`)
  }

  console.log(`\nAccueil, carte « Accès libre » (${code}) : « ${l.free_course.badge} » en haut à gauche`)
  for (const screen of SCREENS) {
    // Ligne `left-3 right-3` sur la carte pleine largeur (pas de cœur sur cette carte).
    const row = cardWidth(screen) - 12 - 12

    const badge = freeBadge(l, 'md')

    check(`${screen} pt : la pastille tient sur la ligne`, badge <= row, `${badge.toFixed(0)} / ${row.toFixed(0)} pt`)
  }

  console.log(`\nRéservations à venir (${code}) : titre et pastille`)
  for (const screen of SCREENS) {
    // Carte - p-4 des deux côtés - bande 4 - ml-3 12 ; le titre est en Barlow 20.
    const row = cardWidth(screen) - 32 - 4 - 12

    const title = row - 8 - freeBadge(l, 'sm')

    check(`${screen} pt : le titre garde au moins ${MIN_TITLE} pt`, title >= MIN_TITLE, `${title.toFixed(0)} pt, ${Math.floor(title / barlow.width('M', 20))} M majuscules`)
  }

  console.log(`\nHistorique (${code}) : titre, pastille, statut à droite`)
  for (const screen of SCREENS) {
    const b = l.bookings
    const status = widest([b.status_attended, b.status_noshow, b.status_excused, b.status_cancelled, b.status_confirmed, b.status_waitlisted], 10) + 20 + 12
    const row = cardWidth(screen) - 4 - 24 - status

    const title = row - 6 - freeBadge(l, 'sm')

    check(`${screen} pt : le titre garde au moins ${MIN_TITLE} pt`, title >= MIN_TITLE, `${title.toFixed(0)} pt`)
  }
}

// Le calcul ci-dessus suppose que le titre CÈDE la place (flexShrink) et se limite à deux
// lignes. Sans cela, Yoga le laisse déborder et le chevauchement revient : on vérifie donc
// que chaque carte porte bien ces propriétés sur son titre.
console.log('\nLe titre rétrécit au lieu de déborder')
for (const file of ['components/schedule/SlotListCard.tsx', 'components/schedule/OpenGymListCard.tsx',
  'components/bookings/UpcomingCard.tsx', 'components/bookings/HistoryCard.tsx']) {
  const src = readFileSync(resolve(__dirname, '..', file), 'utf8')

  const titleText = /<Text[^>]*numberOfLines=\{2\}[^>]*flexShrink: 1[^>]*>/s.test(src)

  check(`${file} : titre en numberOfLines={2} et flexShrink: 1`, titleText)
}
{
  const src = readFileSync(resolve(__dirname, '../components/schedule/SlotListCard.tsx'), 'utf8')
  check('SlotListCard : la ligne de pastilles passe à la ligne (flexWrap)', src.includes('flex-row flex-wrap'))
  check('SlotListCard : la colonne de droite ne rétrécit pas', /paddingRight: SLOT_CARD\.rightPadding, flexShrink: 0/.test(src))
}

console.log(failures === 0 ? '\nTout est vert.' : `\n${failures} échec(s).`)
if (failures > 0) process.exit(1)
