// SPDX-License-Identifier: Apache-2.0
// What the selection tools share (docs/spec/picture-editor.md, Selection tools): the mode a
// drag or outline starts in, the 45° snap and the dashed outline they draw over the canvas.
import type { Point } from '../../transform'
import type { View } from '../../view'
import { selectMode, type SelectMode } from '../../selection'
import type { ToolPointer } from '../context'

/** Shift at the start adds to the selection, Alt subtracts */
export const modeOf = (p: ToolPointer): SelectMode => selectMode({ shiftKey: p.shift, altKey: p.alt })

/** `to` moved onto the nearest multiple of 45° about `from` (projected, so it stays under the pointer) */
export function snap45(from: Point, to: Point): Point {
  const a = Math.round(Math.atan2(to[1] - from[1], to[0] - from[0]) / (Math.PI / 4)) * (Math.PI / 4)
  const ux = Math.cos(a)
  const uy = Math.sin(a)
  const d = (to[0] - from[0]) * ux + (to[1] - from[1]) * uy
  return [from[0] + ux * d, from[1] + uy * d]
}

/** whether two picture points are within `px` screen pixels of each other */
export const near = (view: View, a: Point, b: Point, px = 6) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]) * view.zoom <= px

/** a picture-space outline drawn as marching ants (black and white dashes), as the editor draws its own */
export function strokeOutline(c: CanvasRenderingContext2D, view: View, points: readonly Point[], closed = false) {
  if (points.length < 2) return
  c.beginPath()
  points.forEach(([x, y], i) => {
    const sx = view.x + x * view.zoom
    const sy = view.y + y * view.zoom
    if (i) c.lineTo(sx, sy)
    else c.moveTo(sx, sy)
  })
  if (closed) c.closePath()
  c.lineWidth = 1
  c.strokeStyle = '#000'
  c.setLineDash([4, 4])
  c.stroke()
  c.strokeStyle = '#fff'
  c.lineDashOffset = 4
  c.stroke()
}

/** small squares on the anchors of an outline (the first one is where a click closes it) */
export function markAnchors(c: CanvasRenderingContext2D, view: View, anchors: readonly Point[]) {
  c.setLineDash([])
  c.lineWidth = 1
  c.strokeStyle = '#000'
  c.fillStyle = '#fff'
  for (const [x, y] of anchors) {
    const sx = Math.round(view.x + x * view.zoom) + 0.5
    const sy = Math.round(view.y + y * view.zoom) + 0.5
    c.fillRect(sx - 3, sy - 3, 6, 6)
    c.strokeRect(sx - 3, sy - 3, 6, 6)
  }
}
