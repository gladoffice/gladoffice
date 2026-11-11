// SPDX-License-Identifier: Apache-2.0
// The drag the gradient and the shapes share (docs/spec/picture-editor.md, Paint tools): from
// a start point to an end point, Shift keeping it square or to multiples of 45°, a dashed
// outline over the canvas while dragging, and one result on release.
import type { ToolContext, ToolHandler } from '../context'

export type Point = [number, number]

/** b turned about a to the nearest multiple of 45°, at the same distance */
export function snap45([ax, ay]: Point, [bx, by]: Point): Point {
  const len = Math.hypot(bx - ax, by - ay)
  const angle = Math.round(Math.atan2(by - ay, bx - ax) / (Math.PI / 4)) * (Math.PI / 4)
  return [ax + Math.cos(angle) * len, ay + Math.sin(angle) * len]
}

/** b moved so that a and b span a square (the longer side) */
export function square([ax, ay]: Point, [bx, by]: Point): Point {
  const side = Math.max(Math.abs(bx - ax), Math.abs(by - ay))
  return [ax + Math.sign(bx - ax || 1) * side, ay + Math.sign(by - ay || 1) * side]
}

/**
 * A drag tool's pointer handling: `end` applies Shift to the end point, `outline` is what the
 * overlay draws for the drag (closed or not), `done` gets the two ends on release.
 */
export function dragTool(
  ctx: ToolContext,
  o: {
    end: (a: Point, b: Point, shift: boolean) => Point
    outline: (a: Point, b: Point) => Point[]
    closed: boolean
    done: (a: Point, b: Point) => void
  },
): Pick<ToolHandler, 'down' | 'move' | 'up' | 'cancel' | 'overlay' | 'cursor'> {
  let drag: { a: Point; b: Point } | null = null
  const to = (x: number, y: number, shift: boolean) => {
    drag!.b = o.end(drag!.a, [x, y], shift)
    ctx.draw()
  }
  return {
    cursor: 'crosshair',
    down(p) {
      drag = { a: [p.x, p.y], b: [p.x, p.y] }
    },
    move(p) {
      if (drag && p.buttons) to(p.x, p.y, p.shift)
    },
    up(p) {
      if (!drag) return
      to(p.x, p.y, p.shift)
      const { a, b } = drag
      drag = null
      o.done(a, b)
    },
    cancel() {
      if (!drag) return false
      drag = null
      ctx.draw()
      return true
    },
    overlay(c) {
      const points = drag ? o.outline(drag.a, drag.b) : []
      if (points.length < 2) return
      const { zoom, x, y } = ctx.view
      c.beginPath()
      for (const [px, py] of points) c.lineTo(x + px * zoom, y + py * zoom)
      if (o.closed) c.closePath()
      // the picture's own black and white, as the marquee's outline
      c.lineWidth = 1
      c.strokeStyle = '#000'
      c.setLineDash([4, 4])
      c.stroke()
      c.strokeStyle = '#fff'
      c.lineDashOffset = 4
      c.stroke()
    },
  }
}

/** the box [x0, y0, x1, y1) round some points, grown by `pad`, in whole pixels inside the picture */
export function boxOf(points: readonly Point[], pad: number, width: number, height: number): number[] {
  const xs = points.map((q) => q[0])
  const ys = points.map((q) => q[1])
  return [
    Math.max(0, Math.floor(Math.min(...xs) - pad)),
    Math.max(0, Math.floor(Math.min(...ys) - pad)),
    Math.min(width, Math.ceil(Math.max(...xs) + pad)),
    Math.min(height, Math.ceil(Math.max(...ys) + pad)),
  ]
}
