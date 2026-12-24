// SPDX-License-Identifier: Apache-2.0
// A PDF page's drawing as SVG the SVG Vector editor imports as editable shapes
// (docs/spec/svg-editor.md, Import of .ai and PDF).
import { toBase64 } from '@gladoffice/platform/base64'
import { encodePng } from '@gladoffice/platform/png'
import { extract } from '@gladoffice/pdf2docx'
import { readPaintEvents, type Matrix, type Paint, type PaintEvent } from './content'
import { FILLMODE_ALTERNATE, TEXT_INVISIBLE, type VectorPdfium } from './pdfium'

const PAGEOBJ_TEXT = 1
const PAGEOBJ_PATH = 2
const PAGEOBJ_IMAGE = 3
const PAGEOBJ_SHADING = 4
const PAGEOBJ_FORM = 5
const KIND: Record<number, PaintEvent['kind']> = {
  [PAGEOBJ_TEXT]: 'text',
  [PAGEOBJ_PATH]: 'path',
  [PAGEOBJ_IMAGE]: 'image',
  [PAGEOBJ_SHADING]: 'shading',
  [PAGEOBJ_FORM]: 'form',
}
const SEGMENT_BEZIERTO = 1
const SEGMENT_MOVETO = 2
// Illustrator nests groups in forms a few deep; a crafted file must not recurse forever
const FORM_DEPTH_MAX = 32
// a picture is kept at its own pixel size up to this many pixels (16 MP)
const PICTURE_PIXELS_MAX = 4096 * 4096
/**
 * One import's work, whatever its pages hold (forms drawn many times included): past it the
 * rest is left out with the `budget` note. 64 MP is four full-page photos at their size.
 * `paintMegabytes`: pdf-lib parses and copies the whole file before any budget can stop it,
 * so a larger file (an `.ai` is mostly its AIPrivateData and pictures) skips that pass and
 * is drawn by PDFium alone, with the `large` note; so is a page past `paintCharacters` of
 * decoded content. `parts`: path segments, gradient stops, dashes and text characters.
 */
export const DEFAULT_BUDGET = {
  pictureMegapixels: 64,
  objects: 100_000,
  parts: 5_000_000,
  paintMegabytes: 100,
  paintCharacters: 64_000_000,
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

const apply = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

/** `outer ∘ inner`: a point goes through `inner` first */
function compose(outer: Matrix, inner: Matrix): Matrix {
  const [a, b, c, d, e, f] = outer
  const [a2, b2, c2, d2, e2, f2] = inner
  return [
    a * a2 + c * b2,
    b * a2 + d * b2,
    a * c2 + c * d2,
    b * c2 + d * d2,
    a * e2 + c * f2 + e,
    b * e2 + d * f2 + f,
  ]
}

const num = (value: number): string => {
  const rounded = Math.round(value * 1000) / 1000
  return Object.is(rounded, -0) ? '0' : String(rounded)
}
// control characters (a PDF's text may hold them) are not allowed in XML at all
const escapeXml = (text: string): string =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/[<>&"]/g, (ch) => `&${{ '<': 'lt', '>': 'gt', '&': 'amp', '"': 'quot' }[ch]};`)
const hex = (r: number, g: number, b: number): string =>
  '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')

export interface PdfToSvgOptions {
  /** 0-based pages to convert; all when absent */
  pages?: readonly number[]
  /**
   * Whether text in this family stays editable text (the editor has the font or a
   * metric-compatible stand-in); other text becomes outlines. All outlines when absent.
   */
  keepsFont?: (family: string) => boolean
  /** a locked PDF's open password */
  password?: string
  /** the import's work limit (DEFAULT_BUDGET by default) */
  budget?: Partial<typeof DEFAULT_BUDGET>
}

/** what is left of an import's budget, shared by its pages */
interface Budget {
  pixels: number
  objects: number
  parts: number
}

export interface SvgPage {
  /** 0-based */
  index: number
  width: number
  height: number
  svg: string
  /** what could not be kept, once per kind (`shading`, `rotated`, …) */
  warnings: string[]
}

/** One page's walk: the SVG it builds, its definitions and what it could not keep. */
class PageWriter {
  readonly defs: string[] = []
  readonly warnings = new Set<string>()
  private clipIds = new Map<string, string>()
  private gradients = 0
  private readonly f6: number
  private readonly u4: number

  constructor(
    private readonly m: VectorPdfium,
    private readonly doc: number,
    private readonly page: number,
    private readonly textPage: number,
    /** page space (y up) → SVG space (y down, origin at the crop box's top left) */
    private readonly toSvg: Matrix,
    private readonly keepsFont: (family: string) => boolean,
    private readonly glyphOrigins: Map<number, { code: number; x: number; y: number }[]>,
    private readonly budget: Budget,
  ) {
    this.f6 = m._malloc(6 * 4)
    this.u4 = m._malloc(4 * 4)
  }

  dispose(): void {
    this.m._free(this.f6)
    this.m._free(this.u4)
  }

  /** takes `parts` of the budget, or notes that they are left out */
  private takes(parts: number): boolean {
    if (this.budget.parts >= parts) {
      this.budget.parts -= parts
      return true
    }
    this.warnings.add('budget')
    return false
  }

  private matrixOf(obj: number): Matrix {
    const { m, f6 } = this
    if (!m._FPDFPageObj_GetMatrix(obj, f6)) return IDENTITY
    const base = f6 >> 2
    return [0, 1, 2, 3, 4, 5].map((i) => m.HEAPF32[base + i]!) as unknown as Matrix
  }

  private colour(
    read: (o: number, r: number, g: number, b: number, a: number) => number,
    obj: number,
  ): { color: string; alpha: number } | null {
    const { m, u4 } = this
    if (!read.call(m, obj, u4, u4 + 4, u4 + 8, u4 + 12)) return null
    const base = u4 >> 2
    return {
      color: hex(m.HEAPU32[base]! & 255, m.HEAPU32[base + 1]! & 255, m.HEAPU32[base + 2]! & 255),
      alpha: (m.HEAPU32[base + 3]! & 255) / 255,
    }
  }

  /** a segment list (path, clip or glyph) as path data in SVG space */
  private pathData(count: number, segment: (index: number) => number, matrix: Matrix): string {
    if (!this.takes(count)) return ''
    const { m, f6 } = this
    const full = compose(this.toSvg, matrix)
    const parts: string[] = []
    let curve: string[] = []
    for (let i = 0; i < count; i++) {
      const seg = segment(i)
      if (!seg || !m._FPDFPathSegment_GetPoint(seg, f6, f6 + 4)) continue
      const px = m.HEAPF32[f6 >> 2]!
      const py = m.HEAPF32[(f6 >> 2) + 1]!
      const x = full[0] * px + full[2] * py + full[4]
      const y = full[1] * px + full[3] * py + full[5]
      const type = m._FPDFPathSegment_GetType(seg)
      const point = `${num(x)} ${num(y)}`
      if (type === SEGMENT_BEZIERTO) {
        curve.push(point)
        // a cubic is three BEZIERTO segments in a row: two control points, then the end
        if (curve.length === 3) {
          parts.push(`C${curve.join(' ')}`)
          curve = []
        }
      } else {
        curve = []
        parts.push(`${type === SEGMENT_MOVETO ? 'M' : 'L'}${point}`)
      }
      if (m._FPDFPathSegment_GetClose(seg)) parts.push('Z')
    }
    return parts.join('')
  }

  /** the object's clipping paths (in its parent's space) as nested clip groups */
  private clipGroups(obj: number, parent: Matrix): { open: string; close: string } {
    const m = this.m
    const clip = m._FPDFPageObj_GetClipPath?.(obj)
    if (!clip) return { open: '', close: '' }
    const paths = m._FPDFClipPath_CountPaths!(clip)
    let open = ''
    let close = ''
    for (let p = 0; p < paths; p++) {
      const segs = m._FPDFClipPath_CountPathSegments!(clip, p)
      if (segs <= 0) continue
      const d = this.pathData(segs, (s) => m._FPDFClipPath_GetPathSegment!(clip, p, s), parent)
      if (!d || this.coversPage(d)) continue
      let id = this.clipIds.get(d)
      if (!id) {
        id = `clip${this.clipIds.size + 1}`
        this.clipIds.set(d, id)
        this.defs.push(`<clipPath id="${id}"><path d="${d}"/></clipPath>`)
      }
      open += `<g clip-path="url(#${id})">`
      close += '</g>'
    }
    return { open, close }
  }

  /** a rectangle around the whole page: the artboard clip Illustrator puts on everything */
  private coversPage(d: string): boolean {
    const match = /^M(\S+) (\S+)L(\S+) (\S+)L(\S+) (\S+)L(\S+) (\S+)(?:L\S+ \S+)?Z?$/.exec(d)
    if (!match) return false
    const xs = [match[1], match[3], match[5], match[7]].map(Number)
    const ys = [match[2], match[4], match[6], match[8]].map(Number)
    const [width, height] = [this.pageWidth, this.pageHeight]
    return (
      Math.min(...xs) <= 0.5 &&
      Math.min(...ys) <= 0.5 &&
      Math.max(...xs) >= width - 0.5 &&
      Math.max(...ys) >= height - 0.5 &&
      new Set(xs.map(Math.round)).size <= 2 &&
      new Set(ys.map(Math.round)).size <= 2
    )
  }

  pageWidth = 0
  pageHeight = 0

  /**
   * One content level's objects (a page's or a form's), each paired with the next paint
   * event of its kind: PDFium makes one object per painting operator, in order, and content.ts
   * emits no event where PDFium makes no object (an empty string, a moveto-only path, a
   * shading it cannot load).
   */
  visitAll(
    count: number,
    get: (index: number) => number,
    parent: Matrix,
    depth: number,
    events: readonly PaintEvent[],
  ): string {
    let body = ''
    let cursor = 0
    // the kinds with no event left: not looked for again, or a long level would be quadratic
    const none = new Set<PaintEvent['kind'] | undefined>()
    for (let i = 0; i < count; i++) {
      const obj = get(i)
      if (!obj) continue
      if (this.budget.objects-- <= 0) {
        this.warnings.add('budget')
        break
      }
      const kind = KIND[this.m._FPDFPageObj_GetType(obj)]
      let at = none.has(kind) ? events.length : cursor
      while (at < events.length && events[at]!.kind !== kind) at++
      if (at < events.length) cursor = at + 1
      else none.add(kind)
      body += this.visit(obj, parent, depth, events[at])
    }
    return body
  }

  private visit(obj: number, parent: Matrix, depth: number, event?: PaintEvent): string {
    const m = this.m
    const type = m._FPDFPageObj_GetType(obj)
    const own = compose(parent, this.matrixOf(obj))
    let body = ''
    if (type === PAGEOBJ_FORM) {
      if (depth >= FORM_DEPTH_MAX || !m._FPDFFormObj_CountObjects) return ''
      body = this.visitAll(
        m._FPDFFormObj_CountObjects(obj),
        (i) => m._FPDFFormObj_GetObject!(obj, i),
        own,
        depth + 1,
        event?.children ?? [],
      )
      if (body) body = `<g>${body}</g>`
    } else if (type === PAGEOBJ_PATH) body = this.path(obj, own, parent, event)
    else if (type === PAGEOBJ_TEXT) body = this.text(obj, own, parent, event)
    else if (type === PAGEOBJ_IMAGE) body = this.picture(obj, own, event)
    else if (type === PAGEOBJ_SHADING) body = this.shading(own, event)
    if (!body) return ''
    // soft masks are not imported yet: the object is kept whole, and the note says so
    if (event?.masked) this.warnings.add('mask')
    // the blend mode goes on the element itself (svg-effects.md, Blend modes)
    if (event?.blend) body = body.replace(/^<(\w+)/, `<$1 mix-blend-mode="${event.blend}"`)
    const { open, close } = this.clipGroups(obj, parent)
    return open + body + close
  }

  /**
   * A pattern or shading as a gradient in the definitions, its URL; null (with its note) for
   * one that is no gradient here. `toPage` maps the gradient's space onto the page.
   */
  private gradientUrl(paint: Paint, toPage: Matrix): string | null {
    if ('leftOut' in paint) {
      this.warnings.add(paint.leftOut)
      return null
    }
    const { type, coords, matrix, stops } = paint.gradient
    if (!this.takes(stops.length)) return null
    // the model has no gradientTransform: the points are placed, a skew is approximated
    const full = compose(compose(this.toSvg, toPage), matrix)
    const id = `gradient${++this.gradients}`
    const stopTags = stops
      .map((s) => `<stop offset="${num(s.offset)}" stop-color="${s.color}"/>`)
      .join('')
    if (type === 'linear') {
      const [x1, y1] = apply(full, coords[0]!, coords[1]!)
      const [x2, y2] = apply(full, coords[2]!, coords[3]!)
      this.defs.push(
        `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}">${stopTags}</linearGradient>`,
      )
    } else {
      // the start circle's radius has no place in the model: its centre is the focal point
      const [fx, fy] = apply(full, coords[0]!, coords[1]!)
      const [cx, cy] = apply(full, coords[3]!, coords[4]!)
      const r = coords[5]! * Math.sqrt(Math.abs(full[0] * full[3] - full[1] * full[2]))
      if (!(r > 0)) return null
      this.defs.push(
        `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${num(cx)}" cy="${num(cy)}" r="${num(r)}" fx="${num(fx)}" fy="${num(fy)}">${stopTags}</radialGradient>`,
      )
    }
    return `url(#${id})`
  }

  /** `sh`: the shading paints all its clip lets through, so a page-sized box under the clip */
  private shading(matrix: Matrix, event?: PaintEvent): string {
    if (!event?.shading) {
      this.warnings.add('shading')
      return ''
    }
    const url = this.gradientUrl(event.shading, matrix)
    if (!url) return ''
    return `<rect width="${num(this.pageWidth)}" height="${num(this.pageHeight)}" fill="${url}"/>`
  }

  private path(obj: number, matrix: Matrix, parent: Matrix, event?: PaintEvent): string {
    const m = this.m
    const { u4, f6 } = this
    if (!m._FPDFPath_GetDrawMode(obj, u4, u4 + 4)) return ''
    const fillMode = m.HEAPU32[u4 >> 2]! | 0
    const stroked = m.HEAPU32[(u4 >> 2) + 1]! !== 0
    if (fillMode === 0 && !stroked) return ''
    const d = this.pathData(
      m._FPDFPath_CountSegments(obj),
      (s) => m._FPDFPath_GetPathSegment(obj, s),
      matrix,
    )
    if (!d) return ''
    const attrs = [`d="${d}"`]
    // a pattern's colour reads as white or grey from PDFium: its gradient, or no paint at all
    // (a pattern is in the content stream's own space, `parent`)
    const fillPattern =
      fillMode !== 0 && event?.fill ? this.gradientUrl(event.fill, parent) : undefined
    const strokePattern =
      stroked && event?.stroke ? this.gradientUrl(event.stroke, parent) : undefined
    const fills = fillMode !== 0 && fillPattern !== null
    if (!fills && !(stroked && strokePattern !== null)) return ''
    if (fills) {
      const fill = this.colour(m._FPDFPageObj_GetFillColor, obj)
      attrs.push(`fill="${fillPattern ?? fill?.color ?? '#000000'}"`)
      if (fill && fill.alpha < 1) attrs.push(`fill-opacity="${num(fill.alpha)}"`)
      if (fillMode === FILLMODE_ALTERNATE) attrs.push('fill-rule="evenodd"')
    } else attrs.push('fill="none"')
    if (stroked && strokePattern !== null) {
      const stroke = this.colour(m._FPDFPageObj_GetStrokeColor, obj)
      // stroke parts scale with the drawing (a uniform scale is all SVG strokes have)
      const scale = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2])) || 1
      let width = 1
      if (m._FPDFPageObj_GetStrokeWidth(obj, f6)) width = m.HEAPF32[f6 >> 2]!
      attrs.push(`stroke="${strokePattern ?? stroke?.color ?? '#000000'}"`)
      if (stroke && stroke.alpha < 1) attrs.push(`stroke-opacity="${num(stroke.alpha)}"`)
      // a zero width is the thinnest line the device draws (PDF 8.4.3.2)
      attrs.push(`stroke-width="${num(width > 0 ? width * scale : 1)}"`)
      const cap = ['', 'round', 'square'][m._FPDFPageObj_GetLineCap(obj)]
      if (cap) attrs.push(`stroke-linecap="${cap}"`)
      const join = ['', 'round', 'bevel'][m._FPDFPageObj_GetLineJoin(obj)]
      if (join) attrs.push(`stroke-linejoin="${join}"`)
      const dashes = this.dashes(obj, scale)
      if (dashes) attrs.push(dashes)
    }
    return `<path ${attrs.join(' ')}/>`
  }

  private dashes(obj: number, scale: number): string {
    const m = this.m
    const count = m._FPDFPageObj_GetDashCount(obj)
    if (count <= 0 || !this.takes(count)) return ''
    const buffer = m._malloc(count * 4)
    try {
      if (!m._FPDFPageObj_GetDashArray(obj, buffer, count)) return ''
      const values = Array.from(m.HEAPF32.subarray(buffer >> 2, (buffer >> 2) + count))
      if (values.every((v) => v <= 0)) return ''
      let phase = 0
      if (m._FPDFPageObj_GetDashPhase(obj, this.f6)) phase = m.HEAPF32[this.f6 >> 2]!
      const array = `stroke-dasharray="${values.map((v) => num(v * scale)).join(' ')}"`
      return phase ? `${array} stroke-dashoffset="${num(phase * scale)}"` : array
    } finally {
      m._free(buffer)
    }
  }

  private fontOf(obj: number): { family: string; weight: number; italic: boolean; font: number } {
    const m = this.m
    const font = m._FPDFTextObj_GetFont(obj)
    let name = ''
    if (font) {
      const needed = m._FPDFFont_GetBaseFontName(font, 0, 0)
      if (needed > 1) {
        const buffer = m._malloc(needed)
        m._FPDFFont_GetBaseFontName(font, buffer, needed)
        name = new TextDecoder().decode(m.HEAPU8.subarray(buffer, buffer + needed - 1))
        m._free(buffer)
      }
    }
    const weight = font ? m._FPDFFont_GetWeight(font) : -1
    let italic = /italic|oblique/i.test(name)
    if (font && m._FPDFFont_GetItalicAngle(font, this.u4))
      italic ||= (m.HEAPU32[this.u4 >> 2]! | 0) !== 0
    return {
      family: extract.familyFromPsName(name) || name,
      weight: weight > 0 ? weight : /bold|black|heavy/i.test(name) ? 700 : 400,
      italic,
      font,
    }
  }

  private textOf(obj: number): string {
    const m = this.m
    const needed = m._FPDFTextObj_GetText(obj, this.textPage, 0, 0)
    if (needed <= 2) return ''
    const buffer = m._malloc(needed)
    try {
      m._FPDFTextObj_GetText(obj, this.textPage, buffer, needed)
      return new TextDecoder('utf-16le').decode(m.HEAPU8.subarray(buffer, buffer + needed - 2))
    } finally {
      m._free(buffer)
    }
  }

  private text(obj: number, matrix: Matrix, parent: Matrix, event?: PaintEvent): string {
    const m = this.m
    const mode = m._FPDFTextObj_GetTextRenderMode(obj)
    if (mode === TEXT_INVISIBLE || mode === 7) return ''
    const content = this.textOf(obj)
    if (!content.trim() || !this.takes(content.length)) return ''
    let size = 1
    if (m._FPDFTextObj_GetFontSize(obj, this.f6)) size = m.HEAPF32[this.f6 >> 2]!
    const pattern = event?.fill ? this.gradientUrl(event.fill, parent) : undefined
    const fill = pattern
      ? { color: pattern, alpha: 1 }
      : this.colour(m._FPDFPageObj_GetFillColor, obj)
    const stroke = this.colour(m._FPDFPageObj_GetStrokeColor, obj)
    // a pattern that is no gradient here leaves the text unfilled, never white (its note says so)
    const fills = mode % 4 !== 1 && pattern !== null
    const strokes = mode % 4 === 1 || mode % 4 === 2
    const paint = [
      `fill="${fills ? (fill?.color ?? '#000000') : 'none'}"`,
      ...(fills && fill && fill.alpha < 1 ? [`fill-opacity="${num(fill.alpha)}"`] : []),
      ...(strokes ? [`stroke="${stroke?.color ?? '#000000'}"`] : []),
    ].join(' ')
    const font = this.fontOf(obj)
    if (this.keepsFont(font.family)) {
      // glyph space is y-up; SVG text is y-down: flip it inside the text's own transform
      const [a, b, c, d, e, f] = compose(compose(this.toSvg, matrix), [1, 0, 0, -1, 0, 0])
      const style = [
        `font-family="${escapeXml(font.family)}"`,
        `font-size="${num(size)}"`,
        ...(font.weight !== 400 ? [`font-weight="${font.weight}"`] : []),
        ...(font.italic ? ['font-style="italic"'] : []),
      ].join(' ')
      const plain = Math.abs(b) < 1e-6 && Math.abs(c) < 1e-6 && Math.abs(a - d) < 1e-6 && a > 0
      const place = plain
        ? `x="${num(e)}" y="${num(f)}" font-size="${num(size * a)}"`
        : `transform="matrix(${[a, b, c, d, e, f].map(num).join(' ')})"`
      const sized = plain ? style.replace(/ font-size="[^"]*"/, '') : style
      return `<text ${place} ${sized} ${paint} xml:space="preserve">${escapeXml(content)}</text>`
    }
    return this.outlines(obj, matrix, font.font, size, paint)
  }

  /** the text object's glyphs as one path, each at its origin on the page */
  private outlines(obj: number, matrix: Matrix, font: number, size: number, paint: string): string {
    const m = this.m
    const glyphs = this.glyphOrigins.get(obj) ?? []
    if (!font || glyphs.length === 0) return ''
    // outlines come in em units (asked at size 1, as PDFium 2.15 gives them at any size):
    // scaled by the font size, then the object's matrix without its move
    const linear = [matrix[0], matrix[1], matrix[2], matrix[3]].map((v) => v * size)
    let d = ''
    for (const glyph of glyphs) {
      const path = m._FPDFFont_GetGlyphPath(font, glyph.code, 1)
      if (!path) continue
      const count = m._FPDFGlyphPath_CountGlyphSegments(path)
      d += this.pathData(count, (s) => m._FPDFGlyphPath_GetGlyphPathSegment(path, s), [
        linear[0]!,
        linear[1]!,
        linear[2]!,
        linear[3]!,
        glyph.x,
        glyph.y,
      ])
    }
    return d ? `<path d="${d}" ${paint}/>` : ''
  }

  private picture(obj: number, matrix: Matrix, event?: PaintEvent): string {
    if (this.budget.pixels <= 0) {
      this.warnings.add('budget')
      return ''
    }
    const pixels = this.pictureRgba(obj)
    if (!pixels) {
      this.warnings.add('picture')
      return ''
    }
    this.budget.pixels -= pixels.width * pixels.height
    const png = encodePng(pixels.width, pixels.height, pixels.rgba)
    // the image fills the unit square with its top row at y = 1 (PDF 8.9.4)
    const [a, b, c, d, e, f] = compose(compose(this.toSvg, matrix), [1, 0, 0, -1, 0, 1])
    const opacity = event?.alpha !== undefined ? ` opacity="${num(event.alpha)}"` : ''
    return (
      `<image width="1" height="1" preserveAspectRatio="none"${opacity} ` +
      `transform="matrix(${[a, b, c, d, e, f].map(num).join(' ')})" ` +
      `href="data:image/png;base64,${toBase64(png)}"/>`
    )
  }

  /**
   * The picture at its own pixel size, its masks applied: PDFium renders it through its
   * matrix, so the matrix is set to the plain pixel size for the render and put back.
   */
  private pictureRgba(obj: number): { rgba: Uint8Array; width: number; height: number } | null {
    const { m, f6 } = this
    if (!m._FPDFImageObj_GetImagePixelSize(obj, this.u4, this.u4 + 4)) return null
    let width = m.HEAPU32[this.u4 >> 2]!
    let height = m.HEAPU32[(this.u4 >> 2) + 1]!
    if (!width || !height) return null
    const shrink = Math.min(1, Math.sqrt(PICTURE_PIXELS_MAX / (width * height)))
    width = Math.max(1, Math.round(width * shrink))
    height = Math.max(1, Math.round(height * shrink))
    if (!m._FPDFPageObj_GetMatrix(obj, f6)) return null
    const saved = Array.from(m.HEAPF32.subarray(f6 >> 2, (f6 >> 2) + 6))
    m.HEAPF32.set([width, 0, 0, height, 0, 0], f6 >> 2)
    m._FPDFPageObj_SetMatrix(obj, f6)
    try {
      const bitmap = m._FPDFImageObj_GetRenderedBitmap(this.doc, this.page, obj)
      if (!bitmap) return null
      try {
        return bitmapRgba(m, bitmap)
      } finally {
        m._FPDFBitmap_Destroy(bitmap)
      }
    } finally {
      m.HEAPF32.set(saved, f6 >> 2)
      m._FPDFPageObj_SetMatrix(obj, f6)
    }
  }
}

function bitmapRgba(
  m: VectorPdfium,
  bitmap: number,
): { rgba: Uint8Array; width: number; height: number } | null {
  const width = m._FPDFBitmap_GetWidth(bitmap)
  const height = m._FPDFBitmap_GetHeight(bitmap)
  const stride = m._FPDFBitmap_GetStride(bitmap)
  const format = m._FPDFBitmap_GetFormat(bitmap)
  const buffer = m._FPDFBitmap_GetBuffer(bitmap)
  // FPDFBitmap_Gray 1, BGR 2, BGRx 3, BGRA 4
  const bytes = [0, 1, 3, 4, 4][format]
  if (width <= 0 || height <= 0 || !buffer || !bytes) return null
  const rgba = new Uint8Array(width * height * 4)
  const heap = m.HEAPU8
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = buffer + y * stride + x * bytes
      const dst = (y * width + x) * 4
      if (bytes === 1) rgba.fill(heap[src]!, dst, dst + 3)
      else {
        rgba[dst] = heap[src + 2]!
        rgba[dst + 1] = heap[src + 1]!
        rgba[dst + 2] = heap[src]!
      }
      rgba[dst + 3] = format === 4 ? heap[src + 3]! : 255
    }
  }
  return { rgba, width, height }
}

/** each text object's characters with their origins in page space, from the text page */
function glyphOriginsByObject(
  m: VectorPdfium,
  textPage: number,
): Map<number, { code: number; x: number; y: number }[]> {
  const byObject = new Map<number, { code: number; x: number; y: number }[]>()
  const count = m._FPDFText_CountChars(textPage)
  const d2 = m._malloc(16)
  try {
    for (let i = 0; i < count; i++) {
      // PDFium adds spaces and line breaks of its own between words: they have no glyph
      if (m._FPDFText_IsGenerated(textPage, i) === 1) continue
      const obj = m._FPDFText_GetTextObject(textPage, i)
      const code = m._FPDFText_GetUnicode(textPage, i)
      if (!obj || code <= 32 || !m._FPDFText_GetCharOrigin(textPage, i, d2, d2 + 8)) continue
      const list = byObject.get(obj) ?? []
      list.push({ code, x: m.HEAPF64[d2 >> 3]!, y: m.HEAPF64[(d2 >> 3) + 1]! })
      byObject.set(obj, list)
    }
  } finally {
    m._free(d2)
  }
  return byObject
}

function pageBox(
  m: VectorPdfium,
  page: number,
): { left: number; top: number; w: number; h: number } {
  const box = m._malloc(16)
  try {
    const read = (fn: typeof m._FPDFPage_GetCropBox) =>
      fn.call(m, page, box, box + 4, box + 8, box + 12)
        ? Array.from(m.HEAPF32.subarray(box >> 2, (box >> 2) + 4))
        : null
    const [l, b, r, t] = read(m._FPDFPage_GetCropBox) ??
      read(m._FPDFPage_GetMediaBox) ?? [
        0,
        0,
        m._FPDF_GetPageWidthF(page),
        m._FPDF_GetPageHeightF(page),
      ]
    return {
      left: Math.min(l!, r!),
      top: Math.max(b!, t!),
      w: Math.abs(r! - l!),
      h: Math.abs(t! - b!),
    }
  } finally {
    m._free(box)
  }
}

function convertPage(
  m: VectorPdfium,
  doc: number,
  index: number,
  keepsFont: (family: string) => boolean,
  events: readonly PaintEvent[],
  budget: Budget,
): SvgPage {
  const page = m._FPDF_LoadPage(doc, index)
  if (!page) throw new Error(`page ${index + 1} cannot be read`)
  const textPage = m._FPDFText_LoadPage(page)
  const box = pageBox(m, page)
  const writer = new PageWriter(
    m,
    doc,
    page,
    textPage,
    [1, 0, 0, -1, -box.left, box.top],
    keepsFont,
    textPage ? glyphOriginsByObject(m, textPage) : new Map(),
    budget,
  )
  writer.pageWidth = box.w
  writer.pageHeight = box.h
  try {
    if (m._FPDFPage_GetRotation(page) !== 0) writer.warnings.add('rotated')
    const body = writer.visitAll(
      m._FPDFPage_CountObjects(page),
      (i) => m._FPDFPage_GetObject(page, i),
      IDENTITY,
      0,
      events,
    )
    const [w, h] = [num(box.w), num(box.h)]
    const defs = writer.defs.length ? `<defs>${writer.defs.join('')}</defs>` : ''
    return {
      index,
      width: box.w,
      height: box.h,
      svg:
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
        `${defs}${body}</svg>`,
      warnings: [...writer.warnings],
    }
  } finally {
    writer.dispose()
    if (textPage) m._FPDFText_ClosePage(textPage)
    m._FPDF_ClosePage(page)
  }
}

export interface PdfToSvgResult {
  pageCount: number
  pages: SvgPage[]
}

/**
 * The listed pages (all by default) of a PDF, or of an `.ai`'s PDF part, as SVG. `check`
 * looks at the open document first (the `.ai` test), so the file is parsed once.
 */
export async function pdfToSvg(
  m: VectorPdfium,
  bytes: Uint8Array,
  options: PdfToSvgOptions = {},
  check?: (doc: number) => void,
): Promise<PdfToSvgResult> {
  const keepsFont = options.keepsFont ?? (() => false)
  const limits = { ...DEFAULT_BUDGET, ...options.budget }
  const budget: Budget = {
    pixels: limits.pictureMegapixels * 1e6,
    objects: limits.objects,
    parts: limits.parts,
  }
  // pdf-lib reads what PDFium does not tell (patterns, blend modes); a file it cannot read
  // still imports, as PDFium draws it
  const events =
    bytes.length > limits.paintMegabytes * 1e6
      ? undefined
      : await readPaintEvents(bytes, options.pages, limits.paintCharacters)
  return extract.withPdfDocument(
    m,
    bytes,
    (doc) => {
      check?.(doc)
      const pageCount = m._FPDF_GetPageCount(doc)
      const wanted = (options.pages ?? Array.from({ length: pageCount }, (_, i) => i)).filter(
        (index) => index >= 0 && index < pageCount,
      )
      return {
        pageCount,
        pages: wanted.map((index) => {
          const paints = events ? (events.get(index) ?? []) : 'large'
          if (paints !== 'large') return convertPage(m, doc, index, keepsFont, paints, budget)
          const page = convertPage(m, doc, index, keepsFont, [], budget)
          return { ...page, warnings: [...page.warnings, 'large'] }
        }),
      }
    },
    options.password,
  )
}
