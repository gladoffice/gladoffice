// SPDX-License-Identifier: Apache-2.0
// Ellipse select (docs/spec/image-editor.md, Selection tools): dragging draws an ellipse in
// the dragged box, Shift while dragging keeps a circle, a click without a drag deselects.
import type { SelectMode } from '../selection'
import { ellipseMask } from '../selection-shapes'
import type { Point } from '../transform'
import type { ToolFactory, ToolHandler } from './context'
import Hint from './select/Hint.svelte'
import { modeOf, near, strokeOutline } from './select/outline'

export const ellipse: ToolFactory = (ctx) => {
  let drag: { mode: SelectMode; from: Point; to: Point; circle: boolean } | null = null
  /** the dragged box's far corner; a circle takes the larger side */
  const corner = ({ from, to, circle }: NonNullable<typeof drag>): Point => {
    if (!circle) return to
    const side = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]))
    return [
      from[0] + Math.sign(to[0] - from[0] || 1) * side,
      from[1] + Math.sign(to[1] - from[1] || 1) * side,
    ]
  }
  const handler: ToolHandler & { hint: 'selectHint' } = {
    hint: 'selectHint',
    options: Hint,
    cursor: 'crosshair',
    down(p) {
      drag = { mode: modeOf(p), from: [p.x, p.y], to: [p.x, p.y], circle: false }
    },
    move(p) {
      if (!drag || !p.buttons) return
      drag.to = [p.x, p.y]
      drag.circle = p.shift
      ctx.draw()
    },
    up(p) {
      if (!drag) return
      const d = drag
      drag = null
      d.to = [p.x, p.y]
      d.circle = p.shift
      const [bx, by] = corner(d)
      if (near(ctx.view, d.from, [bx, by], 3)) {
        if (d.mode === 'replace') ctx.setSelection(null)
      } else
        ctx.select(ellipseMask(ctx.doc.width, ctx.doc.height, d.from[0], d.from[1], bx, by), d.mode)
      ctx.draw()
    },
    cancel() {
      const had = Boolean(drag)
      drag = null
      return had
    },
    overlay(c) {
      if (!drag) return
      const [ax, ay] = drag.from
      const [bx, by] = corner(drag)
      const n = 64
      const points: Point[] = []
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2
        points.push([
          (ax + bx) / 2 + (Math.abs(bx - ax) / 2) * Math.cos(a),
          (ay + by) / 2 + (Math.abs(by - ay) / 2) * Math.sin(a),
        ])
      }
      strokeOutline(c, ctx.view, points, true)
    },
  }
  return handler
}
