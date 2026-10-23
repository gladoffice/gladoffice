// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { ArtboardDocument, CanvasElement, Fill } from '../types'
import { isGradient } from './fills'
import { allRuns } from '../text/runs'
import { CSS_COLORS } from './css-colors'

/** Collect distinct colors used across the document (for "document colors") */
export function documentColors(doc: ArtboardDocument): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const push = (c?: string) => {
    if (!c || c === 'transparent') return
    const key = c.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      out.push(c)
    }
  }
  const pushFill = (f?: Fill) => {
    if (!f) return
    if (isGradient(f)) f.stops.forEach((s) => push(s.color))
    else push(f)
  }
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      switch (el.type) {
        case 'text':
          push(el.color)
          for (const run of el.paragraphs ? allRuns(el) : []) push(run.color)
          push(el.backgroundColor)
          push(el.strokeColor)
          break
        case 'shape':
          pushFill(el.fill)
          push(el.stroke)
          break
        case 'line':
          push(el.stroke)
          break
        case 'image':
          push(el.borderColor)
          break
        case 'group':
          walk(el.children)
          break
      }
    }
  }
  for (const page of doc.pages) {
    pushFill(page.background)
    walk(page.elements)
  }
  return out.slice(0, 24)
}

export const DEFAULT_SWATCHES = [
  '#000000',
  '#545454',
  '#737373',
  '#a6a6a6',
  '#d9d9d9',
  '#ffffff',
  '#ff3131',
  '#ff5757',
  '#ff66c4',
  '#cb6ce6',
  '#8c52ff',
  '#5e17eb',
  '#0097b2',
  '#0cc0df',
  '#5ce1e6',
  '#38b6ff',
  '#5271ff',
  '#004aad',
  '#00bf63',
  '#7ed957',
  '#c1ff72',
  '#ffde59',
  '#ffbd59',
  '#ff914d',
]

// ───────────────────────────────────────────── parsing & math

export interface Rgba {
  r: number
  g: number
  b: number
  /** 0..1 */
  a: number
}

/**
 * Parse #rgb, #rgba, #rrggbb, #rrggbbaa, rgb(), rgba() (numbers or percentages) and the
 * CSS colour names. Null for anything else, `transparent` included.
 */
export function parseColor(input: string): Rgba | null {
  let c = input.trim().toLowerCase()
  if (Object.hasOwn(CSS_COLORS, c)) c = `#${CSS_COLORS[c]}`
  if (c.startsWith('#')) {
    let h = c.slice(1)
    if (h.length === 3 || h.length === 4) h = [...h].map((ch) => ch + ch).join('')
    if (h.length !== 6 && h.length !== 8) return null
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16)
    const rgba = { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 }
    return Number.isNaN(rgba.r + rgba.g + rgba.b + rgba.a) ? null : rgba
  }
  const m = c.match(/^rgba?\(([^)]+)\)$/)
  if (!m) return null
  // a percentage is of 255 for a channel and of 1 for the alpha
  const parts = m[1]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map((p, i) => (p.endsWith('%') ? (parseFloat(p) / 100) * (i < 3 ? 255 : 1) : parseFloat(p)))
  if (parts.length < 3 || parts.some((p) => Number.isNaN(p))) return null
  return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 }
}

const hex2 = (v: number) =>
  Math.round(Math.max(0, Math.min(255, v)))
    .toString(16)
    .padStart(2, '0')

/** #rrggbb, or #rrggbbaa when translucent */
export function formatColor({ r, g, b, a }: Rgba): string {
  const base = `#${hex2(r)}${hex2(g)}${hex2(b)}`
  return a >= 1 ? base : `${base}${hex2(a * 255)}`
}

/** Opaque identity of a color (#rrggbb) — translucent variants share it */
export function colorKey(input: string): string | null {
  const c = parseColor(input)
  return c ? formatColor({ ...c, a: 1 }) : null
}

/** Perceived lightness 0..1 */
export function luminance(input: string): number {
  const c = parseColor(input)
  if (!c) return 0
  return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255
}

/** Colorfulness 0..1 (max − min channel) — low values are neutrals */
export function chroma(input: string): number {
  const c = parseColor(input)
  if (!c) return 0
  return (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) / 255
}

/** Hue in degrees 0..360 (0 for neutrals) */
export function hue(input: string): number {
  const c = parseColor(input)
  if (!c) return 0
  const r = c.r / 255
  const g = c.g / 255
  const b = c.b / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (!d) return 0
  let h: number
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return (h * 60 + 360) % 360
}

/** WCAG relative luminance (alpha ignored) */
function relativeLuminance(input: string): number {
  const c = parseColor(input)
  if (!c) return 0
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
}

/** WCAG contrast ratio, 1..21 */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Blend two colors (t = share of `b`), opaque result */
export function mixColors(a: string, b: string, t: number): string {
  const x = parseColor(a)
  const y = parseColor(b)
  if (!x || !y) return a
  return formatColor({
    r: x.r + (y.r - x.r) * t,
    g: x.g + (y.g - x.g) * t,
    b: x.b + (y.b - x.b) * t,
    a: 1,
  })
}
