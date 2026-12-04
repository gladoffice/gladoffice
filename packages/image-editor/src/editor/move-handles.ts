// SPDX-License-Identifier: Apache-2.0
// The Move tool's handles (docs/spec/image-editor.md, Tools › Move: Transform handles, Hover
// outline): the handles on the active layer's bounds, whose drag starts the free transform;
// what a drag of a handle does (scale, rotate just outside a corner, Ctrl/⌘ distort); the cursor
// over them; and the faint outline of the layer a click would pick. Loaded with the Move tool.
import type { Layer } from '../pixels'
import {
  boxQuad,
  contentBox,
  edgeHandles,
  insideQuad,
  rotate,
  scale,
  type Box,
  type Point,
  type Quad,
} from '../transform'
import { handleReach } from '../frame-reach'
import type { PictureDoc } from '../doc'
import { draw } from './canvas'
import type { EditorState } from './state.svelte'
import { layerAt } from './transform'

/**
 * The active layer's bounds the Move tool outlines (Tools › Move, Layer bounds): its content
 * box; null for an empty or hidden layer, a group or an adjustment layer.
 */
export function layerBounds(doc: PictureDoc): Box | null {
  const layer = doc.layer
  return layer.kind || !layer.visible ? null : contentBox(layer.pixels)
}
/** `layerBounds`, found again only when the picture or the active layer changed */
export function activeBounds(ed: EditorState): Box | null {
  const { doc, version } = ed
  const layer = doc.layer
  const known = ed.boundsOf
  if (
    known &&
    known.version === version &&
    known.layer === layer &&
    known.visible === layer.visible
  )
    return known.box
  return (ed.boundsOf = { version, layer, visible: layer.visible, box: layerBounds(doc) }).box
}

/** a handle of a frame: a corner (`rotate`: just outside it) or the middle of a side */
interface Handle {
  corner: number
  edge: number
  rotate: boolean
}
/** what a handle's drag started from: the handle, the press point and the frame then */
interface HandleGrab {
  corner: number
  edge: number
  rotate?: boolean
  from: Point
  quad: Quad
}
type Keys = { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }

/** how far outside a corner's handle (screen pixels) a drag turns the frame */
const ROTATE_PX = 12
/** the handles' side on screen */
const HANDLE_PX = 8
/** a layer's bounds narrower than this on screen show no handles */
const SMALL_PX = 24
const FRAME = '#1c7ed6'

const centre = (q: Quad): Point => [
  (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4,
  (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4,
]

/** the handle of frame `q` near the picture point (x, y) at `zoom`, or null */
export function handleAt(q: Quad, zoom: number, x: number, y: number): Handle | null {
  const xs = q.map(([px]) => px)
  const ys = q.map(([, py]) => py)
  const reach = handleReach(
    Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * zoom,
  )
  const away = ([px, py]: Point) => Math.hypot((px - x) * zoom, (py - y) * zoom)
  const corner = q.findIndex((c) => away(c) < reach)
  if (corner >= 0) return { corner, edge: -1, rotate: false }
  const edge = edgeHandles(q).findIndex((c) => away(c) < reach)
  if (edge >= 0) return { corner: -1, edge, rotate: false }
  if (insideQuad(q, x, y)) return null
  const turn = q.findIndex((c) => away(c) < reach + ROTATE_PX)
  return turn >= 0 ? { corner: turn, edge: -1, rotate: true } : null
}

/**
 * the active layer's bounds while the Move tool shows its handles on them: no free transform or
 * drag pending, no selection, no text box open
 */
function idleBounds(ed: EditorState): Box | null {
  if (ed.tool !== 'move' || ed.moving || ed.handler || ed.mode || ed.text || ed.doc.selection)
    return null
  const b = activeBounds(ed)
  const z = ed.view.zoom
  // none on a layer too small on screen for them: a press there moves it (Ctrl/⌘+T transforms it)
  return b && Math.min(b[2] - b[0], b[3] - b[1]) * z >= SMALL_PX ? b : null
}

/** the handle under the picture point: the free transform's frame's, or the idle bounds' */
function hit(ed: EditorState, x: number, y: number): Handle | null {
  const { moving, view } = ed
  if (moving) return moving.framed ? handleAt(moving.quad, view.zoom, x, y) : null
  const b = idleBounds(ed)
  return b ? handleAt(boxQuad(b), view.zoom, x, y) : null
}

/** `d` in the frame's own axes `u` and `v`: d = a·u + b·v */
function along(u: Point, v: Point, d: Point): Point {
  const det = u[0] * v[1] - u[1] * v[0] || 1e-9
  return [(d[0] * v[1] - d[1] * v[0]) / det, (u[0] * d[1] - u[1] * d[0]) / det]
}
/** a scale factor kept away from 0 (a frame of no size), its sign kept: dragged past the anchor flips */
const factor = (k: number) => (Math.abs(k) < 0.01 ? (k < 0 ? -0.01 : 0.01) : k)

/**
 * The frame after a handle's drag to the picture point (x, y), as Photoshop's free transform:
 * a side or corner handle scales in the frame's own axes about the opposite side or corner
 * (Alt/Option: about the centre); Shift keeps the proportions; Ctrl/⌘ drags a corner alone
 * (distort); just outside a corner the frame turns about its centre (Shift: in 15° steps).
 */
export function dragHandle(grab: HandleGrab, x: number, y: number, keys: Keys): Quad {
  const q = grab.quad
  const [dx, dy] = [x - grab.from[0], y - grab.from[1]]
  if (grab.rotate) {
    const [cx, cy] = centre(q)
    let degrees =
      ((Math.atan2(y - cy, x - cx) - Math.atan2(grab.from[1] - cy, grab.from[0] - cx)) * 180) /
      Math.PI
    if (keys.shiftKey) degrees = Math.round(degrees / 15) * 15
    return rotate(q, degrees, [cx, cy])
  }
  if (grab.corner >= 0 && (keys.ctrlKey || keys.metaKey)) {
    const out = q.map((c) => [...c]) as Quad
    out[grab.corner] = [q[grab.corner]![0] + dx, q[grab.corner]![1] + dy]
    return out
  }
  const handle = grab.corner >= 0 ? q[grab.corner]! : edgeHandles(q)[grab.edge]!
  const anchor = keys.altKey
    ? centre(q)
    : grab.corner >= 0
      ? q[(grab.corner + 2) % 4]!
      : edgeHandles(q)[(grab.edge + 2) % 4]!
  const target: Point = [handle[0] + dx, handle[1] + dy]
  const u: Point = [q[1][0] - q[0][0], q[1][1] - q[0][1]]
  const v: Point = [q[3][0] - q[0][0], q[3][1] - q[0][1]]
  const [a0, b0] = along(u, v, [handle[0] - anchor[0], handle[1] - anchor[1]])
  const [a1, b1] = along(u, v, [target[0] - anchor[0], target[1] - anchor[1]])
  let kx = Math.abs(a0) > 1e-6 ? a1 / a0 : 1
  let ky = Math.abs(b0) > 1e-6 ? b1 / b0 : 1
  if (grab.corner >= 0 && keys.shiftKey) {
    // even: the drag's part along the diagonal through the anchor
    const [hx, hy] = [handle[0] - anchor[0], handle[1] - anchor[1]]
    kx = ky =
      ((target[0] - anchor[0]) * hx + (target[1] - anchor[1]) * hy) /
      Math.max(1e-6, hx * hx + hy * hy)
  } else if (grab.edge >= 0) {
    // the top and bottom sides scale across v, the others across u; Shift both evenly
    if (grab.edge % 2 === 0) kx = keys.shiftKey ? ky : 1
    else ky = keys.shiftKey ? kx : 1
  }
  kx = factor(kx)
  ky = factor(ky)
  if (Math.abs(u[1]) < 1e-9 && Math.abs(v[0]) < 1e-9) return scale(q, kx, ky, anchor)
  return q.map((c) => {
    const [a, b] = along(u, v, [c[0] - anchor[0], c[1] - anchor[1]])
    return [anchor[0] + a * kx * u[0] + b * ky * v[0], anchor[1] + a * kx * u[1] + b * ky * v[1]]
  }) as Quad
}

/** a curved double arrow, white with a dark outline, for the rotation zone (no CSS cursor turns) */
const ROTATE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#fff" stroke-width="4"><path d="M5 15a8 8 0 0 1 10-10"/><path d="M3 11l2 4 4-2"/><path d="M15 2l1 4-4 1"/></g><g stroke="#000" stroke-width="1.6"><path d="M5 15a8 8 0 0 1 10-10"/><path d="M3 11l2 4 4-2"/><path d="M15 2l1 4-4 1"/></g></svg>',
)}") 12 12, crosshair`

/** the Move tool's cursor: a resize cursor over a handle (by the handle's side), the turn cursor outside a corner, else move */
function cursor(ed: EditorState): string {
  const { pointer } = ed
  const h = pointer && hit(ed, pointer[0], pointer[1])
  if (!h) return 'move'
  if (h.rotate) return ROTATE_CURSOR
  const q = ed.moving?.quad ?? boxQuad(activeBounds(ed)!)
  const handle = h.corner >= 0 ? q[h.corner]! : edgeHandles(q)[h.edge]!
  const [cx, cy] = centre(q)
  const eighth = Math.round(Math.atan2(handle[1] - cy, handle[0] - cx) / (Math.PI / 4))
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((eighth % 4) + 4) % 4]!
}

/** the layer under the pointer a click would pick (Auto-select), outlined faintly; none on touch, while pressed or with Ctrl/⌘ */
const hovering: { layer: Layer | null; at: string } = { layer: null, at: '' }
/** each layer's content box, found again when the picture changes (the hover outline and its hit test) */
const boxes = new WeakMap<Layer, { version: number; box: Box | null }>()
function boxOf(ed: EditorState, layer: Layer): Box | null {
  const known = boxes.get(layer)
  if (known?.version === ed.version) return known.box
  const box = contentBox(layer.pixels)
  boxes.set(layer, { version: ed.version, box })
  return box
}

/** the pointer moved with the Move tool chosen: the layer a click would pick, again */
function hover(ed: EditorState, e: PointerEvent): void {
  const { doc, pointer } = ed
  const picks =
    pointer &&
    e.pointerType !== 'touch' &&
    !e.buttons &&
    !(e.ctrlKey || e.metaKey) &&
    !doc.selection
  const idle = picks && !ed.moving && !ed.handler && !ed.mode && !ed.text
  const at = idle ? `${Math.floor(pointer[0])},${Math.floor(pointer[1])},${ed.version}` : ''
  if (at === hovering.at) return
  const i = idle ? layerAt(doc, pointer[0], pointer[1], (l) => boxOf(ed, l)) : -1
  const layer = i >= 0 ? doc.layers[i]! : null
  hovering.at = at
  if (layer === hovering.layer) return
  hovering.layer = layer
  draw(ed)
}
/** the layer the hover outline shows, if any (for the tests) */
export const hovered = (): Layer | null => hovering.layer

/** the Move tool's drawing over the picture: the hover outline, and the active layer's bounds with their handles */
function overlay(ed: EditorState, ctx: CanvasRenderingContext2D): void {
  const { doc } = ed
  const { zoom, x, y } = ed.view
  const rect = (b: Box) =>
    ctx.strokeRect(
      Math.round(x + b[0] * zoom) + 0.5,
      Math.round(y + b[1] * zoom) + 0.5,
      Math.round((b[2] - b[0]) * zoom),
      Math.round((b[3] - b[1]) * zoom),
    )
  const b = idleBounds(ed)
  const outline =
    ed.tool === 'move' && !ed.moving && !ed.handler && !ed.mode && !ed.text && !doc.selection
      ? activeBounds(ed)
      : null
  ctx.save()
  ctx.strokeStyle = FRAME
  ctx.lineWidth = 1
  const over = hovering.layer
  const idle = !ed.moving && !ed.handler && !ed.mode && !ed.text && !doc.selection
  if (idle && ed.pointer && over && over !== doc.layer && doc.layers.includes(over)) {
    const hb = boxOf(ed, over)
    if (hb) {
      ctx.globalAlpha = 0.55
      rect(hb)
      ctx.globalAlpha = 1
    }
  }
  if (outline) rect(outline)
  if (b) {
    ctx.fillStyle = '#fff'
    const q = boxQuad(b)
    for (const [px, py] of [...q, ...edgeHandles(q)]) {
      const hx = Math.round(x + px * zoom - HANDLE_PX / 2) + 0.5
      const hy = Math.round(y + py * zoom - HANDLE_PX / 2) + 0.5
      ctx.fillRect(hx, hy, HANDLE_PX, HANDLE_PX)
      ctx.strokeRect(hx, hy, HANDLE_PX, HANDLE_PX)
    }
  }
  ctx.restore()
}

/** what the first-open code calls (src/editor/canvas.ts `mover`) */
export const api = { hit, cursor, hover, overlay, dragHandle }
