// SPDX-License-Identifier: Apache-2.0
import { PDFArray, PDFDict, PDFHexString, PDFName, type PDFDocument, type PDFFont } from 'pdf-lib'
import { loadFontkit } from './faces'
import { shapeText, type ShapedText } from './shaping'
import type { Word } from './words'

export interface EncodedShape extends ShapedText {
  codes: string[][]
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
  const sections = []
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
  for (const word of words) {
    const shaped = shapeText(parsed, word.text, word.direction ?? 'ltr')
    const texts = shaped.glyphs.map((g) => g.text)
    const outlines = new Map<number, string>()
    const encoded = shaped.glyphs.map((glyph, i) => {
      const text = texts[i]!
      if (!text) {
        // PDF readers guess characters for unmapped glyphs, including empty ToUnicode
        // entries. Non-text components stay vector outlines, without invented Unicode.
        outlines.set(i, parsed.getGlyph(glyph.id).path.toSVG())
        return []
      }
      // Each logical character gets a code. A ligature draws once; its remaining
      // characters use invisible text at the same position. This keeps ToUnicode in
      // logical order even in readers that reverse multi-character RTL mappings.
      return [...text].map((char) => {
        const key = `${glyph.id}:${char}`
        let code = codes.get(key)
        if (code === undefined) {
          entries.push({ id: glyph.id, text: char })
          code = entries.length
          codes.set(key, code)
        }
        return hex(code)
      })
    })
    shapes.set(word, { ...shaped, codes: encoded, outlines })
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
      ids.flatMap((id) => [id, [(parsed.getGlyph(id).advanceWidth * 1000) / parsed.unitsPerEm]]),
    ),
  )
  return shapes
}

export const glyphCode = (shape: EncodedShape, index: number, part: number) =>
  PDFHexString.of(shape.codes[index]![part]!)
