// SPDX-License-Identifier: Apache-2.0
// A PDF page's drawing as SVG the SVG Vector editor imports as editable shapes
// (docs/spec/svg-editor.md, Import of .ai and PDF). Every painting operator is drawn right or
// leaves a note (`SvgPage.warnings`), never dropped silently; the clips, blend mode, opacity
// and visibility of an object are applied in one place, `place`.
import { toBase64 } from '@gladoffice/platform/base64'
import { encodePng } from '@gladoffice/platform/png'
import { extract } from '@gladoffice/pdf2docx'
import { rareFonts } from './codes'
import { readPaintEvents, type Paint, type PaintEvent } from './content'
import { gradientTag } from './gradient'
import {
  compose,
  IDENTITY,
  invert,
  keepsCircles,
  matrixText,
  num,
  scaleOf,
  type Matrix,
} from './matrix'
import {
  FILLMODE_ALTERNATE,
  SAVE_WITHOUT_SECURITY,
  TEXT_INVISIBLE,
  type VectorPdfium,
} from './pdfium'
import { askGlyph, laysOutAlike, readRuns, type Run } from './runs'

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

// control characters (a PDF's text may hold them) are not allowed in XML at all
const escapeXml = (text: string): string =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/[<>&"]/g, (ch) => `&${{ '<': 'lt', '>': 'gt', '&': 'amp', '"': 'quot' }[ch]};`)
/** the layout `laysOutAlike` checks: each glyph as far on as its font says */
const PLAIN_LAYOUT = 'style="font-kerning:none;font-variant-ligatures:none"'
const hex = (r: number, g: number, b: number): string =>
  '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')

/** whether something in it blends with what is under the form that holds these */
const blends = (events: readonly PaintEvent[] = []): boolean =>
  events.some((e) => e.blend || (e.group !== 'isolated' && blends(e.children)))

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
  // PDFium looks a code up in the whole of its font's map each time
  private glyphPaths = new Map<string, number>()
  private gradients = 0
  private readonly f6: number
  private readonly u4: number

  constructor(
    private readonly m: VectorPdfium,
    private readonly doc: number,
    private readonly page: number,
    /** page space (y up) → SVG space (y down, origin at the crop box's top left) */
    private readonly toSvg: Matrix,
    private readonly keepsFont: (family: string) => boolean,
    private readonly runs: Map<number, Run>,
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

  /** the ids of the object's clipping paths, which are in its content stream's space */
  private clipsOf(obj: number, parent: Matrix, event?: PaintEvent): string[] {
    const { m, f6 } = this
    const clip = m._FPDFPageObj_GetClipPath?.(obj)
    if (!clip) return []
    const ids: string[] = []
    const paths = m._FPDFClipPath_CountPaths!(clip)
    for (let p = 0; p < paths; p++) {
      const segs = m._FPDFClipPath_CountPathSegments!(clip, p)
      if (segs <= 0) continue
      const segment = (s: number) => m._FPDFClipPath_GetPathSegment!(clip, p, s)
      const d = this.pathData(segs, segment, parent)
      if (!d || this.coversPage(d)) continue
      // PDFium does not say a clip's rule: the even-odd ones are known by where they start
      let rule = ''
      if (event?.evenOddClips.length && m._FPDFPathSegment_GetPoint(segment(0), f6, f6 + 4)) {
        const [x, y] = [m.HEAPF32[f6 >> 2]!, m.HEAPF32[(f6 >> 2) + 1]!]
        if (event.evenOddClips.some((s) => Math.hypot(s[0] - x, s[1] - y) < 0.01))
          rule = ' clip-rule="evenodd"'
      }
      let id = this.clipIds.get(d + rule)
      if (!id) {
        id = `clip${this.clipIds.size + 1}`
        this.clipIds.set(d + rule, id)
        this.defs.push(`<clipPath id="${id}"><path d="${d}"${rule}/></clipPath>`)
      }
      ids.push(id)
    }
    return ids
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
   * shading it cannot load). `events` is absent when the content streams were not read.
   */
  visitAll(
    count: number,
    get: (index: number) => number,
    parent: Matrix,
    depth: number,
    events: readonly PaintEvent[] | undefined,
    clips: readonly string[] = [],
  ): string {
    let body = ''
    let cursor = 0
    let paired = 0
    let objects = 0
    // the kinds with no event left: not looked for again, or a long level would be quadratic
    const none = new Set<PaintEvent['kind'] | undefined>()
    for (let i = 0; i < count; i++) {
      const obj = get(i)
      if (!obj) continue
      if (this.budget.objects-- <= 0) {
        this.warnings.add('budget')
        return body
      }
      objects++
      const kind = KIND[this.m._FPDFPageObj_GetType(obj)]
      const end = events?.length ?? 0
      let at = none.has(kind) ? end : cursor
      while (at < end && events![at]!.kind !== kind) at++
      if (at < end) {
        cursor = at + 1
        paired++
      } else none.add(kind)
      body += this.visit(obj, parent, depth, events?.[at], clips)
    }
    // the two readings differ: an effect may be missing, or on another object
    if (events && (paired !== events.length || paired !== objects)) this.warnings.add('simplified')
    return body
  }

  private visit(
    obj: number,
    parent: Matrix,
    depth: number,
    event: PaintEvent | undefined,
    outer: readonly string[],
  ): string {
    const type = this.m._FPDFPageObj_GetType(obj)
    const own = compose(parent, this.matrixOf(obj))
    const clips = [...outer, ...this.clipsOf(obj, parent, event)]
    if (type === PAGEOBJ_FORM) return this.form(obj, own, depth, event, clips)
    const body =
      type === PAGEOBJ_PATH
        ? this.path(obj, own, parent, event)
        : type === PAGEOBJ_TEXT
          ? this.text(obj, own, parent, event)
          : type === PAGEOBJ_IMAGE
            ? this.picture(obj, own)
            : type === PAGEOBJ_SHADING
              ? this.shading(parent, event)
              : ''
    // a path's and a text's opacity is in its paint
    const opacity = type === PAGEOBJ_IMAGE || type === PAGEOBJ_SHADING ? event?.alpha : undefined
    return this.place(body, event, clips, opacity)
  }

  /**
   * The one place an object gets what is around it. All of it goes on the outermost element: a
   * clipped group is isolated in SVG, so a blend mode inside it would not reach what is below.
   */
  private place(
    body: string,
    event: PaintEvent | undefined,
    clips: readonly string[],
    opacity?: number,
  ): string {
    for (const note of event?.notes ?? []) this.warnings.add(note)
    if (!body) return ''
    const attrs = [
      ...(event?.hidden ? ['display="none"'] : []),
      ...(event?.blend ? [`mix-blend-mode="${event.blend}"`] : []),
      ...(opacity !== undefined ? [`opacity="${num(opacity)}"`] : []),
    ]
    const open = clips.map((id) => `<g clip-path="url(#${id})">`).join('')
    const placed = open + body + '</g>'.repeat(clips.length)
    return attrs.length
      ? placed.replace(/^<(\w+)/, (_, tag: string) => `<${tag} ${attrs.join(' ')}`)
      : placed
  }

  /** A form as a group; what blends inside it still reaches what is below, where it may. */
  private form(
    obj: number,
    matrix: Matrix,
    depth: number,
    event: PaintEvent | undefined,
    clips: readonly string[],
  ): string {
    const m = this.m
    if (depth >= FORM_DEPTH_MAX || !m._FPDFFormObj_CountObjects) {
      this.warnings.add('budget')
      return ''
    }
    const inside = blends(event?.children)
    const through = inside && event?.group !== 'isolated'
    const isolated = event?.blend !== undefined || event?.alpha !== undefined
    // a PDF group that is not isolated blends its objects with the page, an SVG one cannot
    if (through && isolated) this.warnings.add('simplified')
    const handsDown = through && !isolated
    const body = this.visitAll(
      m._FPDFFormObj_CountObjects(obj),
      (i) => m._FPDFFormObj_GetObject!(obj, i),
      matrix,
      depth + 1,
      event && (event.children ?? []),
      handsDown ? clips : [],
    )
    const style = inside && !through ? ' style="isolation:isolate"' : ''
    return this.place(body && `<g${style}>${body}</g>`, event, handsDown ? [] : clips, event?.alpha)
  }

  /**
   * A pattern or shading as a gradient in the definitions, its URL; null (with its note) for
   * one that is no gradient here. `space` maps its content stream's space to the element's.
   */
  private gradientUrl(paint: Paint, space: Matrix): string | null {
    if ('leftOut' in paint) {
      this.warnings.add(paint.leftOut)
      return null
    }
    const { gradient } = paint
    if (!this.takes(gradient.stops.length)) return null
    const full = compose(space, gradient.matrix)
    const id = `gradient${this.gradients + 1}`
    const tag = gradientTag(id, gradient, full)
    if (!tag) {
      this.warnings.add('shading')
      return null
    }
    if (gradient.simplified) this.warnings.add('simplified')
    this.gradients++
    this.defs.push(tag)
    return `url(#${id})`
  }

  /** `sh`: the shading paints all its clip lets through, so a page-sized box under the clip */
  private shading(parent: Matrix, event?: PaintEvent): string {
    if (!event?.shading) {
      this.warnings.add('shading')
      return ''
    }
    const url = this.gradientUrl(event.shading, compose(this.toSvg, parent))
    if (!url) return ''
    return `<rect width="${num(this.pageWidth)}" height="${num(this.pageHeight)}" fill="${url}"/>`
  }

  /**
   * The fill and stroke attributes of a path or a text; null when neither paints. `space` maps
   * the content stream's space to the element's, `ctm` the user space a stroke is as wide in to
   * the content stream's.
   */
  private paint(
    obj: number,
    event: PaintEvent | undefined,
    space: Matrix,
    ctm: Matrix,
    draws: { fills: boolean; strokes: boolean; evenOdd?: boolean },
  ): string | null {
    const m = this.m
    // a pattern's colour reads as white or grey from PDFium: its gradient, or no paint at all
    const fillUrl = draws.fills && event?.fill ? this.gradientUrl(event.fill, space) : undefined
    const strokeUrl =
      draws.strokes && event?.stroke ? this.gradientUrl(event.stroke, space) : undefined
    const fills = draws.fills && fillUrl !== null
    const strokes = draws.strokes && strokeUrl !== null
    if (!fills && !strokes) return null
    const attrs: string[] = []
    if (fills) {
      const fill = this.colour(m._FPDFPageObj_GetFillColor, obj)
      attrs.push(`fill="${fillUrl ?? fill?.color ?? '#000000'}"`)
      if (fill && fill.alpha < 1) attrs.push(`fill-opacity="${num(fill.alpha)}"`)
      if (draws.evenOdd) attrs.push('fill-rule="evenodd"')
    } else attrs.push('fill="none"')
    if (strokes) {
      const stroke = this.colour(m._FPDFPageObj_GetStrokeColor, obj)
      const pen = compose(space, ctm)
      const scale = scaleOf(pen) || 1
      let width = 1
      if (m._FPDFPageObj_GetStrokeWidth(obj, this.f6)) width = m.HEAPF32[this.f6 >> 2]!
      // SVG strokes are as wide in every direction here
      if (width > 0 && !keepsCircles(pen)) this.warnings.add('simplified')
      attrs.push(`stroke="${strokeUrl ?? stroke?.color ?? '#000000'}"`)
      if (stroke && stroke.alpha < 1) attrs.push(`stroke-opacity="${num(stroke.alpha)}"`)
      // a zero width is the thinnest line the device draws (PDF 8.4.3.2)
      attrs.push(`stroke-width="${num(width > 0 ? width * scale : scaleOf(space) || 1)}"`)
      const cap = ['', 'round', 'square'][m._FPDFPageObj_GetLineCap(obj)]
      if (cap) attrs.push(`stroke-linecap="${cap}"`)
      const join = ['', 'round', 'bevel'][m._FPDFPageObj_GetLineJoin(obj)]
      // PDF's limit is 10 where SVG's is 4
      attrs.push(
        join ? `stroke-linejoin="${join}"` : `stroke-miterlimit="${num(event?.miterLimit ?? 10)}"`,
      )
      const dashes = this.dashes(obj, scale)
      if (dashes) attrs.push(dashes)
    }
    return attrs.join(' ')
  }

  private path(obj: number, matrix: Matrix, parent: Matrix, event?: PaintEvent): string {
    const { m, u4 } = this
    if (!m._FPDFPath_GetDrawMode(obj, u4, u4 + 4)) return ''
    const fillMode = m.HEAPU32[u4 >> 2]! | 0
    const strokes = m.HEAPU32[(u4 >> 2) + 1]! !== 0
    const d = this.pathData(
      m._FPDFPath_CountSegments(obj),
      (s) => m._FPDFPath_GetPathSegment(obj, s),
      matrix,
    )
    if (!d) return ''
    const paint = this.paint(obj, event, compose(this.toSvg, parent), this.matrixOf(obj), {
      fills: fillMode !== 0,
      strokes,
      evenOdd: fillMode === FILLMODE_ALTERNATE,
    })
    return paint ? `<path d="${d}" ${paint}/>` : ''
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

  private fontOf(obj: number): { family: string; weight: number; italic: boolean } {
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
    }
  }

  /**
   * A run stays editable text only when our own layout of it puts every glyph where the PDF has
   * it and each code is one plain character; any other is outlined, by its codes.
   */
  private text(obj: number, matrix: Matrix, parent: Matrix, event?: PaintEvent): string {
    const m = this.m
    const mode = m._FPDFTextObj_GetTextRenderMode(obj)
    if (mode === TEXT_INVISIBLE || mode === 7) return ''
    const run = this.runs.get(obj)
    if (!run) this.warnings.add('text')
    if (!run || !this.takes(run.glyphs.length)) return ''
    const draws = { fills: mode % 4 !== 1, strokes: mode % 4 !== 0 }
    const space = compose(this.toSvg, parent)
    const ctm = event?.ctm ?? IDENTITY
    const font = this.fontOf(obj)
    if (!run.text?.trim() || !this.keepsFont(font.family) || !laysOutAlike(m, run)) {
      const d = this.outlines(run, matrix)
      const paint = d && this.paint(obj, event, space, ctm, draws)
      return paint ? `<path d="${d}" ${paint}/>` : ''
    }
    // glyph space is y-up; SVG text is y-down: flip it inside the text's own transform
    const full = compose(compose(this.toSvg, matrix), [1, 0, 0, -1, 0, 0])
    const [a, b, c, d, e, f] = full
    const plain = Math.abs(b) < 1e-6 && Math.abs(c) < 1e-6 && Math.abs(a - d) < 1e-6 && a > 0
    const back = plain ? IDENTITY : invert(full)
    const paint = back && this.paint(obj, event, compose(back, space), ctm, draws)
    if (!paint) return ''
    const place = plain ? `x="${num(e)}" y="${num(f)}"` : `transform="${matrixText(full)}"`
    const style = [
      ...(plain ? [`font-size="${num(run.size * a)}"`] : []),
      `font-family="${escapeXml(font.family)}"`,
      ...(plain ? [] : [`font-size="${num(run.size)}"`]),
      ...(font.weight !== 400 ? [`font-weight="${font.weight}"`] : []),
      ...(font.italic ? ['font-style="italic"'] : []),
      PLAIN_LAYOUT,
    ].join(' ')
    return `<text ${place} ${style} ${paint} xml:space="preserve">${escapeXml(run.text)}</text>`
  }

  /** the run's glyphs as one path's data, each at its origin */
  private outlines(run: Run, matrix: Matrix): string {
    const m = this.m
    const { size } = run
    // outlines come in em units (asked at size 1, as PDFium 2.15 gives them at any size):
    // scaled by the font size, then placed by the object's matrix
    let d = ''
    for (const { code, x, y } of run.glyphs) {
      const ask = askGlyph(run, code)
      if (!ask) {
        this.warnings.add('text')
        continue
      }
      const key = `${run.font} ${code}`
      const path = this.glyphPaths.get(key) ?? m._FPDFFont_GetGlyphPath(ask.font, ask.character, 1)
      this.glyphPaths.set(key, path)
      // none for a space
      const count = path ? m._FPDFGlyphPath_CountGlyphSegments(path) : 0
      const segment = (s: number) => m._FPDFGlyphPath_GetGlyphPathSegment(path, s)
      if (count > 0) d += this.pathData(count, segment, compose(matrix, [size, 0, 0, size, x, y]))
    }
    return d
  }

  private picture(obj: number, matrix: Matrix): string {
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
    const full = compose(compose(this.toSvg, matrix), [1, 0, 0, -1, 0, 1])
    return (
      `<image width="1" height="1" preserveAspectRatio="none" transform="${matrixText(full)}" ` +
      `href="data:image/png;base64,${toBase64(png)}"/>`
    )
  }

  /**
   * The picture at its own pixel size, its masks applied: PDFium renders it through its
   * matrix, so the matrix is set to the plain pixel size for the render and put back. PDFium
   * cuts a soft-masked picture by its clip, which it scales as the picture's bounds change, but
   * does not turn: so the clip is first turned with the picture, within the old bounds.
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
    if (!m._FPDFPageObj_GetBounds(obj, f6, f6 + 4, f6 + 8, f6 + 12)) return null
    const [left, bottom, right, top] = m.HEAPF32.slice(f6 >> 2, (f6 >> 2) + 4)
    const bounds: Matrix = [right! - left!, 0, 0, top! - bottom!, left!, bottom!]
    const saved = this.matrixOf(obj)
    const [turn, turnBack] = [invert(saved), invert(bounds)]
    if (turn) m._FPDFPageObj_TransformClipPath(obj, ...compose(bounds, turn))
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
      if (turnBack) m._FPDFPageObj_TransformClipPath(obj, ...compose(saved, turnBack))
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

/** `use` with a page, closed after it */
function withPage<T>(m: VectorPdfium, doc: number, index: number, use: (page: number) => T): T {
  const page = m._FPDF_LoadPage(doc, index)
  if (!page) throw new Error(`page ${index + 1} cannot be read`)
  try {
    return use(page)
  } finally {
    m._FPDF_ClosePage(page)
  }
}

function convertPage(
  m: VectorPdfium,
  doc: number,
  page: number,
  index: number,
  keepsFont: (family: string) => boolean,
  events: readonly PaintEvent[] | undefined,
  budget: Budget,
  runs: Map<number, Run>,
): SvgPage {
  const box = pageBox(m, page)
  const writer = new PageWriter(
    m,
    doc,
    page,
    [1, 0, 0, -1, -box.left, box.top],
    keepsFont,
    runs,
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
  }
}

/** PDFium's own copy of the open document, repaired and without its encryption */
function plainCopy(m: VectorPdfium, doc: number): Uint8Array | null {
  const writer = m._PDFiumExt_OpenFileWriter()
  try {
    if (!m._FPDF_SaveAsCopy(doc, writer, SAVE_WITHOUT_SECURITY)) return null
    const size = m._PDFiumExt_GetFileWriterSize(writer)
    const buffer = m._malloc(size)
    try {
      m._PDFiumExt_GetFileWriterData(writer, buffer, size)
      return m.HEAPU8.slice(buffer, buffer + size)
    } finally {
      m._free(buffer)
    }
  } finally {
    m._PDFiumExt_CloseFileWriter(writer)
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
  // (encrypted, damaged) it reads from PDFium's copy, and failing that the drawing is PDFium's
  // alone, noted as every page whose two readings differ
  const read = (file: Uint8Array) => readPaintEvents(file, options.pages, limits.paintCharacters)
  const large = bytes.length > limits.paintMegabytes * 1e6
  let reading = large ? null : await read(bytes)
  if (!large && !reading) {
    const copy = extract.withPdfDocument(m, bytes, (doc) => plainCopy(m, doc), options.password)
    reading = copy && (await read(copy))
  }
  const withCopy = <T>(use: (copy: number | null) => T): T =>
    reading?.byCode ? extract.withPdfDocument(m, reading.byCode, use) : use(null)
  return extract.withPdfDocument(
    m,
    bytes,
    (doc) => {
      check?.(doc)
      const pageCount = m._FPDF_GetPageCount(doc)
      const wanted = (options.pages ?? Array.from({ length: pageCount }, (_, i) => i)).filter(
        (index) => index >= 0 && index < pageCount,
      )
      const convert = (
        index: number,
        copy: number | null,
        rare: () => ReadonlyMap<number, number>,
      ): SvgPage => {
        const paints = large ? 'large' : (reading?.events.get(index) ?? [])
        const events = paints === 'large' ? undefined : paints
        const coded = reading?.codedPages.indexOf(index) ?? -1
        const page = withPage(m, doc, index, (file) => {
          const draw = (runs: Map<number, Run>) =>
            convertPage(m, doc, file, index, keepsFont, events, budget, runs)
          // the copy stays open: its fonts give the outlines
          return copy === null || coded < 0
            ? draw(new Map())
            : withPage(m, copy, coded, (other) =>
                draw(readRuns(m, file, other, limits.objects, rare)),
              )
        })
        return events ? page : { ...page, warnings: [...page.warnings, 'large'] }
      }
      return {
        pageCount,
        pages: withCopy((copy) => {
          // opened once, by the first rare code, and open to the end: its fonts live as long
          let last = 0
          let found: Map<number, number> | undefined
          const fonts = () => {
            if (found) return found
            last = m._FPDF_LoadPage(copy!, reading!.codedPages.length)
            return (found = last ? rareFonts(m, last) : new Map<number, number>())
          }
          try {
            return wanted.map((index) => convert(index, copy, fonts))
          } finally {
            if (last) m._FPDF_ClosePage(last)
          }
        }),
      }
    },
    options.password,
  )
}
