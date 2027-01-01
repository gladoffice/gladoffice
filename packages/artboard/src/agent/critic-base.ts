// SPDX-License-Identifier: Apache-2.0
import { clipOutset } from '../animation/clip-shape'
import { cssFont } from '../keep/fit'
import { fitted } from '../text/autofit'
import { keepsWords } from '../text/korean'
import { navInk } from '../text/nav-state'
import { resolveStyle, textParagraphs, verticalShift } from '../text/runs'
import type { ArtboardDocument, CanvasElement, DocKind, Fill, Page, TextElement } from '../types'
import { rectCenter, rotatePoint } from '../utils/geometry'
import { designScaleOf, isPortraitSlide, wcagScale } from '../utils/pages'
import {
  clipOutline,
  clipPoly,
  polyArea,
  polyBox,
  restingClip,
  turned,
  type Pt,
} from '../utils/polygon'
import type {
  Box,
  CriticCheck,
  CriticOptions,
  Draft,
  LayoutRun,
  Rgb,
  TextLayouter,
} from './critic-types'

// ───────────────────────────── colour

export function parse(input: unknown): { rgb: Rgb; a: number } | undefined {
  if (typeof input !== 'string') return undefined
  const c = input.trim().toLowerCase()
  if (c.startsWith('#')) {
    let h = c.slice(1)
    if (h.length === 3 || h.length === 4) h = [...h].map((ch) => ch + ch).join('')
    if (h.length !== 6 && h.length !== 8) return undefined
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16)
    const v = { rgb: [n(0), n(2), n(4)] as Rgb, a: h.length === 8 ? n(6) / 255 : 1 }
    return v.rgb.some(Number.isNaN) || Number.isNaN(v.a) ? undefined : v
  }
  const m = /^rgba?\(([^)]+)\)$/.exec(c)
  if (!m)
    return c === 'white'
      ? { rgb: [255, 255, 255], a: 1 }
      : c === 'black'
        ? { rgb: [0, 0, 0], a: 1 }
        : undefined
  const p = m[1]!
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(parseFloat)
  if (p.length < 3 || p.some(Number.isNaN)) return undefined
  return { rgb: [p[0]!, p[1]!, p[2]!], a: p[3] ?? 1 }
}

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]

/** WCAG relative luminance */
export function relLum([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

export const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
export const hex = (c: Rgb) =>
  `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/** a fill's colour (a gradient's stops averaged) and its alpha */
export function fillColor(fill: Fill | undefined): { rgb: Rgb; a: number } | undefined {
  if (!fill) return undefined
  if (typeof fill === 'string')
    return fill === 'transparent' || fill === 'none' ? undefined : parse(fill)
  const stops = fill.stops.map((s) => parse(s.color)).filter((s) => !!s)
  if (!stops.length) return undefined
  const n = stops.length
  return {
    rgb: [0, 1, 2].map((i) => stops.reduce((sum, s) => sum + s.rgb[i]!, 0) / n) as Rgb,
    a: stops.reduce((sum, s) => sum + s.a, 0) / n,
  }
}

// ───────────────────────────── geometry

export interface Item {
  el: CanvasElement
  box: Box
  /** the parent group's id, or '' for the page */
  parent: string
  /** the parent lays its children out itself */
  auto: boolean
  /** paint order on the page */
  order: number
  opacity: number
  /** part of a status bar or other device chrome */
  chrome: boolean
  /** drawn turned: its own rotation or an ancestor group's */
  turned: boolean
  /** the innermost turned element it is drawn in (itself or an ancestor group), '' for none */
  frame: string
  /** its turn on the page in degrees: its own rotation and its ancestor groups' */
  angle: number
  /** in a swipe row (or is one): later cards wait past the side edges */
  swipe: boolean
  /** the resting clips it is drawn in, its groups' and its own, as outlines on the page */
  clips: Pt[][]
}

/** Every visible element with its box on the page; a rotated group turns its children's boxes about its centre. */
export function flatten(page: Page): Item[] {
  const out: Item[] = []
  type Pivot = { center: { x: number; y: number }; rotation: number }
  // a clip outline on the page: its points turned with the element and its groups
  const placed = (pts: Pt[], pivots: Pivot[]) =>
    pivots.reduce((q, p) => turned(q, p.rotation, p.center.x, p.center.y), pts)
  const walk = (
    els: CanvasElement[],
    dx: number,
    dy: number,
    pivots: Pivot[],
    parent: string,
    auto: boolean,
    opacity: number,
    chrome: boolean,
    turned: boolean,
    frame: string,
    swiped: boolean,
    clips: Pt[][],
  ) => {
    for (const el of els) {
      if (!el || el.hidden) continue
      const swipe =
        swiped ||
        (el.type === 'group' &&
          (!!el.autoLayout?.swipe || !!el.animations?.some((a) => a.effect === 'h-scroll')))
      const angle = pivots.reduce((sum, p) => sum + p.rotation, el.rotation ?? 0)
      const own = rotated(el) ? el.id : frame
      const raw = { x: el.x + dx, y: el.y + dy, width: el.width, height: el.height }
      let center = rectCenter(raw)
      for (const p of pivots) center = rotatePoint(center, p.center, p.rotation)
      const box: Box = [center.x - el.width / 2, center.y - el.height / 2, el.width, el.height]
      const o = opacity * (el.opacity ?? 1)
      const c = chrome || !!el.chrome
      const t = turned || rotated(el)
      const inner = el.rotation
        ? [{ center: rectCenter(raw), rotation: el.rotation }, ...pivots]
        : pivots
      // its own clip in its box grown by its outset (what it draws outside the box)
      const g = clipOutset(el)
      const shape = clipOutline(restingClip(el), el.width + 2 * g, el.height + 2 * g)
      const all = shape
        ? [
            ...clips,
            placed(
              shape.map(([x, y]): Pt => [x + raw.x - g, y + raw.y - g]),
              inner,
            ),
          ]
        : clips
      out.push({
        el,
        box,
        parent,
        auto,
        order: out.length,
        opacity: o,
        chrome: c,
        turned: t,
        frame: own,
        angle,
        swipe,
        clips: all,
      })
      if (el.type === 'group')
        walk(el.children, raw.x, raw.y, inner, el.id, !!el.autoLayout, o, c, t, own, swipe, all)
    }
  }
  walk(page.elements, 0, 0, [], '', !!page.autoLayout, 1, false, false, '', false, [])
  return out
}

export const area = (b: Box) => Math.max(0, b[2]) * Math.max(0, b[3])
export function intersect(a: Box, b: Box): Box {
  const x = Math.max(a[0], b[0])
  const y = Math.max(a[1], b[1])
  return [x, y, Math.min(a[0] + a[2], b[0] + b[2]) - x, Math.min(a[1] + a[3], b[1] + b[3]) - y]
}
export function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b[0]))
  const y = Math.min(...boxes.map((b) => b[1]))
  return [
    x,
    y,
    Math.max(...boxes.map((b) => b[0] + b[2])) - x,
    Math.max(...boxes.map((b) => b[1] + b[3])) - y,
  ]
}
/** the part of a box its clips leave visible, as a box; undefined when they hide it all */
export function seen(it: Item, b: Box | undefined): Box | undefined {
  for (const clip of it.clips) {
    const part = b && b[2] > 0 && b[3] > 0 ? clipPoly(clip, b) : []
    if (part.length < 3 || polyArea(part) < 0.5) return undefined
    b = intersect(b!, polyBox(part))
  }
  return b
}
export const r1 = (n: number) => Math.round(n * 10) / 10
const roundBox = (b: Box): Box => [r1(b[0]), r1(b[1]), r1(b[2]), r1(b[3])]
export const rotated = (el: CanvasElement) =>
  Math.abs((((el.rotation ?? 0) % 360) + 360) % 360) > 0.5

/** decoration that is the page's ground or texture, never content */
export const GROUND_DECO = new Set(['ground', 'texture', 'ornament', 'drawing'])

// ───────────────────────────── text

export const CJK_RE =
  /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af\uff00-\uffef]/
/** may not start a line (closing punctuation, small kana, prolonged sound mark) */
export const NO_LINE_START = new Set([
  ...'、。，．,.)]}）］｝〕〉》」』】〙〗〟’”｠»ゝゞーァィゥェォッャュョヮヵヶぁぃぅぇぉっゃゅょゎゕゖㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ々〻‐゠–〜～？！?!‼⁇⁈⁉・：；:;…‥',
])
/** may not end a line (opening punctuation) */
export const NO_LINE_END = new Set([...'([{（［｛〔〈《「『【〘〖〝‘“｟«'])

export const HEADING_ROLES = new Set(['title', 'subtitle', 'heading'])

function transform(text: string, how: string | undefined): string {
  if (how === 'uppercase') return text.toUpperCase()
  if (how === 'lowercase') return text.toLowerCase()
  if (how === 'capitalize') return text.replace(/\b\p{L}/gu, (c) => c.toUpperCase())
  return text
}

export interface Para {
  lines: string[]
  width: number
  runs: LayoutRun[]
  /** the room the paragraph wraps in */
  room: number
  /** px a line */
  lineHeight: number
  text: string
  /** each line's own width, where the layouter gave it */
  widths?: number[]
  /** the list or level indent before its lines, and its space above and below */
  indent: number
  before: number
  after: number
}

interface RunPaint {
  rgb: Rgb
  a: number
  size: number
  bold: boolean
}

export interface TextInfo {
  item: Item
  el: TextElement
  /** the text's measured height, insets included */
  height: number
  /** where its text draws */
  ink: Box
  paras: Para[]
  /** the smallest and largest drawn size */
  minSize: number
  maxSize: number
  colors: Rgb[]
  /** each drawn run's colour (with its alpha), size and weight */
  runs: RunPaint[]
  bold: boolean
  cjk: boolean
  families: Set<string>
  text: string
  /** the widest letter spacing of its runs, in em */
  spacing: number
}

export const LAYOUT_WIDE = 100_000

/** the text's paragraphs laid out at its box (with its cached shrink step) */
export function layoutText(
  el: TextElement,
  L: TextLayouter,
): {
  height: number
  paras: Para[]
  sizes: number[]
  colors: string[]
  styles: { color: string; size: number; bold: boolean }[]
  families: string[]
  bold: boolean
  spacing: number
} {
  const f = fitted(el)
  const ins = el.insets ?? { l: 0, t: 0, r: 0, b: 0 }
  const list = !!el.listStyle && el.listStyle !== 'none'
  const keepWords = keepsWords(el.text)
  let height = ins.t + ins.b
  const paras: Para[] = []
  const sizes: number[] = []
  const colors: string[] = []
  const styles: { color: string; size: number; bold: boolean }[] = []
  const families: string[] = []
  let bold = f.fontWeight >= 600
  let spacing = 0
  for (const p of textParagraphs(f)) {
    const runs = p.runs
      .filter((r) => r.text)
      .map((r) => {
        const s = resolveStyle(f, r)
        if (r.text.trim()) {
          sizes.push(s.fontSize)
          colors.push(s.color)
          styles.push({ color: s.color, size: s.fontSize, bold: s.fontWeight >= 600 })
          families.push(s.fontFamily)
          if (s.fontWeight >= 600) bold = true
          spacing = Math.max(spacing, s.letterSpacing)
        }
        return {
          text: transform(r.text, s.textTransform),
          font: cssFont(s),
          size: s.fontSize,
          letterSpacing: s.letterSpacing * s.fontSize,
        }
      })
    const size = Math.max(f.fontSize, ...runs.map((r) => r.size))
    const indent = ((list ? 1 : 0) + (p.level ?? 0)) * 1.4 * f.fontSize
    const room = Math.max(1, el.width - ins.l - ins.r - indent)
    const layoutRuns = runs.map(({ text, font, letterSpacing }) => ({
      text,
      font,
      letterSpacing,
      keepWords,
    }))
    const text = layoutRuns.map((r) => r.text).join('')
    const laid = !runs.length
      ? { lines: [''], width: 0, widths: [0] }
      : L.layout(layoutRuns, el.wrap === false ? LAYOUT_WIDE : room)
    const lines = laid.lines.length ? laid.lines : ['']
    const lineHeight = size * f.lineHeight
    paras.push({
      lines,
      width: laid.width + indent,
      runs: layoutRuns,
      room,
      lineHeight,
      text,
      ...(laid.widths?.length === lines.length ? { widths: laid.widths } : {}),
      indent,
      before: p.spaceBefore ?? 0,
      after: p.spaceAfter ?? 0,
    })
    height += lines.length * lineHeight + (p.spaceBefore ?? 0) + (p.spaceAfter ?? 0)
  }
  if (!sizes.length) sizes.push(f.fontSize)
  if (!styles.length) styles.push({ color: f.color, size: f.fontSize, bold: f.fontWeight >= 600 })
  return {
    height,
    paras,
    sizes,
    colors: colors.length ? colors : [f.color],
    styles,
    families: families.length ? families : [f.fontFamily],
    bold,
    spacing,
  }
}

export function textInfo(item: Item, L: TextLayouter): TextInfo | undefined {
  const el = item.el as TextElement
  if (!el.text?.trim() || el.vertical || (el.columns ?? 1) > 1) return undefined
  const laid = layoutText(el, L)
  const ins = el.insets ?? { l: 0, t: 0, r: 0, b: 0 }
  const [x, y] = item.box
  const h = laid.height
  const top = el.autoHeight === false ? y + (el.height - h) * verticalShift(el) : y
  const inner = Math.max(0, ...laid.paras.map((p) => p.width))
  const room = el.width - ins.l - ins.r
  const w = Math.min(el.wrap === false ? inner : room, Math.max(inner, 0))
  const aligned =
    el.align === 'center'
      ? x + ins.l + (room - w) / 2
      : el.align === 'right'
        ? x + el.width - ins.r - w
        : x + ins.l
  // a list's markers draw at the box's left inset whatever the alignment
  const list = !!el.listStyle && el.listStyle !== 'none'
  const left = list ? x + ins.l : aligned
  const inkWidth = list ? aligned + w - left : w
  const colors = laid.colors.map((c) => parse(c)).filter((c) => !!c)
  const runs = new Map<string, RunPaint>()
  // a nav link on its own page is drawn in its state's colour
  const ink = navInk(el)
  for (const st of laid.styles) {
    const p = parse(ink ?? st.color)
    if (p) runs.set(`${p.rgb}|${p.a}|${st.size}|${st.bold}`, { ...p, size: st.size, bold: st.bold })
  }
  return {
    item,
    el,
    height: h,
    ink: [left, top + ins.t, inkWidth, Math.max(0, h - ins.t - ins.b)],
    paras: laid.paras,
    minSize: Math.min(...laid.sizes),
    maxSize: Math.max(...laid.sizes),
    colors: colors.map((c) => c.rgb),
    runs: [...runs.values()],
    bold: laid.bold,
    cjk: CJK_RE.test(el.text),
    families: new Set(laid.families),
    text: el.text,
    spacing: laid.spacing,
  }
}

// ───────────────────────────── the critic

export interface Ctx {
  doc: ArtboardDocument
  kind: DocKind
  page: Page
  index: number
  W: number
  H: number
  items: Item[]
  texts: TextInfo[]
  /** design scale: 1 at a 1080 px short side */
  s: number
  opts: CriticOptions
  out: Draft[]
}

const SMALL_ROLES = new Set([
  'caption',
  'footer',
  'date',
  'page-number',
  'label',
  'nav',
  'attribution',
  'contact',
  'time',
  'location',
  'eyebrow',
  'stat-label',
  'role-title',
  'brand',
])

/** the smallest comfortable size in page px for a text of this role */
export function minimumSize(
  c: Pick<Ctx, 'doc' | 'page' | 'W' | 'kind'>,
  role: string | undefined,
): number {
  const small = role !== undefined && SMALL_ROLES.has(role)
  if (isPortraitSlide(c.doc, c.page)) return (small ? 28 : 36) * (c.W / 1080)
  if (c.kind === 'deck') return (small ? 20 : 24) * (c.W / 1920)
  if (c.kind === 'site') return small ? 12 : 14
  if (c.kind === 'app') return small ? 11 : 12
  return 12 * designScaleOf(c.doc)
}

/** a size as WCAG reads it (CSS px on a laptop screen) */
export const wcagSize = (c: Ctx, size: number): number => size * wcagScale(c.doc, c.page)

const MEASURED = new Set<CriticCheck>(['overflow', 'off-page', 'overlap', 'crossing', 'orphan'])

export function push(c: Ctx, d: Omit<Draft, 'page'>): void {
  const guess = c.opts.estimate && MEASURED.has(d.check)
  c.out.push({
    ...d,
    ...(guess
      ? {
          severity: d.severity === 'error' ? 'warn' : d.severity,
          message: `${d.message} (estimated)`,
        }
      : {}),
    page: c.index,
    box: roundBox(d.box),
  })
}

/**
 * Estimated glyphs may wrap where the real ones do not: keep them to the text's own box and a
 * quarter of its size around it, as the editor sized the box to the real text.
 */
export function keptToBox(t: TextInfo, b: Box): Box {
  const pad = 0.25 * t.maxSize
  const own = t.item.box
  const clipped = intersect(b, [own[0] - pad, own[1] - pad, own[2] + 2 * pad, own[3] + 2 * pad])
  return clipped[2] > 0 && clipped[3] > 0 ? clipped : b
}

export const quote = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 40)
