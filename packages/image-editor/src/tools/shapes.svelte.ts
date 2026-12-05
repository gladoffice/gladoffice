// SPDX-License-Identifier: Apache-2.0
// Shapes (docs/spec/image-editor.md, Paint tools › Shapes; Layer model › Shape layers): a drag
// makes a new shape layer with a rectangle, rounded rectangle, ellipse, polygon, star, line or
// arrow in the dragged box; Shift keeps the box square (a line or arrow: to multiples of 45°).
// With a shape layer active, the options show and change its fill, stroke and geometry.
import type { Step } from '../history'
import { lateText } from '../late/strings.svelte'
import { addShapeLayer, numbered, setShape } from '../shape/layer'
import { dragGeometry, outlines, type ShapeKind, type ShapeSource } from '../shape/model'
import type { ToolContext, ToolFactory, ToolHandler } from './context'
import ShapeOptions from './paint/ShapeOptions.svelte'
import { dragTool, snap45, square } from './paint/drag'

export type { ShapeKind }

export interface ShapeState {
  /** a fill, in `fillColor` (the foreground colour until one is picked) */
  fill: boolean
  fillColor: string | null
  /** a stroke inside the edge, in `strokeColor` */
  stroke: boolean
  strokeColor: string
  /** the stroke's width, or the line's and the arrow's, 1–100 px */
  width: number
  /** the rounded rectangle's corner radius */
  radius: number
  /** the polygon's sides, 3–12 */
  sides: number
  /** the star's points, 3–12 */
  points: number
}
export interface ShapeHandler extends ToolHandler {
  kind: ShapeKind
  state: ShapeState
  /** the active layer's shape, when a shape layer is active (its pixels the target) */
  active(): ShapeSource | null
  /** changes the options, and the active shape layer with them (one step a run of changes) */
  set(change: Partial<ShapeState>): void
}

/** whether the shape is a line (Width only, no Stroke) */
const isLine = (kind: ShapeKind) => kind === 'shapeLine' || kind === 'shapeArrow'

/** `src` with the options' change applied */
function changed(
  src: ShapeSource,
  c: Partial<ShapeState>,
  s: ShapeState,
  foreground: string,
): ShapeSource {
  const g = src.geometry
  let { fill, stroke } = src
  let geometry = g
  if (c.fillColor) fill = c.fillColor
  if (c.fill !== undefined) fill = c.fill ? (fill ?? s.fillColor ?? foreground) : null
  if (c.strokeColor) stroke = { width: stroke?.width ?? s.width, color: c.strokeColor }
  if (c.stroke !== undefined)
    stroke = c.stroke ? (stroke ?? { color: s.strokeColor, width: s.width }) : null
  if (c.width !== undefined) {
    if (g.kind === 'line' || g.kind === 'arrow') geometry = { ...g, width: c.width }
    else if (stroke) stroke = { ...stroke, width: c.width }
  }
  if (c.radius !== undefined && g.kind === 'rounded') geometry = { ...g, radius: c.radius }
  if (c.sides !== undefined && g.kind === 'polygon') geometry = { ...g, sides: c.sides }
  if (c.points !== undefined && g.kind === 'star') geometry = { ...g, points: c.points }
  return { geometry, fill, stroke }
}

/** the shape options, shared by the seven shapes of one editor */
const options = new WeakMap<ToolContext, ShapeState>()
/** the last option change's step, joined by the next one within a second */
const lastEdit = new WeakMap<ToolContext, { time: number; step: Step | null }>()

export function shape(kind: ShapeKind): ToolFactory {
  return (ctx): ShapeHandler => {
    let s = options.get(ctx)
    if (!s) {
      const made = $state<ShapeState>({
        fill: true,
        fillColor: null,
        stroke: false,
        strokeColor: '#000000',
        width: 4,
        radius: 16,
        sides: 5,
        points: 5,
      })
      options.set(ctx, (s = made))
    }
    const state = s
    const geometryOf = (a: [number, number], b: [number, number]) => dragGeometry(kind, state, a, b)
    const handler: ShapeHandler = {
      kind,
      state,
      options: ShapeOptions,
      active() {
        const { doc } = ctx
        const layer = doc.layers[doc.active]
        return doc.target === 'pixels' && layer?.shape ? layer.shape : null
      },
      set(change) {
        if (change.fillColor) change = { ...change, fill: true }
        if (change.strokeColor) change = { ...change, stroke: true }
        const current = handler.active()
        Object.assign(state, change)
        if (!current) return
        const { doc } = ctx
        const target = doc.captureTarget()
        const settings = { ...state }
        const foreground = ctx.colors.foreground
        void ctx.enqueue(() => {
          const layer = target()
          if (!layer?.shape) return
          const now = performance.now()
          const last = lastEdit.get(ctx)
          const join = last && now - last.time < 1000 ? last.step : null
          const step = setShape(
            doc,
            layer,
            changed(layer.shape, change, settings, foreground),
            'editShape',
            join,
          )
          lastEdit.set(ctx, { time: performance.now(), step })
          ctx.recomposite()
        })
      },
      ...dragTool(ctx, {
        end: (a, b, shift) => (!shift ? b : isLine(kind) ? snap45(a, b) : square(a, b)),
        outline: (a, b) => {
          const g = geometryOf(a, b)
          return g ? outlines(g)[0]!.points : []
        },
        closed: true,
        done: (a, b) => {
          const geometry = geometryOf(a, b)
          if (!geometry) return
          const { doc } = ctx
          const line = isLine(kind)
          const source: ShapeSource = {
            geometry,
            fill: state.fill ? (state.fillColor ?? ctx.colors.foreground) : null,
            stroke: state.stroke && !line ? { color: state.strokeColor, width: state.width } : null,
          }
          const name = numbered(doc, (n) =>
            lateText(ctx.lang ?? 'en', 'shapeLayerName', { shape: ctx.t(kind), n }),
          )
          addShapeLayer(doc, source, name, kind)
          ctx.recomposite()
        },
      }),
    }
    return handler
  }
}
