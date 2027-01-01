// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type {
  ArtboardDocument,
  CanvasElement,
  Fill,
  GradientFill,
  Page,
  TextElement,
  TextRunStyle,
} from '../types'
import { isGradient } from './fills'
import {
  chroma,
  colorKey,
  contrastRatio,
  formatColor,
  luminance,
  mixColors,
  parseColor,
} from './color'
import { refreshGenerated } from './generated'
import { forEachElement } from './pages'
import { allRuns, mapRunColor, mapRunColors } from '../text/runs'

/**
 * Whole-design color operations: list the palette a design uses, replace one
 * color everywhere, or map the design onto a new palette in one click.
 * Alpha is always preserved, so translucent glows keep fading out.
 */

type ColorFn = (color: string) => string

function mapFill(fill: Fill, fn: ColorFn): Fill {
  if (isGradient(fill))
    return { ...fill, stops: fill.stops.map((s) => ({ ...s, color: fn(s.color) })) }
  return fn(fill)
}

/** Visit every color slot of an element, in place. */
function mapElementColors(el: CanvasElement, fn: ColorFn) {
  if ('shadow' in el && el.shadow) el.shadow = { ...el.shadow, color: fn(el.shadow.color) }
  if ('glow' in el && el.glow) el.glow = { ...el.glow, color: fn(el.glow.color) }
  switch (el.type) {
    case 'text':
      el.color = fn(el.color)
      mapRunColors(el, fn)
      if (el.backgroundColor) el.backgroundColor = fn(el.backgroundColor)
      if (el.strokeColor) el.strokeColor = fn(el.strokeColor)
      if (el.bulletColor) el.bulletColor = fn(el.bulletColor)
      break
    case 'shape':
      el.fill = mapFill(el.fill, fn)
      if (el.stroke) el.stroke = fn(el.stroke)
      if (el.strokeGradient) el.strokeGradient = mapFill(el.strokeGradient, fn) as GradientFill
      if (el.fillPattern)
        el.fillPattern = { ...el.fillPattern, fg: fn(el.fillPattern.fg), bg: fn(el.fillPattern.bg) }
      break
    case 'form':
      el.color = fn(el.color)
      el.fill = fn(el.fill)
      el.stroke = fn(el.stroke)
      break
    case 'table':
      el.color = fn(el.color)
      el.borderColor = fn(el.borderColor)
      for (const row of el.rows)
        for (const cell of row.cells) {
          if (cell.fill) cell.fill = mapFill(cell.fill, fn)
          for (const side of ['top', 'right', 'bottom', 'left', 'tlToBr'] as const) {
            const b = cell.borders?.[side]
            if (b) cell.borders![side] = { ...b, color: fn(b.color) }
          }
          if (cell.paragraphs)
            cell.paragraphs = cell.paragraphs.map((p) => ({
              ...p,
              runs: p.runs.map((r) => mapRunColor(r, fn)),
            }))
        }
      break
    case 'chart': {
      const c = el.chart
      for (const s of c.series) {
        if (s.color) s.color = fn(s.color)
        if (s.pointColors) s.pointColors = s.pointColors.map((p) => (p ? fn(p) : p))
      }
      if (c.background) c.background = fn(c.background)
      if (c.color) c.color = fn(c.color)
      break
    }
    case 'line':
      el.stroke = fn(el.stroke)
      break
    case 'image':
      if (el.borderColor) el.borderColor = fn(el.borderColor)
      if (el.generated) {
        if (el.generated.kind === 'icon')
          el.generated = {
            ...el.generated,
            color: fn(el.generated.color),
            ...(el.generated.accent ? { accent: fn(el.generated.accent) } : {}),
          }
        else
          el.generated = {
            ...el.generated,
            color: fn(el.generated.color),
            background: fn(el.generated.background),
          }
        refreshGenerated(el)
      }
      break
    case 'group':
      for (const child of el.children) mapElementColors(child, fn)
      break
  }
}

export function mapPageColors(page: Page, fn: ColorFn) {
  page.background = mapFill(page.background, fn)
  for (const el of page.elements) mapElementColors(el, fn)
}

export function mapDocColors(doc: ArtboardDocument, fn: ColorFn) {
  for (const page of doc.pages) mapPageColors(page, fn)
}

const distance = (a: string, b: string) => {
  const [x, y] = [parseColor(a), parseColor(b)]
  return x && y ? Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b) : 0
}

/**
 * Moves the design's colours by `map`, made from `palette`. Two series of a chart that would
 * come out alike, or one like its ground, take the colours of the palette that stand out most
 * from those in the chart, and tints once it has no more.
 */
export function recolorDoc(doc: ArtboardDocument, map: Map<string, string>, palette: string[]) {
  const fn = mappingFn(map)
  const redo: (() => void)[] = []
  for (const page of doc.pages)
    forEachElement(page, (el) => {
      if (el.type !== 'chart') return
      const { series, background } = el.chart
      const ground = fn(background ?? fillColor(page.background) ?? '#ffffff')
      const taken = [ground]
      const own = new Map<string, string>()
      for (const color of series.flatMap((s) => [s.color, ...(s.pointColors ?? [])])) {
        const key = color && colorKey(color)
        if (!key || own.has(key)) continue
        const to = fn(key)
        // by hue as well as by light, so not the contrast ratio
        const apart = (c: string) => Math.min(...taken.map((t) => distance(c, t)))
        const free = (cs: string[]) =>
          cs.filter((c) => apart(c) > 40).sort((a, b) => apart(b) - apart(a))[0]
        const tints = ['#000000', '#ffffff'].flatMap((end) =>
          [0.3, 0.5, 0.7].map((t) => mixColors(to, end, t)),
        )
        own.set(key, apart(to) > 0 ? to : (free(palette) ?? free(tints) ?? to))
        taken.push(own.get(key)!)
      }
      const apply = mappingFn(own)
      const was = series.map((s) => [s.color, s.pointColors] as const)
      redo.push(() =>
        was.forEach(([color, points], i) => {
          if (color) series[i]!.color = apply(color)
          if (points) series[i]!.pointColors = points.map((p) => (p ? apply(p) : p))
        }),
      )
    })
  mapDocColors(doc, fn)
  for (const again of redo) again()
}

/** Distinct opaque colors used by a design, most used first. */
export function designPalette(doc: ArtboardDocument): string[] {
  const counts = new Map<string, number>()
  forEachColor(doc, (c) => {
    const key = colorKey(c)
    if (key && (parseColor(c)?.a ?? 0) > 0) counts.set(key, (counts.get(key) ?? 0) + 1)
  })
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
}

/** Read-only walk over every color a design uses (safe on frozen state). */
function forEachColor(doc: ArtboardDocument, cb: (color: string) => void) {
  const fill = (f: Fill) => {
    if (isGradient(f)) for (const s of f.stops) cb(s.color)
    else cb(f)
  }
  const runs = (rs: TextRunStyle[]) => {
    for (const r of rs) {
      if (r.color) cb(r.color)
      if (r.highlight) cb(r.highlight)
    }
  }
  const visit = (el: CanvasElement) => {
    if ('shadow' in el && el.shadow) cb(el.shadow.color)
    if ('glow' in el && el.glow) cb(el.glow.color)
    switch (el.type) {
      case 'text':
        cb(el.color)
        runs(el.paragraphs ? allRuns(el) : [])
        // imported list markers carry their own colour
        for (const p of el.paragraphs ?? []) if (p.marker?.color) cb(p.marker.color)
        if (el.backgroundColor) cb(el.backgroundColor)
        if (el.strokeColor) cb(el.strokeColor)
        if (el.bulletColor) cb(el.bulletColor)
        break
      case 'shape':
        fill(el.fill)
        if (el.stroke) cb(el.stroke)
        if (el.strokeGradient) fill(el.strokeGradient)
        if (el.fillPattern) [el.fillPattern.fg, el.fillPattern.bg].forEach(cb)
        break
      case 'form':
        cb(el.color)
        cb(el.fill)
        cb(el.stroke)
        break
      case 'table':
        cb(el.color)
        cb(el.borderColor)
        for (const row of el.rows)
          for (const cell of row.cells) {
            if (cell.fill) fill(cell.fill)
            for (const b of Object.values(cell.borders ?? {})) if (b) cb(b.color)
            runs((cell.paragraphs ?? []).flatMap((p) => p.runs))
          }
        break
      case 'chart':
        for (const s of el.chart.series) {
          if (s.color) cb(s.color)
          for (const p of s.pointColors ?? []) if (p) cb(p)
        }
        if (el.chart.background) cb(el.chart.background)
        if (el.chart.color) cb(el.chart.color)
        break
      case 'line':
        cb(el.stroke)
        break
      case 'image':
        if (el.borderColor) cb(el.borderColor)
        if (el.generated) {
          cb(el.generated.color)
          if (el.generated.kind === 'qr') cb(el.generated.background)
          else if (el.generated.accent) cb(el.generated.accent)
        }
        break
      case 'group':
        el.children.forEach(visit)
        break
    }
  }
  for (const page of doc.pages) {
    fill(page.background)
    page.elements.forEach(visit)
  }
}

/** Replace every use of `fromKey` (any alpha) with `to`, keeping alpha. */
export function replaceColorFn(fromKey: string, to: string): ColorFn {
  const target = parseColor(to)
  return (c) => {
    if (!target || colorKey(c) !== fromKey) return c
    const src = parseColor(c)!
    return formatColor({ ...target, a: src.a * target.a })
  }
}

/**
 * Neutrals carry legibility and are never swapped: greys, plus tinted papers
 * (cream, ivory) and tinted inks (navy-black, forest-black).
 */
export function isNeutral(c: string): boolean {
  const ch = chroma(c)
  const l = luminance(c)
  return ch < 0.14 || (l > 0.84 && ch < 0.32) || (l < 0.16 && ch < 0.32)
}

/**
 * Map a design's accent colors onto a palette by lightness rank: the darkest
 * accent takes the darkest palette color and so on. Neutrals — the paper and
 * ink that carry legibility — are left alone.
 */
export function paletteMapping(designColors: string[], palette: string[]): Map<string, string> {
  const accents = designColors
    .filter((c) => !isNeutral(c))
    .sort((a, b) => luminance(a) - luminance(b))
  const targets = [...palette].sort((a, b) => luminance(a) - luminance(b))
  const map = new Map<string, string>()
  if (!accents.length || !targets.length) return map
  accents.forEach((c, i) => {
    const t =
      accents.length === 1
        ? Math.floor(targets.length / 2)
        : Math.round((i * (targets.length - 1)) / (accents.length - 1))
    map.set(c, targets[t])
  })
  return map
}

/**
 * Whole-design mapping: every color — including the paper and ink neutrals and
 * page backgrounds — moves to the palette by lightness rank, both ends on believable
 * text and background colors (`extendedPalette`). Pair with `fixTextContrast`.
 */
export function wholePaletteMapping(
  designColors: string[],
  palette: string[],
): Map<string, string> {
  const map = new Map<string, string>()
  if (!designColors.length || !palette.length) return map
  const targets = extendedPalette(palette)
  const colors = [...designColors].sort((a, b) => luminance(a) - luminance(b))
  colors.forEach((c, i) => {
    const t =
      colors.length === 1
        ? Math.floor(targets.length / 2)
        : Math.round((i * (targets.length - 1)) / (colors.length - 1))
    map.set(c, targets[t])
  })
  return map
}

/** the darkest and lightest greys at these limits, #404040 and #d9d9d9, are 7:1 apart */
const INK_LUMINANCE = 0.25
const PAPER_LUMINANCE = 0.85

/** the palette from dark to light, with an ink and a paper colour made where it has none */
export function extendedPalette(palette: string[]): string[] {
  if (!palette.length) return []
  const sorted = [...palette].sort((a, b) => luminance(a) - luminance(b))
  const last = sorted[sorted.length - 1]
  return [
    ...(luminance(sorted[0]) > INK_LUMINANCE ? [mixColors(sorted[0], '#000000', 0.6)] : []),
    ...sorted,
    ...(luminance(last) < PAPER_LUMINANCE ? [mixColors(last, '#ffffff', 0.85)] : []),
  ]
}

const MIN_TEXT_CONTRAST = 3
const OPAQUE_ENOUGH = 0.6

/** average of a fill as one opaque color (gradients: mean of their stops) */
export function fillColor(fill: Fill): string | null {
  if (isGradient(fill)) {
    const cs = fill.stops.map((s) => parseColor(s.color)).filter((c) => !!c)
    if (!cs.length) return null
    const avg = (k: 'r' | 'g' | 'b') => cs.reduce((n, c) => n + c![k], 0) / cs.length
    return formatColor({ r: avg('r'), g: avg('g'), b: avg('b'), a: 1 })
  }
  return colorKey(fill)
}

type Placed = { el: CanvasElement; x: number; y: number }

function flatten(els: CanvasElement[], dx = 0, dy = 0, out: Placed[] = []): Placed[] {
  for (const el of els) {
    if (el.type === 'group') flatten(el.children, dx + el.x, dy + el.y, out)
    else out.push({ el, x: dx + el.x, y: dy + el.y })
  }
  return out
}

/**
 * Each text of the page with what is behind it: its own solid highlight, else the
 * topmost opaque shape under its center, else the page background. Text over an image
 * is left out (its backdrop is unknown).
 */
function textBackdrops(page: Page): { el: TextElement; backdrop: string }[] {
  const placed = flatten(page.elements)
  const out: { el: TextElement; backdrop: string }[] = []
  placed.forEach(({ el, x, y }, i) => {
    if (el.type !== 'text') return
    const cx = x + el.width / 2
    const cy = y + el.height / 2
    let backdrop: string | null = null
    // a solid highlight behind the text is its backdrop
    const own = el.backgroundColor ? parseColor(el.backgroundColor) : null
    if (own && own.a >= OPAQUE_ENOUGH) backdrop = formatColor({ ...own, a: 1 })
    for (let k = i - 1; k >= 0 && !backdrop; k--) {
      const b = placed[k]
      if (cx < b.x || cx > b.x + b.el.width || cy < b.y || cy > b.y + b.el.height) continue
      if (b.el.hidden) continue
      if (b.el.type === 'image') return // unknown backdrop
      if (b.el.type !== 'shape') continue
      const alpha = isGradient(b.el.fill)
        ? Math.min(...b.el.fill.stops.map((s) => parseColor(s.color)?.a ?? 1))
        : (parseColor(b.el.fill)?.a ?? 0)
      if (alpha * b.el.opacity < OPAQUE_ENOUGH) continue
      backdrop = fillColor(b.el.fill)
      break
    }
    backdrop ??= fillColor(page.background)
    if (backdrop) out.push({ el, backdrop })
  })
  return out
}

/**
 * After a recolor, make every text element readable against what is behind
 * it (`textBackdrops`), with the candidate that stands out most.
 */
export function fixTextContrast(doc: ArtboardDocument, candidates: string[]): void {
  if (!candidates.length) return
  for (const page of doc.pages)
    for (const { el, backdrop } of textBackdrops(page)) {
      const best = [...candidates].sort(
        (a, b) => contrastRatio(b, backdrop) - contrastRatio(a, backdrop),
      )[0]
      // the base colour and every run colour that is hard to read
      const readable = (color: string) => {
        if (contrastRatio(color, backdrop) >= MIN_TEXT_CONTRAST) return color
        const src = parseColor(color)
        const dst = parseColor(best)
        return src && dst ? formatColor({ ...dst, a: src.a }) : color
      }
      el.color = readable(el.color)
      mapRunColors(el, readable)
    }
}

/** A text that is hard to read against what is behind it. */
interface LowContrast {
  page: number
  id: string
  color: string
  backdrop: string
  contrast: number
}

/**
 * The texts of `doc` whose colour (or a run's) reads below 3:1 against their backdrop
 * (docs/spec/ai.md, Contrast), the worst colour of each.
 */
export function lowContrastTexts(doc: Pick<ArtboardDocument, 'pages'>): LowContrast[] {
  const out: LowContrast[] = []
  doc.pages.forEach((page, index) => {
    for (const { el, backdrop } of textBackdrops(page)) {
      if (!el.text.trim()) continue
      const colors = [el.color, ...allRuns(el).flatMap((r) => (r.color ? [r.color] : []))]
      let worst: { color: string; contrast: number } | null = null
      for (const color of colors) {
        const contrast = contrastRatio(color, backdrop)
        if (!worst || contrast < worst.contrast) worst = { color, contrast }
      }
      if (worst && worst.contrast < MIN_TEXT_CONTRAST)
        out.push({
          page: index,
          id: el.id,
          color: worst.color,
          backdrop,
          contrast: Math.round(worst.contrast * 100) / 100,
        })
    }
  })
  return out
}

export function mappingFn(map: Map<string, string>): ColorFn {
  return (c) => {
    const key = colorKey(c)
    const to = key ? map.get(key) : undefined
    if (!to) return c
    const src = parseColor(c)!
    const dst = parseColor(to)!
    return formatColor({ ...dst, a: src.a })
  }
}

/** Curated accent palettes for one-click recoloring */
export const PRESET_PALETTES: { name: string; colors: string[] }[] = [
  { name: 'Ocean', colors: ['#03045e', '#0077b6', '#00b4d8', '#90e0ef'] },
  { name: 'Sunset', colors: ['#6a040f', '#d00000', '#f48c06', '#ffba08'] },
  { name: 'Forest', colors: ['#1b4332', '#2d6a4f', '#52b788', '#b7e4c7'] },
  { name: 'Berry', colors: ['#3c096c', '#7b2cbf', '#c77dff', '#ff70a6'] },
  { name: 'Terracotta', colors: ['#6f1d1b', '#bb4d00', '#e07a5f', '#f2cc8f'] },
  { name: 'Mint', colors: ['#0b525b', '#14746f', '#56cfe1', '#b9fbc0'] },
  { name: 'Candy', colors: ['#ff006e', '#fb5607', '#ffbe0b', '#8338ec'] },
  { name: 'Royal', colors: ['#10002b', '#3a0ca3', '#4361ee', '#ffd60a'] },
  { name: 'Earth', colors: ['#582f0e', '#7f4f24', '#a68a64', '#c2c5aa'] },
  { name: 'Mono blue', colors: ['#0d1b2a', '#1b263b', '#415a77', '#778da9'] },
]
