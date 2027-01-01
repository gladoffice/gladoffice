// SPDX-License-Identifier: Apache-2.0
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFDocument,
  type PDFFont,
  type PDFObject,
} from 'pdf-lib'
import { loadFontkit } from './faces'
import { GlyphCodes, shapeText, type ShapedText } from './shaping'
import { ZERO_WIDTH } from './subset'
import type { Word } from './words'

export interface EncodedShape extends ShapedText {
  text: PDFArray
  outlines: Map<number, string>
  /** blank codes the PDF gives another width than their font: PDF/UA allows that to text drawn invisible only */
  unseen: ReadonlySet<PDFObject>
}

/** Joined scripts, whose letters browsers never space apart. */
const JOINED = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Mongolian}\p{Script=Nko}]/u

/**
 * CSS letter spacing after each character a reader sees, its marks kept on it. The gaps share
 * what the browser's width has over the glyphs': digits and brackets beside Arabic have none,
 * only the spaces there do.
 */
function spaceOut(shaped: ShapedText, { text, direction, size, width }: Word): void {
  const starts = new Set(Array.from(new Intl.Segmenter().segment(text), (s) => s.index))
  const rtl = direction === 'rtl'
  const joined = JOINED.test(text)
  let source = rtl ? text.length : 0
  const spaced = shaped.glyphs.map((glyph) => {
    if (rtl) source -= glyph.text.length
    const first = !!glyph.text && starts.has(source)
    if (!rtl) source += glyph.text.length
    return { glyph, first, gap: first && (!joined || glyph.text === ' ') }
  })
  const gaps = spaced.filter(({ gap }) => gap).length
  if (!gaps) return
  const spacing = ((width / size) * shaped.unitsPerEm - shaped.advance) / gaps
  let shift = 0
  let total = 0
  for (const { glyph, first, gap } of spaced) {
    // marks follow their letter in LTR text and come before it in RTL text
    if (first || rtl) shift = total
    glyph.x += shift
    if (gap) total += spacing
  }
  shaped.advance += total
}

/**
 * The Encoding CMap maps the `GlyphCodes` to glyph IDs, while ToUnicode preserves each
 * occurrence's text. This also works with CFF faces, where a TrueType-only CIDToGIDMap
 * would not apply.
 */
export async function embedShapedFont(
  pdf: PDFDocument,
  font: PDFFont,
  bytes: Uint8Array,
  words: Word[],
): Promise<Map<Word, EncodedShape>> {
  const parsed = (await loadFontkit()).create(bytes)
  const codes = new GlyphCodes()
  const shapes = new Map<Word, EncodedShape>()
  const space = parsed.glyphForCodePoint(32).id
  // PDF.js drops the first half of a ligature across lines when its width is exactly zero,
  // and readers take words apart at a wide blank: one unit, cancelled by TJ, keeps them
  const zeroWidth = Array.from(ZERO_WIDTH, (char) => char.codePointAt(0)!)
    .filter((code) => parsed.hasGlyphForCodePoint(code))
    .map((code) => parsed.glyphForCodePoint(code))
    .find((glyph) => !glyph.advanceWidth && !glyph.path.toSVG())
  const blank = zeroWidth?.id ?? space
  for (const word of words) {
    const shaped = shapeText(parsed, word.text, word.direction ?? 'ltr')
    if (word.letterSpacing && !word.spread) spaceOut(shaped, word)
    const outlines = new Map<number, string>()
    const text = PDFArray.withContext(pdf.context)
    const unseen = new Set<PDFObject>()
    let cursor = 0
    shaped.glyphs.forEach((glyph, i) => {
      // a mark with a width of its own (a Hindi vowel sign) is drawn as text, or it would
      // read back with a space after it
      const mark = !glyph.xAdvance && /\p{M}/u.test(glyph.text)
      const outlined = !glyph.text || mark || glyph.y !== 0
      // fontkit draws a joiner as a space without a width
      const empty = outlined || (glyph.id === space && !glyph.xAdvance)
      if (outlined) {
        // PDF readers guess characters for unmapped glyphs, including empty ToUnicode
        // entries. Non-text components stay vector outlines, without invented Unicode.
        outlines.set(i, parsed.getGlyph(glyph.id).path.toSVG())
      }
      if (!glyph.text) return
      // TJ keeps the run in one text object. Positioned marks have vector outlines
      // and blank semantic codes at the baseline; a ligature draws only once.
      const x = outlined ? glyph.x - glyph.xOffset : glyph.x
      const adjustment = ((cursor - x) * 1000) / parsed.unitsPerEm
      if (adjustment) text.push(PDFNumber.of(adjustment))
      // LTR: one code with all the glyph's characters. On codes of their own at its end, a
      // virama there and the next glyph's own virama lay in one place, and readers dropped one.
      const rtl = word.direction === 'rtl'
      const chars = (rtl ? [...glyph.text] : [glyph.text]).map((char, part) => ({
        char,
        id: empty || part ? blank : glyph.id,
      }))
      if (rtl) chars.reverse()
      const unit = parsed.unitsPerEm / 1000
      let advance = 0
      cursor = x
      for (const { char, id } of chars) {
        if (advance) text.push(PDFNumber.of(advance / unit))
        const code = PDFHexString.of(codes.code(id, char))
        text.push(code)
        if (id === blank && !zeroWidth) unseen.add(code)
        advance = id === blank ? unit : parsed.getGlyph(id).advanceWidth
      }
      cursor = x + advance
    })
    shapes.set(word, { ...shaped, text, outlines, unseen })
  }
  // Embed once before replacing the default cmap-only widths and ToUnicode. We
  // subsequently draw encoded glyphs directly; encodeText never re-embeds this font.
  await font.embed()
  const dict = pdf.context.lookup(font.ref, PDFDict)
  const cid = dict.lookup(PDFName.of('DescendantFonts'), PDFArray).lookup(0, PDFDict)
  const register = (value: string, entries = {}) =>
    pdf.context.register(pdf.context.flateStream(value, entries))
  // an embedded CMap repeats in its dictionary what its text says (ISO 32000-1, 9.7.5.3)
  const named = {
    Type: 'CMap',
    CMapName: 'GladOfficeGlyphs',
    CIDSystemInfo: cid.get(PDFName.of('CIDSystemInfo'))!,
  }
  dict.set(PDFName.of('Encoding'), register(codes.encoding(), named))
  dict.set(PDFName.of('ToUnicode'), register(codes.toUnicode()))
  const ids = [...new Set(codes.entries.map((e) => e.id))].sort((a, b) => a - b)
  cid.set(
    PDFName.of('W'),
    pdf.context.obj(
      ids.flatMap((id) => [
        id,
        [id === blank ? 1 : (parsed.getGlyph(id).advanceWidth * 1000) / parsed.unitsPerEm],
      ]),
    ),
  )
  return shapes
}
