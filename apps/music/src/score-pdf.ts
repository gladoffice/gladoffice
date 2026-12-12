// SPDX-License-Identifier: Apache-2.0
/**
 * The score's systems on PDF pages (docs/spec/music.md, Score PDF and image), with
 * pdf-lib: the SVG VexFlow drew (music glyphs already outlined) becomes vector paths,
 * its words real text in subset Source Serif 4 with the GladOffice script fallback.
 */
import { parseHexColor } from '@gladoffice/ui/color'
import { paperForRegion } from '@gladoffice/platform/region'
import type { PDFDocument, PDFFont, PDFPage } from 'pdf-lib'
import type { EmbeddedFace, Word } from '@gladoffice/pdf-text'
import { TATWEEL } from './lyric-text'
import type { PrintedSystem, ScoreMeta } from './score-export'

/** PDF points: A4 and US Letter */
const PAPERS = { a4: [595.28, 841.89], letter: [612, 792] } as const
type Paper = keyof typeof PAPERS
/** 15 mm */
const MARGIN_PT = 42.52
const FOOTER_PT = 24
const TEXT_FAMILY = 'Source Serif 4'

/** Letter where the locale's region prints on it, else A4. */
export function paperFor(locale: string): Paper {
  try {
    const region = new Intl.Locale(locale).maximize().region
    return region && paperForRegion(region) === 'Letter' ? 'letter' : 'a4'
  } catch {
    return 'a4'
  }
}

type Matrix = [number, number, number, number, number, number]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

/** m1 then m2 applied after: the point goes through `inner` first */
const multiply = (outer: Matrix, inner: Matrix): Matrix => [
  outer[0] * inner[0] + outer[2] * inner[1],
  outer[1] * inner[0] + outer[3] * inner[1],
  outer[0] * inner[2] + outer[2] * inner[3],
  outer[1] * inner[2] + outer[3] * inner[3],
  outer[0] * inner[4] + outer[2] * inner[5] + outer[4],
  outer[1] * inner[4] + outer[3] * inner[5] + outer[5],
]
const apply = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

/** An SVG `transform` attribute as a matrix. */
export function parseTransform(value: string | null): Matrix {
  let m = IDENTITY
  if (!value) return m
  for (const [, name, args] of value.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = args!
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
    let step: Matrix = IDENTITY
    if (name === 'translate') step = [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]
    else if (name === 'scale') step = [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]
    else if (name === 'matrix' && n.length === 6) step = n as Matrix
    else if (name === 'rotate') {
      const a = ((n[0] ?? 0) * Math.PI) / 180
      const [cx, cy] = [n[1] ?? 0, n[2] ?? 0]
      step = multiply(
        multiply([1, 0, 0, 1, cx, cy], [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]),
        [1, 0, 0, 1, -cx, -cy],
      )
    }
    m = multiply(m, step)
  }
  return m
}

/** A path in absolute moves, lines, cubic curves and closes. */
type PathOp =
  ['M' | 'L', number, number] | ['C', number, number, number, number, number, number] | ['Z']

/** SVG path data to absolute M, L, C and Z (quadratics and arcs as cubics). */
export function parsePath(d: string): PathOp[] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []
  const out: PathOp[] = []
  let i = 0
  let command = ''
  let [x, y, startX, startY] = [0, 0, 0, 0]
  let control: [number, number] | null = null
  let quad: [number, number] | null = null
  const num = () => Number(tokens[i++])
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i]!)) command = tokens[i++]!
    const rel = command === command.toLowerCase()
    const ox = rel ? x : 0
    const oy = rel ? y : 0
    const upper = command.toUpperCase()
    let nextControl: [number, number] | null = null
    let nextQuad: [number, number] | null = null
    if (upper === 'Z') {
      out.push(['Z'])
      ;[x, y] = [startX, startY]
      // a Z takes no numbers: the next token must be a command
      if (i < tokens.length && !/[a-zA-Z]/.test(tokens[i]!)) i++
    } else if (upper === 'M') {
      ;[x, y] = [ox + num(), oy + num()]
      ;[startX, startY] = [x, y]
      out.push(['M', x, y])
      command = rel ? 'l' : 'L'
    } else if (upper === 'L') {
      ;[x, y] = [ox + num(), oy + num()]
      out.push(['L', x, y])
    } else if (upper === 'H') {
      x = (rel ? x : 0) + num()
      out.push(['L', x, y])
    } else if (upper === 'V') {
      y = (rel ? y : 0) + num()
      out.push(['L', x, y])
    } else if (upper === 'C' || upper === 'S') {
      const [x1, y1]: [number, number] =
        upper === 'C'
          ? [ox + num(), oy + num()]
          : control
            ? [2 * x - control[0], 2 * y - control[1]]
            : [x, y]
      const [x2, y2] = [ox + num(), oy + num()]
      const [ex, ey] = [ox + num(), oy + num()]
      out.push(['C', x1, y1, x2, y2, ex, ey])
      nextControl = [x2, y2]
      ;[x, y] = [ex, ey]
    } else if (upper === 'Q' || upper === 'T') {
      const last: [number, number] | null = quad
      const [qx, qy]: [number, number] =
        upper === 'Q'
          ? [ox + num(), oy + num()]
          : last
            ? [2 * x - last[0], 2 * y - last[1]]
            : [x, y]
      const [ex, ey] = [ox + num(), oy + num()]
      out.push([
        'C',
        x + (2 / 3) * (qx - x),
        y + (2 / 3) * (qy - y),
        ex + (2 / 3) * (qx - ex),
        ey + (2 / 3) * (qy - ey),
        ex,
        ey,
      ])
      nextQuad = [qx, qy]
      ;[x, y] = [ex, ey]
    } else if (upper === 'A') {
      const [rx, ry, angle, large, sweep] = [num(), num(), num(), num(), num()]
      const [ex, ey] = [ox + num(), oy + num()]
      out.push(...arcToCubics(x, y, rx, ry, angle, !!large, !!sweep, ex, ey))
      ;[x, y] = [ex, ey]
    } else {
      // an unknown command: skip its number
      i++
    }
    control = nextControl
    quad = nextQuad
  }
  return out
}

/** An SVG elliptical arc as cubic curves (SVG 1.1, F.6.5 and F.6.6). */
function arcToCubics(
  x1: number,
  y1: number,
  rx: number,
  ry: number,
  angle: number,
  large: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
): PathOp[] {
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return [['L', x2, y2]]
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  const phi = (angle * Math.PI) / 180
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)]
  const dx = (x1 - x2) / 2
  const dy = (y1 - y2) / 2
  const xp = cos * dx + sin * dy
  const yp = -sin * dx + cos * dy
  const lambda = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry)
  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }
  const sign = large === sweep ? -1 : 1
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp
  const coef = sign * Math.sqrt(Math.max(0, num / (rx * rx * yp * yp + ry * ry * xp * xp)))
  const cxp = (coef * rx * yp) / ry
  const cyp = (-coef * ry * xp) / rx
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  const vecAngle = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const theta = vecAngle(1, 0, (xp - cxp) / rx, (yp - cyp) / ry)
  let delta = vecAngle((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry)
  if (!sweep && delta > 0) delta -= 2 * Math.PI
  if (sweep && delta < 0) delta += 2 * Math.PI
  const parts = Math.ceil(Math.abs(delta) / (Math.PI / 2))
  const step = delta / parts
  const k = (4 / 3) * Math.tan(step / 4)
  const point = (t: number): [number, number] => [
    cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
    cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos,
  ]
  const tangent = (t: number): [number, number] => [
    -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin,
    -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos,
  ]
  const out: PathOp[] = []
  for (let p = 0; p < parts; p++) {
    const a = theta + p * step
    const b = a + step
    const [ax, ay] = point(a)
    const [bx, by] = p === parts - 1 ? [x2, y2] : point(b)
    const [tax, tay] = tangent(a)
    const [tbx, tby] = tangent(b)
    out.push(['C', ax + k * tax, ay + k * tay, bx - k * tbx, by - k * tby, bx, by])
  }
  return out
}

/** A CSS colour as RGB 0–1; none is null; anything unknown is black ink. */
export function parseColor(value: string | null): [number, number, number] | null {
  if (!value || value === 'none' || value === 'transparent') return null
  const v = value.trim().toLowerCase()
  if (v === 'white') return [1, 1, 1]
  const hex = parseHexColor(v)
  if (hex) return [hex.r / 255, hex.g / 255, hex.b / 255]
  const rgb = /^rgba?\(([^)]*)\)/.exec(v)?.[1]
  if (rgb) {
    const parts = rgb
      .split(/[\s,/]+/)
      .filter(Boolean)
      .slice(0, 3)
    return parts.map((part) =>
      part.endsWith('%') ? parseFloat(part) / 100 : parseFloat(part) / 255,
    ) as [number, number, number]
  }
  return [0, 0, 0]
}

/** The attribute an element has or inherits from its groups. */
export function inherited(element: Element, name: string): string | null {
  for (let at: Element | null = element; at; at = at.parentElement) {
    const value = at.getAttribute(name)
    if (value) return value
    if (at.localName === 'svg') break
  }
  return null
}

/** Hit areas and hidden marks: an element or group at zero opacity, or not shown. */
function invisible(element: Element): boolean {
  for (let at: Element | null = element; at; at = at.parentElement) {
    for (const name of ['opacity', 'fill-opacity'])
      if (at.getAttribute(name) !== null && parseFloat(at.getAttribute(name)!) === 0) return true
    if (at.getAttribute('visibility') === 'hidden' || at.getAttribute('display') === 'none')
      return true
    if (at.localName === 'svg') break
  }
  return false
}

/** A CSS font size in pixels: points are 4/3 px, numbers and px are pixels. */
const fontPx = (size: string | null): number => {
  const value = parseFloat(size ?? '')
  if (!Number.isFinite(value)) return 16
  return /pt\s*$/i.test(size!) ? (value * 4) / 3 : value
}

interface TextStyle {
  weight: number
  italic: boolean
}
const weightOf = (value: string | null): number =>
  value === 'bold' || value === 'bolder' ? 700 : Number(value) || 400
const styleKey = (style: TextStyle) => `${style.weight}${style.italic ? 'i' : ''}`

/** A piece of text to set: where, how big, in which style, how anchored. */
interface Words {
  text: string
  x: number
  y: number
  size: number
  style: TextStyle
  anchor: 'start' | 'middle' | 'end'
  /** set right to left (`direction="rtl"`: Hebrew, Arabic and Persian lyrics) */
  rtl?: true
}

/** Every character's embedded font, per style. */
type Faces = Map<string, Map<string, PDFFont>>

async function embedFaces(pdf: PDFDocument, all: Words[]): Promise<Faces> {
  const [{ sfntBytes, fallbackRuns }, { loadFontkit }] = await Promise.all([
    import('@gladoffice/fonts'),
    import('@gladoffice/pdf-text'),
  ])
  pdf.registerFontkit(await loadFontkit())
  const byStyle = new Map<string, { style: TextStyle; text: string }>()
  for (const words of all) {
    const key = styleKey(words.style)
    const entry = byStyle.get(key) ?? { style: words.style, text: '' }
    entry.text += words.text
    byStyle.set(key, entry)
  }
  const faces: Faces = new Map()
  for (const [key, { style, text }] of byStyle) {
    const chars = new Map<string, PDFFont>()
    faces.set(key, chars)
    const unique = [...new Set(text.replace(/\s/g, ''))].join('')
    const byFamily = new Map<string, string>()
    for (const run of fallbackRuns(TEXT_FAMILY, unique))
      byFamily.set(run.family, (byFamily.get(run.family) ?? '') + run.text)
    for (const [family, familyText] of byFamily) {
      const result = await sfntBytes(family, style.weight, familyText, { italic: style.italic })
      if (!result.ok) continue
      for (const face of result.faces) {
        const font = await pdf.embedFont(face.bytes)
        for (const char of face.text) if (!chars.has(char)) chars.set(char, font)
      }
    }
  }
  return faces
}

/**
 * The standard Times faces (not embedded, WinAnsi only), for hosts without the
 * GladOffice fonts; a character they cannot encode is left out.
 */
async function standardFaces(pdf: PDFDocument, all: Words[]): Promise<Faces> {
  const { StandardFonts } = await import('pdf-lib')
  const faces: Faces = new Map()
  for (const words of all) {
    const key = styleKey(words.style)
    if (faces.has(key)) continue
    const bold = words.style.weight >= 600
    const name = words.style.italic
      ? bold
        ? StandardFonts.TimesRomanBoldItalic
        : StandardFonts.TimesRomanItalic
      : bold
        ? StandardFonts.TimesRomanBold
        : StandardFonts.TimesRoman
    const font = await pdf.embedFont(name)
    const chars = new Map<string, PDFFont>()
    for (const other of all)
      if (styleKey(other.style) === key)
        for (const char of other.text)
          if (!chars.has(char) && safeWidth(font, char, 10) > 0) chars.set(char, font)
    faces.set(key, chars)
  }
  return faces
}

/** Text in runs of one font; a character with no face is left out, and noted in `missing`. */
function runs(
  text: string,
  fonts: Map<string, PDFFont>,
  missing: Set<string>,
): { text: string; font: PDFFont }[] {
  const out: { text: string; font: PDFFont }[] = []
  let space: PDFFont | undefined
  for (const char of text) {
    const font = /\s/.test(char)
      ? (out.at(-1)?.font ?? space ?? fonts.values().next().value)
      : fonts.get(char)
    if (!font) {
      if (!/\s/.test(char)) missing.add(char)
      continue
    }
    space = font
    const last = out.at(-1)
    if (last && last.font === font) last.text += char
    else out.push({ text: char, font })
  }
  return out
}

function setText(page: PDFPage, words: Words, faces: Faces, missing: Set<string>): void {
  const pieces = runs(words.text, faces.get(styleKey(words.style)) ?? new Map(), missing)
  const widths = pieces.map((piece) => safeWidth(piece.font, piece.text, words.size))
  const total = widths.reduce((a, b) => a + b, 0)
  let x =
    words.anchor === 'middle'
      ? words.x - total / 2
      : words.anchor === 'end'
        ? words.x - total
        : words.x
  pieces.forEach((piece, i) => {
    page.drawText(piece.text, { x, y: words.y, size: words.size, font: piece.font })
    x += widths[i]!
  })
}

function safeWidth(font: PDFFont, text: string, size: number): number {
  try {
    return font.widthOfTextAtSize(text, size)
  } catch {
    return 0
  }
}

/** What one placed system draws: paths with their matrix, and words. */
interface Placed {
  page: number
  system: PrintedSystem
  /** system coordinates to page points */
  matrix: Matrix
}

/** The words of a system's SVG, in page points. */
function systemWords(placed: Placed): Words[] {
  const out: Words[] = []
  for (const text of placed.system.svg.querySelectorAll('text')) {
    const content = text.textContent ?? ''
    if (!content.trim() || invisible(text)) continue
    const m = multiply(placed.matrix, elementMatrix(text))
    const [x, y] = apply(
      m,
      parseFloat(text.getAttribute('x') ?? '0'),
      parseFloat(text.getAttribute('y') ?? '0'),
    )
    const anchor = inherited(text, 'text-anchor')
    out.push({
      text: content,
      x,
      y,
      size: fontPx(inherited(text, 'font-size')) * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])),
      style: {
        weight: weightOf(inherited(text, 'font-weight')),
        italic: /italic|oblique/.test(inherited(text, 'font-style') ?? ''),
      },
      anchor: anchor === 'middle' || anchor === 'end' ? anchor : 'start',
      ...(inherited(text, 'direction') === 'rtl' ? { rtl: true as const } : {}),
    })
  }
  return out
}

/** The element's own and its groups' transforms, up to the system's SVG. */
function elementMatrix(element: Element): Matrix {
  const chain: Element[] = []
  for (let at: Element | null = element; at && at.localName !== 'svg'; at = at.parentElement)
    chain.unshift(at)
  return chain.reduce<Matrix>(
    (m, el) => multiply(m, parseTransform(el.getAttribute('transform'))),
    IDENTITY,
  )
}

/** Draws a system's paths and rectangles as vector graphics. */
async function drawShapes(page: PDFPage, placed: Placed): Promise<void> {
  const ops = await import('pdf-lib')
  const list: ReturnType<typeof ops.moveTo>[] = []
  for (const element of placed.system.svg.querySelectorAll('path, rect, line')) {
    if (element.closest('defs, clipPath, mask') || invisible(element)) continue
    let path: PathOp[]
    if (element.localName === 'path') path = parsePath(element.getAttribute('d') ?? '')
    else if (element.localName === 'line') {
      const n = (name: string) => parseFloat(element.getAttribute(name) ?? '0')
      path = [
        ['M', n('x1'), n('y1')],
        ['L', n('x2'), n('y2')],
      ]
    } else {
      const n = (name: string) => parseFloat(element.getAttribute(name) ?? '0')
      const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')]
      path = [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']]
    }
    if (!path.length) continue
    const isLine = element.localName === 'line'
    const fill = isLine ? null : parseColor(inherited(element, 'fill') ?? '#000')
    const strokeValue = inherited(element, 'stroke')
    const stroke = strokeValue ? parseColor(strokeValue) : isLine ? [0, 0, 0] : null
    if (!fill && !stroke) continue
    const m = multiply(placed.matrix, elementMatrix(element))
    list.push(ops.pushGraphicsState(), ops.concatTransformationMatrix(...m))
    if (fill) list.push(ops.setFillingRgbColor(...fill))
    if (stroke) {
      list.push(
        ops.setStrokingRgbColor(...(stroke as [number, number, number])),
        ops.setLineWidth(parseFloat(inherited(element, 'stroke-width') ?? '1') || 1),
      )
      const dash = inherited(element, 'stroke-dasharray')
      if (dash && dash !== 'none')
        list.push(
          ops.setDashPattern(
            dash
              .split(/[\s,]+/)
              .map(Number)
              .filter(Number.isFinite),
            0,
          ),
        )
      const cap = inherited(element, 'stroke-linecap')
      if (cap === 'round') list.push(ops.setLineCap(ops.LineCapStyle.Round))
      else if (cap === 'square') list.push(ops.setLineCap(ops.LineCapStyle.Projecting))
    }
    for (const op of path) {
      if (op[0] === 'M') list.push(ops.moveTo(op[1], op[2]))
      else if (op[0] === 'L') list.push(ops.lineTo(op[1], op[2]))
      else if (op[0] === 'C')
        list.push(ops.appendBezierCurve(op[1], op[2], op[3], op[4], op[5], op[6]))
      else list.push(ops.closePath())
    }
    list.push(fill && stroke ? ops.fillAndStroke() : fill ? ops.fill() : ops.stroke())
    list.push(ops.popGraphicsState())
  }
  page.pushOperators(...list)
}

/** Where the score's parts go on its pages, in points with y down from a page's top. */
export interface PageLayout {
  size: readonly [number, number]
  /** system px to points */
  scale: number
  /** the systems' left edge, after the margin and the staff names */
  x: number
  title?: number
  composer?: number
  /** the page number's baseline */
  number: number
  margin: number
  systems: { page: number; system: PrintedSystem; y: number }[]
  pages: number
}

/**
 * The systems on pages: page 1 opens with the title and the composer, systems never
 * split, each page has its number at the foot. The PDF and the command line's page
 * images share it.
 */
export function layOutPages(
  systems: PrintedSystem[],
  meta: ScoreMeta,
  width: number,
  paper: Paper,
): PageLayout {
  const size = PAPERS[paper]
  const [pageWidth, pageHeight] = size
  const left = systems[0]?.left ?? 0
  const scale = (pageWidth - 2 * MARGIN_PT) / (width + left)
  const bottom = MARGIN_PT + FOOTER_PT
  let y = MARGIN_PT
  let title: number | undefined
  let composer: number | undefined
  if (meta.title) {
    title = y += 18
    y += 8
  }
  if (meta.composer) {
    composer = y += 11
    y += 6
  }
  const placed: PageLayout['systems'] = []
  let page = 0
  let onPage = 0
  for (const system of systems) {
    const height = system.height * scale
    if (onPage && y + height > pageHeight - bottom) {
      page++
      y = MARGIN_PT
      onPage = 0
    }
    placed.push({ page, system, y })
    y += height
    onPage++
  }
  return {
    size,
    scale,
    x: MARGIN_PT + left * scale,
    ...(title !== undefined ? { title } : {}),
    ...(composer !== undefined ? { composer } : {}),
    number: pageHeight - MARGIN_PT / 2 - 6,
    margin: MARGIN_PT,
    systems: placed,
    pages: page + 1,
  }
}

export async function scorePdf(
  systems: PrintedSystem[],
  meta: ScoreMeta,
  width: number,
  paper: Paper,
  options: { standardText?: boolean; missing?: (chars: string) => void } = {},
): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib')
  // no CreationDate or ModDate: the same score gives the same bytes (docs/format/README.md,
  // Common metadata); the Producer is set below
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.setTitle(meta.title || 'Score', { showInWindowTitleBar: true })
  if (meta.author) pdf.setAuthor(meta.author)
  pdf.setCreator('GladOffice Music')
  pdf.setProducer('GladOffice')
  const layout = layOutPages(systems, meta, width, paper)
  const [pageWidth, pageHeight] = layout.size
  const { scale } = layout
  const words: { page: number; words: Words }[] = []
  const regular: TextStyle = { weight: 400, italic: false }
  if (layout.title !== undefined)
    words.push({
      page: 0,
      words: {
        text: meta.title,
        x: pageWidth / 2,
        y: pageHeight - layout.title,
        size: 18,
        style: { weight: 700, italic: false },
        anchor: 'middle',
      },
    })
  if (layout.composer !== undefined)
    words.push({
      page: 0,
      words: {
        text: meta.composer,
        x: pageWidth - MARGIN_PT,
        y: pageHeight - layout.composer,
        size: 10.5,
        style: regular,
        anchor: 'end',
      },
    })
  // system x, y (y down) to points (y up)
  const placed: Placed[] = layout.systems.map(({ page, system, y }) => ({
    page,
    system,
    matrix: [scale, 0, 0, -scale, layout.x, pageHeight - y + system.top * scale],
  }))
  const count = layout.pages
  for (let at = 0; at < count; at++)
    words.push({
      page: at,
      words: {
        text: String(at + 1),
        x: pageWidth / 2,
        y: pageHeight - layout.number,
        size: 9,
        style: regular,
        anchor: 'middle',
      },
    })
  for (const item of placed)
    for (const w of systemWords(item)) words.push({ page: item.page, words: w })
  // right-to-left words are shaped in the GladOffice faces of their script, and so are, with
  // the standard Times faces (the CLI's), words those faces cannot draw (CJK, Hebrew, Arabic)
  const ltrFirst = words.filter((w) => !w.words.rtl)
  const faces = options.standardText
    ? await standardFaces(
        pdf,
        ltrFirst.map((w) => w.words),
      )
    : await embedFaces(
        pdf,
        ltrFirst.map((w) => w.words),
      )
  const drawsAll = (w: Words) => {
    const own = faces.get(styleKey(w.style))
    // the plain space only: Times (WinAnsi) cannot encode a thin or no-break space
    return [...w.text].every((c) => c === ' ' || own?.has(c))
  }
  const shapes = new Set(
    words.filter((w) => w.words.rtl || (options.standardText && !drawsAll(w.words))),
  )
  const shaped = [...shapes]
  const plain = words.filter((w) => !shapes.has(w))
  const pages = Array.from({ length: count }, () => pdf.addPage([pageWidth, pageHeight]))
  for (const item of placed) await drawShapes(pages[item.page]!, item)
  // characters no font here can draw: never left out without the caller hearing of them
  const missing = new Set<string>()
  for (const item of plain) setText(pages[item.page]!, item.words, faces, missing)
  if (shaped.length) await setShapedText(pdf, pages, shaped, missing)
  if (missing.size) options.missing?.([...missing].join(''))
  return pdf.save()
}

/**
 * Words in the GladOffice fonts of their scripts (docs/spec/music/score-model.md,
 * Right-to-left lyrics): right-to-left words, and the words the standard Times faces cannot
 * draw. Each character goes to the face slice that has it (marks, tatweels and spaces with
 * the character before them); each piece of one slice is shaped (Arabic letters join) and
 * kept as real text (pdf-text's shaped faces), the pieces laid out in visual order. A
 * character no face has is left out and noted in `missing`.
 */
async function setShapedText(
  pdf: PDFDocument,
  pages: PDFPage[],
  items: { page: number; words: Words }[],
  missing: Set<string>,
): Promise<void> {
  const [{ sfntBytes, fallbackRuns }, { bidiRuns, drawWords, embedShapedFont, loadFontkit }] =
    await Promise.all([import('@gladoffice/fonts'), import('@gladoffice/pdf-text')])
  pdf.registerFontkit(await loadFontkit())
  const familyOf = (c: string) => fallbackRuns(TEXT_FAMILY, c)[0]?.family ?? TEXT_FAMILY
  /** goes with the character before it: a tatweel, a mark, a space, a joiner or a mark of direction */
  const sticky = (c: string) =>
    c === TATWEEL || /[\p{M}\s\p{Default_Ignorable_Code_Point}]/u.test(c)
  /**
   * each character's families to try, in logical order: a sticky one its letter's, then its
   * own; another its own, then its letter's when it belongs to no script of its own
   * (punctuation and digits such as U+061F, which only the Arabic face may draw)
   */
  const families = (chars: string[]) => {
    const own = chars.map((c) => familyOf(c))
    let last = own.find((_, i) => !sticky(chars[i]!)) ?? TEXT_FAMILY
    return chars.map((c, i) => {
      if (sticky(c)) return [...new Set([last, own[i]!])]
      const tries = /\p{Script=Common}/u.test(c) ? [own[i]!, last] : [own[i]!]
      last = own[i]!
      return [...new Set(tries)]
    })
  }
  const styles = new Map<string, { family: string; style: TextStyle; text: string }>()
  const words = items.map(({ page, words }) => {
    const chars = [...words.text]
    const keys = families(chars).map((list) =>
      list.map((family) => `${family}|${styleKey(words.style)}`),
    )
    keys.forEach((list, i) => {
      for (const key of list) {
        const entry = styles.get(key)
        if (entry) entry.text += chars[i]
        else styles.set(key, { family: key.split('|')[0]!, style: words.style, text: chars[i]! })
      }
    })
    return { page, words, chars, keys }
  })
  // each family's faces (one per unicode-range slice), the space requested in each
  const slices = new Map<string, { url: string; bytes: Uint8Array; text: string }[]>()
  for (const [key, { family, style, text }] of styles) {
    const result = await sfntBytes(family, style.weight, `${text} `, { italic: style.italic })
    if (!result.ok) continue
    slices.set(
      key,
      result.faces.map((face, n) => ({ url: `${key}|${n}`, bytes: face.bytes, text: face.text })),
    )
  }
  interface Piece {
    url: string
    text: string
    /** its bidi run's direction (Unicode bidi, the word's direction as the paragraph's) */
    direction: 'rtl' | 'ltr'
    word?: Word
  }
  /**
   * A word's pieces in visual order, left to right: its bidi runs in visual order, each
   * cut where the face slice changes (a right-to-left run's pieces right to left).
   * Characters no slice has are missing.
   */
  const placed = words.map(({ page, words: item, chars, keys }) => {
    const offsets: number[] = []
    chars.reduce((at, c) => (offsets.push(at), at + c.length), 0)
    const pieces: Piece[] = []
    for (const run of bidiRuns(item.text, item.rtl ? 'rtl' : 'ltr')) {
      const own: Piece[] = []
      chars.forEach((c, i) => {
        if (offsets[i]! < run.start || offsets[i]! >= run.end) return
        const choices = keys[i]!.flatMap((key) => slices.get(key) ?? [])
        const last = own.at(-1)
        const slice =
          (sticky(c) && last && choices.find((s) => s.url === last.url && s.text.includes(c))) ||
          choices.find((s) => s.text.includes(c))
        if (!slice) {
          // a space no face has is missing too: its gap would be lost
          missing.add(c)
          return
        }
        if (last?.url === slice.url) last.text += c
        else own.push({ url: slice.url, text: c, direction: run.direction })
      })
      pieces.push(...(run.direction === 'rtl' ? own.reverse() : own))
    }
    return { page, item, pieces }
  })
  const byUrl = new Map<string, Piece[]>()
  for (const { pieces } of placed)
    for (const piece of pieces) {
      const list = byUrl.get(piece.url)
      if (list) list.push(piece)
      else byUrl.set(piece.url, [piece])
    }
  const faces = new Map<string, EmbeddedFace>()
  for (const list of slices.values())
    for (const slice of list) {
      const pieces = byUrl.get(slice.url)
      if (!pieces) continue
      for (const piece of pieces)
        piece.word = {
          text: piece.text,
          direction: piece.direction,
          x: 0,
          top: 0,
          height: 0,
          width: 0,
          size: 0,
          color: [0, 0, 0, 1],
          face: { url: slice.url, bold: false, italic: false },
          fakeBold: false,
          clip: null,
        }
      const font = await pdf.embedFont(slice.bytes, { subset: false })
      try {
        const shapes = await embedShapedFont(
          pdf,
          font,
          slice.bytes,
          pieces.map((piece) => piece.word!),
        )
        faces.set(slice.url, { font, baseline: 0, shapes })
      } catch {
        // fontkit's Indic shaper (Devanagari) calls a global regeneratorRuntime that nothing
        // defines: the face's words are listed as missing instead of failing the export
        for (const piece of pieces) for (const c of piece.text) if (c.trim()) missing.add(c)
      }
    }
  // each word's pieces from its anchor, left to right in visual order (in right-to-left
  // text, start is the right end), and written in that order: PDF readers then keep the
  // spaces between them; the extraction order of a phrase is approximate (Beta)
  const drawn = new Map<number, Word[]>()
  for (const { page, item, pieces } of placed) {
    const shapes = (piece: Piece) => faces.get(piece.url)?.shapes?.get(piece.word!)
    const kept = pieces.filter((piece) => piece.word && shapes(piece))
    for (const piece of kept) {
      const shape = shapes(piece)!
      // a character the face maps to no glyph (.notdef): drawn as nothing, so missing
      for (const glyph of shape.glyphs)
        if (glyph.id === 0 && glyph.text.trim()) missing.add(glyph.text)
      piece.word!.size = item.size
      piece.word!.top = pages[page]!.getHeight() - item.y
      piece.word!.width = (shape.advance * item.size) / shape.unitsPerEm
    }
    const total = kept.reduce((sum, piece) => sum + piece.word!.width, 0)
    const rtl = !!item.rtl
    let x =
      item.anchor === 'middle'
        ? item.x - total / 2
        : (item.anchor === 'end') === rtl
          ? item.x
          : item.x - total
    for (const piece of kept) {
      piece.word!.x = x
      x += piece.word!.width
    }
    const own = drawn.get(page) ?? []
    own.push(...kept.map((piece) => piece.word!))
    drawn.set(page, own)
  }
  for (const [at, own] of drawn) await drawWords(pages[at]!, own, 1, faces)
}
