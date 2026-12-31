// SPDX-License-Identifier: Apache-2.0
// Drag to reorder in auto layout, on the canvas (docs/spec/editors.md, Auto layout and
// breakpoints › Drag to reorder): the dragged child follows the pointer, the insertion line
// shows where it lands, the drop writes it in one undo step. Nothing changes while dragging.
import { editor } from '../../store/editorStore.svelte'
import { resolveKind } from '../../export/html/kind'
import { resolveLayout, type Resolved } from '../../layout/resolve'
import { isRtlDocument, physicalSides } from '../../layout/direction'
import type { GroupElement, Page } from '../../types'
import { startDrag } from '../../utils/drag'
import { autoLayoutOf, flowChildren, inAutoLayout, parentOf } from '../responsive/ops'
import { dropAbsolute, dropInFlow, dropOutOfFrame } from '../responsive/actions'
import { storedMeasure } from '../responsive/measure'
import { preview } from '../responsive/preview.svelte'
import { dropTarget, inside, type FlowBox, type FlowLine, type FlowSpec } from './flowDrag'

/** the insertion line shown while dragging (page px), drawn by the canvas */
export const flowMove = $state({ line: null as FlowLine | null })

/** the element a mind map's or a flowchart's branch would land under (docs/spec/diagrams.md, Moving
 * a branch), with the selection it is carried in: another selection puts it back */
let onto = $state.raw<{ selection: readonly string[]; id: string } | null>(null)
export const branchTarget = () => (onto?.selection === editor.selection ? onto.id : null)
export const showBranchTarget = (id: string | null) => {
  onto = id ? { selection: editor.selection, id } : null
}

type Rect = { x: number; y: number; width: number; height: number }
type Point = { x: number; y: number }

/** a child the drag reorders: alone in the selection and laid out by its parent here */
export const reordersOnDrag = (id: string): boolean =>
  editor.selection.length === 1 &&
  editor.selection[0] === id &&
  inAutoLayout(editor.page, id, preview.bp)

/**
 * A parent's flow (a group or the page) as laid out at the previewed width; `rtl`: its rows
 * run right to left (a right-to-left document)
 */
export function flowOf(
  page: Page,
  owner: GroupElement | Page,
  list: GroupElement['children'],
  boxes: Map<string, Resolved>,
  pageBox: Rect,
  rtl = false,
) {
  const al = autoLayoutOf(owner, preview.bp)
  const box: Rect = 'elements' in owner ? pageBox : (boxes.get(owner.id) ?? pageBox)
  if (!al) return { box, spec: null, kids: [] as FlowBox[] }
  const pad = physicalSides(al.padding, rtl)
  const spec: FlowSpec = {
    direction: al.direction,
    wrap: al.wrap,
    ...(rtl ? { rtl: true } : {}),
    gap: al.gap,
    content: {
      x: box.x + pad.l,
      y: box.y + pad.t,
      width: Math.max(0, box.width - pad.l - pad.r),
      height: Math.max(0, box.height - pad.t - pad.b),
    },
  }
  const kids = flowChildren(list, preview.bp).flatMap((el) => {
    const b = boxes.get(el.id)
    return b && !b.hidden ? [{ id: el.id, x: b.x, y: b.y, width: b.width, height: b.height }] : []
  })
  return { box, spec, kids }
}

/**
 * Starts the drag of `id` from a pointerdown (`reordersOnDrag(id)` holds). `root` holds the
 * drawn page; `onClick` runs when the pointer goes up without a drag.
 */
export function beginFlowMove(
  e: PointerEvent,
  id: string,
  ctx: {
    toPagePoint: (x: number, y: number) => Point
    root: HTMLElement
    onClick?: (ev: PointerEvent) => void
  },
) {
  const page = editor.page
  const hit = parentOf(page, id)
  if (!hit) return
  const kind = resolveKind(editor.doc)
  const rtl = isRtlDocument(editor.doc)
  const boxes =
    preview.layout?.boxes ??
    resolveLayout(page, editor.doc.width, storedMeasure, {
      designWidth: editor.doc.width,
      designHeight: editor.doc.height,
      kind: kind === 'app' ? 'app' : 'site',
      rtl,
    }).boxes
  const pageBox: Rect = {
    x: 0,
    y: 0,
    width: preview.width,
    height: preview.layout?.height ?? page.height ?? editor.doc.height,
  }
  const own = boxes.get(id)
  if (!own) return
  const here = flowOf(page, hit.parent, hit.list, boxes, pageBox, rtl)
  // out of the frame, into the frame's parent: desktop only
  const outer =
    preview.bp === 'desktop' && !('elements' in hit.parent) ? parentOf(page, hit.parent.id) : null
  const there = outer ? flowOf(page, outer.parent, outer.list, boxes, pageBox, rtl) : null
  let node: HTMLElement | null = null

  /** where a drop at `p` goes, and the line that shows it */
  const target = (p: Point, ev: PointerEvent, pdx: number, pdy: number) => {
    const moved: Rect = { x: own.x + pdx, y: own.y + pdy, width: own.width, height: own.height }
    if (ev.ctrlKey || ev.metaKey) {
      const b = here.box
      return {
        line: null,
        drop: () => dropAbsolute(id, { ...moved, x: moved.x - b.x, y: moved.y - b.y }),
      }
    }
    if (there && !inside(here.box, p)) {
      if (there.spec) {
        const t = dropTarget(there.kids, there.spec, p)
        return { line: t.line, drop: () => dropOutOfFrame(id, { index: t.index }) }
      }
      const b = 'elements' in outer!.parent ? { x: 0, y: 0 } : there.box
      return {
        line: null,
        drop: () => dropOutOfFrame(id, { box: { ...moved, x: moved.x - b.x, y: moved.y - b.y } }),
      }
    }
    const t = dropTarget(here.kids, here.spec!, p, id)
    return { line: t.line, drop: () => dropInFlow(id, t.index) }
  }

  const reset = () => {
    flowMove.line = null
    if (!node) return
    node.style.translate = ''
    node.style.willChange = ''
    node.style.opacity = ''
    node.style.pointerEvents = ''
    node = null
  }

  startDrag(e, {
    onStart: () => {
      node = ctx.root.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(id)}"]`)
      if (node) {
        // on its own compositor layer, the page under it is not redrawn at every step
        node.style.willChange = 'translate'
        node.style.opacity = '0.6'
        node.style.pointerEvents = 'none'
      }
    },
    onMove: (dx, dy, ev) => {
      const pdx = dx / editor.zoom
      const pdy = dy / editor.zoom
      if (node) node.style.translate = `${pdx}px ${pdy}px`
      flowMove.line = target(ctx.toPagePoint(ev.clientX, ev.clientY), ev, pdx, pdy).line
    },
    onEnd: (moved, ev) => {
      reset()
      if (!moved) return ctx.onClick?.(ev)
      if (ev.type !== 'pointerup') return
      const dx = (ev.clientX - e.clientX) / editor.zoom
      const dy = (ev.clientY - e.clientY) / editor.zoom
      target(ctx.toPagePoint(ev.clientX, ev.clientY), ev, dx, dy).drop()
    },
  })
}
