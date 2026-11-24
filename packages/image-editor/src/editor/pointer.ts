// SPDX-License-Identifier: Apache-2.0
// The image editor's pointer, touch and wheel input on the canvas (docs/spec/image-editor.md,
// Code layout).
import { Smoother, Stroke } from '../paint'
import { lassoMask, rectMask, selectByColor, selectMode } from '../selection'
import type { ToolPointer } from '../tools/context'
import { edgeHandles, insideQuad, moveEdge, scale, type Point, type Quad } from '../transform'
import { handleReach, pinch, step, toPicture, zoomAbout, type Fingers } from '../view'
import { contentAwareFill, finishPatch } from './actions'
import { draw, marqueeQuad, recomposite } from './canvas'
import { refusesLocked } from './lock'
import { closePopups } from './popups'
import { deselect, endPress, insideSelection, select } from './select'
import type { EditorState } from './state.svelte'
import { commitText, textClick } from './text.svelte'
import { choose, selectLayer } from './commands'
import { cancelTransform, commitTransform, layerAt, renderTransform, startTransform } from './transform'

function fingers(ed: EditorState): Fingers {
  const [[ax, ay], [bx, by]] = [...ed.touches.values()] as [[number, number], [number, number]]
  return { x: (ax + bx) / 2, y: (ay + by) / 2, d: Math.hypot(bx - ax, by - ay) }
}
/** a second finger: what the first one started (a stroke, an outline, a drag) is dropped */
export function dropGesture(ed: EditorState) {
  if (ed.stroke) {
    ed.stroke.edit.finish()?.undo()
    ed.stroke = null
    recomposite(ed)
  }
  if (ed.pointerTool) {
    ed.pointerTool.cancel?.()
    ed.pointerTool = null
  }
  if (ed.grab && ed.moving) {
    ed.moving = { ...ed.moving, quad: ed.grab.quad }
    renderTransform(ed)
  }
  ed.grab = null
  ed.marquee = null
  ed.lasso = null
  ed.patchDrag = null
  ed.pan = null
  draw(ed)
}

function local(ed: EditorState, e: PointerEvent | WheelEvent | MouseEvent): [number, number] {
  const r = ed.canvas!.getBoundingClientRect()
  return [e.clientX - r.left, e.clientY - r.top]
}
const pressureOf = (e: PointerEvent) => (e.pointerType === 'pen' ? e.pressure : 1)
function pointerOf(ed: EditorState, e: PointerEvent, clicks = 0): ToolPointer {
  const [sx, sy] = local(ed, e)
  const [x, y] = toPicture(ed.view, sx, sy)
  const coalesced = e.type === 'pointermove' ? (e.getCoalescedEvents?.() ?? []) : []
  const points = (coalesced.length ? coalesced : [e]).map((ev) => {
    const [px, py] = toPicture(ed.view, ...local(ed, ev))
    return { x: px, y: py, pressure: pressureOf(ev) }
  })
  return {
    x,
    y,
    sx,
    sy,
    pressure: pressureOf(e),
    pointerType: e.pointerType,
    button: e.button,
    buttons: e.buttons,
    shift: e.shiftKey,
    alt: e.altKey,
    mod: e.ctrlKey || e.metaKey,
    clicks,
    points,
  }
}

/** the colour under the pointer, from the visible picture, into the foreground (or background) */
function pick(ed: EditorState, px: number, py: number, which: 'foreground' | 'background' = 'foreground') {
  const x = Math.floor(px)
  const y = Math.floor(py)
  if (x < 0 || y < 0 || x >= ed.doc.width || y >= ed.doc.height) return
  const d = ed.compositeCtx.getImageData(x, y, 1, 1).data
  ed.colors[which] = `#${[d[0]!, d[1]!, d[2]!].map((c) => c.toString(16).padStart(2, '0')).join('')}`
}

export function refreshCursor(ed: EditorState) {
  const { pan, held, tool, altDown, busy, handler } = ed
  ed.cursor =
    pan || held === 'hand' || (!held && tool === 'hand')
      ? 'grab'
      : held === 'zoom' || tool === 'zoomTool'
        ? altDown !== (!held && ed.zoomOut)
          ? 'zoom-out'
          : 'zoom-in'
        : busy
          ? 'progress'
          : typeof handler?.cursor === 'function'
            ? handler.cursor()
            : !handler && tool === 'move'
              ? moveCursor(ed)
              : (handler?.cursor ?? 'crosshair')
}
/** the Move tool: a resize cursor over a handle of its frame (by the handle's side), else move */
function moveCursor(ed: EditorState): string {
  const { moving, pointer } = ed
  if (!moving?.framed || !pointer) return 'move'
  const { corner, edge } = moveHit(ed, pointer[0], pointer[1])
  const handle = corner >= 0 ? moving.quad[corner] : edge >= 0 ? edgeHandles(moving.quad)[edge] : undefined
  if (!handle) return 'move'
  const cx = moving.quad.reduce((sum, [x]) => sum + x, 0) / 4
  const cy = moving.quad.reduce((sum, [, y]) => sum + y, 0) / 4
  const eighth = Math.round(Math.atan2(handle[1] - cy, handle[0] - cx) / (Math.PI / 4))
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((eighth % 4) + 4) % 4]!
}

export function onPointerDown(ed: EditorState, e: PointerEvent) {
  const { doc, canvas, brush } = ed
  if (ed.busy || ed.dialog || !canvas) return
  // a press on the canvas starts the picture as it is: the start card goes
  ed.starting = false
  try {
    canvas.setPointerCapture(e.pointerId)
  } catch {
    // not an active pointer (a synthetic event)
  }
  closePopups(ed)
  if (e.button === 0) ed.pressing = true
  const [sx, sy] = local(ed, e)
  // touch: a second finger pinches and pans (docs/spec/image-editor.md, Zoom and pan)
  if (e.pointerType === 'touch') {
    ed.touches.set(e.pointerId, [sx, sy])
    if (ed.pinching) return
    if (ed.touches.size === 2) {
      dropGesture(ed)
      ed.pinching = { ...fingers(ed), view: ed.view }
      return
    }
  }
  const [px, py] = toPicture(ed.view, sx, sy)
  const now = performance.now()
  const { lastDown } = ed
  const clicks =
    now - lastDown.time < 400 && Math.hypot(sx - lastDown.x, sy - lastDown.y) < 6 ? lastDown.clicks + 1 : 1
  ed.lastDown = { time: now, x: sx, y: sy, clicks }
  const using = ed.held ?? ed.tool
  if (e.button === 1 || using === 'hand') {
    e.preventDefault()
    ed.pan = { x: sx, y: sy, vx: ed.view.x, vy: ed.view.y }
    refreshCursor(ed)
    return
  }
  if (e.button !== 0) return
  if (ed.text) commitText(ed)
  if (using === 'zoom' || using === 'zoomTool') {
    // the Zoom tool's Zoom out mode swaps a click and Alt-click; Ctrl+Space held zooms in
    const out = e.altKey !== (using === 'zoomTool' && ed.zoomOut)
    ed.view = zoomAbout(ed.view, step(ed.view.zoom, out ? -1 : 1), sx, sy)
    return
  }
  // Move: a double-click on a text's lettering opens its box with the Text tool, and the
  // Move tool comes back when it closes (Tools › Move, Double-click on a text)
  if (ed.tool === 'move' && !ed.moving && !ed.handler && !ed.mode && clicks === 2) {
    const hit = layerAt(doc, px, py)
    if (hit >= 0 && doc.layers[hit]!.text) {
      e.preventDefault()
      return void editTextFromMove(ed, hit, px, py)
    }
  }
  // Move without a selection: the layer under the pointer becomes the active one and the
  // same drag moves it (Auto-select); Ctrl/⌘ moves the active layer instead;
  // a locked layer picked so is refused below
  if (ed.tool === 'move' && !ed.moving && !doc.selection && !(e.ctrlKey || e.metaKey)) {
    const hit = layerAt(doc, px, py)
    if (hit >= 0 && (hit !== doc.active || doc.target !== 'pixels')) selectLayer(ed, hit)
  }
  if (refusesLocked(ed, e.altKey)) return
  if (ed.handler) {
    ed.pointerTool = ed.handler
    ed.handler.down(pointerOf(ed, e, clicks))
    return
  }
  const { tool } = ed
  if (tool === 'picker') return pick(ed, px, py, e.altKey ? 'background' : 'foreground')
  if (e.altKey && (tool === 'brush' || tool === 'eraser')) return pick(ed, px, py)
  if (doc.layer.kind && ['brush', 'eraser', 'smudge', 'move'].includes(tool)) {
    ed.notice = ed.t('noPixels')
    return
  }
  if (tool === 'brush' || tool === 'eraser' || tool === 'smudge') {
    const edit = doc.begin(tool)
    const s = new Stroke(doc.layer.pixels, edit, {
      mode: tool,
      size: brush.size,
      opacity: brush.opacity / 100,
      hardness: brush.hardness / 100,
      color: ed.ctx.rgb('foreground'),
      strength: brush.strength / 100,
      mask: doc.selection,
    })
    ed.stroke = { stroke: s, edit, smoother: new Smoother(brush.smoothing / 100, ed.view.zoom) }
    const [x, y] = ed.stroke.smoother.push(px, py)
    s.to(x, y, pressureOf(e))
    recomposite(ed, s.box)
    return
  }
  const mode = selectMode(e)
  if (tool === 'patch' && mode === 'replace' && insideSelection(ed, px, py)) {
    ed.patchDrag = { from: [px, py], d: [0, 0] }
    return
  }
  if (tool === 'lasso' || tool === 'patch' || tool === 'contentAwareFill') {
    ed.lasso = { mode, points: [[px, py]] }
    return
  }
  if (tool === 'selectRect') {
    ed.marquee = { mode, from: [px, py], to: [px, py] }
    ed.squareMarquee = false
    return
  }
  if (tool === 'selectColor') return select(ed, selectByColor(doc.layer.pixels, px, py, ed.tolerance, ed.contiguous), mode)
  if (tool === 'text') {
    // keep the focus from moving to the canvas, which would close the new text box
    e.preventDefault()
    return void textClick(ed, px, py)
  }
  if (tool === 'move') {
    if (ed.moving?.framed) {
      // a click outside the free transform's frame applies it
      const { corner, edge } = moveHit(ed, px, py)
      if (corner < 0 && edge < 0 && !insideQuad(ed.moving.quad, px, py)) {
        commitTransform(ed)
        return draw(ed)
      }
    } else if (!ed.moving) startTransform(ed, 'move', false, e.altKey)
    if (!ed.moving) return
    const { corner, edge } = moveHit(ed, px, py)
    ed.grab = {
      corner,
      edge,
      from: [px, py],
      quad: ed.moving.quad.map((c) => [...c]) as Quad,
      shift: e.shiftKey,
      // Alt-drag without a selection moves a duplicate, made once the pointer moves
      duplicate: e.altKey && !ed.moving.framed && !doc.selection,
    }
  }
}

/** the Move tool's double-click on text layer `i`: the Text tool opens its box */
async function editTextFromMove(ed: EditorState, i: number, px: number, py: number) {
  if (i !== ed.doc.active || ed.doc.target !== 'pixels') selectLayer(ed, i)
  await choose(ed, 'text')
  if (ed.tool !== 'text') return
  ed.backToMove = true
  await textClick(ed, px, py)
}

/** the drag's offset; Shift keeps it horizontal, vertical or at 45° (the nearest of the eight directions) */
function dragOffset(dx: number, dy: number, shift: boolean): [number, number] {
  if (!shift || (!dx && !dy)) return [dx, dy]
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  const d = dx * Math.cos(a) + dy * Math.sin(a)
  return [Math.round(d * Math.cos(a) * 1e6) / 1e6, Math.round(d * Math.sin(a) * 1e6) / 1e6]
}

/** an Alt-drag's first move: the layer is duplicated and the drag goes on with the copy, its move joining the duplicate's step */
function duplicateForMove(ed: EditorState) {
  cancelTransform(ed)
  ed.doc.duplicateLayer()
  const join = ed.doc.history.last ?? null
  const started = startTransform(ed, 'move', false)
  if (started) ed.moving = { ...started, join }
}

/** the Move frame's corner or edge handle near a picture point (within `handleReach`), -1 for none */
function moveHit(ed: EditorState, px: number, py: number): { corner: number; edge: number } {
  const { moving, view } = ed
  if (!moving?.framed) return { corner: -1, edge: -1 }
  const xs = moving.quad.map(([x]) => x)
  const ys = moving.quad.map(([, y]) => y)
  const side = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * view.zoom
  const reach = handleReach(side)
  const near = ([qx, qy]: Point) => Math.hypot((qx - px) * view.zoom, (qy - py) * view.zoom) < reach
  const corner = moving.quad.findIndex(near)
  return { corner, edge: corner < 0 ? edgeHandles(moving.quad).findIndex(near) : -1 }
}

export function onPointerMove(ed: EditorState, e: PointerEvent) {
  if (!ed.canvas) return
  const [sx, sy] = local(ed, e)
  if (ed.touches.has(e.pointerId)) {
    ed.touches.set(e.pointerId, [sx, sy])
    if (ed.pinching === 'ending') return
    if (ed.pinching) {
      ed.view = pinch(ed.pinching.view, ed.pinching, fingers(ed))
      return
    }
  }
  const [px, py] = toPicture(ed.view, sx, sy)
  ed.pointer = [px, py]
  if (ed.altDown !== e.altKey) ed.altDown = e.altKey
  if (ed.handler?.cursor || (!ed.handler && ed.tool === 'move')) refreshCursor(ed)
  if (ed.pan) {
    ed.view = { ...ed.view, x: ed.pan.vx + sx - ed.pan.x, y: ed.pan.vy + sy - ed.pan.y }
    return
  }
  if (ed.handler || ed.pointerTool) {
    ;(ed.pointerTool ?? ed.handler)!.move(pointerOf(ed, e))
    return draw(ed)
  }
  const { stroke, marquee, lasso, patchDrag, grab, moving } = ed
  if (stroke) {
    const events = e.getCoalescedEvents?.() ?? [e]
    for (const ev of events.length ? events : [e]) {
      const [ex, ey] = toPicture(ed.view, ...local(ed, ev))
      const [x, y] = stroke.smoother.push(ex, ey, pressureOf(ev))
      stroke.stroke.to(x, y, pressureOf(ev))
    }
    recomposite(ed, stroke.stroke.box)
    return
  }
  if (marquee) {
    marquee.to = [px, py]
    ed.squareMarquee = e.shiftKey
    return draw(ed)
  }
  if (lasso) {
    const last = lasso.points.at(-1)!
    if (Math.hypot(px - last[0], py - last[1]) * ed.view.zoom >= 2) lasso.points.push([px, py])
    return draw(ed)
  }
  if (patchDrag) {
    patchDrag.d = [px - patchDrag.from[0], py - patchDrag.from[1]]
    return draw(ed)
  }
  if (grab && moving) {
    let dx = px - grab.from[0]
    let dy = py - grab.from[1]
    if (grab.duplicate && (dx || dy)) {
      grab.duplicate = false
      const g = grab
      duplicateForMove(ed)
      ed.grab = g
      if (!ed.moving) return draw(ed)
      return onPointerMove(ed, e)
    }
    if (grab.edge >= 0) moving.quad = moveEdge(grab.quad, grab.edge, dx, dy)
    else if (grab.corner < 0) {
      ;[dx, dy] = dragOffset(dx, dy, e.shiftKey)
      moving.quad = grab.quad.map(([x, y]) => [x + dx, y + dy]) as Quad
    }
    else if (e.shiftKey) {
      // even scale about the opposite corner
      const o = grab.quad[(grab.corner + 2) % 4]!
      const c = grab.quad[grab.corner]!
      const k = Math.max(
        0.01,
        ((px - o[0]) * (c[0] - o[0]) + (py - o[1]) * (c[1] - o[1])) /
          Math.max(1e-6, (c[0] - o[0]) ** 2 + (c[1] - o[1]) ** 2),
      )
      moving.quad = scale(grab.quad, k, k, o)
    } else {
      const q = grab.quad.map((c) => [...c]) as Quad
      q[grab.corner] = [grab.quad[grab.corner]![0] + dx, grab.quad[grab.corner]![1] + dy]
      moving.quad = q
    }
    draw(ed)
    return
  }
  draw(ed)
}

export async function onPointerUp(ed: EditorState, e: PointerEvent) {
  try {
    await release(ed, e)
  } finally {
    // a selection the press made (Quick selection, a closed outline) is one step
    endPress(ed)
  }
}

async function release(ed: EditorState, e: PointerEvent) {
  const { doc } = ed
  if (ed.touches.delete(e.pointerId) && ed.pinching) {
    ed.pinching = ed.touches.size ? 'ending' : null
    return
  }
  if (ed.pan) {
    ed.pan = null
    refreshCursor(ed)
  }
  if (ed.pointerTool) {
    const target = ed.pointerTool
    ed.pointerTool = null
    await target.up(pointerOf(ed, e, ed.lastDown.clicks))
    return draw(ed)
  }
  if (ed.stroke) {
    // the pen catches up with the pointer: the stroke ends at the release point (Smoothing);
    // the commit recomposites the picture
    const end = ed.stroke.smoother.end()
    if (end) ed.stroke.stroke.to(...end)
    doc.commit(ed.stroke.edit)
    ed.stroke = null
  }
  if (ed.grab) {
    const from = ed.grab.quad
    ed.grab = null
    const m = ed.moving
    const changed = m?.quad.some(([x, y], i) => x !== from[i]![0] || y !== from[i]![1])
    if (m?.framed) {
      // one adjustment of the free transform
      if (changed) {
        m.steps.push(m.quad)
        ed.frameNudged = -Infinity
      }
      renderTransform(ed)
    } else if (changed) {
      // a Move drag: applied on release, one undo step
      renderTransform(ed)
      commitTransform(ed)
    } else cancelTransform(ed)
  }
  if (ed.marquee) {
    const m = ed.marquee
    const [[ax, ay], , [bx, by]] = marqueeQuad(ed, m)
    ed.marquee = null
    // a click without a drag deselects
    if (Math.hypot(bx! - ax!, by! - ay!) * ed.view.zoom < 3) {
      if (m.mode === 'replace') deselect(ed)
      else draw(ed)
    } else select(ed, rectMask(doc.width, doc.height, ax!, ay!, bx!, by!), m.mode)
  }
  if (ed.lasso) {
    const { mode, points } = ed.lasso
    ed.lasso = null
    if (ed.tool === 'contentAwareFill') {
      // the outline's inside is filled at once; the selection stays as it was
      draw(ed)
      if (points.length >= 3) await contentAwareFill(ed, lassoMask(doc.width, doc.height, points))
    } else if (points.length < 3) {
      if (mode === 'replace') deselect(ed)
      else draw(ed)
    } else select(ed, lassoMask(doc.width, doc.height, points), mode)
  }
  if (ed.patchDrag) await finishPatch(ed)
}

export function onWheel(ed: EditorState, e: WheelEvent) {
  e.preventDefault()
  const [sx, sy] = local(ed, e)
  const { view } = ed
  if (e.ctrlKey || e.metaKey) ed.view = zoomAbout(view, view.zoom * Math.exp(-e.deltaY * 0.002), sx, sy)
  else ed.view = { ...view, x: view.x - (e.shiftKey ? e.deltaY : e.deltaX), y: view.y - (e.shiftKey ? 0 : e.deltaY) }
}
