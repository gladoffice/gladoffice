// SPDX-License-Identifier: Apache-2.0
// The brush cursor (docs/spec/image-editor.md, Tools › Brush cursor): the pointer itself is
// the brush outline, a CSS cursor drawn from an SVG circle, so it moves with the system
// pointer and never lags. Browsers ignore a cursor image over 128 × 128 px: a larger circle
// is an outline element moved in the pointer event itself (`moveRing`). It also holds the
// Alt+right-drag that sizes the brush, the right-click picker and palm rejection, all
// loaded after the first open (Brush options UI).
import type { EditorState } from './state.svelte'

/** the largest cursor image browsers take, in CSS px */
export const CURSOR_LIMIT = 128
/** under this diameter (screen px) the cursor is a crosshair with the circle round its middle */
const TINY = 8

/** an SVG as a CSS cursor with its hotspot at (h, h), the crosshair where images are not taken */
const cursorOf = (svg: string, h: number) =>
  `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${h} ${h}, crosshair`

/** a thin dark circle inside a thin light one, so it shows on any colour */
const ring = (c: number, r: number) =>
  `<circle cx="${c}" cy="${c}" r="${r + 0.5}" fill="none" stroke="#fff" stroke-opacity=".9"/>` +
  `<circle cx="${c}" cy="${c}" r="${Math.max(0.5, r - 0.5)}" fill="none" stroke="#000" stroke-opacity=".85"/>`

/**
 * The CSS cursor of a brush `diameter` screen px wide (the brush's size times the zoom), or
 * null when the circle with its rings is larger than browsers take a cursor image.
 */
export function brushCursor(diameter: number): string | null {
  const r = Math.max(0.5, diameter / 2)
  if (diameter < TINY) {
    // a small crosshair, the brush's circle round its middle
    const s = 21
    const c = 10.5
    const arm = (d: string) =>
      `<path d="${d}" stroke="#fff" stroke-width="3"/><path d="${d}" stroke="#000"/>`
    const cross = ['M10.5 1v6', 'M10.5 14v6', 'M1 10.5h6', 'M14 10.5h6'].map(arm).join('')
    return cursorOf(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">${cross}${ring(c, r)}</svg>`,
      10,
    )
  }
  const size = Math.ceil(diameter) + 4
  if (size > CURSOR_LIMIT) return null
  return cursorOf(ringSvg(size), Math.floor(size / 2))
}

/** the double ring centred in a square SVG `size` px wide, of a circle 4 px narrower */
const ringSvg = (size: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${ring(size / 2, (size - 4) / 2)}</svg>`

/** the outline element's picture: the cursor's double ring for a brush `diameter` screen px wide, 4 px larger */
const ringImage = (diameter: number) =>
  `url("data:image/svg+xml,${encodeURIComponent(ringSvg(Math.ceil(diameter) + 4))}")`

/** places the outline element of a large brush (`diameter` screen px) centred on the viewport point (x, y): a transform, no layout */
export function moveRing(el: HTMLElement, x: number, y: number, diameter: number): void {
  const half = (Math.ceil(diameter) + 4) / 2
  el.style.transform = `translate(${x - half}px, ${y - half}px)`
  el.style.visibility = 'visible'
}

/**
 * The canvas's attachment that keeps a large brush's outline element on the pointer: moved
 * in `pointerrawupdate` where the browser has it (the soonest event), else `pointermove`,
 * with no redraw of the canvas and no framework update.
 */
function followRing(ed: { ringEl?: HTMLElement | undefined; brushRing: number | null }) {
  return (canvas: HTMLCanvasElement) => {
    const type = 'onpointerrawupdate' in window ? 'pointerrawupdate' : 'pointermove'
    const follow = (e: Event) => {
      const { ringEl, brushRing } = ed
      if (!ringEl || brushRing === null) return
      const r = canvas.getBoundingClientRect()
      const p = e as PointerEvent
      moveRing(ringEl, p.clientX - r.left, p.clientY - r.top, brushRing)
    }
    canvas.addEventListener(type, follow)
    return () => canvas.removeEventListener(type, follow)
  }
}

/** the brush's largest size, as the `]` key keeps it */
const MOST = 300

const BRUSHES = ['brush', 'eraser', 'smudge']

/**
 * A press before any tool sees it (Brush options UI › Pen, finger and mouse): true when it is
 * taken. A touch while a pen is down or within 500 ms of its lift is a palm, ignored until it
 * lifts; a pen ends the fingers' pan or pinch, and those fingers are palms from then on; while
 * the brush drag runs, no other press starts.
 */
function brushPress(ed: EditorState, e: PointerEvent, dropGesture: (ed: EditorState) => void) {
  ed.dragMenu = false
  if (e.pointerType === 'touch' && (ed.penDown || e.timeStamp - ed.penUp < 500))
    return !!ed.palms.add(e.pointerId)
  if (ed.sizing !== null) return true
  if (e.pointerType === 'pen') {
    ed.penUsed = ed.penDown = true
    if (ed.touches.size) {
      for (const id of ed.touches.keys()) ed.palms.add(id)
      ed.touches.clear()
      ed.pinching = null
      dropGesture(ed)
    }
  }
  return false
}

/**
 * A right-click on the canvas with a brush (Brush options UI › The preset picker): the preset
 * picker at the pointer; true when taken. The right button of the brush drag is no
 * right-click; nor is a dialog's eyedropper or a finger's long press once a pen is in use.
 */
function brushMenu(ed: EditorState, e: MouseEvent) {
  if (ed.dragMenu) return !(ed.dragMenu = false)
  if (ed.handler || !BRUSHES.includes(ed.tool) || ed.pointPick) return false
  if ((e as PointerEvent).pointerType === 'touch' && ed.penUsed) return false
  ed.presetPickerAt = [e.clientX, e.clientY]
  return (ed.presetPickerOpen = true)
}

/**
 * The Alt+right-drag (Ctrl+Alt+drag, Ctrl+Option on macOS) that sizes the brush from the press
 * at screen (sx, sy) (Brush options UI › Keys and pointer); true when the press starts it.
 * Sideways 2 px of size a screen px over the zoom, so the ring's edge follows the pointer; up
 * harder, 1 % every 2 screen px. The outline stays at the press, a second ring where the full
 * strength ends, the two numbers beside it.
 */
function brushDrag(ed: EditorState, e: PointerEvent, sx: number, sy: number) {
  if (
    !(e.button === 2 || (e.button === 0 && e.ctrlKey)) ||
    ed.handler ||
    !BRUSHES.includes(ed.tool)
  )
    return false
  const { size, hardness } = ed.brush
  const { zoom } = ed.view
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)))
  ed.sizing = e.pointerId
  ed.dragMenu = true
  const end = () => void (ed.sizing = null)
  ed.pointerTool = {
    down() {},
    move(p: { sx: number; sy: number }) {
      ed.brush.size = clamp(size + (2 * (p.sx - sx)) / zoom, 1, MOST)
      ed.brush.hardness = clamp(hardness + (sy - p.sy) / 2, 0, 100)
    },
    up: end,
    cancel: () => (end(), true),
    overlay(c: CanvasRenderingContext2D) {
      const r = Math.max(0.5, (ed.brush.size * zoom) / 2)
      for (const radius of [r, (r * ed.brush.hardness) / 100])
        for (const [colour, width] of [
          ['#fff', 3],
          ['#000', 1],
        ] as const) {
          c.beginPath()
          c.arc(sx, sy, Math.max(0.5, radius), 0, 2 * Math.PI)
          c.strokeStyle = colour
          c.lineWidth = width
          c.stroke()
        }
      const label = `${ed.brush.size} px · ${ed.brush.hardness} %`
      c.font = '12px sans-serif'
      // right of the ring, else left of it, else inside the view's edge
      const w = c.measureText(label).width
      let x = sx + r + 8
      if (x + w > ed.vw - 4) x = Math.max(4, Math.min(sx - r - 8 - w, ed.vw - 4 - w))
      c.lineWidth = 3
      c.strokeStyle = '#fff'
      c.strokeText(label, x, sy + 4)
      c.fillStyle = '#000'
      c.fillText(label, x, sy + 4)
    },
  }
  return true
}

// one object for EditorState.cursorCode, so the first open spells none of the names (Budgets)
export const brushCode = { brushCursor, followRing, ringImage, brushDrag, brushPress, brushMenu }
