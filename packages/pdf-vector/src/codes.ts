// SPDX-License-Identifier: Apache-2.0
// PDFium's API names a glyph only by its character: FPDFFont_GetGlyphPath looks the character
// up in the font's ToUnicode map, and the text page gives characters, not codes. So a copy of
// the pages is written for it in which every font maps each code to a character of its own, its
// label: in that copy the same calls give codes and take them (docs/spec/svg-editor.md, Import
// of .ai and PDF).
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, type PDFObject } from 'pdf-lib'

// Labels are characters PDFium neither splits, joins nor turns round: the private use area for
// codes to 6,399, then Han, Yi and Hangul to 48,383, past every CID of the CJK collections. A
// code past them, or of a font PDFium has no outlines of, has half a surrogate pair, which is none.
const PRIVATE = [0xe000, 0xf8ff] as const
const SCRIPTS = [0x3400, 0xd7ff] as const
const PRIVATE_ROWS = 25
const ROWS = 189
const NO_LABEL = 0xd800

/** whether PDFium can be asked for the glyph by it */
export const isLabel = (code: number): boolean =>
  (code >= PRIVATE[0] && code <= PRIVATE[1]) || (code >= SCRIPTS[0] && code <= SCRIPTS[1])

const name = (text: string) => PDFName.of(text)
const hex = (value: number) => value.toString(16).padStart(4, '0')

const labelsOf = (row: number): number =>
  row < PRIVATE_ROWS
    ? PRIVATE[0] + (row << 8)
    : row < ROWS
      ? SCRIPTS[0] + ((row - PRIVATE_ROWS) << 8)
      : NO_LABEL

/** a ToUnicode map of `rows` · 256 codes; a bfrange may only change a code's last byte */
function toUnicode(rows: number, labels: (row: number) => number): string {
  let ranges = ''
  for (let start = 0; start < rows; start += 100) {
    const count = Math.min(100, rows - start)
    ranges += `${count} beginbfrange\n`
    for (let row = start; row < start + count; row++)
      ranges += `<${hex(row << 8)}> <${hex((row << 8) + 255)}> <${hex(labels(row))}>\n`
    ranges += 'endbfrange\n'
  }
  return (
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapType 2 def\n' +
    `1 begincodespacerange <0000> <ffff> endcodespacerange\n${ranges}endcmap end end`
  )
}

/** The pages of `source`, in this order, with fonts that label their codes. */
export async function pagesByCode(
  source: PDFDocument,
  pages: readonly number[],
  textOf: (stream: PDFRawStream) => string,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const { context } = doc
  const contents = new Set<PDFObject | undefined>()
  for (const page of await doc.copyPages(source, [...pages])) {
    doc.addPage(page)
    // Illustrator's own data is most of an .ai
    page.node.delete(name('PieceInfo'))
    const own = page.node.Contents()
    for (const part of own instanceof PDFArray ? own.asArray() : [own])
      contents.add(context.lookup(part))
  }
  const map = (rows: number, labels: (row: number) => number) =>
    context.register(context.flateStream(toUnicode(rows, labels)))
  const [bytes, words, none] = [map(1, labelsOf), map(256, labelsOf), map(256, () => NO_LABEL)]
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFRawStream ? object.dict : object
    if (!(dict instanceof PDFDict)) continue
    // PDFium would give an ActualText's characters in place of the codes
    dict.delete(name('ActualText'))
    const subtype = dict.get(name('Subtype'))
    if (object instanceof PDFRawStream && (contents.has(object) || subtype === name('Form'))) {
      const text = textOf(object)
      if (!text.includes('/ActualText')) continue
      const plain = Uint8Array.from(text.replaceAll('/ActualText', '/-ctualText'), (ch) =>
        ch.charCodeAt(0),
      )
      for (const key of ['Filter', 'DecodeParms', 'Length']) dict.delete(name(key))
      const entries = Object.fromEntries(dict.entries().map(([k, v]) => [k.decodeText(), v]))
      context.assign(ref, context.flateStream(plain, entries as never))
    } else if (dict.get(name('Type')) === name('Font') && !/CIDFont/.test(String(subtype))) {
      // PDFium has no outlines of a Type 3 font, whose glyphs are drawings, and draws a composite
      // font that is not embedded in another one, by character
      const composite = subtype === name('Type0')
      const outlined = composite ? isEmbedded(dict) : subtype !== name('Type3')
      const labels = !outlined ? none : composite ? words : bytes
      dict.set(name('ToUnicode'), labels)
    }
  }
  return doc.save()
}

function isEmbedded(font: PDFDict): boolean {
  const descendant = font.lookupMaybe(name('DescendantFonts'), PDFArray)?.lookup(0)
  const descriptor =
    descendant instanceof PDFDict
      ? descendant.lookupMaybe(name('FontDescriptor'), PDFDict)
      : undefined
  return ['FontFile', 'FontFile2', 'FontFile3'].some((key) => descriptor?.has(name(key)))
}
