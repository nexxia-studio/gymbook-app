// GYM-435 (retours du build staging) — largeurs FIXES des cartes de créneau du planning.
//
// SlotListCard, OpenGymListCard et FreeBadge lisent ces valeurs, et le test
// `tests/largeursCartes.test.ts` les relit pour vérifier, sur 320, 375 et 430 points, que
// tout ce qui ne rétrécit pas tient dans la carte. Pour ces trois composants, une valeur
// changée ici est donc recontrôlée.
// ⚠️ Pas pour les autres : CapacityBadge (`px-2.5 text-xs`, recopié ci-dessous en
// `capacity*`), l'accueil, les réservations et WeekSlots gardent leurs classes, que le test
// recopie en dur. Modifier l'une de ces classes demande de mettre le test à jour.

/** Marge horizontale de la liste du planning (`contentContainerStyle`, schedule.tsx). */
export const LIST_PADDING_X = 20

export const SLOT_CARD = {
  /** Bande de couleur de l'activité (`w-1`). */
  band: 4,
  /** Colonne des heures (`w-16`). */
  timeColumn: 64,
  /** Espace entre l'icône et le titre (`gap-1.5`). */
  titleGap: 6,
  icon: 14,
  /** Colonne de droite : marge à droite et espace entre ses éléments. */
  rightPadding: 12,
  rightGap: 8,
  /** Ligne de pastilles sous le titre (GRATUIT, places, état) : marge haute et espacement. */
  badgesMarginTop: 6,
  badgesGap: 6,
  /** Zone tactile du bouton info (minimum 44 points). */
  infoTouch: 44,
  heart: 16,
  chevron: 16,
  /** Pastille d'état (Terminé, En cours, Annulé) : `px-2`, texte 9 px gras. */
  statusPaddingX: 8,
  statusFontSize: 9,
  /** Pastille des places : `px-2.5`, texte `text-xs` gras. */
  capacityPaddingX: 10,
  capacityFontSize: 12,
} as const

export const FREE_BADGE = {
  letterSpacing: 0.6,
  sm: { paddingX: 9, paddingY: 3, fontSize: 10 },
  md: { paddingX: 10, paddingY: 4, fontSize: 11 },
} as const
