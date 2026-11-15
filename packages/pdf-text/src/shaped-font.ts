// SPDX-License-Identifier: Apache-2.0
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFDocument,
  type PDFFont,
} from 'pdf-lib'
import { loadFontkit } from './faces'
import { shapeText, type ShapedText } from './shaping'
import type { Word } from './words'

export interface EncodedShape extends ShapedText {
  text: PDFArray
  outlines: Map<number, string>
}

const hex = (value: number) => value.toString(16).padStart(4, '0')
const unicodeHex = (text: string) =>
  text
    .split('')
    .map((c) => hex(c.charCodeAt(0)))
    .join('')

/** A CMap uses at most 100 entries per section (PDF 1.7, 9.10.3). */
function cmap(name: string, type: number, entries: string[], operator: string): string {
  const sections: string[] = []
  for (let at = 0; at < entries.length; at += 100) {
    const chunk = entries.slice(at, at + 100)
    sections.push(`${chunk.length} begin${operator}\n${chunk.join('\n')}\nend${operator}`)
  }
  return `/CIDInit /ProcSet findresource begin
12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> def
/CMapName /${name} def /CMapType ${type} def
1 begincodespacerange <0000> <ffff> endcodespacerange
${sections.join('\n')}
endcmap CMapName currentdict /CMap defineresource pop end end`
}

/**
 * PDF character codes identify (glyph, Unicode) pairs, not just glyph IDs: Arabic
 * fonts can reuse one undotted outline for several letters. The Encoding CMap maps
 * codes to glyph IDs, while ToUnicode preserves each occurrence's text. This also
 * works with CFF faces, where a TrueType-only CIDToGIDMap would not apply.
 */
export async function embedShapedFont(
  pdf: PDFDocument,
  font: PDFFont,
  bytes: Uint8Array,
  words: Word[],
): Promise<Map<Word, EncodedShape>> {
  const parsed = (await loadFontkit()).create(bytes)
  const entries: { id: number; text: string }[] = []
  const codes = new Map<string, number>()
  const shapes = new Map<Word, EncodedShape>()
  const blank = parsed.glyphForCodePoint(32).id
  for (const word of words) {
    const shaped = shapeText(parsed, word.text, word.direction ?? 'ltr')
    const outlines = new Map<number, string>()
    const text = PDFArray.withContext(pdf.context)
    let cursor = 0
    shaped.glyphs.forEach((glyph, i) => {
      const outlined = !glyph.text || /\p{M}/u.test(glyph.text) || glyph.y !== 0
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
      const chars = [...glyph.text].map((char, part) => ({
        char,
        id: outlined || part ? blank : glyph.id,
      }))
      if (word.direction === 'rtl') chars.reverse()
      let advance = 0
      for (const { char, id } of chars) {
        const key = `${id}:${char}`
        let code = codes.get(key)
        if (code === undefined) {
          entries.push({ id, text: char })
          code = entries.length
          codes.set(key, code)
        }
        if (advance) text.push(PDFNumber.of((advance * 1000) / parsed.unitsPerEm))
        text.push(PDFHexString.of(hex(code)))
        // PDF.js drops the first half of a ligature across lines when its width is
        // exactly zero. One PDF font unit, cancelled by TJ, keeps it selectable.
        advance = id === blank ? parsed.unitsPerEm / 1000 : parsed.getGlyph(id).advanceWidth
      }
      cursor = x + advance
    })
    shapes.set(word, { ...shaped, text, outlines })
  }
  // Embed once before replacing the default cmap-only widths and ToUnicode. We
  // subsequently draw encoded glyphs directly; encodeText never re-embeds this font.
  await font.embed()
  const dict = pdf.context.lookup(font.ref, PDFDict)
  const register = (value: string) => pdf.context.register(pdf.context.flateStream(value))
  dict.set(
    PDFName.of('Encoding'),
    register(
      cmap(
        'GladOfficeGlyphs',
        1,
        entries.map((entry, i) => `<${hex(i + 1)}> ${entry.id}`),
        'cidchar',
      ),
    ),
  )
  dict.set(
    PDFName.of('ToUnicode'),
    register(
      cmap(
        'GladOfficeUnicode',
        2,
        entries.map((entry, i) => `<${hex(i + 1)}> <${unicodeHex(entry.text)}>`),
        'bfchar',
      ),
    ),
  )
  const cid = dict.lookup(PDFName.of('DescendantFonts'), PDFArray).lookup(0, PDFDict)
  const ids = [...new Set(entries.map((e) => e.id))].sort((a, b) => a - b)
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
