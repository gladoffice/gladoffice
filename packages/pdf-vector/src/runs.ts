// SPDX-License-Identifier: Apache-2.0
// Each text object's glyphs by code, and its string where every code is one plain character
// (docs/spec/svg-editor.md, Import of .ai and PDF: Text).
import { apply, invert, type Matrix } from './matrix'
import type { VectorPdfium } from './pdfium'

const PAGEOBJ_TEXT = 1
const PAGEOBJ_FORM = 5
/** how far a glyph may be from where our own layout puts it, in font sizes */
const PLACE_TOLERANCE = 0.02

export interface Glyph {
  /** the label the font takes for it (`codes.ts`) */
  code: number
  /** its origin in page space */
  x: number
  y: number
}

export interface Run {
  /** the font to ask for its glyphs */
  font: number
  glyphs: Glyph[]
  /** null when a code is not one plain character of its own */
  text: string | null
}

/** a page of the file or of its copy by code */
export interface OpenPage {
  page: number
  textPage: number
}

/** The page's text objects, those in forms too, in drawing order. */
function textObjects(m: VectorPdfium, page: number, max: number): number[] {
  const found: number[] = []
  let left = max
  const walk = (count: number, get: (index: number) => number, depth: number) => {
    for (let i = 0; i < count && left-- > 0; i++) {
      const obj = get(i)
      const type = m._FPDFPageObj_GetType(obj)
      if (type === PAGEOBJ_TEXT) found.push(obj)
      else if (type === PAGEOBJ_FORM && depth < 32)
        walk(m._FPDFFormObj_CountObjects!(obj), (k) => m._FPDFFormObj_GetObject!(obj, k), depth + 1)
    }
  }
  walk(m._FPDFPage_CountObjects(page), (i) => m._FPDFPage_GetObject(page, i), 0)
  return found
}

type Char = Glyph & { unmapped: boolean }

/** Each text object's characters, in the copy its codes. */
function charsByObject(m: VectorPdfium, textPage: number): Map<number, Char[]> {
  const byObject = new Map<number, Char[]>()
  const count = m._FPDFText_CountChars(textPage)
  const xy = m._malloc(16)
  const double = (index: number) => m.HEAPF64[(xy >> 3) + index]!
  try {
    for (let i = 0; i < count; i++) {
      // PDFium adds spaces and line breaks of its own between words: they have no glyph
      if (m._FPDFText_IsGenerated(textPage, i) === 1) continue
      const obj = m._FPDFText_GetTextObject(textPage, i)
      let code = m._FPDFText_GetUnicode(textPage, i)
      // a character past U+FFFF is two entries, a surrogate each
      if (code >> 10 === 0x37) continue
      if (code >> 10 === 0x36)
        code = 0x10000 + ((code & 0x3ff) << 10) + (m._FPDFText_GetUnicode(textPage, i + 1) & 0x3ff)
      if (!obj || !m._FPDFText_GetCharOrigin(textPage, i, xy, xy + 8)) continue
      const unmapped = m._FPDFText_HasUnicodeMapError(textPage, i) === 1
      const chars = byObject.get(obj)
      const char = { code, x: double(0), y: double(1), unmapped }
      if (chars) chars.push(char)
      else byObject.set(obj, [char])
    }
  } finally {
    m._free(xy)
  }
  return byObject
}

/** marked content that says other text than its codes do, as for a ligature */
function hasActualText(m: VectorPdfium, obj: number, key: number): boolean {
  for (let i = 0; i < m._FPDFPageObj_CountMarks(obj); i++)
    if (m._FPDFPageObjMark_GetParamValueType(m._FPDFPageObj_GetMark(obj, i), key)) return true
  return false
}

/** whether it is a space, of which PDFium's text page leaves out a second one in a row */
function isEmpty(m: VectorPdfium, obj: number): boolean {
  const f4 = m._malloc(16)
  const known = m._FPDFPageObj_GetBounds(obj, f4, f4 + 4, f4 + 8, f4 + 12)
  const [left, bottom, right, top] = m.HEAPF32.slice(f4 >> 2, (f4 >> 2) + 4)
  m._free(f4)
  return !known || Math.min(right! - left!, top! - bottom!) < 0.01
}

/** The runs of a page by text object; none when its copy by code does not have the same. */
export function readRuns(
  m: VectorPdfium,
  file: OpenPage,
  copy: OpenPage,
  max: number,
): Map<number, Run> {
  const runs = new Map<number, Run>()
  const objects = textObjects(m, file.page, max)
  const copies = textObjects(m, copy.page, max)
  if (objects.length !== copies.length) return runs
  const chars = charsByObject(m, file.textPage)
  const codes = charsByObject(m, copy.textPage)
  // each font's characters with their code; null for one that two codes have, such as the
  // letter and its small capital
  const claims = new Map<number, Map<number, number | null>>()
  const plain = new Map<Run, Char[]>()
  const key = m._malloc(11)
  m.HEAPU8.set(new TextEncoder().encode('ActualText\0'), key)
  objects.forEach((obj, i) => {
    const glyphs = codes.get(copies[i]!) ?? (isEmpty(m, obj) ? [] : undefined)
    if (!glyphs) return
    const run: Run = { font: m._FPDFTextObj_GetFont(copies[i]!), glyphs, text: null }
    runs.set(obj, run)
    const own = chars.get(obj)
    if (own?.length !== glyphs.length) return
    const claimed = claims.get(run.font) ?? new Map<number, number | null>()
    claims.set(run.font, claimed)
    own.forEach(({ code }, k) => {
      const before = claimed.get(code)
      claimed.set(code, before === undefined || before === glyphs[k]!.code ? glyphs[k]!.code : null)
    })
    const isPlain = own.every(
      (c, k) =>
        !c.unmapped &&
        !/\p{C}/u.test(String.fromCodePoint(c.code)) &&
        Math.hypot(c.x - glyphs[k]!.x, c.y - glyphs[k]!.y) < 0.01,
    )
    if (isPlain && !hasActualText(m, obj, key)) plain.set(run, own)
  })
  m._free(key)
  for (const [run, own] of plain)
    if (own.every(({ code }) => claims.get(run.font)!.get(code) !== null))
      run.text = own.map((c) => String.fromCodePoint(c.code)).join('')
  return runs
}

/**
 * Whether plain layout, each glyph as far after the last as the font says, puts every glyph
 * where the PDF has it. `matrix` is the text object's, from text space to page space.
 */
export function laysOutAlike(m: VectorPdfium, run: Run, matrix: Matrix, size: number): boolean {
  const back = invert(matrix)
  if (!back || !(size > 0)) return false
  const width = m._malloc(4)
  const widths = new Map<number, number>()
  try {
    let along = 0
    return run.glyphs.every((glyph) => {
      const [x, y] = apply(back, glyph.x, glyph.y)
      const alike = Math.hypot(x - along, y) <= PLACE_TOLERANCE * size
      let advance = widths.get(glyph.code)
      if (advance === undefined) {
        const known = m._FPDFFont_GetGlyphWidth(run.font, glyph.code, size, width)
        advance = known ? m.HEAPF32[width >> 2]! : NaN
        widths.set(glyph.code, advance)
      }
      along += advance
      return alike
    })
  } finally {
    m._free(width)
  }
}
