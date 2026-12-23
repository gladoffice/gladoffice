// SPDX-License-Identifier: Apache-2.0
// The Pen (docs/spec/image-editor.md, Full image editor › More selection tools): clicks
// add corner points, click-drag adds smooth points with handles (Alt while dragging breaks
// them); a click on the first point closes the path; Ctrl/⌘-drag moves a point or handle and
// Alt-drag a handle alone; Backspace or Ctrl/⌘+Z removes the last point while the path is
// drawn (Ctrl/⌘+Shift+Z puts it back); Escape ends the path open.
// The work path becomes a selection (Enter), a fill or a stroke in the foreground colour, or a
// shape layer (Make shape; Layer model › Shape layers).
import '../late/words'
import { capturePaintTarget } from '../editor/lock'
import { lateText } from '../late/strings.svelte'
import { Stroke } from '../stroke'
import type { Pending } from '../pending'
import { fillSelected, lassoMask, type SelectMode } from '../selection'
import type { Point } from '../transform'
import type { ToolFactory, ToolHandler, ToolPointer } from './context'
import { boxOf } from './paint/drag'
import { flattenPath, mirror, moveAnchor, moveHandle, type Anchor } from './pen/path'
import PenOptions from './pen/PenOptions.svelte'
import { PenState } from './pen/state.svelte'
import { markAnchors, near } from './select/outline'

export interface PenHandler extends ToolHandler {
  state: PenState
  /** the path's inside (an open path closed by a straight line) into the selection */
  makeSelection(mode: SelectMode): void
  /** the path's inside filled with the foreground on the active layer or mask, inside the selection */
  fill(): void
  /** the path drawn with the brush's size in the foreground, inside the selection */
  stroke(): void
  /** the path as a new shape layer: closed, filled with the foreground; open, stroked with the brush's size */
  makeShape(): Promise<void>
}

type Drag =
  | { kind: 'new'; anchor: Anchor; pulled: boolean }
  | { kind: 'close'; anchor: Anchor; pulled: boolean }
  | { kind: 'anchor'; anchor: Anchor }
  | { kind: 'handle'; anchor: Anchor; which: 'in' | 'out'; broken: boolean }

export const pen: ToolFactory = (ctx) => {
  const state = new PenState()
  /** whether clicks still add points to the path */
  let drawing = false
  let drag: Drag | null = null
  let pointer: Point | null = null
  /** the points removed while drawing, last first: Ctrl/⌘+Shift+Z puts them back */
  let removed: Anchor[] = []
  /** removes the last point, and the path with it when none is left */
  function back() {
    if (!state.path) return
    removed.push(state.path.anchors.pop()!)
    if (!state.path.anchors.length) {
      state.path = null
      drawing = false
    }
    changed()
  }

  const changed = () => {
    state.count = state.path?.anchors.length ?? 0
    ctx.draw()
  }

  /** the handle or point nearest the pointer within reach (handles only with `handlesOnly`) */
  function hit(p: ToolPointer, handlesOnly: boolean): Drag | null {
    let best: Drag | null = null
    let bestDistance = Infinity
    const consider = (q: Point, found: Drag) => {
      const d = Math.hypot(q[0] - p.x, q[1] - p.y)
      if (d < bestDistance && near(ctx.view, q, [p.x, p.y])) [best, bestDistance] = [found, d]
    }
    for (const anchor of state.path?.anchors ?? []) {
      if (!handlesOnly) consider([anchor.x, anchor.y], { kind: 'anchor', anchor })
      for (const which of ['in', 'out'] as const) {
        const h = anchor[which]
        if (h) consider(h, { kind: 'handle', anchor, which, broken: p.alt })
      }
    }
    return best
  }

  /** the path as a closed outline, or null with fewer than two points */
  const outline = (): Point[] | null =>
    state.path && state.path.anchors.length >= 2 ? flattenPath(state.path) : null

  const handler: PenHandler = {
    state,
    options: PenOptions,
    cursor: 'crosshair',
    down(p) {
      if (p.button !== 0) return
      if (p.mod || p.alt) {
        drag = hit(p, !p.mod)
        if (drag || p.mod) return
      }
      const path = state.path
      const first = path?.anchors[0]
      const corner = (): Anchor => ({ x: p.x, y: p.y, in: null, out: null, smooth: false })
      if (
        drawing &&
        path &&
        first &&
        path.anchors.length >= 2 &&
        near(ctx.view, [first.x, first.y], [p.x, p.y])
      ) {
        path.closed = true
        drawing = false
        drag = { kind: 'close', anchor: first, pulled: false }
      } else if (drawing && path) {
        const anchor = corner()
        path.anchors.push(anchor)
        removed = []
        drag = { kind: 'new', anchor, pulled: false }
      } else {
        removed = []
        const anchor = corner()
        state.path = { anchors: [anchor], closed: false }
        drawing = true
        drag = { kind: 'new', anchor, pulled: false }
      }
      changed()
    },
    move(p) {
      pointer = [p.x, p.y]
      if (!drag || !p.buttons) return ctx.draw()
      const { anchor } = drag
      const to: Point = [p.x, p.y]
      if (drag.kind === 'anchor') moveAnchor(anchor, p.x, p.y)
      else if (drag.kind === 'handle') moveHandle(anchor, drag.which, to, drag.broken)
      else {
        if (!drag.pulled && near(ctx.view, [anchor.x, anchor.y], to, 2)) return
        drag.pulled = true
        if (drag.kind === 'new') {
          // the drag pulls the out handle; the in handle mirrors it unless Alt breaks them
          anchor.out = to
          anchor.smooth = !p.alt
          if (!p.alt) anchor.in = mirror(anchor, to)
        } else if (anchor.out) moveHandle(anchor, 'in', mirror(anchor, to), p.alt)
        else anchor.in = mirror(anchor, to)
      }
      ctx.draw()
    },
    up() {
      drag = null
      ctx.draw()
    },
    key(e) {
      if (e.key === 'Enter' && outline()) {
        handler.makeSelection(e.shiftKey ? 'add' : e.altKey ? 'subtract' : 'replace')
        return true
      }
      const backspace = e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey
      if (!backspace || !drawing || !state.path) return false
      back()
      return true
    },
    pending(): Pending | null {
      const path = state.path
      if (!drawing || !path) return null
      return {
        undo: back,
        redo() {
          const anchor = removed.pop()
          if (anchor) path.anchors.push(anchor)
          changed()
        },
        canRedo: removed.length > 0,
      }
    },
    cancel() {
      drag = null
      if (!drawing) return false
      drawing = false
      changed()
      return true
    },
    deactivate() {
      drag = null
      drawing = false
      pointer = null
    },
    makeSelection(mode) {
      const points = outline()
      if (!points) return
      drawing = false
      const mask = lassoMask(ctx.doc.width, ctx.doc.height, points)
      const { geometry, selection } = ctx.doc
      void ctx.enqueue(() => {
        if (ctx.doc.geometry === geometry) ctx.select(mask, mode, 'pen', selection)
      })
      changed()
    },
    fill() {
      const points = outline()
      const { doc } = ctx
      if (!points) return
      const target = capturePaintTarget(ctx)
      const color = ctx.rgb('foreground')
      drawing = false
      const mask = lassoMask(doc.width, doc.height, points)
      if (doc.selection)
        for (let q = 0; q < mask.length; q++)
          mask[q] = Math.round((mask[q]! * doc.selection[q]!) / 255)
      void ctx.enqueue(() => {
        const layer = target()
        if (layer)
          doc.edit(
            'fillPath',
            (pixels) => fillSelected(pixels, mask, color),
            layer,
            boxOf(points, 1, doc.width, doc.height),
          )
      })
      changed()
    },
    stroke() {
      const points = outline()
      const { doc, brush } = ctx
      if (!points) return
      const target = doc.captureTarget()
      const options = {
        mode: 'brush' as const,
        size: brush.size,
        opacity: brush.opacity / 100,
        hardness: brush.hardness / 100,
        color: ctx.rgb('foreground'),
        mask: doc.selection,
      }
      drawing = false
      void ctx.enqueue(() => {
        const layer = target()
        if (!layer || doc.lockedLayer(layer)) return
        if (layer.kind) return ctx.notice(ctx.t('noPixels'))
        const edit = doc.begin('strokePath', layer)
        if (!edit) return
        const stroke = new Stroke(layer.pixels, edit, options)
        for (const [x, y] of points) stroke.to(x, y)
        doc.commit(edit)
      })
      changed()
    },
    async makeShape() {
      const path = state.path
      if (!path || path.anchors.length < 2) return
      const { doc, colors, brush } = ctx
      const lang = ctx.lang ?? 'en'
      const paths = [structuredClone({ anchors: path.anchors, closed: path.closed })]
      const { geometry } = doc
      drawing = false
      state.path = null
      changed()
      const restorePath = () => {
        if (!state.path) {
          state.path = path
          changed()
        }
      }
      const fill = path.closed ? colors.foreground : null
      const stroke = path.closed ? null : { color: colors.foreground, width: brush.size }
      await ctx
        .enqueue(async () => {
          const { addShapeLayer, numbered } = await import('../shape/layer')
          if (geometry !== doc.geometry) return restorePath()
          const name = numbered(doc, (n) =>
            lateText(lang, 'shapeLayerName', { shape: lateText(lang, 'shapeName'), n }),
          )
          addShapeLayer(
            doc,
            {
              geometry: { kind: 'path', paths },
              fill,
              stroke,
            },
            name,
            'makeShape',
          )
          ctx.recomposite()
        })
        .catch((error: Error) => {
          restorePath()
          ctx.notice(error.message)
        })
    },
    overlay(c) {
      const path = state.path
      if (!path) return
      const { view } = ctx
      const screen = ([x, y]: Point): Point => [view.x + x * view.zoom, view.y + y * view.zoom]
      const line = (points: readonly Point[]) => {
        c.beginPath()
        for (const q of points) c.lineTo(...screen(q))
      }
      // the path and, while drawing, the segment to the pointer: the picture's own black on white
      const last = path.anchors.at(-1)!
      const points = flattenPath(path)
      if (drawing && pointer && !drag) {
        const next: Anchor = { x: pointer[0], y: pointer[1], in: null, out: null, smooth: false }
        points.push(...flattenPath({ anchors: [last, next], closed: false }).slice(1))
      }
      c.setLineDash([])
      line(points)
      c.lineWidth = 3
      c.strokeStyle = '#fff'
      c.stroke()
      c.lineWidth = 1
      c.strokeStyle = '#000'
      c.stroke()
      // the handles: a line from the point and a small round end
      for (const a of path.anchors)
        for (const h of [a.in, a.out]) {
          if (!h) continue
          line([[a.x, a.y], h])
          c.stroke()
          const [hx, hy] = screen(h)
          c.beginPath()
          c.arc(hx, hy, 3, 0, Math.PI * 2)
          c.fillStyle = '#fff'
          c.fill()
          c.stroke()
        }
      markAnchors(
        c,
        view,
        path.anchors.map((a): Point => [a.x, a.y]),
      )
    },
  }
  return handler
}
