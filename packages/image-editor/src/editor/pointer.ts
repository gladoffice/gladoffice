// SPDX-License-Identifier: Apache-2.0
// The image editor's pointer, touch and wheel input on the canvas (docs/spec/image-editor.md,
// Code layout).
import { Smoother, Stroke } from '../paint'
import { lassoMask, rectMask, selectByColor, selectMode } from '../selection'
import type { ToolPointer } from '../tools/context'
import { insideQuad, type Quad } from '../transform'
import { pinch, step, toPicture, zoomAbout, type Fingers } from '../view'
import { contentAwareFill, finishPatch } from './actions'
import { draw, marqueeQuad, mover, recomposite } from './canvas'
import { capturePaintTarget, refusesLocked } from './lock'
import { closePopups } from './popups'
import { deselect, endPress, insideSelection, select } from './select'
import type { EditorState } from './state.svelte'
import { commitText, textClick } from './text.svelte'
import { finishPending, selectLayer } from './commands'
import {
  cancelTransform,
  commitTransform,
  layerAt,
  renderTransform,
  startTransform,
} from './transform'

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

/** `work`, or `signal`'s abort, whichever comes first */
const untilAborted = (work: Promise<unknown>, signal?: AbortSignal) =>
  signal
    ? Promise.race([
        work,
        new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true })),
      ])
    : work

/** a press on the canvas is held (a stroke, a drag, a tool's own press) */
export const held = (ed: EditorState) =>
  ed.pressing ||
  !!(ed.stroke || ed.pointerTool || ed.grab || ed.marquee || ed.lasso || ed.patchDrag)

/**
 * What is under way ends and lands (docs/spec/image-editor.md, Busy), in this order, again
 * until nothing is left: with `press`, the press held ends first, as its release would end it,
 * through the tool's own path (a stroke committed as painted so far, a tool's `up`, Move's
 * drag rendered before anything that lands can apply its frame, the press's selection step);
 * then every edit still landing (`pending`: a decode, a text commit waiting for its font) is
 * awaited; then what is open is applied (`finishPending`: a text box, the Move frame, a mode);
 * and with `holders`, no other long action holds the editor. Apply, Save and a long action's
 * start (`quiesce`) read the picture after it. `signal` stops the wait (a release already
 * started goes on, tracked).
 */
export async function landed(
  ed: EditorState,
  {
    press = true,
    holders = false,
    signal,
    owner,
    earlier,
  }: {
    press?: boolean
    holders?: boolean
    signal?: AbortSignal
    owner?: string
    earlier?: Promise<unknown>[]
  } = {},
): Promise<void> {
  // A tracked command can wait for its predecessors and an already held press.
  // Later commands (including the worker part of a later release) may depend on it.
  if (earlier && press && ed.lastPointer && held(ed)) earlier.push(onPointerUp(ed, ed.lastPointer))
  for (;;) {
    signal?.throwIfAborted()
    if (press && ed.lastPointer && held(ed)) {
      const up = onPointerUp(ed, ed.lastPointer)
      if (!earlier || held(ed)) await untilAborted(up, signal)
      continue
    }
    const waiting = earlier ? earlier.splice(0) : [...ed.pending]
    if (waiting.length) {
      await untilAborted(Promise.allSettled(waiting), signal)
      continue
    }
    const text = finishPending(ed)
    if (text) {
      await untilAborted(text, signal)
      continue
    }
    if (!earlier && ed.pending.size) continue
    if (!holders || !ed.busy) {
      if (owner) ed.hold(owner)
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

/** Finish earlier work and take the hold in the same turn as the last press check. */
export function quiesce(
  ed: EditorState,
  owner: string,
  options: { signal?: AbortSignal; press?: boolean; earlier?: Promise<unknown>[] } = {},
): Promise<void> {
  return landed(ed, { ...options, owner, holders: true })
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
function pick(
  ed: EditorState,
  px: number,
  py: number,
  which: 'foreground' | 'background' = 'foreground',
) {
  const x = Math.floor(px)
  const y = Math.floor(py)
  if (x < 0 || y < 0 || x >= ed.doc.width || y >= ed.doc.height) return
  const d = ed.compositeCtx.getImageData(x, y, 1, 1).data
  ed.colors[which] =
    `#${[d[0]!, d[1]!, d[2]!].map((c) => c.toString(16).padStart(2, '0')).join('')}`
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
              ? (mover.code?.cursor(ed) ?? 'move')
              : (handler?.cursor ?? 'crosshair')
}
export function onPointerDown(ed: EditorState, e: PointerEvent) {
  const { doc, canvas, brush } = ed
  // a tool's code loading takes no press either: it would go to the tool before it
  // nor while a release still runs (Patch's work loading): its press would be half taken
  if (ed.busy || ed.loadingTool || ed.dialog || !canvas || releasing.has(ed)) return
  ed.lastPointer = e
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
    now - lastDown.time < 400 && Math.hypot(sx - lastDown.x, sy - lastDown.y) < 6
      ? lastDown.clicks + 1
      : 1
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
  // Move: a handle of the frame or of the layer's bounds (Tools › Move, Transform handles)
  const h = ed.tool === 'move' ? mover.code?.hit(ed, px, py) : null
  // Move: a double-click on a text's lettering opens its box with the Text tool, and the
  // Move tool comes back when it closes (Tools › Move, Double-click on a text)
  if (ed.tool === 'move' && !ed.moving && !ed.handler && !ed.mode && clicks === 2) {
    const hit = layerAt(doc, px, py)
    if (hit >= 0 && doc.layers[hit]!.text) {
      e.preventDefault()
      return void import('./long-actions').then((m) => m.editTextFromMove(ed, hit, px, py))
    }
  }
  // Move without a selection: the layer under the pointer becomes the active one and the
  // same drag moves it (Auto-select); Ctrl/⌘ moves the active layer instead;
  // a locked layer picked so is refused below
  if (ed.tool === 'move' && !h && !ed.moving && !doc.selection && !(e.ctrlKey || e.metaKey)) {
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
    ed.lasso = {
      mode,
      points: [[px, py]],
      target: tool === 'contentAwareFill' ? capturePaintTarget(ed.ctx) : undefined,
    }
    return
  }
  if (tool === 'selectRect') {
    ed.marquee = { mode, from: [px, py], to: [px, py] }
    ed.squareMarquee = false
    return
  }
  if (tool === 'selectColor')
    return select(ed, selectByColor(doc.layer.pixels, px, py, ed.tolerance, ed.contiguous), mode)
  if (tool === 'text') {
    // keep the focus from moving to the canvas, which would close the new text box; the box
    // is under way until it is open (`pending`), so what waits for edits finds and applies it
    e.preventDefault()
    return void ed.track(textClick(ed, px, py))
  }
  if (tool === 'move') {
    if (ed.moving?.framed) {
      // a click outside the free transform's frame and its handles applies it
      if (!h && !insideQuad(ed.moving.quad, px, py)) {
        commitTransform(ed)
        return draw(ed)
      }
    }
    // a handle of the layer's bounds starts the free transform (`fresh`: dropped again without a drag)
    const fresh = !ed.moving && !!h
    if (!ed.moving) startTransform(ed, h ? undefined : 'move', !!h, e.altKey)
    if (!ed.moving) return
    ed.grab = {
      ...(h ?? { corner: -1, edge: -1 }),
      fresh,
      from: [px, py],
      quad: ed.moving.quad.map((c) => [...c]) as Quad,
      shift: e.shiftKey,
      // Alt-drag without a selection moves a duplicate, made once the pointer moves
      duplicate: e.altKey && !ed.moving.framed && !doc.selection,
    }
  }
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
  ed.lastPointer = e
  if (ed.altDown !== e.altKey) ed.altDown = e.altKey
  if (ed.handler?.cursor || (!ed.handler && ed.tool === 'move')) refreshCursor(ed)
  // the hover outline of the layer a click would pick
  if (ed.tool === 'move') mover.code?.hover(ed, e)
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
    if (grab.corner >= 0 || grab.edge >= 0) moving.quad = mover.code!.dragHandle(grab, px, py, e)
    else {
      ;[dx, dy] = dragOffset(dx, dy, e.shiftKey)
      moving.quad = grab.quad.map(([x, y]) => [x + dx, y + dy]) as Quad
    }
    draw(ed)
    return
  }
  draw(ed)
}

/** the release under way, if any: a second one (the button's own after a forced one) joins it */
const releasing = new WeakMap<EditorState, Promise<void>>()
/** the release, under way until it has landed (`pending`: Patch's work loads, a fill runs) */
export function onPointerUp(ed: EditorState, e: PointerEvent): Promise<void> {
  const running = releasing.get(ed)
  if (running) return running
  const work = ed.track(
    (async () => {
      try {
        await release(ed, e)
      } finally {
        // a selection the press made (Quick selection, a closed outline) is one step
        endPress(ed)
        releasing.delete(ed)
      }
    })(),
  )
  releasing.set(ed, work)
  return work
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
    const { quad: from, fresh } = ed.grab
    ed.grab = null
    const m = ed.moving
    const changed = m?.quad.some(([x, y], i) => x !== from[i]![0] || y !== from[i]![1])
    if (m?.framed && (changed || !fresh)) {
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
    const { mode, points, target } = ed.lasso
    ed.lasso = null
    if (ed.tool === 'contentAwareFill') {
      // the outline's inside is filled at once; the selection stays as it was
      draw(ed)
      if (points.length >= 3)
        await contentAwareFill(ed, lassoMask(doc.width, doc.height, points), target)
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
  if (e.ctrlKey || e.metaKey)
    ed.view = zoomAbout(view, view.zoom * Math.exp(-e.deltaY * 0.002), sx, sy)
  else
    ed.view = {
      ...view,
      x: view.x - (e.shiftKey ? e.deltaY : e.deltaX),
      y: view.y - (e.shiftKey ? 0 : e.deltaY),
    }
}
