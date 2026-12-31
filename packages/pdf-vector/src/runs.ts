// SPDX-License-Identifier: Apache-2.0
// Each text object's glyphs by code, and its string where every code is one plain character
// (docs/spec/svg-editor.md, Import of .ai and PDF: Text).
import { askedBy } from './codes'
import { apply, invert, type Matrix } from './matrix'
import type { VectorPdfium } from './pdfium'

const PAGEOBJ_TEXT = 1
const PAGEOBJ_FORM = 5
/** how far a glyph may be from where our own layout puts it, in font sizes: 20 of TJ's units */
const PLACE_TOLERANCE = 0.0205
// Where texts are put to be read, in font sizes: each on a line of its own, a new column after so
// many, near enough to the origin for exact coordinates.
const LINES = 100
const LINE_STEP = 50
const COLUMN_STEP = 200

export interface Glyph {
  /** the label the font takes for it (`codes.ts`) */
  code: number
  /** its origin in the text object's own space */
  x: number
  y: number
}

export interface Run {
  /** the font to ask for its glyphs, and for the rare codes of a composite one (`askGlyph`) */
  font: number
  rareFont: number | undefined
  size: number
  glyphs: Glyph[]
  /** null when a code is not one plain character of its own */
  text: string | null
}

/** What to ask PDFium for a glyph's outline or width; null when it cannot be asked. */
export function askGlyph(run: Run, code: number): { font: number; character: number } | null {
  const asked = askedBy(code)
  const font = asked?.rare ? run.rareFont : run.font
  return asked && font ? { font, character: asked.character } : null
}

/** The page's first `max` text objects, those in forms too, in drawing order. */
function textObjects(m: VectorPdfium, page: number, max: number): number[] {
  const found: number[] = []
  const walk = (count: number, get: (index: number) => number, depth: number) => {
    for (let i = 0; i < count && found.length < max; i++) {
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
function charsByObject(m: VectorPdfium, page: number): Map<number, Char[]> {
  const byObject = new Map<number, Char[]>()
  // text space from page space, through the forms the object is in
  const spaces = new Map<number, Matrix | null>()
  const textPage = m._FPDFText_LoadPage(page)
  const count = textPage ? m._FPDFText_CountChars(textPage) : 0
  const f6 = m._malloc(24)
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
      if (!spaces.has(obj)) {
        const known = m._FPDFText_GetMatrix(textPage, i, f6)
        const matrix = Array.from(m.HEAPF32.subarray(f6 >> 2, (f6 >> 2) + 6)) as unknown as Matrix
        spaces.set(obj, known ? invert(matrix) : null)
      }
      const space = spaces.get(obj)
      if (!space) continue
      const unmapped = m._FPDFText_HasUnicodeMapError(textPage, i) === 1
      const chars = byObject.get(obj)
      const [x, y] = apply(space, double(0), double(1))
      const char = { code, x, y, unmapped }
      if (chars) chars.push(char)
      else byObject.set(obj, [char])
    }
  } finally {
    m._free(xy)
    m._free(f6)
    if (textPage) m._FPDFText_ClosePage(textPage)
  }
  return byObject
}

function fontSize(m: VectorPdfium, obj: number): number {
  const f = m._malloc(4)
  const size = m._FPDFTextObj_GetFontSize(obj, f) ? m.HEAPF32[f >> 2]! : 1
  m._free(f)
  return size
}

/** marked content that says other text than its codes do, as for a ligature */
function hasActualText(m: VectorPdfium, obj: number, key: number): boolean {
  for (let i = 0; i < m._FPDFPageObj_CountMarks(obj); i++)
    if (m._FPDFPageObjMark_GetParamValueType(m._FPDFPageObj_GetMark(obj, i), key)) return true
  return false
}

/**
 * Gives each text object of the copy a place of its own, away from the others: PDFium's text
 * page leaves out one that repeats another in nearly the same place (an outline over its fill, a
 * shadow, a second space).
 */
function spread(m: VectorPdfium, objects: readonly number[]): void {
  const f6 = m._malloc(24)
  objects.forEach((obj, i) => {
    const size = fontSize(m, obj)
    // not from 0, where spaces of two sizes could meet
    const x = (Math.floor(i / LINES) + 1) * COLUMN_STEP * size
    const y = (i % LINES) * LINE_STEP * size
    m.HEAPF32.set([1, 0, 0, 1, x, y], f6 >> 2)
    m._FPDFPageObj_SetMatrix(obj, f6)
  })
  m._free(f6)
}

/** The runs of a page by text object; none when its copy by code does not have the same. */
export function readRuns(
  m: VectorPdfium,
  page: number,
  copy: number,
  max: number,
  rareFonts: () => ReadonlyMap<number, number>,
): Map<number, Run> {
  const runs = new Map<number, Run>()
  const objects = textObjects(m, page, max)
  const copies = textObjects(m, copy, max)
  if (objects.length !== copies.length) return runs
  spread(m, copies)
  const chars = charsByObject(m, page)
  const codes = charsByObject(m, copy)
  // each font's characters with their code; null for one that two codes have, such as the
  // letter and its small capital
  const claims = new Map<number, Map<number, number | null>>()
  const plain = new Map<Run, Char[]>()
  const key = m._malloc(11)
  m.HEAPU8.set(new TextEncoder().encode('ActualText\0'), key)
  objects.forEach((obj, i) => {
    const glyphs = codes.get(copies[i]!)
    if (!glyphs) return
    const [font, size] = [m._FPDFTextObj_GetFont(copies[i]!), fontSize(m, obj)]
    const rareFont = glyphs.some(({ code }) => askedBy(code)?.rare)
      ? rareFonts().get(font)
      : undefined
    const run: Run = { font, rareFont, size, glyphs, text: null }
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
        Math.hypot(c.x - glyphs[k]!.x, c.y - glyphs[k]!.y) < PLACE_TOLERANCE * size,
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
 * where the PDF has it.
 */
export function laysOutAlike(m: VectorPdfium, run: Run): boolean {
  const { size } = run
  if (!(size > 0)) return false
  const width = m._malloc(4)
  const widths = new Map<number, number>()
  try {
    let along = 0
    return run.glyphs.every((glyph) => {
      const alike = Math.hypot(glyph.x - along, glyph.y) <= PLACE_TOLERANCE * size
      let advance = widths.get(glyph.code)
      if (advance === undefined) {
        const ask = askGlyph(run, glyph.code)
        const known = ask && m._FPDFFont_GetGlyphWidth(ask.font, ask.character, size, width)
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
