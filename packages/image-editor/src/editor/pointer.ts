// SPDX-License-Identifier: Apache-2.0
// The image editor's pointer, touch and wheel input on the canvas (docs/spec/image-editor.md,
// Code layout).
import { untilAborted } from '@gladoffice/platform/worker-task'
import { copyBrush } from '../brush/start'
import { Smoother, smudgeFeel } from '../paint'
import { PressedStroke } from './pressed-stroke'
import { lassoMask, rectMask, selectByColor, selectMode } from '../selection'
import type { ToolPointer } from '../tools/context'
import { insideQuad, type Quad } from '../transform'
import { pinch, step, toPicture, zoomAbout, type Fingers } from '../view'
import { contentAwareFill } from './actions'
import { draw, marqueeQuad, mover, pixelArt, recomposite } from './canvas'
import { capturePaintTarget, refusesLocked } from './lock'
import { closePopups } from './popups'
import { endPress, insideSelection, select, setSelection } from './select'
import type { EditorState } from './state.svelte'
import { commitText, textClick, textFrame } from './text.svelte'
import { editing, finishPending, selectLayer } from './commands'
import {
  cancelTransform,
  commitTransform,
  layerAt,
  layersAt,
  renderTransform,
  startTransform,
} from './transform'

/**
 * a right-click with the Move tool: the layers that show under the pointer, the topmost
 * first, as a menu to pick the active one from (Tools › Move, Photoshop's); none, no menu
 */
export function onContextMenu(ed: EditorState, e: MouseEvent) {
  e.preventDefault()
  // the right button of an Alt+right-drag is no right-click (Brush options UI › Keys and pointer)
  if (ed.dragMenu) return void (ed.dragMenu = false)
  // the brushes: the preset picker at the pointer (Brush options UI › The preset picker); not
  // a dialog's eyedropper, nor a finger's long press once a pen is in use (Pen, finger and mouse)
  const touch = (e as PointerEvent).pointerType === 'touch'
  if (!ed.handler && BRUSHES.includes(ed.tool) && !ed.pointPick && !(touch && ed.penUsed)) {
    ed.presetPickerAt = [e.clientX, e.clientY]
    ed.presetPickerOpen = true
    return
  }
  if (ed.tool !== 'move' || ed.moving || ed.mode || !ed.canvas) return
  const layers = layersAt(ed.doc, ...toPicture(ed.view, ...local(ed, e)))
  if (!layers.length) return
  ed.flyout = null
  ed.barMenu = null
  ed.menu = { id: 'layers', x: e.clientX, y: e.clientY, layers }
}

function fingers(ed: EditorState): Fingers {
  const [[ax, ay], [bx, by]] = [...ed.touches.values()] as [[number, number], [number, number]]
  return { x: (ax + bx) / 2, y: (ay + by) / 2, d: Math.hypot(bx - ax, by - ay) }
}
/** a second finger: what the first one started (a stroke, an outline, a drag) is dropped */
export function dropGesture(ed: EditorState) {
  if (ed.stroke) {
    if (ed.stroke.stroke instanceof PressedStroke) ed.stroke.stroke.drop()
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
  ed.textPress = null
  ed.lasso = null
  ed.patchDrag = null
  ed.pan = null
  draw(ed)
}

/** a press on the canvas is held (a stroke, a drag, a tool's own press) */
export const held = (ed: EditorState) =>
  ed.pressing ||
  !!(
    ed.stroke ||
    ed.pointerTool ||
    ed.grab ||
    ed.marquee ||
    ed.textPress ||
    ed.lasso ||
    ed.patchDrag
  )

export interface CommandOptions {
  ready?: Promise<unknown>
  check?: () => void
  press?: boolean
  finish?: boolean
  signal?: AbortSignal | undefined
}

/** Release through the tool so a Move drag renders before anyone reads its selection or pixels. */
export function releaseHeld(ed: EditorState) {
  if (ed.lastPointer && held(ed)) return onPointerUp(ed, ed.lastPointer)
  return releasing.get(ed)
}

/** Called at the head of the queue, and again if a gesture or external hold took time. */
export function prepareCommand<T>(
  ed: EditorState,
  command: () => T | Promise<T>,
  options: CommandOptions = {},
): T | Promise<T> {
  options.signal?.throwIfAborted()
  options.check?.()
  const wait = ed.free ?? (options.press !== false && releaseHeld(ed))
  if (wait)
    return untilAborted(wait, options.signal).then(() => prepareCommand(ed, command, options))
  if (options.finish ?? editing(ed)) {
    const text = finishPending(ed)
    if (text) return text.then(() => prepareCommand(ed, command, options))
  }
  return command()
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
  ed.cursor = ed.pointPick
    ? 'crosshair'
    : pan || held === 'hand' || (!held && tool === 'hand')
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
const BRUSHES = ['brush', 'eraser', 'smudge']

export function onPointerDown(ed: EditorState, e: PointerEvent) {
  const { doc, canvas, brush } = ed
  ed.dragMenu = false
  // palm rejection (Pen, finger and mouse): a touch while a pen is down or just lifted is a
  // palm, ignored until it lifts; a pen ends the fingers' pan or pinch, its fingers palms too
  if (e.pointerType === 'touch' && (ed.penDown || e.timeStamp - ed.penUp < 500))
    return void ed.palms.add(e.pointerId)
  // the brush drag is one pointer's
  if (ed.sizing !== null) return
  if (e.pointerType === 'pen') {
    ed.penUsed = ed.penDown = true
    if (ed.touches.size) {
      for (const id of ed.touches.keys()) ed.palms.add(id)
      ed.touches.clear()
      ed.pinching = null
      dropGesture(ed)
    }
  }
  // an open dialog's eyedropper takes the press (Auto adjustments; ToolContext.pickPoint)
  if (ed.pointPick && ed.dialog && e.button === 0 && canvas && !ed.busy) {
    const done = ed.pointPick
    ed.pointPick = null
    refreshCursor(ed)
    const [px, py] = toPicture(ed.view, ...local(ed, e))
    done(px, py)
    return
  }
  // a tool's code loading takes no press either: it would go to the tool before it
  // nor while a release still runs (Patch's work loading): its press would be half taken
  if (ed.busy || ed.loadingTool || ed.dialog || !canvas || releasing.has(ed) || ed.releaseCommand)
    return
  // another pointer's press while a stroke is held (a palm beside the pen) would replace the
  // stroke, which could then paint outside the history once its engine arrives; a second
  // finger beside a finger's stroke still pinches
  if (ed.stroke && !(e.pointerType === 'touch' && ed.touches.has(ed.stroke.pointer))) return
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
    // once a pen has been used, a finger pans instead of painting
    if (ed.penUsed) {
      ed.pan = { x: sx, y: sy, vx: ed.view.x, vy: ed.view.y, id: e.pointerId }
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
    ed.pan = { x: sx, y: sy, vx: ed.view.x, vy: ed.view.y, id: e.pointerId }
    refreshCursor(ed)
    return
  }
  // Alt+right-drag, or Ctrl+Alt+drag (Ctrl+Option on macOS), sizes the brush (Keys and pointer)
  if (
    e.altKey &&
    (e.button === 2 || (e.button === 0 && e.ctrlKey)) &&
    !ed.handler &&
    ed.cursorCode &&
    BRUSHES.includes(ed.tool)
  ) {
    ed.dragMenu = true
    ed.pointerTool = ed.cursorCode.brushDrag(ed, sx, sy, e.pointerId)
    return draw(ed)
  }
  if (e.button !== 0 && !(e.button === 2 && ed.handler?.rightButton)) return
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
      return void ed.enqueue(() =>
        import('./long-actions').then((m) => m.editTextFromMove(ed, hit, px, py)),
      )
    }
  }
  // Move without a selection: the layer under the pointer becomes the active one and the
  // same drag moves it (Auto-select); Ctrl/⌘ moves the active layer instead;
  // a locked layer picked so is refused below
  // (not inside a mode: Mesh Warp keeps the layer it opened on)
  if (
    ed.tool === 'move' &&
    !h &&
    !ed.mode &&
    !ed.moving &&
    !doc.selection &&
    !(e.ctrlKey || e.metaKey)
  ) {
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
    if (!edit) return
    // Eraser › Pixel (Pixel art): whole pixels under a square tip, no smoothing
    const exact = tool === 'eraser' && ed.pixel.eraser && pixelArt.code
    const target = doc.layer.pixels
    const values = copyBrush(brush)
    const { paper } = doc
    const base = {
      mode: tool,
      size: brush.size,
      opacity: brush.opacity / 100,
      hardness: brush.hardness / 100,
      color: ed.ctx.rgb('foreground'),
      strength: brush.strength / 100,
      mask: doc.selection,
      // a mouse or a finger paints at full pressure unless Pressure from speed is on
      speedPressure: e.pointerType !== 'pen' && ed.pressureFromSpeed,
      // as at the press: a stroke waiting for its engine must not take a later change
      finger: smudgeFeel.finger,
    }
    const s = exact
      ? new exact.PixelStroke(target, edit, brush.size, [0, 0, 0, 0], doc.selection)
      : new PressedStroke(
          (m) =>
            m.beginStroke(target, edit, base, values, paper, () => {
              void import('../late/strings.svelte').then(
                (late) => (ed.notice = late.lateText(ed.code, 'brushMediaFailed')),
              )
            }),
          () => {
            if (ed.stroke?.stroke === s) recomposite(ed, s.box)
          },
        )
    ed.stroke = {
      stroke: s,
      pointer: e.pointerId,
      edit,
      smoother: new Smoother(exact ? 0 : brush.smoothing / 100, ed.view.zoom),
    }
    const [x, y] = ed.stroke.smoother.push(px, py)
    s.to(x, y, pressureOf(e), e.timeStamp)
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
    // opens in its turn, so following commands can find and apply it
    e.preventDefault()
    ed.textPress = { from: [px, py], to: [px, py] }
    return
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

/** the drag's offset in whole pixels (half would resample them soft); Shift keeps it horizontal, vertical or at 45°, in whole steps */
function dragOffset(dx: number, dy: number, shift: boolean): [number, number] {
  if (!shift || (!dx && !dy)) return [Math.round(dx), Math.round(dy)]
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  const [ux, uy] = [Math.round(Math.cos(a)), Math.round(Math.sin(a))]
  const k = Math.round((dx * ux + dy * uy) / (ux * ux + uy * uy))
  return [k * ux, k * uy]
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
  if (!ed.canvas || ed.palms.has(e.pointerId) || (ed.sizing ?? e.pointerId) !== e.pointerId) return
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
    const { pan } = ed
    if (e.pointerId === pan.id)
      ed.view = { ...ed.view, x: pan.vx + sx - pan.x, y: pan.vy + sy - pan.y }
    return
  }
  if (ed.handler || ed.pointerTool) {
    ;(ed.pointerTool ?? ed.handler)!.move(pointerOf(ed, e))
    return draw(ed)
  }
  const { stroke, marquee, lasso, patchDrag, grab, moving } = ed
  if (stroke) {
    if (stroke.ended || e.pointerId !== stroke.pointer) return
    const events = e.getCoalescedEvents?.() ?? [e]
    for (const ev of events.length ? events : [e]) {
      const [ex, ey] = toPicture(ed.view, ...local(ed, ev))
      const [x, y] = stroke.smoother.push(ex, ey, pressureOf(ev))
      stroke.stroke.to(x, y, pressureOf(ev), ev.timeStamp)
    }
    recomposite(ed, stroke.stroke.box)
    return
  }
  if (ed.textPress) {
    ed.textPress.to = [px, py]
    return draw(ed)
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
    // the moved pixels follow the pointer (Move › Live pixels)
    if (mover.code) mover.code.showMove(ed)
    else draw(ed)
    return
  }
  draw(ed)
}

/** the release under way, if any: a second one (the button's own after a forced one) joins it */
const releasing = new WeakMap<EditorState, Promise<void>>()
/** The tool ends its gesture once, even when the physical release arrives afterward. */
export function onPointerUp(ed: EditorState, e: PointerEvent): Promise<void> {
  if (e.pointerType === 'pen') {
    ed.penDown = false
    ed.penUp = e.timeStamp
  }
  // a palm, or a pointer beside the one panning or sizing the brush
  if (ed.palms.delete(e.pointerId) || (ed.sizing ?? ed.pan?.id ?? e.pointerId) !== e.pointerId)
    return Promise.resolve()
  const running = releasing.get(ed)
  if (running) return running
  if (!held(ed) && !ed.pan && !ed.touches.has(e.pointerId)) return Promise.resolve()
  // the release of a press the held stroke ignored (onPointerDown)
  if (ed.stroke && e.pointerId !== ed.stroke.pointer && !ed.touches.has(e.pointerId))
    return Promise.resolve()
  let start!: () => void
  const work = new Promise<void>((resolve, reject) => {
    start = () => void release(ed, e).then(resolve, reject)
  }).finally(() => {
    ed.queue.input(() => endPress(ed))
    releasing.delete(ed)
  })
  releasing.set(ed, work)
  ed.queue.input(start)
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
  // The press ends now. Its submitted worker is a separate document command.
  const submit = (command: () => Promise<void>) => {
    ed.releaseCommand = true
    void ed.enqueue(command).finally(() => {
      ed.releaseCommand = false
    })
  }
  if (ed.pointerTool) {
    const target = ed.pointerTool
    ed.pointerTool = null
    await target.up(pointerOf(ed, e, ed.lastDown.clicks), submit)
    return draw(ed)
  }
  if (ed.stroke) {
    // the pen catches up with the pointer: the stroke ends at the release point (Smoothing);
    // the commit recomposites the picture
    const held = ed.stroke
    const end = held.smoother.end()
    if (end) held.stroke.to(...end, e.timeStamp)
    // a stroke still waiting for its engine or media paints its points first (Brush engine › Loading)
    const s = held.stroke
    const waits = s instanceof PressedStroke && s.waiting
    // no more points: a hover while the release waits would extend the finished stroke
    if (waits) ed.stroke = { ...held, ended: true }
    const painted = s instanceof PressedStroke ? (waits ? await s.ready : !s.failedToLoad) : true
    const done = () => {
      held.stroke.finish?.()
      if (painted) doc.commit(held.edit)
      else held.edit.finish()?.undo()
      ed.stroke = null
    }
    // after the wait the release's input turn is over: the commit takes a new one
    if (ed.stroke?.edit === held.edit) {
      if (waits) ed.queue.input(done)
      else done()
    }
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
  if (ed.textPress) {
    const { from, to } = ed.textPress
    ed.textPress = null
    draw(ed)
    // farther than 4 screen px: a paragraph frame; else a click
    const dragged = Math.hypot(to[0] - from[0], to[1] - from[1]) * ed.view.zoom > 4
    void ed.enqueue(() => (dragged ? textFrame(ed, from, to) : textClick(ed, ...from)), {
      press: false,
      finish: false,
    })
  }
  if (ed.marquee) {
    const m = ed.marquee
    const [[ax, ay], , [bx, by]] = marqueeQuad(ed, m)
    ed.marquee = null
    // a click without a drag deselects
    if (Math.hypot(bx! - ax!, by! - ay!) * ed.view.zoom < 3) {
      if (m.mode === 'replace') setSelection(ed, null, true, 'deselect')
      else draw(ed)
    } else select(ed, rectMask(doc.width, doc.height, ax!, ay!, bx!, by!), m.mode)
  }
  if (ed.lasso) {
    const { mode, points, target } = ed.lasso
    ed.lasso = null
    if (ed.tool === 'contentAwareFill') {
      // the outline's inside is filled at once; the selection stays as it was. An outline
      // round no pixel (a straight drag, a click) says how the tool is used.
      draw(ed)
      void contentAwareFill(
        ed,
        points.length >= 3 ? lassoMask(doc.width, doc.height, points) : null,
        target,
      )
    } else if (points.length < 3) {
      if (mode === 'replace') setSelection(ed, null, true, 'deselect')
      else draw(ed)
    } else select(ed, lassoMask(doc.width, doc.height, points), mode)
  }
  if (ed.patchDrag) {
    const drag = ed.patchDrag
    ed.patchDrag = null
    const mask = doc.selection
    if (!mask || Math.hypot(...drag.d) < 1) return draw(ed)
    const target = doc.captureTarget()
    submit(async () => {
      const layer = target()
      if (layer && !doc.lockedLayer(layer))
        await (await import('./long-actions')).finishPatch(ed, layer, mask, drag.d)
    })
  }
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
