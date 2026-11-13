// SPDX-License-Identifier: Apache-2.0
// Polygonal lasso (docs/spec/picture-editor.md, Selection tools): each click adds a corner and
// a line follows the pointer (Shift: multiples of 45°); Backspace removes the last corner; a
// double-click, Enter or a click on the first corner closes the outline; Escape drops it.
import { lassoMask, type SelectMode } from '../selection'
import type { Point } from '../transform'
import type { ToolFactory, ToolHandler, ToolPointer } from './context'
import Hint from './select/Hint.svelte'
import { markAnchors, modeOf, near, snap45, strokeOutline } from './select/outline'
import { isUndoKey } from '../keys'

export const polygonLasso: ToolFactory = (ctx) => {
  let outline: { mode: SelectMode; corners: Point[]; pointer: Point } | null = null
  const at = (p: ToolPointer): Point => {
    const last = outline!.corners.at(-1)!
    return p.shift ? snap45(last, [p.x, p.y]) : [p.x, p.y]
  }
  /** the outline into the selection (fewer than three corners: nothing) */
  const close = () => {
    if (!outline) return false
    const { mode, corners } = outline
    outline = null
    if (corners.length >= 3) ctx.select(lassoMask(ctx.doc.width, ctx.doc.height, corners), mode)
    ctx.draw()
    return true
  }
  const handler: ToolHandler & { hint: 'polygonHint' } = {
    hint: 'polygonHint',
    options: Hint,
    cursor: 'crosshair',
    down(p) {
      if (!outline) {
        outline = { mode: modeOf(p), corners: [[p.x, p.y]], pointer: [p.x, p.y] }
        return ctx.draw()
      }
      const { corners } = outline
      if (p.clicks >= 2 || (corners.length >= 3 && near(ctx.view, corners[0]!, [p.x, p.y]))) return void close()
      corners.push(at(p))
      ctx.draw()
    },
    move(p) {
      if (!outline) return
      outline.pointer = at(p)
      ctx.draw()
    },
    up() {},
    key(e) {
      if (!outline || (e.key !== 'Backspace' && !isUndoKey(e))) return false
      outline.corners.pop()
      if (!outline.corners.length) outline = null
      ctx.draw()
      return true
    },
    commit: close,
    cancel() {
      const had = Boolean(outline)
      outline = null
      return had
    },
    overlay(c) {
      if (!outline) return
      strokeOutline(c, ctx.view, [...outline.corners, outline.pointer])
      markAnchors(c, ctx.view, outline.corners.slice(0, 1))
    },
  }
  return handler
}
