// SPDX-License-Identifier: Apache-2.0
/**
 * Adjustment handles (docs/spec/parity/slides-replacement.md, row 175): PowerPoint's
 * yellow handles on shapes with a parameter, such as a rounded rectangle's corner or an
 * arrow's head. The values are PowerPoint's own (`a:avLst`, 1/100000 units, the
 * preset's formulas in ECMA-376 presetShapeDefinitions.xml), so they round-trip as the
 * preset with its adjustments. Geometry is worked in px and returned in the shape's
 * 0–100 view box.
 */

import { presetDrawing, presetHandles, presetMove, presetTextRect } from './ooxml-geometry'
import { OOXML_SHAPES } from './ooxml-shapes'

interface AdjustHandle {
  /** the adjustment this handle sets */
  name: string
  /** where it sits, in the 0–100 view box */
  x: number
  y: number
}

interface Adjustable {
  /** the OOXML preset it saves as */
  preset: string
  /** each adjustment's default */
  defaults: Record<string, number>
  /** what the library shape draws with no `adjust` at all, where that is not the preset's
   * default (the rounded rectangle: 12 % of the shorter side, not PowerPoint's 16.667 %) */
  plain?: Record<string, number>
  path(a: Record<string, number>, w: number, h: number): string
  handles(a: Record<string, number>, w: number, h: number): AdjustHandle[]
  /** the value an adjustment takes with its handle dragged to (x, y) px */
  set?(name: string, x: number, y: number, w: number, h: number): number
  /** the adjustments a handle (named by its first adjustment) dragged to (x, y) px sets */
  move?(
    name: string,
    x: number,
    y: number,
    w: number,
    h: number,
    a: Record<string, number>,
  ): Record<string, number>
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const r2 = (v: number) => Math.round(v * 100) / 100

/** px points as a path in the view box */
function poly(points: Array<[number, number]>, w: number, h: number): string {
  return (
    points
      .map(([x, y], i) => `${i ? 'L' : 'M'}${r2((x / w) * 100)} ${r2((y / h) * 100)}`)
      .join('') + 'Z'
  )
}
const at = (name: string, x: number, y: number, w: number, h: number): AdjustHandle => ({
  name,
  x: (x / w) * 100,
  y: (y / h) * 100,
})

/**
 * A plain rounded rectangle's corner (docs/spec/editors.md, Rounded corners stay circular):
 * PowerPoint's roundRect `adj`, a circular radius of 12 % of the shorter side.
 */
export const ROUNDED_RECT_ADJ = 12000

export const ADJUSTABLE: Record<string, Adjustable> = {
  'rounded-rect': {
    preset: 'roundRect',
    defaults: { adj: 16667 },
    plain: { adj: ROUNDED_RECT_ADJ },
    path(a, w, h) {
      const r = (Math.min(w, h) * clamp(a.adj!, 0, 50000)) / 100000
      const rx = r2((r / w) * 100)
      const ry = r2((r / h) * 100)
      const x2 = r2(100 - rx)
      const y2 = r2(100 - ry)
      return (
        `M${rx} 0H${x2}A${rx} ${ry} 0 0 1 100 ${ry}V${y2}A${rx} ${ry} 0 0 1 ${x2} 100` +
        `H${rx}A${rx} ${ry} 0 0 1 0 ${y2}V${ry}A${rx} ${ry} 0 0 1 ${rx} 0Z`
      )
    },
    handles: (a, w, h) => [at('adj', (Math.min(w, h) * a.adj!) / 100000, 0, w, h)],
    set: (_n, x, _y, w, h) => clamp((x / Math.min(w, h)) * 100000, 0, 50000),
  },
  triangle: {
    preset: 'triangle',
    defaults: { adj: 50000 },
    path: (a, w, h) =>
      poly(
        [
          [0, h],
          [(w * a.adj!) / 100000, 0],
          [w, h],
        ],
        w,
        h,
      ),
    handles: (a, w, h) => [at('adj', (w * a.adj!) / 100000, 0, w, h)],
    set: (_n, x, _y, w) => clamp((x / w) * 100000, 0, 100000),
  },
  parallelogram: {
    preset: 'parallelogram',
    defaults: { adj: 25000 },
    path(a, w, h) {
      const x2 = (Math.min(w, h) * a.adj!) / 100000
      return poly(
        [
          [0, h],
          [x2, 0],
          [w, 0],
          [w - x2, h],
        ],
        w,
        h,
      )
    },
    handles: (a, w, h) => [at('adj', (Math.min(w, h) * a.adj!) / 100000, 0, w, h)],
    set: (_n, x, _y, w, h) =>
      clamp((x / Math.min(w, h)) * 100000, 0, (100000 * w) / Math.min(w, h)),
  },
  trapezoid: {
    preset: 'trapezoid',
    defaults: { adj: 25000 },
    path(a, w, h) {
      const x2 = (Math.min(w, h) * a.adj!) / 100000
      return poly(
        [
          [0, h],
          [x2, 0],
          [w - x2, 0],
          [w, h],
        ],
        w,
        h,
      )
    },
    handles: (a, w, h) => [at('adj', (Math.min(w, h) * a.adj!) / 100000, 0, w, h)],
    set: (_n, x, _y, w, h) => clamp((x / Math.min(w, h)) * 100000, 0, (50000 * w) / Math.min(w, h)),
  },
  'chevron-right': {
    preset: 'chevron',
    defaults: { adj: 50000 },
    path(a, w, h) {
      const x1 = (Math.min(w, h) * a.adj!) / 100000
      return poly(
        [
          [0, 0],
          [w - x1, 0],
          [w, h / 2],
          [w - x1, h],
          [0, h],
          [x1, h / 2],
        ],
        w,
        h,
      )
    },
    handles: (a, w, h) => [at('adj', w - (Math.min(w, h) * a.adj!) / 100000, 0, w, h)],
    set: (_n, x, _y, w, h) =>
      clamp(((w - x) / Math.min(w, h)) * 100000, 0, (100000 * w) / Math.min(w, h)),
  },
  'arrow-right': {
    preset: 'rightArrow',
    defaults: { adj1: 50000, adj2: 50000 },
    path(a, w, h) {
      const dy = (h * a.adj1!) / 200000
      const x1 = w - (Math.min(w, h) * a.adj2!) / 100000
      return poly(
        [
          [0, h / 2 - dy],
          [x1, h / 2 - dy],
          [x1, 0],
          [w, h / 2],
          [x1, h],
          [x1, h / 2 + dy],
          [0, h / 2 + dy],
        ],
        w,
        h,
      )
    },
    handles: (a, w, h) => [
      at('adj1', 0, h / 2 - (h * a.adj1!) / 200000, w, h),
      at('adj2', w - (Math.min(w, h) * a.adj2!) / 100000, 0, w, h),
    ],
    set: (name, x, y, w, h) =>
      name === 'adj1'
        ? clamp(((h / 2 - y) * 200000) / h, 0, 100000)
        : clamp(((w - x) / Math.min(w, h)) * 100000, 0, (100000 * w) / Math.min(w, h)),
  },
  'arrow-left': {
    preset: 'leftArrow',
    defaults: { adj1: 50000, adj2: 50000 },
    path(a, w, h) {
      const dy = (h * a.adj1!) / 200000
      const x1 = (Math.min(w, h) * a.adj2!) / 100000
      return poly(
        [
          [w, h / 2 - dy],
          [x1, h / 2 - dy],
          [x1, 0],
          [0, h / 2],
          [x1, h],
          [x1, h / 2 + dy],
          [w, h / 2 + dy],
        ],
        w,
        h,
      )
    },
    handles: (a, w, h) => [
      at('adj1', w, h / 2 - (h * a.adj1!) / 200000, w, h),
      at('adj2', (Math.min(w, h) * a.adj2!) / 100000, 0, w, h),
    ],
    set: (name, x, y, w, h) =>
      name === 'adj1'
        ? clamp(((h / 2 - y) * 200000) / h, 0, 100000)
        : clamp((x / Math.min(w, h)) * 100000, 0, (100000 * w) / Math.min(w, h)),
  },
  ring: {
    preset: 'donut',
    defaults: { adj: 25000 },
    path(a, w, h) {
      const dr = (Math.min(w, h) * a.adj!) / 100000
      const ix = r2((dr / w) * 100)
      const iy = r2((dr / h) * 100)
      const rx = r2(50 - ix)
      const ry = r2(50 - iy)
      return (
        'M0 50A50 50 0 1 1 100 50A50 50 0 1 1 0 50Z' +
        `M${ix} 50A${rx} ${ry} 0 1 0 ${r2(100 - ix)} 50A${rx} ${ry} 0 1 0 ${ix} 50Z`
      )
    },
    handles: (a, w, h) => [at('adj', (Math.min(w, h) * a.adj!) / 100000, h / 2, w, h)],
    set: (_n, x, _y, w, h) => clamp((x / Math.min(w, h)) * 100000, 0, 50000),
  },
}

// every other preset with adjustments: its handles from its ECMA-376 definition
const written = new Set(Object.values(ADJUSTABLE).map((a) => a.preset))
for (const [preset, def] of Object.entries(OOXML_SHAPES)) {
  if (!def.av || written.has(preset)) continue
  const index = (name: string, w: number, h: number, a: Record<string, number>) =>
    presetHandles(def, w, h, a).findIndex((hd) => hd.refs[0] === name)
  ADJUSTABLE[`prst:${preset}`] = {
    preset,
    defaults: { ...def.av },
    path: (a, w, h) => presetDrawing(def, w, h, a).d,
    handles: (a, w, h) =>
      presetHandles(def, w, h, a).map((hd) => at(hd.refs[0]!, hd.x, hd.y, w, h)),
    move: (name, x, y, w, h, a) => presetMove(def, index(name, w, h, a), x, y, w, h, a),
  }
}

/** A shape's adjustments: its own values over the preset's defaults. */
export function adjustmentsOf(
  shapeId: string,
  adjust: Record<string, number> | undefined,
): Record<string, number> | null {
  const def = ADJUSTABLE[shapeId]
  if (!def) return null
  return adjust ? { ...def.defaults, ...adjust } : { ...def.defaults, ...def.plain }
}

/**
 * The circular corner radius in px a `rounded-rect` draws at width × height: its `adjust`
 * when it has one, else 12 % of the shorter side. The one radius every renderer and
 * export uses (canvas, masks, layout frames, hover fills, PowerPoint, HTML).
 */
export function roundedRectRadius(
  width: number,
  height: number,
  el?: { adjust?: Record<string, number> },
): number {
  const adj = adjustmentsOf('rounded-rect', el?.adjust)!.adj!
  return (Math.max(0, Math.min(width, height)) * clamp(adj, 0, 50000)) / 100000
}

/** The part of a PowerPoint preset's box its text is laid out in, in px of the box. */
export function textRectOf(
  preset: string,
  width: number,
  height: number,
  adjust?: Record<string, number>,
) {
  const def = OOXML_SHAPES[preset]
  return def?.rect ? presetTextRect(def, width, height, adjust) : undefined
}

/** The library shape for an OOXML preset that has adjustment handles here. */
export function adjustableFor(preset: string): string | undefined {
  return Object.keys(ADJUSTABLE).find((id) => ADJUSTABLE[id]!.preset === preset)
}
