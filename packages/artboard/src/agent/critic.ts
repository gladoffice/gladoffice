// SPDX-License-Identifier: Apache-2.0
/**
 * The design critic behind `design_check` (docs/spec/agent-editors.md, Design critic):
 * layout and typography findings with page coordinates, element ids and a fix. Pure: the
 * caller gives the text layouter (Pretext in the app, the estimate in the CLI) and, where
 * it can draw, the luminance of the ground behind a text. The idea follows pxl's `lint`
 * (github.com/uilianks/pxl, MIT).
 */
import { cssFont } from '../keep/fit'
import { SHRINK_STEPS, fitted } from '../text/autofit'
import { navFill, navInk } from '../text/nav-state'
import { resolveStyle, textParagraphs, verticalShift } from '../text/runs'
import type {
  ArtboardDocument,
  CanvasElement,
  DocKind,
  Fill,
  ImageElement,
  LineElement,
  Page,
  ShapeElement,
  TextElement,
  TextureSpec,
} from '../types'
import { designScaleOf, pageHeight } from '../utils/pages'
import { leftoverIn } from './design-review'
import { LEVELS, texturePalette } from '../textures/tile'
import { absoluteCommands } from '../utils/pathCommands'
import { rectCenter, rotatePoint } from '../utils/geometry'

export type Severity = 'error' | 'warn' | 'info'
export const CRITIC_CHECKS = [
  'overflow',
  'letter-spacing',
  'off-page',
  'overlap',
  'crossing',
  'leftover',
  'text-on-picture',
  'contrast',
  'small-text',
  'orphan',
  'kinsoku',
  'misaligned',
  'uneven-gaps',
  'empty-area',
  'hollow-box',
  'fonts',
  'colors',
  'stretched',
  'upscaled',
  'empty-frame',
  'unlinked-page',
] as const
export type CriticCheck = (typeof CRITIC_CHECKS)[number]

/** [x, y, width, height] in page px */
export type Box = [number, number, number, number]

export interface CriticIssue {
  /** numbered from 1 in severity order; the overlay's tag */
  n: number
  check: CriticCheck
  severity: Severity
  /** 0-based */
  page: number
  ids: string[]
  box: Box
  message: string
  fix: string
}

/** a run as a canvas measures it */
export interface LayoutRun {
  text: string
  /** CSS font shorthand */
  font: string
  /** px */
  letterSpacing: number
}

/**
 * One paragraph's lines at a width: the text of each line, the widest line's width and, where
 * the layouter knows them, each line's own width (its glyphs, without trailing spaces).
 */
export interface TextLayouter {
  layout(runs: LayoutRun[], maxWidth: number): { lines: string[]; width: number; widths?: number[] }
}

/** the ground behind a text, measured on the page drawn without its text (relative luminance) */
export interface GroundSample {
  /** 10th and 90th percentile */
  lo: number
  hi: number
  /** the colours at those percentiles, where the caller has them */
  loRgb?: [number, number, number]
  hiRgb?: [number, number, number]
  /** standard deviation */
  std: number
}

export interface CriticOptions {
  layouter: TextLayouter
  /** 0-based; default every page */
  pages?: number[]
  /** the ground's pixels behind a box of a page, where the caller can draw */
  ground?: (page: number, box: Box) => GroundSample | undefined
  /**
   * text is measured with estimated advances (the CLI): text overflow and overlap are at
   * most warnings and say so
   */
  estimate?: boolean
  /** a picture's source size; default: read from a data URL's header */
  pictureSize?: (src: string) => { width: number; height: number } | undefined
}

type Draft = Omit<CriticIssue, 'n'>

// ───────────────────────────── colour

type Rgb = [number, number, number]

function parse(input: unknown): { rgb: Rgb; a: number } | undefined {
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
  if (!m) return c === 'white' ? { rgb: [255, 255, 255], a: 1 } : c === 'black' ? { rgb: [0, 0, 0], a: 1 } : undefined
  const p = m[1]!.split(/[\s,/]+/).filter(Boolean).map(parseFloat)
  if (p.length < 3 || p.some(Number.isNaN)) return undefined
  return { rgb: [p[0]!, p[1]!, p[2]!], a: p[3] ?? 1 }
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]

/** WCAG relative luminance */
function relLum([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/** a fill's colour (a gradient's stops averaged) and its alpha */
function fillColor(fill: Fill | undefined): { rgb: Rgb; a: number } | undefined {
  if (!fill) return undefined
  if (typeof fill === 'string') return fill === 'transparent' || fill === 'none' ? undefined : parse(fill)
  const stops = fill.stops.map((s) => parse(s.color)).filter((s) => !!s)
  if (!stops.length) return undefined
  const n = stops.length
  return {
    rgb: [0, 1, 2].map((i) => stops.reduce((sum, s) => sum + s.rgb[i]!, 0) / n) as Rgb,
    a: stops.reduce((sum, s) => sum + s.a, 0) / n,
  }
}

// ───────────────────────────── geometry

interface Item {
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
}

/** Every visible element with its box on the page; a rotated group turns its children's boxes about its centre. */
function flatten(page: Page): Item[] {
  const out: Item[] = []
  type Pivot = { center: { x: number; y: number }; rotation: number }
  const walk = (els: CanvasElement[], dx: number, dy: number, pivots: Pivot[], parent: string, auto: boolean, opacity: number, chrome: boolean, turned: boolean, frame: string, swiped: boolean) => {
    for (const el of els) {
      if (!el || el.hidden) continue
      const swipe = swiped || (el.type === 'group' && (!!el.autoLayout?.swipe || !!el.animations?.some((a) => a.effect === 'h-scroll')))
      const angle = pivots.reduce((sum, p) => sum + p.rotation, el.rotation ?? 0)
      const own = rotated(el) ? el.id : frame
      const raw = { x: el.x + dx, y: el.y + dy, width: el.width, height: el.height }
      let center = rectCenter(raw)
      for (const p of pivots) center = rotatePoint(center, p.center, p.rotation)
      const box: Box = [center.x - el.width / 2, center.y - el.height / 2, el.width, el.height]
      const o = opacity * (el.opacity ?? 1)
      const c = chrome || !!el.chrome
      const t = turned || rotated(el)
      out.push({ el, box, parent, auto, order: out.length, opacity: o, chrome: c, turned: t, frame: own, angle, swipe })
      if (el.type === 'group')
        walk(el.children, raw.x, raw.y, el.rotation ? [{ center: rectCenter(raw), rotation: el.rotation }, ...pivots] : pivots, el.id, !!el.autoLayout, o, c, t, own, swipe)
    }
  }
  walk(page.elements, 0, 0, [], '', !!page.autoLayout, 1, false, false, '', false)
  return out
}

const area = (b: Box) => Math.max(0, b[2]) * Math.max(0, b[3])
function intersect(a: Box, b: Box): Box {
  const x = Math.max(a[0], b[0])
  const y = Math.max(a[1], b[1])
  return [x, y, Math.min(a[0] + a[2], b[0] + b[2]) - x, Math.min(a[1] + a[3], b[1] + b[3]) - y]
}
function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b[0]))
  const y = Math.min(...boxes.map((b) => b[1]))
  return [
    x,
    y,
    Math.max(...boxes.map((b) => b[0] + b[2])) - x,
    Math.max(...boxes.map((b) => b[1] + b[3])) - y,
  ]
}
const r1 = (n: number) => Math.round(n * 10) / 10
const roundBox = (b: Box): Box => [r1(b[0]), r1(b[1]), r1(b[2]), r1(b[3])]
const rotated = (el: CanvasElement) => Math.abs(((el.rotation ?? 0) % 360 + 360) % 360) > 0.5

/** decoration that is the page's ground or texture, never content */
const GROUND_DECO = new Set(['ground', 'texture', 'ornament', 'drawing'])

// ───────────────────────────── text

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af\uff00-\uffef]/
/** may not start a line (closing punctuation, small kana, prolonged sound mark) */
const NO_LINE_START = new Set([...'、。，．,.)]}）］｝〕〉》」』】〙〗〟’”｠»ゝゞーァィゥェォッャュョヮヵヶぁぃぅぇぉっゃゅょゎゕゖㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ々〻‐゠–〜～？！?!‼⁇⁈⁉・：；:;…‥'])
/** may not end a line (opening punctuation) */
const NO_LINE_END = new Set([...'([{（［｛〔〈《「『【〘〖〝‘“｟«'])

const HEADING_ROLES = new Set(['title', 'subtitle', 'heading'])

function transform(text: string, how: string | undefined): string {
  if (how === 'uppercase') return text.toUpperCase()
  if (how === 'lowercase') return text.toLowerCase()
  if (how === 'capitalize') return text.replace(/\b\p{L}/gu, (c) => c.toUpperCase())
  return text
}

interface Para {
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

interface TextInfo {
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

const LAYOUT_WIDE = 100_000

/** the text's paragraphs laid out at its box (with its cached shrink step) */
function layoutText(el: TextElement, L: TextLayouter): { height: number; paras: Para[]; sizes: number[]; colors: string[]; styles: { color: string; size: number; bold: boolean }[]; families: string[]; bold: boolean; spacing: number } {
  const f = fitted(el)
  const ins = el.insets ?? { l: 0, t: 0, r: 0, b: 0 }
  const list = !!el.listStyle && el.listStyle !== 'none'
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
        return { text: transform(r.text, s.textTransform), font: cssFont(s), size: s.fontSize, letterSpacing: s.letterSpacing * s.fontSize }
      })
    const size = Math.max(f.fontSize, ...runs.map((r) => r.size))
    const indent = ((list ? 1 : 0) + (p.level ?? 0)) * 1.4 * f.fontSize
    const room = Math.max(1, el.width - ins.l - ins.r - indent)
    const layoutRuns = runs.map(({ text, font, letterSpacing }) => ({ text, font, letterSpacing }))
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
  return { height, paras, sizes, colors: colors.length ? colors : [f.color], styles, families: families.length ? families : [f.fontFamily], bold, spacing }
}

function textInfo(item: Item, L: TextLayouter): TextInfo | undefined {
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

// ───────────────────────────── pictures

/** A picture's size from its data URL header (PNG, JPEG, GIF, WebP); undefined otherwise. */
export function pictureHeaderSize(src: string): { width: number; height: number } | undefined {
  const m = /^data:image\/([a-z+]+);base64,/i.exec(src)
  if (!m || m[1] === 'svg+xml') return undefined
  const b64 = src.slice(m[0].length, m[0].length + 262_144)
  let bin: string
  try {
    bin = atob(b64.slice(0, b64.length - (b64.length % 4)))
  } catch {
    return undefined
  }
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return headerSize(bytes)
}

/** A picture's size from its first bytes (PNG, JPEG, GIF, WebP). */
export function headerSize(b: Uint8Array): { width: number; height: number } | undefined {
  const u16 = (i: number) => (b[i]! << 8) | b[i + 1]!
  const u16le = (i: number) => b[i]! | (b[i + 1]! << 8)
  const u32 = (i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0
  if (b[0] === 0x89 && b[1] === 0x50) return { width: u32(16), height: u32(20) }
  if (b[0] === 0x47 && b[1] === 0x49) return { width: u16le(6), height: u16le(8) }
  if (b[0] === 0x52 && b[8] === 0x57 && b[9] === 0x45) {
    const kind = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!)
    if (kind === 'VP8 ') return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff }
    if (kind === 'VP8L') {
      const v = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24)
      return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }
    }
    if (kind === 'VP8X')
      return {
        width: 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)),
        height: 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)),
      }
    return undefined
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++
        continue
      }
      const marker = b[i + 1]!
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { width: u16(i + 7), height: u16(i + 5) }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2
        continue
      }
      i += 2 + u16(i + 2)
    }
  }
  return undefined
}

// ───────────────────────────── the critic

interface Ctx {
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

const SMALL_ROLES = new Set(['caption', 'footer', 'date', 'page-number', 'label', 'nav', 'attribution', 'contact', 'time', 'location', 'eyebrow', 'stat-label', 'role-title', 'brand'])

/** the smallest comfortable size in page px for a text of this role */
function minimumSize(c: Ctx, role: string | undefined): number {
  const small = role !== undefined && SMALL_ROLES.has(role)
  if (c.kind === 'deck') return (small ? 20 : 24) * (c.W / 1920)
  if (c.kind === 'site') return small ? 12 : 14
  if (c.kind === 'app') return small ? 11 : 12
  return 12 * designScaleOf(c.doc)
}

/** a size as WCAG reads it (CSS px on a laptop screen) */
function wcagSize(c: Ctx, size: number): number {
  if (c.kind === 'deck') return size * (1280 / c.W)
  if (c.kind === 'design' || c.kind === 'video') return size / designScaleOf(c.doc)
  return size
}

const MEASURED = new Set<CriticCheck>(['overflow', 'off-page', 'overlap', 'crossing', 'orphan'])

function push(c: Ctx, d: Omit<Draft, 'page'>): void {
  const guess = c.opts.estimate && MEASURED.has(d.check)
  c.out.push({
    ...d,
    ...(guess
      ? { severity: d.severity === 'error' ? 'warn' : d.severity, message: `${d.message} (estimated)` }
      : {}),
    page: c.index,
    box: roundBox(d.box),
  })
}

function checkOverflow(c: Ctx, t: TextInfo): void {
  const el = t.el
  const L = c.opts.layouter
  const tol = Math.max(2, 0.25 * Math.min(...t.paras.map((p) => p.lineHeight)))
  if (el.autoHeight === false && t.height > el.height + tol) {
    let need = t.height
    if (el.autofit === 'shrink') {
      const [fontScale, lnSpcReduction] = SHRINK_STEPS[SHRINK_STEPS.length - 1]!
      need = layoutText({ ...el, fontScale, lnSpcReduction }, L).height
    }
    if (need > el.height + tol)
      push(c, {
        check: 'overflow',
        severity: 'error',
        ids: [el.id],
        box: [t.item.box[0], t.item.box[1], el.width, Math.max(el.height, t.height)],
        message: `text needs ${Math.ceil(need)} px but its box is ${Math.round(el.height)} px tall${el.autofit === 'shrink' ? ', even at the smallest shrink step' : ''}`,
        fix: `make the box ${Math.ceil(need)} px tall (or autoHeight), shorten the text, or set fontSize ${Math.max(6, Math.floor(el.fontSize * Math.sqrt(el.height / need)))}`,
      })
  }
  for (const p of t.paras) {
    if (el.wrap === false) {
      if (p.width > p.room + 1)
        push(c, {
          check: 'overflow',
          severity: 'error',
          ids: [el.id],
          box: [t.item.box[0], t.item.box[1], Math.max(el.width, p.width), el.height],
          message: `a line that does not wrap is ${Math.ceil(p.width)} px wide in a ${Math.round(p.room)} px box`,
          fix: `widen the box to ${Math.ceil(p.width + el.width - p.room)} px or turn wrap on`,
        })
      continue
    }
    // the longest words: one wider than the box breaks inside the word
    const words = p.text.split(/\s+/).filter((w) => w.length > 3 && !CJK_RE.test(w))
    const longest = [...new Set(words)].sort((a, b) => b.length - a.length).slice(0, 2)
    const font = p.runs[0]?.font
    if (!font) continue
    for (const word of longest) {
      const wide = L.layout([{ text: word, font, letterSpacing: p.runs[0]!.letterSpacing }], LAYOUT_WIDE).width
      // a box narrower than about two letters: the word stacks a letter or two a line
      if (wide > p.room + 1 && p.room < 2.5 * (wide / [...word].length)) {
        push(c, {
          check: 'overflow',
          severity: 'error',
          ids: [el.id],
          box: t.ink,
          message: `"${word.slice(0, 40)}" wraps a letter or two a line in a ${Math.round(p.room)} px box (it is ${Math.ceil(wide)} px wide)`,
          fix: `widen the box to ${Math.ceil(wide + el.width - p.room)} px, lower the font size or the letter spacing`,
        })
        break
      }
      if (wide > p.room + 1) {
        push(c, {
          check: 'overflow',
          severity: 'warn',
          ids: [el.id],
          box: t.ink,
          message: `"${word.slice(0, 40)}" is ${Math.ceil(wide)} px wide in a ${Math.round(p.room)} px box, so it breaks inside the word`,
          fix: `widen the box to ${Math.ceil(wide + el.width - p.room)} px or lower the font size`,
        })
        break
      }
    }
  }
}

/** tracking past half an em: the letters read one by one, not as words */
const WIDE_SPACING = 0.5

function checkSpacing(c: Ctx, t: TextInfo): void {
  if (t.spacing <= WIDE_SPACING) return
  push(c, {
    check: 'letter-spacing',
    severity: 'warn',
    ids: [t.el.id],
    box: t.ink,
    message: `letter spacing ${+t.spacing.toFixed(2)} em puts the letters ${Math.round(t.spacing * t.maxSize)} px apart, so they read one by one`,
    fix: 'letterSpacing is a share of the font size: spaced capitals take 0.05 to 0.3',
  })
}

function checkOffPage(c: Ctx, t: TextInfo): void {
  if (t.item.turned) return
  const [x, y, w, h] = c.opts.estimate ? keptToBox(t, t.ink) : t.ink
  // a swipe row's later cards are swiped into view
  const side = t.item.swipe ? 0 : Math.max(-x, x + w - c.W)
  const out = Math.max(side, -y, y + h - c.H)
  if (out > 2)
    push(c, {
      check: 'off-page',
      severity: 'error',
      ids: [t.el.id],
      box: t.ink,
      message: `text runs ${Math.ceil(out)} px past the page edge (page ${c.W}×${c.H})`,
      fix: 'move or resize the box inside the page, or shorten the text',
    })
}

/**
 * Estimated glyphs may wrap where the real ones do not: keep them to the text's own box and a
 * quarter of its size around it, as the editor sized the box to the real text.
 */
function keptToBox(t: TextInfo, b: Box): Box {
  const pad = 0.25 * t.maxSize
  const own = t.item.box
  const clipped = intersect(b, [own[0] - pad, own[1] - pad, own[2] + 2 * pad, own[3] + 2 * pad])
  return clipped[2] > 0 && clipped[3] > 0 ? clipped : b
}

/** where a text's glyphs are: its lines without the leading above the first and below the last */
function glyphBox(t: TextInfo): Box {
  const first = t.paras[0]
  const last = t.paras.at(-1)
  const size = t.maxSize
  const lead = (p: Para | undefined) => (p ? Math.max(0, (p.lineHeight - size) / 2) : 0)
  const top = lead(first) + 0.12 * size
  const bottom = lead(last) + 0.08 * size
  return [t.ink[0], t.ink[1] + top, t.ink[2], Math.max(1, t.ink[3] - top - bottom)]
}

/** an opaque element painted over most of a text hides it, over part of its lines cuts it */
function checkCovered(c: Ctx, t: TextInfo): 'hidden' | 'partly' | undefined {
  const glyphs = glyphBox(t)
  for (const it of c.items) {
    if (it.order <= t.item.order || it.opacity < 0.9) continue
    const el = it.el
    const opaque =
      el.type === 'image'
        ? !!el.src && !el.generated && el.role !== 'icon' && el.role !== 'logo'
        : el.type === 'shape' && (!!el.fillImage?.src || (fillColor(el.fill)?.a ?? 0) >= 0.9)
    if (!opaque) continue
    // a turned shape covers what its turned outline covers
    const deg = el.type === 'shape' ? tilt(it, t.item.angle) : 0
    const part = deg ? clipPoly(turnedPoly(it, deg, true), glyphs) : []
    const cut = deg ? (part.length > 2 ? polyBox(part) : ([0, 0, 0, 0] as Box)) : intersect(paintedCore(it), glyphs)
    if (cut[2] <= 0 || cut[3] <= 0) continue
    const fix = coverFix(c, t.item, it)
    if ((deg ? polyArea(part) : area(cut)) >= 0.5 * area(glyphs)) {
      push(c, {
        check: 'overlap',
        severity: 'error',
        ids: [t.el.id, el.id],
        box: glyphs,
        message: `text "${t.text.slice(0, 24)}" is hidden under ${el.type} ${el.id}, drawn above it`,
        fix,
      })
      return 'hidden'
    }
    // part of its lines: a shape (a card, a panel) across a quarter of the text and into its
    // glyphs by a twentieth of the size (a card over a title's last line, live check
    // 2026-11-07; a sliver of the area of a long text, so the share of the whole never caught
    // it). A picture may be a cut-out over a title's edge by design, so only shapes count.
    if (el.type !== 'shape' || cut[2] < 0.25 * glyphs[2] || cut[3] < Math.max(2, 0.05 * t.maxSize)) continue
    push(c, {
      check: 'overlap',
      severity: 'error',
      ids: [t.el.id, el.id],
      box: cut,
      message: `text "${t.text.slice(0, 24)}" is partly hidden under ${el.type} ${el.id}, drawn above it (${Math.round(cut[2])}×${Math.round(cut[3])} px of its lines)`,
      fix,
    })
    return 'partly'
  }
  return undefined
}

/**
 * How to bring a text above what covers it. reorderElement orders siblings, so it names
 * the text's and the cover's ancestors that share a parent; two in one auto layout's flow
 * keep their order (it is their layout), so one of them has to move.
 */
function coverFix(c: Ctx, text: Item, cover: Item): string {
  const byId = new Map(c.items.map((it) => [it.el.id, it]))
  const chain = (it: Item) => {
    const out = [it]
    for (let p = byId.get(it.parent); p; p = byId.get(p.parent)) out.push(p)
    return out
  }
  const covers = chain(cover)
  for (const a of chain(text)) {
    const b = covers.find((x) => x.parent === a.parent)
    if (!b) continue
    const flow = (x: Item) => x.auto && !x.el.layout?.absolute && x.el.layout?.pin !== 'stay'
    if (flow(a) && flow(b)) break
    const what = a === text ? 'the text' : a.el.id
    return `move ${what} above ${b.el.id} (reorderElement), or move one of them`
  }
  return `move ${text.el.id} or ${cover.el.id} so they no longer overlap`
}

/** a box inside another, give or take a pixel */
const inside = (a: Box, b: Box) =>
  a[0] >= b[0] - 1 && a[1] >= b[1] - 1 && a[0] + a[2] <= b[0] + b[2] + 1 && a[1] + a[3] <= b[1] + b[3] + 1

/** a point on the page */
type Pt = [number, number]

const ELLIPSES = /^(ellipse|circle|oval|ring)$/i

/** points every `step` px along a polyline */
function sampled(points: Pt[], step = 2): Pt[] {
  const out: Pt[] = []
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]!
    const [x1, y1] = points[i]!
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step))
    for (let k = 0; k <= n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n])
  }
  return out
}

/** points turned by `deg` about a centre */
function turned(points: Pt[], deg: number, cx: number, cy: number): Pt[] {
  if (!deg) return points
  const a = (deg * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  return points.map(([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos])
}

/** the polylines a line element draws: a plain line through its box's centre, a connector between its corners */
function linePaths(it: Item): Pt[][] {
  const el = it.el as LineElement
  const [x, y, w, h] = it.box
  const cx = x + w / 2
  const cy = y + h / 2
  const c = el.connector
  if (!c) return [turned([[x, cy], [x + w, cy]], el.rotation ?? 0, cx, cy)]
  const x0 = c.flipH ? x + w : x
  const x1 = c.flipH ? x : x + w
  const y0 = c.flipV ? y + h : y
  const y1 = c.flipV ? y : y + h
  const path: Pt[] =
    c.kind === 'straight'
      ? [[x0, y0], [x1, y1]]
      : c.vertical
        ? [[x0, y0], [x0, cy], [x1, cy], [x1, y1]]
        : [[x0, y0], [cx, y0], [cx, y1], [x1, y1]]
  return [turned(path, el.rotation ?? 0, cx, cy)]
}

/** a shape's outline as polylines: a rectangle's four sides, an ellipse's curve; undefined for other outlines */
function outlinePaths(it: Item): Pt[][] | undefined {
  const el = it.el as ShapeElement
  const [x, y, w, h] = it.box
  const cx = x + w / 2
  const cy = y + h / 2
  if (el.path) return undefined
  if (ELLIPSES.test(el.shapeId)) {
    const pts: Pt[] = []
    for (let k = 0; k <= 96; k++) {
      const a = (k / 96) * 2 * Math.PI
      pts.push([cx + (w / 2) * Math.cos(a), cy + (h / 2) * Math.sin(a)])
    }
    return [turned(pts, el.rotation ?? 0, cx, cy)]
  }
  if (RECT_SHAPES.test(el.shapeId))
    return [turned([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], el.rotation ?? 0, cx, cy)]
  return undefined
}

/** an axis-aligned ellipse in a box and a box: [touch, holds the whole box] */
function ellipseVsBox(e: Box, b: Box): [boolean, boolean] {
  const rx = e[2] / 2
  const ry = e[3] / 2
  const cx = e[0] + rx
  const cy = e[1] + ry
  const d = (x: number, y: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
  const nx = Math.min(Math.max(cx, b[0]), b[0] + b[2])
  const ny = Math.min(Math.max(cy, b[1]), b[1] + b[3])
  const corners = [d(b[0], b[1]), d(b[0] + b[2], b[1]), d(b[0], b[1] + b[3]), d(b[0] + b[2], b[1] + b[3])]
  return [d(nx, ny) < 1, corners.every((v) => v <= 1)]
}

/** how far a shape is turned against a text in degrees, 0 when it draws upright (a half turn draws its box again) */
function tilt(it: Item, against: number): number {
  const a = (((it.angle - against) % 180) + 180) % 180
  return Math.min(a, 180 - a) > 0.5 ? it.angle - against : 0
}

/** a box's corners as a polygon */
const corners = (b: Box): Pt[] => [[b[0], b[1]], [b[0] + b[2], b[1]], [b[0] + b[2], b[1] + b[3]], [b[0], b[1] + b[3]]]

/**
 * A turned shape's area as a convex polygon on the page: an ellipse by its curve, a rectangle
 * by its box, another outline by the middle 70 % of its box (`core`) or its box, turned by `deg`.
 */
function turnedPoly(it: Item, deg: number, core: boolean): Pt[] {
  const el = it.el
  const [x, y, w, h] = it.box
  const cx = x + w / 2
  const cy = y + h / 2
  if (el.type === 'shape' && ELLIPSES.test(el.shapeId) && !el.path) {
    const pts: Pt[] = []
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * 2 * Math.PI
      pts.push([cx + (w / 2) * Math.cos(a), cy + (h / 2) * Math.sin(a)])
    }
    return turned(pts, deg, cx, cy)
  }
  return turned(corners(core ? paintedCore(it) : it.box), deg, cx, cy)
}

/** a shape's own outline (`path`, a 0-100 viewBox stretched over its box) as closed polygons on the page */
function pathPolys(el: ShapeElement, b: Box): Pt[][] {
  const polys: Pt[][] = []
  let cur: Pt[] = []
  const at = (x: number, y: number): Pt => [b[0] + (x / 100) * b[2], b[1] + (y / 100) * b[3]]
  for (const c of absoluteCommands(el.path ?? '')) {
    const last = cur.at(-1)
    if (c.op === 'M') {
      if (cur.length > 2) polys.push(cur)
      cur = [at(c.pts[0]!, c.pts[1]!)]
    } else if (c.op === 'L') cur.push(at(c.pts[0]!, c.pts[1]!))
    else if ((c.op === 'C' || c.op === 'Q') && last) {
      // the curve through its control points, sampled
      const ctrl: Pt[] = [last]
      for (let i = 0; i < c.pts.length; i += 2) ctrl.push(at(c.pts[i]!, c.pts[i + 1]!))
      for (let k = 1; k <= 8; k++) {
        let pts = ctrl
        const u = k / 8
        while (pts.length > 1) pts = pts.slice(1).map((p, i) => [pts[i]![0] + (p[0] - pts[i]![0]) * u, pts[i]![1] + (p[1] - pts[i]![1]) * u] as Pt)
        cur.push(pts[0]!)
      }
    } else if (c.op === 'Z') {
      if (cur.length > 2) polys.push(cur)
      cur = []
    }
  }
  if (cur.length > 2) polys.push(cur)
  return polys
}

/** the share of a box inside outlines (even-odd), sampled on a grid */
function pathShare(polys: Pt[][], b: Box): number {
  let n = 0
  let hit = 0
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 5; j++) {
      const x = b[0] + ((i + 0.5) / 12) * b[2]
      const y = b[1] + ((j + 0.5) / 5) * b[3]
      let inside = false
      for (const poly of polys)
        for (let k = 0, m = poly.length - 1; k < poly.length; m = k++) {
          const [xk, yk] = poly[k]!
          const [xm, ym] = poly[m]!
          if (yk > y !== ym > y && x < ((xm - xk) * (y - yk)) / (ym - yk) + xk) inside = !inside
        }
      n++
      if (inside) hit++
    }
  return hit / n
}

/** a convex polygon clipped to a box (Sutherland-Hodgman) */
function clipPoly(poly: Pt[], b: Box): Pt[] {
  const edges: [(p: Pt) => number, (p: Pt, q: Pt) => Pt][] = [
    [(p) => p[0] - b[0], (p, q) => [b[0], p[1] + ((q[1] - p[1]) * (b[0] - p[0])) / (q[0] - p[0])]],
    [(p) => b[0] + b[2] - p[0], (p, q) => [b[0] + b[2], p[1] + ((q[1] - p[1]) * (b[0] + b[2] - p[0])) / (q[0] - p[0])]],
    [(p) => p[1] - b[1], (p, q) => [p[0] + ((q[0] - p[0]) * (b[1] - p[1])) / (q[1] - p[1]), b[1]]],
    [(p) => b[1] + b[3] - p[1], (p, q) => [p[0] + ((q[0] - p[0]) * (b[1] + b[3] - p[1])) / (q[1] - p[1]), b[1] + b[3]]],
  ]
  let out = poly
  for (const [inside, cross] of edges) {
    const src = out
    out = []
    for (let i = 0; i < src.length; i++) {
      const p = src[i]!
      const q = src[(i + 1) % src.length]!
      if (inside(p) >= 0) out.push(p)
      if ((inside(p) >= 0) !== (inside(q) >= 0)) out.push(cross(p, q))
    }
    if (!out.length) return out
  }
  return out
}

const polyArea = (p: Pt[]) => Math.abs(p.reduce((sum, a, i) => { const b = p[(i + 1) % p.length]!; return sum + a[0] * b[1] - b[0] * a[1] }, 0)) / 2
const polyBox = (p: Pt[]): Box => {
  const xs = p.map((q) => q[0])
  const ys = p.map((q) => q[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]
}
/** every corner of a box inside a convex polygon */
function polyHolds(poly: Pt[], b: Box): boolean {
  return corners(b).every((pt) => {
    let sign = 0
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!
      const c = poly[(i + 1) % poly.length]!
      const cross = (c[0] - a[0]) * (pt[1] - a[1]) - (c[1] - a[1]) * (pt[0] - a[0])
      if (Math.abs(cross) < 1e-6) continue
      if (sign && Math.sign(cross) !== sign) return false
      sign = Math.sign(cross)
    }
    return true
  })
}

/**
 * A filled shape behind a text that holds it: its box (an ellipse by its curve) contains the
 * glyphs or the text's own box give or take a quarter of the text size across and a tenth up
 * and down (estimated glyphs run a little wide), or the text is centred on it as its label (centre in the shape's middle third, half its glyphs or
 * more on it). A dot under part of a label, a band the text runs off are not held.
 */
function holdsText(it: Item, glyphs: Box, t: TextInfo): boolean {
  const [x, y, w, h] = it.box
  const tx = 0.25 * t.maxSize
  const ty = 0.1 * t.maxSize
  const shrink = (b: Box): Box => [b[0] + tx, b[1] + ty, Math.max(1, b[2] - 2 * tx), Math.max(1, b[3] - 2 * ty)]
  const el = it.el
  const deg = tilt(it, t.item.angle)
  if (deg) {
    // turned: its turned outline holds the text (a level text's corners may poke out of a
    // tilted card by a little: nine tenths of its glyphs on it), or the text sits on its middle third
    const poly = turnedPoly(it, deg, false)
    if (polyHolds(poly, shrink(glyphs)) || polyHolds(poly, shrink(t.item.box))) return true
    if (polyArea(clipPoly(poly, glyphs)) >= 0.9 * area(glyphs)) return true
    const [gx, gy] = turned([[glyphs[0] + glyphs[2] / 2, glyphs[1] + glyphs[3] / 2]], -deg, x + w / 2, y + h / 2)[0]!
    return (
      Math.abs(gx - (x + w / 2)) <= w / 6 &&
      Math.abs(gy - (y + h / 2)) <= h / 6 &&
      polyArea(clipPoly(poly, glyphs)) >= 0.5 * area(glyphs)
    )
  }
  const ellipse = el.type === 'shape' && ELLIPSES.test(el.shapeId) && !el.path
  const holds = (b: Box) => (ellipse ? ellipseVsBox(it.box, shrink(b))[1] : inside(shrink(b), it.box))
  if (holds(glyphs) || holds(t.item.box)) return true
  const gx = glyphs[0] + glyphs[2] / 2
  const gy = glyphs[1] + glyphs[3] / 2
  return (
    Math.abs(gx - (x + w / 2)) <= w / 6 &&
    Math.abs(gy - (y + h / 2)) <= h / 6 &&
    area(intersect(it.box, glyphs)) >= 0.5 * area(glyphs)
  )
}

const quote = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 40)

/**
 * Where each line's glyphs are: its own width (the layouter's, else the text's ink width)
 * placed by the alignment, without the leading above and below it (blank lines left out).
 * A short last line has a short box, so what is beside it is clear of the text.
 */
function lineGlyphs(t: TextInfo): Box[] {
  const size = t.maxSize
  const [x0, , inkW] = t.ink
  const align = t.el.align
  const list = !!t.el.listStyle && t.el.listStyle !== 'none'
  const out: Box[] = []
  let y = t.ink[1]
  for (const p of t.paras) {
    y += p.before
    const lead = Math.max(0, (p.lineHeight - size) / 2)
    for (const [i, line] of p.lines.entries()) {
      const own = p.widths?.[i]
      const last = i === p.lines.length - 1
      const w = own === undefined || (align === 'justify' && !last) ? inkW : Math.min(inkW, own + p.indent)
      const x = list || align === 'left' || align === 'justify' || !align ? x0 : align === 'center' ? x0 + (inkW - w) / 2 : x0 + inkW - w
      if (line.trim()) out.push([x, y + lead + 0.12 * size, Math.max(1, w), Math.max(1, p.lineHeight - 2 * lead - 0.2 * size)])
      y += p.lineHeight
    }
    y += p.after
  }
  return out
}

/** a stroke this opaque reads as a line (round 24: a 15 % grey curve behind a title) */
const STROKE_SEEN = 0.12

/**
 * A line, rule, connector, outline, dot or decorative shape whose drawn area crosses or
 * touches a text's glyphs, over or behind it (docs/spec/agent-editors.md, Design critic,
 * crossing). A filled shape behind the text counts only where the text runs off its edge: one
 * that holds or labels it (a pill, a bubble, a card) and what lies below it are by design, as
 * are a highlight inside it, an underline as wide as it and a page-sized ground.
 */
function checkCrossing(c: Ctx, t: TextInfo): void {
  if (t.item.turned || t.item.opacity < 0.5) return
  const glyphs = c.opts.estimate ? keptToBox(t, glyphBox(t)) : glyphBox(t)
  // each line's own glyphs: a crossing has to touch one of them, not just the lines' box
  const own = lineGlyphs(t).map((b) => (c.opts.estimate ? keptToBox(t, b) : b))
  const lines = own.length ? own : [glyphs]
  // the topmost opaque fill behind the text that holds it hides what is drawn below it there
  let ground = -1
  for (const it of c.items) {
    if (it.order >= t.item.order || it.opacity < 0.9 || it.chrome || it.turned) continue
    const el = it.el
    const opaque = el.type === 'shape' ? !!el.fillImage?.src || (fillColor(el.fill)?.a ?? 0) >= 0.9 : el.type === 'image' && !!el.src
    if (opaque && holdsText(it, glyphs, t)) ground = Math.max(ground, it.order)
  }
  for (const it of c.items) {
    const el = it.el
    if ((el.type !== 'shape' && el.type !== 'line') || it === t.item || it.chrome || it.order < ground) continue
    // drawn turned by a group: its geometry is not measured here
    if (it.turned && !rotated(el)) continue
    if (el.deco === 'ground' || el.deco === 'texture' || (el.type === 'shape' && el.ink)) continue
    const stroke = el.strokeWidth ? parse(el.stroke) : undefined
    const strokeSeen = (stroke?.a ?? 0) * it.opacity >= STROKE_SEEN
    let hits: Pt[]
    let what: string
    if (el.type === 'line') {
      if (!strokeSeen) continue
      const half = Math.max(1, el.strokeWidth / 2)
      const near = (b: Box) => (p: Pt) =>
        p[0] >= b[0] - half && p[0] <= b[0] + b[2] + half && p[1] >= b[1] - half && p[1] <= b[1] + b[3] + half
      const paths = linePaths(it)
      hits = paths.flatMap((p) => sampled(p)).filter((p) => lines.some((l) => near(l)(p)))
      if (!hits.length) continue
      // an underline: a level rule as wide as the text, in the lower part of its glyphs
      const [a, b] = [paths[0]![0]!, paths[0]!.at(-1)!]
      const level = Math.abs(a[1] - b[1]) < 1 && !el.connector
      if (level && Math.abs(b[0] - a[0]) >= 0.9 * glyphs[2] && a[1] >= glyphs[1] + 0.7 * glyphs[3]) continue
      what = `${el.strokeStyle !== 'solid' ? `${el.strokeStyle} ` : ''}line ${el.id}`
    } else {
      const fill = fillColor(el.fill)
      // a gradient fading out (a glow, a soft blob) draws no edge
      const soft = typeof el.fill === 'object' && el.fill.stops.some((st) => (parse(st.color)?.a ?? 0) * it.opacity < 0.15)
      const filled = !soft && Math.max(fill?.a ?? 0, el.fillImage?.src ? 1 : 0) * it.opacity >= 0.15
      if (!filled && !strokeSeen) continue
      if (filled) {
        // a page-sized ground
        if (area(it.box) >= 0.5 * c.W * c.H) continue
        // behind the text: its pill, button, bubble or card, which holds it or labels it
        if (it.order < t.item.order && holdsText(it, glyphs, t)) continue
        const deg = tilt(it, t.item.angle)
        const ellipse = ELLIPSES.test(el.shapeId) && !el.path
        let region: Box
        let touch: boolean
        let holds: boolean
        let cut: Box
        if (deg) {
          // turned: the area it draws, turned with it
          const poly = turnedPoly(it, deg, !ellipse && !RECT_SHAPES.test(el.shapeId))
          const part = clipPoly(poly, glyphs)
          region = polyBox(poly)
          touch = part.length > 2 && polyArea(part) > 0.5 && lines.some((l) => polyArea(clipPoly(poly, l)) > 0.5)
          holds = polyHolds(poly, glyphs)
          cut = touch ? polyBox(part) : [0, 0, 0, 0]
        } else {
          region = ellipse || (RECT_SHAPES.test(el.shapeId) && !el.path) ? it.box : paintedCore(it)
          ;[touch, holds] = ellipse
            ? ellipseVsBox(region, glyphs)
            : [intersect(region, glyphs)[2] > 0 && intersect(region, glyphs)[3] > 0, inside(glyphs, region)]
          cut = intersect(region, glyphs)
          touch &&= lines.some((l) => (ellipse ? ellipseVsBox(region, l)[0] : intersect(region, l)[2] > 0 && intersect(region, l)[3] > 0))
        }
        // its background, box or scrim; a highlight inside the text, behind it
        if (!touch || holds || (inside(region, glyphs) && it.order < t.item.order)) continue
        hits = [[cut[0], cut[1]], [cut[0] + Math.max(0, cut[2]), cut[1] + Math.max(0, cut[3])]]
        what = `shape ${el.id}`
      } else {
        const paths = outlinePaths(it)
        if (!paths) continue
        const half = Math.max(1, el.strokeWidth / 2)
        hits = paths
          .flatMap((p) => sampled(p))
          .filter((p) =>
            lines.some((l) => p[0] >= l[0] - half && p[0] <= l[0] + l[2] + half && p[1] >= l[1] - half && p[1] <= l[1] + l[3] + half),
          )
        if (!hits.length) continue
        what = `outline of shape ${el.id}`
      }
    }
    const xs = hits.map((p) => p[0])
    const ys = hits.map((p) => p[1])
    const box: Box = [Math.min(...xs), Math.min(...ys), Math.max(1, Math.max(...xs) - Math.min(...xs)), Math.max(1, Math.max(...ys) - Math.min(...ys))]
    push(c, {
      check: 'crossing',
      severity: 'error',
      ids: [t.el.id, el.id],
      box,
      message: `the ${what} ${it.order > t.item.order ? 'crosses' : 'runs behind'} the text "${quote(t.text)}"`,
      fix: `move or shorten ${el.id} so it clears the text (end a line before the label, put a dot beside it), or move the text`,
    })
  }
}

/** visible text that is a note to the maker, not content */
function checkLeftover(c: Ctx, t: TextInfo): void {
  const m = leftoverIn(t.text)
  if (!m) return
  push(c, {
    check: 'leftover',
    severity: 'error',
    ids: [t.el.id],
    box: t.ink,
    message: `the text "${quote(t.text)}" contains "${m}", a note to the maker, not content`,
    fix: 'replace it with real content; image prompts go to the user in your answer, never on the page',
  })
}

function checkOverlaps(c: Ctx, hidden: Set<TextInfo>): void {
  // a hidden text is reported once, as hidden
  const ts = c.texts.filter((t) => !hidden.has(t) && !t.item.turned && t.item.opacity >= 0.5 && area(t.ink) > 0)
  const glyphs = new Map(ts.map((t) => [t, glyphBox(t)]))
  for (let i = 0; i < ts.length; i++)
    for (let j = i + 1; j < ts.length; j++) {
      const a = ts[i]!
      const b = ts[j]!
      const cut = intersect(glyphs.get(a)!, glyphs.get(b)!)
      const size = Math.min(a.maxSize, b.maxSize)
      // side by side over a word's width and closer than a tenth of the size: the lines run into each other
      // their boxes overlap too: a stack laid out edge to edge is by design (and measured apart)
      const boxes = intersect(a.item.box, b.item.box)
      if (cut[2] > 2 * size && cut[3] <= 2 && cut[3] > -0.1 * size && boxes[3] > 1) {
        push(c, {
          check: 'overlap',
          severity: 'warn',
          ids: [a.el.id, b.el.id],
          box: [cut[0], Math.min(cut[1], cut[1] + cut[3]), cut[2], Math.max(2, Math.abs(cut[3]))],
          message: `text "${a.text.slice(0, 24)}" and "${b.text.slice(0, 24)}" touch: ${cut[3] >= 0 ? 'no' : Math.round(-cut[3])} px between their lines`,
          fix: clearMove(a, b, glyphs, size, 'or put them in one text box'),
        })
        continue
      }
      if (cut[2] <= 2 || cut[3] <= 2) continue
      // a text inside another's box (a label on a big number) still collides
      const share = area(cut) / Math.min(area(glyphs.get(a)!), area(glyphs.get(b)!))
      if (share < 0.04) continue
      // the same text twice (a section added again): the copy drawn above goes
      if (share >= 0.5 && a.text.trim() === b.text.trim()) {
        const copy = a.item.order > b.item.order ? a : b
        push(c, {
          check: 'overlap',
          severity: 'error',
          ids: [a.el.id, b.el.id],
          box: cut,
          message: `the same text twice: "${a.text.slice(0, 24)}" (${a.el.id} and ${b.el.id}) on top of each other`,
          fix: `removeElement {"id":"${copy.el.id}"}, the copy drawn above`,
        })
        continue
      }
      push(c, {
        check: 'overlap',
        severity: share >= 0.2 ? 'error' : 'warn',
        ids: [a.el.id, b.el.id],
        box: cut,
        message: `text "${a.text.slice(0, 24)}" and "${b.text.slice(0, 24)}" overlap by ${Math.round(cut[2])}×${Math.round(cut[3])} px`,
        fix: clearMove(a, b, glyphs, size, 'or shorten the upper text'),
      })
    }
}

/**
 * The fix of two texts that collide, as the op that clears them: the lower one moved down
 * below the upper one's last line with a gap of 0.4 × the smaller size (or the upper one up).
 */
function clearMove(a: TextInfo, b: TextInfo, glyphs: Map<TextInfo, Box>, size: number, also: string): string {
  const [ga, gb] = [glyphs.get(a)!, glyphs.get(b)!]
  const [upper, lower] = ga[1] < gb[1] || (ga[1] === gb[1] && a.item.order < b.item.order) ? [a, b] : [b, a]
  const [gu, gl] = upper === a ? [ga, gb] : [gb, ga]
  const dy = Math.max(1, Math.ceil(gu[1] + gu[3] - gl[1] + 0.4 * size))
  return `move {"id":"${lower.el.id}","dy":${dy}} clears ${upper.el.id} (move whatever sits below ${lower.el.id} by the same), or move {"id":"${upper.el.id}","dy":${-dy}}, ${also}`
}

interface Ground {
  lo: Rgb
  hi: Rgb
  picture?: Item
  /** the page's own picture (not a texture) shows behind */
  pagePicture?: boolean
  /** how much of the picture shows through what is above it */
  through: number
}

const RECT_SHAPES = /^(rect|round|snip|square|frame)/i

/**
 * Where an item surely paints: a rectangle fills its box, a ticket its box but for the
 * notches, a pill its straight span between the round ends at full height; any other outline
 * (an ellipse, a preset, a freeform path) only near the middle of its box.
 */
function paintedCore(it: Item): Box {
  const el = it.el
  const [x, y, w, h] = it.box
  if (el.type !== 'shape' || (RECT_SHAPES.test(el.shapeId) && !el.path)) return it.box
  if (!el.path && el.shapeId === 'ticket') return it.box
  if (!el.path && el.shapeId === 'pill') {
    const r = Math.min(w, h) / 2
    return w >= h ? [x + 0.3 * r, y, w - 0.6 * r, h] : [x, y + 0.3 * r, w, h - 0.6 * r]
  }
  return [x + w * 0.15, y + h * 0.15, w * 0.7, h * 0.7]
}

/**
 * A procedural texture over a ground: its tile's colours (editors.md, Shades and procedural
 * textures) from no marks to the strongest its contrast gives, `show` of it seen.
 */
function textureGround(spec: TextureSpec, g: Ground, show: number): Ground {
  const pal = texturePalette(spec)
  const level = (k: number): [Rgb, number] => [[pal[k * 4]!, pal[k * 4 + 1]!, pal[k * 4 + 2]!], (pal[k * 4 + 3]! / 255) * show]
  const strong = Math.round(Math.min(1, 2 * spec.contrast) * (LEVELS - 1))
  const all: Rgb[] = []
  let least = 1
  for (const [rgb, a] of [level(0), level(strong)]) {
    all.push(mix(g.lo, rgb, a), mix(g.hi, rgb, a))
    least = Math.min(least, a)
  }
  all.sort((a, b) => relLum(a) - relLum(b))
  return { ...g, lo: all[0]!, hi: all.at(-1)!, through: g.through * (1 - least) }
}

/** the ground behind a text's centre, composited in paint order from the page background */
function groundOf(c: Ctx, t: TextInfo): Ground {
  const bg = fillColor(c.page.background)
  const base: Rgb = bg ? mix([255, 255, 255], bg.rgb, bg.a) : [255, 255, 255]
  let g: Ground = { lo: base, hi: base, through: 0 }
  const page = c.page.backgroundImage
  if (page?.src) {
    const show = 1 - (page.transparency ?? 0)
    g = page.texture
      ? textureGround(page.texture, g, show)
      : { lo: mix(base, [0, 0, 0], show), hi: mix(base, [255, 255, 255], show), through: show, pagePicture: true }
  }
  const covered = (b: Box) => area(intersect(b, t.ink)) >= 0.5 * area(t.ink)
  for (const it of c.items) {
    if (it.order >= t.item.order) continue
    const el = it.el
    // a turned fill by its turned outline; under text turned with it (a card and its text in
    // a tilted group) by its own box
    const deg = it.turned && it.frame !== t.item.frame ? tilt(it, t.item.angle) : 0
    const own = !deg && el.type === 'shape' && !!el.path
    if (deg ? polyArea(clipPoly(turnedPoly(it, deg, true), t.ink)) < 0.5 * area(t.ink) : own ? pathShare(pathPolys(el as ShapeElement, it.box), t.ink) < 0.5 : !covered(paintedCore(it))) continue
    let paint: { rgb: Rgb; a: number } | undefined
    let picture = false
    if (el.type === 'shape') {
      if (el.fillImage?.texture) {
        g = textureGround(el.fillImage.texture, g, it.opacity)
        continue
      }
      if (el.fillImage?.src) picture = true
      else paint = fillColor(el.fill)
    } else if (el.type === 'image') {
      if (!el.src || el.generated || el.equation) continue
      if (el.role === 'icon' || el.role === 'logo') continue
      picture = true
    } else continue
    if (picture) {
      const a = it.opacity
      g = { lo: mix(g.lo, [0, 0, 0], a), hi: mix(g.hi, [255, 255, 255], a), picture: it, through: a }
      continue
    }
    if (!paint) continue
    const a = paint.a * it.opacity
    const covers = a > 0.97
    g = { lo: mix(g.lo, paint.rgb, a), hi: mix(g.hi, paint.rgb, a), picture: covers ? undefined : g.picture, pagePicture: covers ? undefined : g.pagePicture, through: g.through * (1 - a) }
  }
  // a text's own background, or the chip of a nav link on its own page
  const own = parse(t.el.backgroundColor ?? navFill(t.el))
  if (own && own.a > 0.5) g = { lo: mix(g.lo, own.rgb, own.a), hi: mix(g.hi, own.rgb, own.a), through: g.through * (1 - own.a) }
  return g
}

/** the sRGB grey of a relative luminance */
function greyOf(lum: number): Rgb {
  const s = lum <= 0.03928 / 12.92 ? lum * 12.92 : 1.055 * lum ** (1 / 2.4) - 0.055
  const v = Math.max(0, Math.min(255, s * 255))
  return [v, v, v]
}

function checkContrast(c: Ctx, t: TextInfo): void {
  if (t.item.opacity < 0.35 || !t.runs.length) return
  const g = groundOf(c, t)
  const helped = !!(t.el.shadow || (t.el.strokeWidth && t.el.strokeColor))
  const pictured = (!!g.picture || !!g.pagePicture) && g.through > 0.05
  // the pixels behind the text where the caller drew the page, else the composited fills
  const sample = c.opts.ground?.(c.index, t.ink)
  const scrimmed = pictured && g.through <= 0.5
  const grounds: Rgb[] = sample
    ? [sample.loRgb ?? greyOf(sample.lo), sample.hiRgb ?? greyOf(sample.hi)]
    : [g.lo, g.hi]
  // each run against its own AA threshold: the worst share of its need
  let worst = Infinity
  let worstColor: Rgb = t.runs[0]!.rgb
  let need = 4.5
  let large = false
  for (const run of t.runs) {
    const size = wcagSize(c, run.size)
    const big = size >= 24 || (run.bold && size >= 18.66)
    const needs = big ? 3 : 4.5
    // the colour's own alpha and the element's opacity, composited in sRGB
    const a = run.a * t.item.opacity
    for (const ground of grounds) {
      const r = ratio(relLum(mix(ground, run.rgb, a)), relLum(ground))
      if (r / needs < worst / need) {
        worst = r
        worstColor = run.rgb
        need = needs
        large = big
      }
    }
  }
  if (worst >= need) return
  const ids = [t.el.id, ...(g.picture ? [g.picture.el.id] : [])]
  if (pictured && !sample) {
    if (scrimmed || helped) return
    push(c, {
      check: 'text-on-picture',
      severity: 'info',
      ids,
      box: t.ink,
      message: 'text sits on a picture with no scrim; its contrast was not measured here',
      fix: 'look at it with render, or put a translucent shape (a scrim) between the picture and the text',
    })
    return
  }
  if (sample && sample.std > 0.12) {
    push(c, {
      check: pictured ? 'text-on-picture' : 'contrast',
      severity: helped ? 'info' : 'warn',
      ids,
      box: t.ink,
      message: `text sits on a busy ${pictured ? 'part of the picture' : 'ground'} (contrast down to ${worst.toFixed(1)}:1, needs ${need})`,
      fix: 'add a scrim (a translucent dark or light shape behind the text), move the text to a calm area, or give it a text shadow',
    })
    return
  }
  const severity: Severity = worst < 2 && !large ? 'error' : 'warn'
  const lum = sample ? (sample.lo + sample.hi) / 2 : relLum(mix(g.lo, g.hi, 0.5))
  push(c, {
    check: 'contrast',
    severity: helped && severity === 'warn' ? 'info' : severity,
    ids,
    box: t.ink,
    message: `contrast ${worst.toFixed(2)}:1 for ${hex(worstColor)} text, needs ${need}:1 (WCAG AA${large ? ' large' : ''})`,
    fix: `use a ${lum > 0.18 ? 'darker' : 'lighter'} text colour or ground`,
  })
}

function checkSmall(c: Ctx, t: TextInfo): void {
  if (t.item.opacity < 0.35 || t.el.role === 'blank') return
  const min = minimumSize(c, t.el.role)
  if (t.minSize >= min - 0.01) return
  push(c, {
    check: 'small-text',
    severity: t.minSize < 0.75 * min ? 'error' : 'warn',
    ids: [t.el.id],
    box: t.ink,
    message: `${r1(t.minSize)} px text is small for ${c.kind === 'deck' ? 'a slide' : c.kind === 'site' ? 'a web page' : c.kind === 'app' ? 'a phone screen' : 'this design'} (at least ${r1(min)} px)`,
    fix: `set fontSize to ${Math.ceil(min)} or more`,
  })
}

/** the last line's content: one word, or one CJK character with its punctuation */
function lonely(line: string): boolean {
  const s = line.trim()
  if (!s) return false
  if (CJK_RE.test(s)) {
    const core = [...s].filter((ch) => !NO_LINE_START.has(ch) && !NO_LINE_END.has(ch) && !/\s|\p{P}/u.test(ch))
    return core.length === 1
  }
  return !/\s/.test(s) && s.length <= 14
}

function checkOrphans(c: Ctx, t: TextInfo, bodySize: number): void {
  if (t.el.wrap === false) return
  const role = HEADING_ROLES.has(t.el.role ?? '')
  // CJK headings draw balanced (bridge.ts): no lone character in any current browser
  if (t.cjk && role) return
  const heading = !t.cjk && (role || t.maxSize >= 1.5 * bodySize)
  for (const p of t.paras) {
    if (p.lines.length < 2 || !lonely(p.lines[p.lines.length - 1]!)) continue
    const latinWords = p.text.trim().split(/\s+/).length
    if (!t.cjk && latinWords < 4) continue
    // the widening that pulls it up, within a fifth of the box
    let widen: number | undefined
    for (const extra of [0.04, 0.08, 0.12, 0.2]) {
      const w = p.room * (1 + extra)
      if (c.opts.layouter.layout(p.runs, w).lines.length < p.lines.length) {
        widen = Math.ceil(p.room * extra)
        break
      }
    }
    const last = p.lines[p.lines.length - 1]!.trim()
    push(c, {
      check: 'orphan',
      severity: heading ? 'warn' : 'info',
      ids: [t.el.id],
      box: [t.ink[0], t.ink[1] + t.ink[3] - p.lineHeight, t.ink[2], p.lineHeight],
      message: `"${last}" stands alone on the last line`,
      fix: widen ? `widen the box by ${widen} px, or shorten the text` : 'shorten the text, or break the line earlier by hand',
    })
    return
  }
}

function checkKinsoku(c: Ctx, t: TextInfo): void {
  if (!t.cjk) return
  for (const [pi, p] of t.paras.entries())
    for (const [i, line] of p.lines.entries()) {
      const s = line.trim()
      if (!s) continue
      const first = [...s][0]!
      const last = [...s].at(-1)!
      const startBad = (i > 0 || pi > 0) && NO_LINE_START.has(first) && CJK_RE.test(p.text)
      const endBad = (i < p.lines.length - 1 || pi < t.paras.length - 1) && NO_LINE_END.has(last)
      if (!startBad && !endBad) continue
      push(c, {
        check: 'kinsoku',
        severity: 'warn',
        ids: [t.el.id],
        box: t.ink,
        message: startBad ? `line ${i + 1} starts with "${first}"` : `line ${i + 1} ends with "${last}"`,
        fix: i === 0 && startBad ? 'remove the manual line break before the punctuation' : 'move the line break (keep punctuation with its character), or adjust the box width',
      })
      return
    }
}

interface Anchor {
  item: Item
  v: number
}

/** edges or centres of related elements that nearly line up */
function checkAlignment(c: Ctx, textOf: Map<Item, TextInfo>): void {
  const tol = 4 * Math.max(1, c.s)
  // a pixel apart is rounding, not a visible miss
  const lo = 1.5 * Math.max(1, c.s)
  // icons, bullets and status bar parts align optically, not by their boxes
  const small = 0.06 * Math.min(c.W, c.H)
  const groups = new Map<string, Item[]>()
  for (const it of c.items) {
    const el = it.el
    if (it.auto || it.chrome || it.turned || (el.deco && (GROUND_DECO.has(el.deco) || el.deco === 'border'))) continue
    if (it.box[2] >= 0.9 * c.W || it.box[3] >= 0.9 * c.H) continue
    if (el.type === 'text' ? !textOf.get(it) : Math.max(it.box[2], it.box[3]) < small) continue
    const list = groups.get(it.parent) ?? []
    list.push(it)
    groups.set(it.parent, list)
  }
  const seen = new Set<string>()
  const found: { d: Omit<Draft, 'page'>; size: number }[] = []
  for (const list of groups.values()) {
    const anchors = new Map<string, Anchor[]>()
    const add = (key: string, item: Item, v: number) => {
      const a = anchors.get(key) ?? []
      a.push({ item, v })
      anchors.set(key, a)
    }
    for (const it of list) {
      const [x, y, w, h] = it.box
      const t = textOf.get(it)
      if (t) {
        const ins = t.el.insets ?? { l: 0, t: 0, r: 0, b: 0 }
        const al = t.el.align
        // text lines up with text: glyph side bearings make text against a box optical
        if (al === 'center') add('x:text centre', it, x + w / 2)
        else if (al === 'right') add('x:text right', it, x + w - ins.r)
        else {
          add('x:text left', it, x + ins.l)
          if (al === 'justify') add('x:text right', it, x + w - ins.r)
        }
        add(`y:text-top:${r1(t.maxSize)}:${t.el.fontFamily}`, it, t.ink[1])
        continue
      }
      add('x:left', it, x)
      add('x:right', it, x + w)
      add('x:centre', it, x + w / 2)
      add('y:top', it, y)
      add('y:bottom', it, y + h)
      add('y:centre', it, y + h / 2)
    }
    for (const [key, list2] of anchors) {
      const axis = key[0] as 'x' | 'y'
      const sorted = [...list2].sort((a, b) => a.v - b.v)
      // near misses join a cluster: the anchors of one would-be line
      const root = new Map<Anchor, Anchor>(sorted.map((a) => [a, a]))
      const find = (a: Anchor): Anchor => (root.get(a) === a ? a : find(root.get(a)!))
      let near = false
      for (let i = 0; i < sorted.length; i++)
        for (let j = i + 1; j < sorted.length; j++) {
          const a = sorted[i]!
          const b = sorted[j]!
          const d = b.v - a.v
          if (d > tol) break
          // related: stacked near each other (x anchors) or side by side (y anchors)
          const [ab, bb] = [a.item.box, b.item.box]
          const gap =
            axis === 'x'
              ? Math.max(ab[1], bb[1]) - Math.min(ab[1] + ab[3], bb[1] + bb[3])
              : Math.max(ab[0], bb[0]) - Math.min(ab[0] + ab[2], bb[0] + bb[2])
          // within a quarter of a screen (a tall web page is read a screen at a time)
          if (gap > (axis === 'x' ? Math.min(c.H, c.doc.height) : c.W) * 0.25) continue
          // overlapping boxes are composed on purpose: a label on its card, a bevel, an
          // offset shadow
          const inner = intersect(ab, bb)
          if (inner[2] > 0 && inner[3] > 0) continue
          if (d >= lo) {
            // large type set a little left of smaller type, or another family beside it,
            // is optical alignment (side bearings)
            if (key === 'x:text left') {
              const ta = textOf.get(a.item)!
              const tb = textOf.get(b.item)!
              const bigLeft = ta.maxSize > tb.maxSize
              const optical =
                (bigLeft ? 0.12 * (ta.maxSize - tb.maxSize) + 1.5 : 0) +
                (ta.el.fontFamily !== tb.el.fontFamily ? 0.04 * Math.max(ta.maxSize, tb.maxSize) : 0)
              if (d <= optical) continue
            }
            near = true
          }
          root.set(find(b), find(a))
        }
      if (!near) continue
      const clusters = new Map<Anchor, Anchor[]>()
      for (const a of sorted) clusters.set(find(a), [...(clusters.get(find(a)) ?? []), a])
      for (const members of clusters.values()) {
        const values = members.map((m) => m.v)
        if (Math.max(...values) - Math.min(...values) < lo) continue
        // the line most of them sit on (ties: the largest element's)
        const count = (v: number) => members.filter((m) => Math.abs(m.v - v) < lo).length
        const target = [...members].sort(
          (a, b) => count(b.v) - count(a.v) || area(b.item.box) - area(a.item.box),
        )[0]!.v
        const on = members.filter((m) => Math.abs(m.v - target) < lo)
        const off = members.filter((m) => Math.abs(m.v - target) >= lo)
        const key2 = off.map((m) => m.item.el.id).sort().join('|') + axis
        if (seen.has(key2)) continue
        seen.add(key2)
        const u = union(members.map((m) => m.item.box))
        const v0 = Math.min(...values) - 4
        const span = Math.max(...values) - Math.min(...values) + 8
        const what = key.split(':')[1]!.replace('text-top', 'text top')
        const name = (ms: Anchor[]) => ms.slice(0, 4).map((m) => m.item.el.id).join(', ') + (ms.length > 4 ? ', …' : '')
        const offsets = [...new Set(off.map((m) => r1(m.v)))]
        found.push({
          size: Math.min(...members.map((m) => area(m.item.box))),
          d: {
            check: 'misaligned',
            severity: 'warn',
            ids: [...on, ...off].map((m) => m.item.el.id),
            // a strip along the edges, across the elements
            box: axis === 'x' ? [v0, u[1], span, u[3]] : [u[0], v0, u[2], span],
            message: `${what} edges at ${axis} = ${r1(target)} (${name(on)}) and ${offsets.join(', ')} (${name(off)}): ${r1(Math.max(...off.map((m) => Math.abs(m.v - target))))} px off`,
            fix: `move ${name(off)} to ${axis} ${r1(target)} so they line up (or at least 8 px apart if not meant to)`,
          },
        })
      }
    }
  }
  // the largest elements first; a page with many near misses gets the worst few
  for (const { d } of found.sort((a, b) => b.size - a.size).slice(0, MAX_MISALIGNED)) push(c, d)
}

const MAX_MISALIGNED = 6

function checkGaps(c: Ctx): void {
  const tol = Math.max(4, 4 * c.s)
  const byParent = new Map<string, Item[]>()
  for (const it of c.items) {
    const el = it.el
    if (it.auto || el.type === 'text' || el.type === 'line' || it.turned) continue
    if (el.deco && GROUND_DECO.has(el.deco)) continue
    if (it.box[2] >= 0.9 * c.W || it.box[3] >= 0.9 * c.H) continue
    const list = byParent.get(it.parent) ?? []
    list.push(it)
    byParent.set(it.parent, list)
  }
  const kindOf = (it: Item) => `${it.el.type}:${it.el.type === 'shape' ? it.el.shapeId : ''}`
  const similar = (a: Item, b: Item) =>
    kindOf(a) === kindOf(b) &&
    Math.abs(a.box[2] - b.box[2]) <= 0.12 * Math.max(a.box[2], b.box[2]) &&
    Math.abs(a.box[3] - b.box[3]) <= 0.12 * Math.max(a.box[3], b.box[3])
  for (const list of byParent.values())
    for (const axis of ['x', 'y'] as const) {
      const main = axis === 'x' ? 0 : 1
      const cross = 1 - main
      const used = new Set<Item>()
      for (const seed of list) {
        if (used.has(seed)) continue
        const centre = (it: Item) => it.box[cross] + it.box[cross + 2] / 2
        const line = list.filter(
          (it) => similar(seed, it) && Math.abs(centre(it) - centre(seed)) <= Math.max(4, 0.1 * seed.box[cross + 2]),
        )
        if (line.length < 3) continue
        for (const it of line) used.add(it)
        line.sort((a, b) => a.box[main] - b.box[main])
        // another element between two of them (a bar of another size, a label) ends the run
        const between = (a: Item, b: Item) =>
          list.some(
            (o) =>
              !line.includes(o) &&
              o.box[main] >= a.box[main] + a.box[main + 2] - 1 &&
              o.box[main] + o.box[main + 2] <= b.box[main] + 1 &&
              o.box[cross] < a.box[cross] + a.box[cross + 2] &&
              a.box[cross] < o.box[cross] + o.box[cross + 2],
          )
        if (line.slice(1).some((it, i) => between(line[i]!, it))) continue
        const gaps = line.slice(1).map((it, i) => it.box[main] - (line[i]!.box[main] + line[i]!.box[main + 2]))
        if (gaps.some((g) => g < -1 || g > (axis === 'x' ? c.W : c.H) / 2)) continue
        // a chart's bars or a pattern, not a row of cards
        if (line.length > 8) continue
        const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length
        const spread = Math.max(...gaps) - Math.min(...gaps)
        if (spread <= Math.max(tol, 0.15 * mean)) continue
        const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]!
        push(c, {
          check: 'uneven-gaps',
          severity: 'warn',
          ids: line.map((it) => it.el.id),
          box: union(line.map((it) => it.box)),
          message: `${line.length} similar items in a ${axis === 'x' ? 'row' : 'column'} have gaps of ${gaps.map((g) => Math.round(g)).join(', ')} px`,
          fix: `space them ${Math.round(median)} px apart (the arrange op with gap ${Math.round(median)} does it)`,
        })
      }
    }
}

/** the largest all-false rectangle of a grid (row-major), in cells */
function largestEmpty(grid: boolean[][]): { x: number; y: number; w: number; h: number } {
  const cols = grid[0]?.length ?? 0
  const heights = new Array<number>(cols).fill(0)
  let best = { x: 0, y: 0, w: 0, h: 0 }
  for (const [row, cells] of grid.entries()) {
    for (let i = 0; i < cols; i++) heights[i] = cells[i] ? 0 : heights[i]! + 1
    const stack: number[] = []
    for (let i = 0; i <= cols; i++) {
      const h = i < cols ? heights[i]! : 0
      while (stack.length && heights[stack.at(-1)!]! >= h) {
        const top = stack.pop()!
        const height = heights[top]!
        const left = stack.length ? stack.at(-1)! + 1 : 0
        const width = i - left
        if (width * height > best.w * best.h) best = { x: left, y: row - height + 1, w: width, h: height }
      }
      stack.push(i)
    }
  }
  return best
}

function checkEmpty(c: Ctx, textOf: Map<Item, TextInfo>): void {
  if (c.page.backgroundImage?.src) return
  const content: { box: Box; ground: boolean }[] = []
  for (const it of c.items) {
    const el = it.el
    if (el.type === 'group') continue
    if (el.deco && GROUND_DECO.has(el.deco)) continue
    if (el.type === 'text') {
      const t = textOf.get(it)
      if (t) content.push({ box: t.ink, ground: false })
      continue
    }
    if (el.type === 'image' && area(it.box) >= 0.6 * c.W * c.H) return
    // a shape over most of a screen is its ground (a section's colour), a picture its content
    content.push({ box: it.box, ground: el.type === 'shape' })
  }
  // a tall web page or screen is judged a screen at a time
  const band = (c.kind === 'site' || c.kind === 'app') && c.H > 1.6 * Math.max(c.doc.height, 1) ? c.doc.height : c.H
  for (let top = 0; top < c.H - 1; top += band) {
    const h = Math.min(band, c.H - top)
    if (h < 0.5 * band) break
    const cell = Math.min(c.W, h) / 24
    const cols = Math.max(1, Math.round(c.W / cell))
    const rows = Math.max(1, Math.round(h / cell))
    const cw = c.W / cols
    const ch = h / rows
    const grid = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false))
    let count = 0
    for (const { box: b, ground } of content) {
      const cut = intersect(b, [0, top, c.W, h])
      if (cut[2] <= 0 || cut[3] <= 0) continue
      if (ground && area(cut) >= 0.6 * c.W * h) continue
      count++
      for (let r = Math.floor((cut[1] - top) / ch); r < Math.min(rows, Math.ceil((cut[1] + cut[3] - top) / ch)); r++)
        for (let q = Math.floor(cut[0] / cw); q < Math.min(cols, Math.ceil((cut[0] + cut[2]) / cw)); q++) grid[r]![q] = true
    }
    if (count < 3) continue
    const e = largestEmpty(grid)
    const share = (e.w * e.h) / (rows * cols)
    if (share < 0.3) continue
    const filled = grid.flat().filter(Boolean).length
    const rest = filled / Math.max(1, rows * cols - e.w * e.h)
    if (rest < 0.45) continue
    push(c, {
      check: 'empty-area',
      severity: share >= 0.45 ? 'warn' : 'info',
      ids: [],
      box: [e.x * cw, top + e.y * ch, e.w * cw, e.h * ch],
      message: `${Math.round(share * 100)} % of the ${band < c.H ? 'screen' : 'page'} is empty while the rest is ${Math.round(rest * 100)} % filled`,
      fix: 'spread the content into the empty area (larger type or pictures, more space between groups), or move it to balance the page',
    })
  }
}

/**
 * A card of a row or grid (beside a shape of its size) left with only a short heading, mostly
 * empty, or empty while its neighbours hold text (docs/spec/agent-editors.md, Design critic,
 * hollow-box): what a review leaves when it deletes facts without tidying their slots. Not
 * cards: a list's, form's or checklist's rows (boxes of a size only stacked in a column), a
 * full-width band, a chart's or table's marks and cells, a diagram's nodes (a connector or
 * arrow meets them), and a set of alike slots, swatches or day cells that all hold a label.
 */
function checkHollow(c: Ctx, textOf: Map<Item, TextInfo>): void {
  const screen = c.W * Math.min(c.H, Math.max(c.doc.height, 1))
  const byId = new Map(c.items.map((it) => [it.el.id, it]))
  const lines = c.items.filter((o) => {
    const el = o.el
    return el.type === 'line' && (!!el.connector || el.deco === 'connector' || el.startCap !== 'none' || el.endCap !== 'none')
  })
  const pad = 12 * c.s
  const cards: { it: Item; box: Box; words: number; parts: number; why: string }[] = []
  for (const it of c.items) {
    const el = it.el
    if (el.type !== 'shape' || it.chrome || it.turned || el.path || el.ink || el.fillImage?.src) continue
    if (!RECT_SHAPES.test(el.shapeId) || (el.deco && GROUND_DECO.has(el.deco))) continue
    // a chart's marks, a table's cells
    let marks = false
    for (let p: Item | undefined = it; p; p = byId.get(p.parent)) if (p.el.role === 'chart' || p.el.role === 'table') marks = true
    if (marks) continue
    // drawn within its group: a shape taller than its group shows only the group's part
    const parent = byId.get(it.parent)
    const box = parent ? intersect(it.box, parent.box) : it.box
    const [, , w, h] = box
    if (w <= 0 || h <= 0 || w >= 0.9 * c.W) continue
    if (Math.min(w, h) < 160 * c.s || w * h < 0.02 * screen || w * h > 0.45 * screen) continue
    const filled = (fillColor(el.fill)?.a ?? 0) * it.opacity >= 0.15
    const ruled = el.strokeWidth > 0 && (parse(el.stroke)?.a ?? 0) * it.opacity >= STROKE_SEEN
    if (!filled && !ruled) continue
    // a diagram's node: a connector or an arrow meets it
    const near: Box = [box[0] - pad, box[1] - pad, w + 2 * pad, h + 2 * pad]
    if (lines.some((l) => !inside(l.box, box) && intersect(l.box, near)[2] >= 0 && intersect(l.box, near)[3] >= 0)) continue
    // what it holds: anything inside it, a text or a picture mostly on it
    const held = c.items.filter(
      (o) =>
        o.order > it.order &&
        o.el.type !== 'group' &&
        (inside(o.box, box) || (o.el.type !== 'shape' && area(intersect(o.box, box)) >= 0.5 * area(o.box))),
    )
    // a picture inside makes it a frame
    if (held.some((o) => (o.el.type === 'image' || (o.el.type === 'shape' && o.el.fillImage?.src)) && area(o.box) >= 0.05 * w * h)) continue
    const texts = held.map((o) => textOf.get(o)).filter((t) => !!t)
    const others = held.filter((o) => o.el.type !== 'text')
    const boxes = [...texts.map((t) => t.ink), ...others.map((o) => o.box)]
    // a CJK character counts as half a word
    const words = texts.reduce((n, t) => n + t.text.split(/\s+/).filter(Boolean).length + [...t.text].filter((ch) => CJK_RE.test(ch)).length / 2, 0)
    let why = ''
    if (boxes.length) {
      const content = intersect(union(boxes), box)
      const empty = Math.max(content[1] - box[1], box[1] + h - content[1] - content[3])
      const ink = boxes.reduce((n, b) => n + area(b), 0) / (w * h)
      // the empty part is room for three lines of its largest text at least (not a chip's or a bar's padding)
      const size = Math.max(0, ...texts.map((t) => t.maxSize))
      if (!others.length && words <= 6 && ink < 0.08) why = `it holds only "${quote(texts.map((t) => t.text).join(' '))}"`
      else if (empty >= 0.45 * h && empty >= 3 * size) why = `${Math.round((empty / h) * 100)} % of its height is empty`
    }
    cards.push({ it, box, words, parts: boxes.length, why })
  }
  const like = (a: Box, b: Box) => Math.abs(a[2] - b[2]) <= 0.15 * b[2] && Math.abs(a[3] - b[3]) <= 0.15 * b[3]
  // side by side: their heights overlap by half, their widths not at all
  const beside = (a: Box, b: Box) =>
    Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]) >= 0.5 * Math.min(a[3], b[3]) &&
    Math.min(a[0] + a[2], b[0] + b[2]) <= Math.max(a[0], b[0])
  for (const card of cards) {
    // only a card of a row or grid: a lone panel, band or bar is a design's own choice, and
    // boxes of a size stacked in one column are a list's, a form's or a checklist's rows
    const row = cards.filter((o) => o !== card && like(card.box, o.box))
    if (!row.some((o) => beside(card.box, o.box))) continue
    if (!card.parts && row.some((o) => o.words)) card.why = 'it is empty while shapes of its size hold text'
    // a set of alike slots, swatches or day cells, each with its label, is the design
    if (card.why.startsWith('it holds only') && !row.some((o) => o.words >= card.words + 4)) continue
    if (!card.why || cards.some((o) => o !== card && o.why && o.it.order < card.it.order && inside(card.box, o.box))) continue
    push(c, {
      check: 'hollow-box',
      severity: 'warn',
      ids: [card.it.el.id],
      box: card.box,
      message: `the box ${card.it.el.id} is hollow: ${card.why}`,
      fix: `shrink or remove ${card.it.el.id}, let the remaining items share the space, or enlarge its real facts (a price, a date); never fill it with invented text`,
    })
  }
}

/** a colour's family: neutral, or its hue in 30° steps */
function family([r, g, b]: Rgb): string {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  // greys, near-blacks and near-whites
  if (d / 255 < 0.12 || max < 40) return 'neutral'
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  return `hue ${Math.round(h / 30) % 12}`
}

function checkFontsAndColors(c: Ctx): void {
  const families = new Set<string>()
  for (const t of c.texts) for (const f of t.families) families.add(f)
  if (families.size > 3)
    push(c, {
      check: 'fonts',
      severity: 'warn',
      ids: c.texts.map((t) => t.el.id).slice(0, 12),
      box: [0, 0, c.W, c.H],
      message: `${families.size} font families on one page: ${[...families].join(', ')}`,
      fix: 'keep to two families (one for headings, one for text), three at most',
    })
  const colors: Rgb[] = []
  const add = (v: unknown) => {
    const p = typeof v === 'string' ? parse(v) : undefined
    if (p && p.a > 0.2) colors.push(p.rgb)
  }
  const addFill = (f: Fill | undefined) => {
    if (typeof f === 'string') add(f)
    else if (f) for (const s of f.stops) add(s.color)
  }
  addFill(c.page.background)
  for (const t of c.texts) colors.push(...t.colors)
  for (const it of c.items) {
    const el = it.el
    if (el.type === 'shape') {
      if (!el.fillImage) addFill(el.fill)
      if (el.strokeWidth > 0) add(el.stroke)
    } else if (el.type === 'line') add(el.stroke)
  }
  // tints and shades of one hue are one colour; the neutrals are one
  const hues = new Map<string, Rgb>()
  for (const col of colors) hues.set(family(col), hues.get(family(col)) ?? col)
  if (hues.size > 4)
    push(c, {
      check: 'colors',
      severity: hues.size > 5 ? 'warn' : 'info',
      ids: [],
      box: [0, 0, c.W, c.H],
      message: `${hues.size} colour families on one page: ${[...hues.values()].map(hex).join(', ')}`,
      fix: 'keep to a ground, a text colour, one or two accents and their tints (restyle_design maps a design onto a palette)',
    })
}

function checkPictures(c: Ctx): void {
  const sizeOf = c.opts.pictureSize ?? pictureHeaderSize
  const k = c.kind === 'deck' ? 1920 / c.W : 1
  for (const it of c.items) {
    if (it.el.type !== 'image') continue
    const el = it.el as ImageElement
    // owner decision, 2026-11-09: an empty frame reads as unfinished (ai.md); a slot is meant
    if (!el.src && !el.generated && !el.equation && !el.slot)
      push(c, {
        check: 'empty-frame',
        severity: 'warn',
        ids: [el.id],
        box: it.box,
        message: 'the picture frame is empty',
        fix: 'put a real picture in it, or remove it and carry the page with type, colour or pattern (image prompts go to the user in your answer); keep it only where the user asked for a frame',
      })
    if (!el.src || el.generated || el.equation || /svg/i.test(el.src.slice(0, 40))) continue
    const size = sizeOf(el.src)
    if (!size || !(size.width > 0 && size.height > 0)) continue
    let sw = size.width
    let sh = size.height
    let scale: number
    if (el.stretch) {
      sw *= Math.max(0.01, 1 - el.stretch.l - el.stretch.r)
      sh *= Math.max(0.01, 1 - el.stretch.t - el.stretch.b)
      const distortion = Math.abs(Math.log(el.width / el.height / (sw / sh)))
      if (distortion > Math.log(1.05))
        push(c, {
          check: 'stretched',
          severity: distortion > Math.log(1.15) ? 'error' : 'warn',
          ids: [el.id],
          box: it.box,
          message: `the picture is drawn ${Math.round((Math.exp(distortion) - 1) * 100)} % out of its aspect (${Math.round(sw)}×${Math.round(sh)} source in a ${Math.round(el.width)}×${Math.round(el.height)} box)`,
          fix: `crop instead of stretching (remove the stretch crop) or make the box ${Math.round((el.height * sw) / sh)}×${Math.round(el.height)}`,
        })
      scale = Math.max(el.width / sw, el.height / sh)
    } else scale = Math.max(el.width / sw, el.height / sh) * Math.max(1, el.cropScale ?? 1)
    const up = scale * k
    if (up > 1.5)
      push(c, {
        check: 'upscaled',
        severity: up > 3 ? 'error' : 'warn',
        ids: [el.id],
        box: it.box,
        message: `the ${size.width}×${size.height} picture is enlarged ${up.toFixed(1)}× where it shows${k > 1 ? ' on a 1920 px wide screen' : ''}`,
        fix: `use a picture at least ${Math.ceil((size.width * up) / 1.0)} px wide, or show it smaller`,
      })
  }
}

/**
 * The ids of the pages a link on another page goes to: an element's `link {page}` (in groups
 * too) or a text run's `page:` link (docs/spec/agent-editors.md, Design critic, unlinked-page).
 */
function linkedPages(doc: ArtboardDocument): Set<string> {
  const out = new Set<string>()
  for (const page of doc.pages) {
    const walk = (els: CanvasElement[]) => {
      for (const el of els) {
        if (!el || el.hidden) continue
        if (el.link && 'page' in el.link && el.link.page !== page.id) out.add(el.link.page)
        if (el.type === 'text')
          for (const para of el.paragraphs ?? [])
            for (const run of para.runs)
              if (run.href?.startsWith('page:') && run.href.slice(5) !== page.id) out.add(run.href.slice(5))
        if (el.type === 'group') walk(el.children)
      }
    }
    walk(page.elements)
  }
  return out
}

/** a website's or app's page no other page links to: the exported site cannot reach it */
function checkUnlinked(c: Ctx, linked: Set<string>): void {
  if (c.index === 0 || linked.has(c.page.id)) return
  const id = JSON.stringify(c.page.id)
  push(c, {
    check: 'unlinked-page',
    severity: 'warn',
    ids: [],
    box: [0, 0, c.W, c.H],
    message: `page ${c.index + 1}${c.page.name ? ` "${c.page.name}"` : ''} (${id}) is linked from no other page, so the exported ${c.kind === 'app' ? 'app' : 'site'} cannot reach it`,
    fix: `link it from the navigation in the same batch: copy a nav link with addElement, in its style beside the others, and setLink {"id": <the copy>, "link": {"page": ${id}}}; the same in the footer nav when there is one`,
  })
}

/**
 * The critic's findings for the listed pages (default every page), numbered in severity
 * order (docs/spec/agent-editors.md, Design critic).
 */
export function critiqueDesign(doc: ArtboardDocument, opts: CriticOptions): CriticIssue[] {
  const kind: DocKind = doc.kind ?? 'design'
  const out: Draft[] = []
  const indexes = opts.pages ?? doc.pages.map((_, i) => i)
  // real-model evaluation, 2026-11-13: new site pages linked from nowhere
  const linked = kind === 'site' || kind === 'app' ? linkedPages(doc) : undefined
  for (const index of indexes) {
    const page = doc.pages[index]
    if (!page) continue
    const items = flatten(page)
    const textOf = new Map<Item, TextInfo>()
    for (const it of items)
      if (it.el.type === 'text') {
        const t = textInfo(it, opts.layouter)
        if (t) textOf.set(it, t)
      }
    const c: Ctx = {
      doc,
      kind,
      page,
      index,
      W: doc.width,
      H: pageHeight(doc, page),
      items,
      texts: [...textOf.values()],
      s: designScaleOf(doc),
      opts,
      out,
    }
    const sizes = c.texts.map((t) => t.minSize).sort((a, b) => a - b)
    const body = sizes[Math.floor(sizes.length / 2)] ?? 16
    const hidden = new Set<TextInfo>()
    for (const t of c.texts) {
      checkOverflow(c, t)
      checkSpacing(c, t)
      checkOffPage(c, t)
      const covered = checkCovered(c, t)
      if (covered === 'hidden') {
        hidden.add(t)
        continue
      }
      if (!covered) checkCrossing(c, t)
      checkLeftover(c, t)
      checkContrast(c, t)
      checkSmall(c, t)
      checkOrphans(c, t, body)
      checkKinsoku(c, t)
    }
    checkOverlaps(c, hidden)
    checkAlignment(c, textOf)
    checkGaps(c)
    checkEmpty(c, textOf)
    checkHollow(c, textOf)
    checkFontsAndColors(c)
    checkPictures(c)
    if (linked) checkUnlinked(c, linked)
  }
  const rank: Record<Severity, number> = { error: 0, warn: 1, info: 2 }
  return merged(out)
    .sort((a, b) => rank[a.severity] - rank[b.severity] || a.page - b.page || a.box[1] - b.box[1] || a.box[0] - b.box[0])
    .map((d, i) => ({ n: i + 1, ...d }))
}

/** checks whose findings repeat on many texts of one style */
const MERGED = new Set<CriticCheck>(['contrast', 'small-text'])

/**
 * The same finding on several texts of a page (a colour on a ground, a size) is one
 * finding naming them all, boxed at the first.
 */
function merged(drafts: Draft[]): Draft[] {
  const out: Draft[] = []
  const groups = new Map<string, Draft>()
  for (const d of drafts) {
    if (!MERGED.has(d.check)) {
      out.push(d)
      continue
    }
    const key = `${d.page}|${d.check}|${d.severity}|${d.message}`
    const first = groups.get(key)
    if (!first) {
      groups.set(key, { ...d, ids: [...d.ids] })
      out.push(groups.get(key)!)
    } else first.ids.push(...d.ids.filter((id) => !first.ids.includes(id)))
  }
  for (const d of groups.values())
    if (d.ids.length > 1) d.message = `${d.message}; ${d.ids.length} texts: ${d.ids.slice(0, 8).join(', ')}${d.ids.length > 8 ? ', …' : ''}`
  return out
}

/** Pages with text over a picture: their ground is measured in pixels where the caller can draw. */
export function picturePages(doc: ArtboardDocument, pages: number[]): number[] {
  return pages.filter((i) => {
    const page = doc.pages[i]
    if (!page) return false
    if (page.backgroundImage?.src) return true
    const items = flatten(page)
    const pictures = items.filter((it) => (it.el.type === 'image' && it.el.src && !it.el.generated) || (it.el.type === 'shape' && it.el.fillImage?.src))
    return items.some((t) => t.el.type === 'text' && pictures.some((p) => p.order < t.order && area(intersect(p.box, t.box)) > 0))
  })
}

/**
 * A text's lines as bars in page px (left, top, width, height), for a schematic of the page
 * where it cannot be drawn (the CLI overlay).
 */
export function textBars(
  el: TextElement,
  at: { x: number; y: number },
  layouter: TextLayouter,
): { box: Box; color: string }[] {
  const t = textInfo({ el, box: [at.x, at.y, el.width, el.height], parent: '', auto: false, order: 0, opacity: 1, chrome: false, turned: false, frame: '', angle: 0, swipe: false }, layouter)
  if (!t) return []
  const bars: { box: Box; color: string }[] = []
  let y = t.ink[1]
  for (const p of t.paras) {
    for (const [i, line] of p.lines.entries()) {
      const share = i < p.lines.length - 1 ? 1 : Math.min(1, line.trim().length / Math.max(1, (p.lines[0] ?? line).trim().length))
      const w = Math.max(4, (p.lines.length > 1 ? p.room : p.width) * share)
      const x = el.align === 'center' ? t.ink[0] + (t.ink[2] - w) / 2 : el.align === 'right' ? t.ink[0] + t.ink[2] - w : t.ink[0]
      if (line.trim()) bars.push({ box: [x, y + p.lineHeight * 0.25, w, p.lineHeight * 0.5], color: el.color })
      y += p.lineHeight
    }
  }
  return bars
}

// ───────────────────────────── the estimate layouter (no canvas: the CLI)

const PIECES = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af\uff00-\uffef\u3000-\u303f]|[^\s\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af\uff00-\uffef\u3000-\u303f]+\s*|\s+/g
const ARABIC = /[؀-ۿ]/

/** A character's advance in px in a CSS font, where the caller knows it (else the estimate). */
type Advance = (ch: string, font: string, size: number) => number | undefined

/**
 * Lines from each character's advance, as `estimateMeasurer` breaks them (keep/fit.ts),
 * keeping CJK punctuation with its neighbour as browsers do. Advances come from `measure`
 * where it knows them (the CLI: the GladOffice font files), else from per-script averages
 * (CJK full width, Arabic half, others 0.6 em).
 */
export function advanceLayouter(measure?: Advance): TextLayouter {
  return {
    layout(runs, maxWidth) {
      const lines: string[] = []
      const widths: number[] = []
      let line = ''
      let x = 0
      let inkEnd = 0
      let widest = 0
      for (const r of runs) {
        const size = Number(/([\d.]+)px/.exec(r.font)?.[1] ?? 16)
        const advance = (ch: string) =>
          (measure?.(ch, r.font, size) ??
            (CJK_RE.test(ch) || /[\u3000-\u303f]/.test(ch) ? 1 : ARABIC.test(ch) ? 0.5 : 0.6) * size) +
          r.letterSpacing
        for (const piece of r.text.match(PIECES) ?? []) {
          let width = 0
          for (const ch of piece) width += advance(ch)
          const ink = width - (piece.length - piece.trimEnd().length) * advance(' ')
          const glued = NO_LINE_START.has([...piece][0]!) || (line && NO_LINE_END.has([...line].at(-1)!))
          if (x > 0 && x + ink > maxWidth + 0.01 && !glued) {
            lines.push(line)
            widths.push(inkEnd)
            widest = Math.max(widest, x)
            line = ''
            x = 0
          }
          line += piece
          if (piece.trim()) inkEnd = x + ink
          else if (!line.trim()) inkEnd = 0
          x += width
        }
      }
      lines.push(line)
      widths.push(line.trim() ? inkEnd : 0)
      return { lines, width: Math.max(widest, x), widths }
    },
  }
}

/** Per-script average advances only (no canvas, no font files). */
export const estimateLayouter: TextLayouter = advanceLayouter()

/** the in-app `design_check` input (the MCP tool takes a file, a page and an overlay directory) */
export const DESIGN_CHECK_INPUT = {
  type: 'object',
  properties: {
    pages: {
      type: 'array',
      items: { type: 'integer', minimum: 0 },
      minItems: 1,
      description: '0-based (default: all)',
    },
    overlay: { type: 'boolean', description: 'issues boxed on pictures' },
  },
} as const

/** `guide check`: what each check means and how to fix it */
export const CRITIC_GUIDE = [
  'design_check: the validator verdict (errors, warnings) plus the critic\'s issues: {n, check, severity, page, ids, box [x,y,w,h] page px, message, fix}. Run it before calling a page done; fix errors and warnings, read infos. overlay: true returns each page with issues drawn with rulers and every issue boxed and numbered (red error, orange warn, blue info).',
  'overflow: fixed-height text taller than its box, a no-wrap line wider than its box, a word stacked a letter or two a line (error), a word wider than its box (warn). Grow the box, shorten, or lower fontSize (measure_text first).',
  'off-page: text past the page edge (error). Move it inside.',
  'overlap: text over text (error from 20 % of the smaller), texts whose lines touch (warn), text hidden under a shape drawn above it (error). A list reaches to its bullets at the box\'s left. Text on a shape, card or ground is fine.',
  'crossing: a line, rule, connector, outline, dot or shape edge through or touching a text, over or behind it (error). End the line before the label, move the dot beside it, or move the text; a pill, bubble or card behind the text that holds it, an underline and a page ground are fine.',
  'leftover: a note to the maker on the page ("insert photo", "picture frame", "placeholder", an image prompt, lorem ipsum) (error). Write content.',
  'letter-spacing: over 0.5 em (warn): letterSpacing is in em, a share of the font size (0.1 = 10 %), not px.',
  'text-on-picture: text on a busy picture with no scrim (warn); "not measured" (info) where pixels are not available. Add a translucent shape between, move the text to a calm area or give it a shadow.',
  'contrast: WCAG AA against the real ground: 4.5:1 body, 3:1 large (24 px, 18.7 px bold; slides measured at 1280 wide). Below 2:1 is an error.',
  'small-text: slides 24 px at 1920 wide (20 px captions, footers, dates, page numbers), web 14 px (12 px small roles), phone 12 px (11 px), a design 12 px × the short side / 1080.',
  'orphan: one word or one CJK character alone on the last line (warn on titles and headings). Widen the box by the px the fix names, or shorten.',
  'kinsoku: CJK line starting with closing punctuation or small kana, or ending with opening punctuation. Usually a manual line break; remove it.',
  'misaligned: edges or centres of nearby elements 1 to 4 px apart. Move the named element by the named px (or apart by 8 px or more).',
  'uneven-gaps: 3+ similar items in a row or column with unequal gaps. The arrange op with the named gap fixes it.',
  'empty-area: a large empty region while the rest is crowded. Spread or rebalance the content.',
  'hollow-box: a card or box with only a short heading, mostly empty, or empty beside cards that hold text (warn). Shrink or remove it, let the rest share the space, or enlarge its real facts; never invent text to fill it.',
  'fonts: more than 3 families on a page. colors: more than 6 distinct colours (8 warn).',
  'empty-frame: a picture frame with no picture (warn). Put a real picture in it, or remove it and carry the page with type, colour or pattern; keep it only where the user asked for a frame.',
  'unlinked-page: a page of a website or app that no link on another page points to (warn; the first page is exempt). Link it from the navigation in the batch that adds it: copy a nav link with addElement and setLink {"id": <the copy>, "link": {"page": <the page id>}}, and from the footer nav when there is one.',
  'stretched: a picture drawn out of its aspect (warn 5 %, error 15 %). upscaled: drawn larger than its source by 1.5× (3× error; slides at 1920 wide). Use a larger picture or show it smaller.',
].join('\n')
