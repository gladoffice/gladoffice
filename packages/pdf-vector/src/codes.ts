// SPDX-License-Identifier: Apache-2.0
// PDFium's API names a glyph only by its character: FPDFFont_GetGlyphPath looks the character
// up in the font's ToUnicode map, and the text page gives characters, not codes. So a copy of
// the pages is written for it in which every font maps each code to a character of its own, its
// label: in that copy the same calls give codes and take them (docs/spec/svg-editor.md, Import
// of .ai and PDF).
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, type PDFObject } from 'pdf-lib'

// Labels are characters PDFium neither splits, joins nor turns round, in whole rows (high bytes):
// not controls and spaces, Hebrew, Arabic, surrogates and presentation forms.
const LABEL_ROWS = [
  [0xe0, 0xfa],
  [0x01, 0x04],
  [0x09, 0x1f],
  [0x21, 0xd7],
].flatMap(([first, last]) => Array.from({ length: last! - first! + 1 }, (_, i) => first! + i))
// That is 19 rows fewer than there are codes. These go without: in a Unicode-coded font they are
// surrogates and private use. They, and a font PDFium has no outlines of, get half a surrogate pair.
const WITHOUT = [0xd8, 0xea] as const
const NO_LABEL = 0xd800

/** whether PDFium can be asked for the glyph by it */
export const isLabel = (character: number): boolean => LABEL_ROWS.includes(character >> 8)

export function labelOf(code: number): number {
  const row = code >> 8
  if (row >= WITHOUT[0] && row <= WITHOUT[1]) return NO_LABEL
  const nth = row < WITHOUT[0] ? row : row - (WITHOUT[1] - WITHOUT[0] + 1)
  return (LABEL_ROWS[nth]! << 8) + (code & 255)
}

const name = (text: string) => PDFName.of(text)
const hex = (value: number) => value.toString(16).padStart(4, '0')

/** a ToUnicode map of `rows` · 256 codes; a bfrange may only change a code's last byte */
function toUnicode(rows: number, label: (code: number) => number): string {
  let ranges = ''
  for (let start = 0; start < rows; start += 100) {
    const count = Math.min(100, rows - start)
    ranges += `${count} beginbfrange\n`
    for (let row = start; row < start + count; row++)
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
 * which text does not need: they leave `source` before the copy, as they are most of a file.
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
  const map = (rows: number, label: (code: number) => number) =>
    context.register(context.flateStream(toUnicode(rows, label)))
  const [bytes, words, none] = [map(1, labelOf), map(256, labelOf), map(256, () => NO_LABEL)]
  // what is written inside another object too: a font may be, in the resources
  const label = (object: PDFObject): void => {
    if (object instanceof PDFArray) object.asArray().forEach(label)
    if (!(object instanceof PDFDict)) return
    // PDFium would give an ActualText's characters in place of the codes
    object.delete(name('ActualText'))
    const subtype = object.get(name('Subtype'))
    if (object.get(name('Type')) === name('Font') && !/CIDFont/.test(String(subtype))) {
      // PDFium has no outlines of a Type 3 font, whose glyphs are drawings, and draws a composite
      // font that is not embedded in another one, by character
      const composite = subtype === name('Type0')
      const outlined = composite ? isEmbedded(object) : subtype !== name('Type3')
      object.set(name('ToUnicode'), !outlined ? none : composite ? words : bytes)
    }
    object.values().forEach(label)
  }
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    label(object instanceof PDFRawStream ? object.dict : object)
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
