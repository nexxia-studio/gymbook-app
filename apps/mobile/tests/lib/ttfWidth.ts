// Largeur d'un texte d'après les métriques d'une police TrueType (tables cmap format 4 et
// hmtx). Sert au test des largeurs de cartes, sans téléphone ni dépendance.
//
// Limites, voulues : pas de crénage (il rapproche les lettres, donc la mesure est un peu
// PLUS large que le rendu), pas de ligature, caractères du plan de base seulement.
import { readFileSync } from 'node:fs'

export interface Font {
  /** Largeur en points d'une chaîne, à une taille et un interlettrage donnés. */
  width(text: string, fontSize: number, letterSpacing?: number): number
}

export function loadFont(path: string): Font {
  const buf = readFileSync(path)
  const tables = new Map<string, number>()
  const numTables = buf.readUInt16BE(4)
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16
    tables.set(buf.toString('latin1', rec, rec + 4), buf.readUInt32BE(rec + 8))
  }
  const need = (tag: string): number => {
    const off = tables.get(tag)
    if (off === undefined) throw new Error(`table ${tag} absente de ${path}`)
    return off
  }

  const unitsPerEm = buf.readUInt16BE(need('head') + 18)
  const numberOfHMetrics = buf.readUInt16BE(need('hhea') + 34)
  const hmtx = need('hmtx')
  const advance = (glyph: number): number =>
    buf.readUInt16BE(hmtx + 4 * Math.min(glyph, numberOfHMetrics - 1))

  // cmap : sous-table Unicode BMP (plate-forme 3 encodage 1, ou 0), format 4.
  const cmap = need('cmap')
  let sub = -1
  for (let i = 0; i < buf.readUInt16BE(cmap + 2); i++) {
    const rec = cmap + 4 + i * 8
    const platform = buf.readUInt16BE(rec)
    const encoding = buf.readUInt16BE(rec + 2)
    const off = cmap + buf.readUInt32BE(rec + 4)
    if (buf.readUInt16BE(off) === 4 && ((platform === 3 && encoding === 1) || platform === 0)) { sub = off; break }
  }
  if (sub < 0) throw new Error(`pas de cmap format 4 dans ${path}`)
  const segX2 = buf.readUInt16BE(sub + 6)
  const ends = sub + 14
  const starts = ends + segX2 + 2
  const deltas = starts + segX2
  const ranges = deltas + segX2

  const glyphOf = (code: number): number => {
    for (let s = 0; s < segX2 / 2; s++) {
      const end = buf.readUInt16BE(ends + 2 * s)
      if (code > end) continue
      const start = buf.readUInt16BE(starts + 2 * s)
      if (code < start) return 0
      const delta = buf.readInt16BE(deltas + 2 * s)
      const rangeAt = ranges + 2 * s
      const range = buf.readUInt16BE(rangeAt)
      if (range === 0) return (code + delta) & 0xffff
      const g = buf.readUInt16BE(rangeAt + range + 2 * (code - start))
      return g === 0 ? 0 : (g + delta) & 0xffff
    }
    return 0
  }

  return {
    width(text, fontSize, letterSpacing = 0) {
      let units = 0
      const chars = [...text]
      for (const ch of chars) {
        const g = glyphOf(ch.codePointAt(0)!)
        if (g === 0) throw new Error(`caractère « ${ch} » absent de ${path}`)
        units += advance(g)
      }
      // iOS et Android ajoutent l'interlettrage après chaque caractère, le dernier compris.
      return (units / unitsPerEm) * fontSize + chars.length * letterSpacing
    },
  }
}
