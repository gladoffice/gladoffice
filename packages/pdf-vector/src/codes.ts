// SPDX-License-Identifier: Apache-2.0
// PDFium's API names a glyph only by its character: FPDFFont_GetGlyphPath looks the character
// up in the font's ToUnicode map, and the text page gives characters, not codes. So a copy of
// the pages is written for it in which every font maps each code to a character of its own, its
// label: in that copy the same calls give codes and take them (docs/spec/svg-editor.md, Import
// of .ai and PDF).
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  type PDFObject,
  type PDFRef,
} from 'pdf-lib'
import type { VectorPdfium } from './pdfium'

// Labels are characters PDFium neither splits, joins nor turns round, in whole rows (high bytes):
// not controls and spaces, Hebrew, Arabic, surrogates and presentation forms.
const LABEL_ROWS = [
  [0xe0, 0xfa],
  [0x01, 0x04],
  [0x09, 0x1f],
  [0x21, 0xd7],
].flatMap(([first, last]) => Array.from({ length: last! - first! + 1 }, (_, i) => first! + i))
// That is 19 rows fewer than there are codes. These, surrogates and private use in a Unicode-coded
// font, get a character past U+FFFF: PDFium gives it, but does not take it. So the copy has each
// composite font a second time, in which these codes have the first labels (`rareFonts`).
const RARE = [0xd8, 0xea] as const
const RARE_LABEL = 0x10000
// a font PDFium has no outlines of: half a surrogate pair, never read as one of the above
const NO_LABEL = 0xdbff

export const labelOf = (code: number): number => {
  const row = code >> 8
  if (row >= RARE[0] && row <= RARE[1]) return RARE_LABEL + code - (RARE[0] << 8)
  const nth = row < RARE[0] ? row : row - (RARE[1] - RARE[0] + 1)
  return (LABEL_ROWS[nth]! << 8) + (code & 255)
}

const rareLabelOf = (row: number): number => LABEL_ROWS[row - RARE[0]]! << 8

/** The character PDFium takes for a label, in the font's second copy if `rare`; null for none. */
export function askedBy(label: number): { character: number; rare: boolean } | null {
  if (LABEL_ROWS.includes(label >> 8)) return { character: label, rare: false }
  const row = RARE[0] + ((label - RARE_LABEL) >> 8)
  if (row < RARE[0] || row > RARE[1]) return null
  return { character: rareLabelOf(row) + (label & 255), rare: true }
}

const name = (text: string) => PDFName.of(text)
const hex = (value: number): string =>
  value < 0x10000
    ? value.toString(16).padStart(4, '0')
    : hex(0xd800 + ((value - 0x10000) >> 10)) + hex(0xdc00 + ((value - 0x10000) & 0x3ff))

/** a ToUnicode map of `rows` · 256 codes; a bfrange may only change a code's last byte */
function toUnicode(rows: readonly number[], label: (code: number) => number): string {
  let ranges = ''
  for (let start = 0; start < rows.length; start += 100) {
    const some = rows.slice(start, start + 100)
    ranges += `${some.length} beginbfrange\n`
    for (const row of some)
      ranges += `<${hex(row << 8)}> <${hex((row << 8) + 255)}> <${hex(label(row << 8))}>\n`
    ranges += 'endbfrange\n'
  }
  return (
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapType 2 def\n' +
    `1 begincodespacerange <0000> <ffff> endcodespacerange\n${ranges}endcmap end end`
  )
}

/**
 * The pages of `source`, in this order, with fonts that label their codes, and without pictures,
 * which text does not need: they leave `source` before the copy, as they are most of a file. One
 * page more, when there are composite fonts, is for `rareFonts`.
 */
export async function pagesByCode(
  source: PDFDocument,
  pages: readonly number[],
  textOf: (stream: PDFRawStream) => string,
): Promise<Uint8Array> {
  for (const [ref, object] of source.context.enumerateIndirectObjects())
    if (object instanceof PDFRawStream && object.dict.get(name('Subtype')) === name('Image'))
      source.context.delete(ref)
  // Illustrator's own data is most of an .ai
  for (const page of pages) source.getPage(page).node.delete(name('PieceInfo'))
  const doc = await PDFDocument.create({ updateMetadata: false })
  const { context } = doc
  const contents = new Set<PDFObject | undefined>()
  for (const page of await doc.copyPages(source, [...pages])) {
    doc.addPage(page)
    const own = page.node.Contents()
    for (const part of own instanceof PDFArray ? own.asArray() : [own])
      contents.add(context.lookup(part))
  }
  const map = (rows: readonly number[], label: (code: number) => number) =>
    context.register(context.flateStream(toUnicode(rows, label)))
  const all = [...Array(256).keys()]
  const [bytes, words, none] = [map([0], labelOf), map(all, labelOf), map(all, () => NO_LABEL)]
  const rare = map(all.slice(RARE[0], RARE[1] + 1), (code) => rareLabelOf(code >> 8))
  const twins: [PDFRef, PDFRef][] = []
  const isFont = (object: PDFObject): object is PDFDict =>
    object instanceof PDFDict &&
    object.get(name('Type')) === name('Font') &&
    !/CIDFont/.test(String(object.get(name('Subtype'))))
  // what is written inside another object too: a font may be, in the resources, and gets a number
  const label = (object: PDFObject, ref?: PDFRef): void => {
    if (object instanceof PDFArray) object.asArray().forEach((item) => label(item))
    if (!(object instanceof PDFDict)) return
    // PDFium would give an ActualText's characters in place of the codes
    object.delete(name('ActualText'))
    const subtype = object.get(name('Subtype'))
    if (isFont(object)) {
      // PDFium has no outlines of a Type 3 font, whose glyphs are drawings, and draws a composite
      // font that is not embedded in another one, by character
      const composite = subtype === name('Type0')
      const outlined = composite ? isEmbedded(object) : subtype !== name('Type3')
      object.set(name('ToUnicode'), !outlined ? none : composite ? words : bytes)
      if (composite && outlined && ref) {
        const twin = object.clone(context)
        twin.set(name('ToUnicode'), rare)
        twins.push([ref, context.register(twin)])
      }
    }
    for (const [key, value] of object.entries()) {
      const own = isFont(value) ? context.register(value) : undefined
      if (own) object.set(key, own)
      label(value, own)
    }
  }
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    label(object instanceof PDFRawStream ? object.dict : object, ref)
    if (!(object instanceof PDFRawStream)) continue
    const { dict } = object
    if (contents.has(object) || dict.get(name('Subtype')) === name('Form')) {
      const text = textOf(object)
      if (!text.includes('/ActualText')) continue
      const plain = Uint8Array.from(text.replaceAll('/ActualText', '/-ctualText'), (ch) =>
        ch.charCodeAt(0),
      )
      for (const key of ['Filter', 'DecodeParms', 'Length']) dict.delete(name(key))
      const entries = Object.fromEntries(dict.entries().map(([k, v]) => [k.decodeText(), v]))
      context.assign(ref, context.flateStream(plain, entries as never))
    }
  }
  if (twins.length) {
    const { node } = doc.addPage()
    const fonts = twins.flat()
    fonts.forEach((font, i) => node.setFontDictionary(name(`F${i}`), font))
    const texts = fonts.map((_, i) => `BT /F${i} 1 Tf <4141> Tj ET`).join('\n')
    node.addContentStream(context.register(context.stream(texts)))
  }
  return doc.save()
}

/** Each composite font of the copy with its second one, from the copy's last page. */
export function rareFonts(m: VectorPdfium, page: number): Map<number, number> {
  const font = (index: number) => m._FPDFTextObj_GetFont(m._FPDFPage_GetObject(page, index))
  const pairs = m._FPDFPage_CountObjects(page) >> 1
  return new Map(Array.from({ length: pairs }, (_, i) => [font(2 * i), font(2 * i + 1)]))
}

function isEmbedded(font: PDFDict): boolean {
  const descendant = font.lookupMaybe(name('DescendantFonts'), PDFArray)?.lookup(0)
  const descriptor =
    descendant instanceof PDFDict
      ? descendant.lookupMaybe(name('FontDescriptor'), PDFDict)
      : undefined
  return ['FontFile', 'FontFile2', 'FontFile3'].some((key) => descriptor?.has(name(key)))
}
