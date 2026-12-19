// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { ArtboardDocument, CanvasElement, Fill } from '../types'
import { isGradient } from './fills'
import { allRuns } from '../text/runs'
import { formatColor, parseColor } from '@gladoffice/ui/color'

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

// one parser for the suite (packages/ui/src/color.ts); re-exported for the editor's importers
export { formatColor, parseColor } from '@gladoffice/ui/color'

/** a fill's first colour (a gradient's first stop) */
export const firstColour = (fill: Fill | undefined): string =>
  fill === undefined ? '' : typeof fill === 'string' ? fill : (fill.stops[0]?.color ?? '')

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
