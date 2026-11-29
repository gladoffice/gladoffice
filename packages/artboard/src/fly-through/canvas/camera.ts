// SPDX-License-Identifier: Apache-2.0
/**
 * The canvas kind's camera (docs/spec/fly-through.md, 10.2 and 10.3), pure: where each board
 * lies, where the camera is at a driver value, and where any box on the plane shows, as one
 * CSS transform (the live layer, the planes, the video) or its 2D matrix (the stills).
 */
import type { CanvasFlyThrough } from '../../types-fly-through'
import type { PlaneShot } from '../kind'
import { trackFlyThrough, type Track } from '../track'

/** plane units: one unit is one pixel of a 1080 px high frame */
export const UNIT_FRAME = 1080
/** a board without a place lies this many units below the previous one */
const BOARD_STEP = 1350
/** the planes laid out at most */
const MAX_PLANES = 6

export const CANVAS_DEFAULTS = {
  plane: '#eeeae3',
  cardFill: '#ffffff',
  cardRadius: 24,
  tilt: 10,
}

/** a board in its resolved place */
export interface Board {
  x: number
  y: number
  rotation: number
  scale: number
  fill?: string
  shape?: string
  /** a camera stop's frame: no card, no plane (11.2) */
  camera?: boolean
}

export interface Camera {
  /** the frame's centre on the plane, units */
  x: number
  y: number
  /** degrees clockwise */
  rotation: number
  /** screen px a unit over unitPx */
  zoom: number
  /** the plane's lean, degrees */
  tiltX: number
  tiltY: number
  /** the perspective in CSS px; 0: flat (no depth) */
  perspective: number
  /** CSS px a unit at zoom 1 */
  unit: number
}

/** a box on the plane: its centre, turn, extra scale and lift */
export interface PlaneNode {
  x: number
  y: number
  rotation?: number
  /** of the box's own size (a slide plane: the board's scale) */
  scale?: number
  lift?: number
}

type Size = { width: number; height: number }
export type Mat = [number, number, number, number, number, number]

const RAD = Math.PI / 180
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 || 0

/** CSS px per plane unit for a frame */
export const unitPx = (frame: Size) => frame.height / UNIT_FRAME

/** a camera stop without a frame of its own frames every board with this margin (11.2) */
const OVERVIEW_MARGIN = 1.05

/**
 * Every stop's board in the track's order, defaults filled in (10.2). A camera stop's board
 * (`camera`, docs/spec/fly-through.md, 11.2) is only the camera's frame: its own, else the
 * overview of every other board; boards without a place lie below the last real board.
 */
export function canvasBoards(flyThrough: Pick<CanvasFlyThrough, 'boards'>, track: Track): Board[] {
  const out: Board[] = []
  let prev: Board | undefined
  const overviews: number[] = []
  for (const stop of track.stops) {
    const own = flyThrough.boards?.[stop.id]
    const camera = stop.stop.camera === true
    let board: Board
    if (own)
      board = {
        x: own.x,
        y: own.y,
        rotation: own.rotation ?? 0,
        scale: own.scale ?? 1,
        ...(own.fill ? { fill: own.fill } : {}),
        ...(own.shape ? { shape: own.shape } : {}),
      }
    else if (camera) {
      overviews.push(out.length)
      board = { x: 0, y: 0, rotation: 0, scale: 1 }
    } else if (prev) board = { x: prev.x, y: prev.y + BOARD_STEP, rotation: 0, scale: 1 }
    else
      board = {
        x: track.width / unitPx(track) / 2,
        y: UNIT_FRAME / 2,
        rotation: 0,
        scale: 1,
      }
    if (camera) board.camera = true
    else prev = board
    out.push(board)
  }
  if (overviews.length) {
    const box = overview(
      out.filter((b) => !b.camera),
      track.width / unitPx(track),
    )
    for (const i of overviews) out[i] = { ...box, camera: true }
  }
  return out
}

/** the frame that shows every board (their turned corners), turn 0, with a margin */
function overview(boards: Board[], frameW: number): Board {
  if (!boards.length) return { x: frameW / 2, y: UNIT_FRAME / 2, rotation: 0, scale: 1 }
  const xs: number[] = []
  const ys: number[] = []
  for (const b of boards)
    for (const [cx, cy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const [dx, dy] = rotate(
        (cx * frameW * b.scale) / 2,
        (cy * UNIT_FRAME * b.scale) / 2,
        b.rotation,
      )
      xs.push(b.x + dx)
      ys.push(b.y + dy)
    }
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  return {
    x: (x0 + x1) / 2,
    y: (y0 + y1) / 2,
    rotation: 0,
    scale: OVERVIEW_MARGIN * Math.max((x1 - x0) / frameW, (y1 - y0) / UNIT_FRAME),
  }
}

/** the shortest turn from a to b, degrees */
const turn = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180

/** (dx, dy) turned by `deg` degrees clockwise */
const rotate = (dx: number, dy: number, deg: number): [number, number] => {
  const c = Math.cos(deg * RAD)
  const s = Math.sin(deg * RAD)
  return [dx * c - dy * s, dx * s + dy * c]
}

/** the camera at driver t (10.3); light: never leans */
export function cameraAt(
  flyThrough: CanvasFlyThrough,
  track: Track,
  t: number,
  opts: { light?: boolean } = {},
): Camera {
  const boards = canvasBoards(flyThrough, track)
  const unit = unitPx(track)
  const depth = flyThrough.depth
    ? { tilt: clamp(flyThrough.depth.tilt ?? CANVAS_DEFAULTS.tilt, 0, 20) }
    : null
  const perspective = depth ? 2 * track.height : 0
  const rest = depth && flyThrough.tiltAtRest && !opts.light ? depth.tilt : 0
  if (!boards.length)
    return { x: 0, y: 0, rotation: 0, zoom: 1, tiltX: rest, tiltY: 0, perspective, unit }
  const last = boards.length - 1
  const c = clamp(t, 0, last)
  const i = Math.min(Math.floor(c), Math.max(0, last - 1))
  const u = c - i
  const a = boards[i]!
  const b = boards[Math.min(i + 1, last)]!
  const za = 1 / a.scale
  const zb = 1 / b.scale
  // the move seen from the leaving board's camera: the zoom-out bump and the lean's side
  const [dx, dy] = rotate(b.x - a.x, b.y - a.y, -a.rotation)
  const zg = Math.sqrt(za * zb)
  const frameU = { w: track.width / unit, h: UNIT_FRAME }
  const k = Math.min(3, 0.7 * zg * Math.max(Math.abs(dx) / frameU.w, Math.abs(dy) / frameU.h))
  const s = Math.sin(Math.PI * u)
  const lean = depth && !opts.light ? depth.tilt : 0
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    rotation: a.rotation + turn(a.rotation, b.rotation) * u,
    zoom: (za ** (1 - u) * zb ** u) / (1 + k * s),
    tiltX: rest ? rest * (1 + 0.5 * s) : lean * s,
    tiltY: 0.5 * lean * s * Math.sign(Math.round(dx)),
    perspective,
    unit,
  }
}

/** the box's offset from the frame's centre (px), its depth, turn and scale on the screen */
export function place(cam: Camera, node: PlaneNode) {
  const [sx, sy] = rotate(node.x - cam.x, node.y - cam.y, -cam.rotation)
  const k = cam.zoom * cam.unit
  return {
    x: sx * k,
    y: sy * k,
    z: cam.perspective ? (node.lift ?? 0) * k : 0,
    rotation: (node.rotation ?? 0) - cam.rotation,
    scale: cam.zoom * (node.scale ?? 1),
  }
}

/**
 * The CSS transform of a box laid out about the frame's centre (its own centre there, origin
 * its centre) that puts it at `node` under the camera
 */
export function canvasTransform(cam: Camera, node: PlaneNode, _frame?: Size): string {
  const p = place(cam, node)
  const lean =
    cam.tiltX || cam.tiltY ? `rotateX(${r4(cam.tiltX)}deg) rotateY(${r4(cam.tiltY)}deg) ` : ''
  const persp =
    cam.perspective && (lean || p.z) ? `perspective(${r4(cam.perspective)}px) ${lean}` : ''
  return `${persp}translate3d(${r4(p.x)}px, ${r4(p.y)}px, ${r4(p.z)}px) rotate(${r4(p.rotation)}deg) scale(${r4(p.scale)})`
}

/**
 * The same as a 2D matrix from the box's own px (top left 0, 0) to the frame's: exact when
 * flat, a leaning box drawn flat through its corners (as the video draws turned planes)
 */
export function nodeMatrix(cam: Camera, node: PlaneNode, box: Size, frame: Size): Mat {
  const p = place(cam, node)
  const cr = Math.cos(p.rotation * RAD)
  const sr = Math.sin(p.rotation * RAD)
  const cx = Math.cos(cam.tiltX * RAD)
  const sx = Math.sin(cam.tiltX * RAD)
  const cy = Math.cos(cam.tiltY * RAD)
  const sy = Math.sin(cam.tiltY * RAD)
  const at = (lx: number, ly: number): [number, number] => {
    // scale, turn, move (CSS applies the last function first)
    let x = (lx * cr - ly * sr) * p.scale + p.x
    let y = (lx * sr + ly * cr) * p.scale + p.y
    let z = p.z
    // rotateY then rotateX, about the frame's centre
    ;[x, z] = [x * cy + z * sy, -x * sy + z * cy]
    ;[y, z] = [y * cx - z * sx, y * sx + z * cx]
    const k = cam.perspective ? cam.perspective / Math.max(1e-3, cam.perspective - z) : 1
    return [frame.width / 2 + x * k, frame.height / 2 + y * k]
  }
  const [x0, y0] = at(-box.width / 2, -box.height / 2)
  const [x1, y1] = at(box.width / 2, -box.height / 2)
  const [x2, y2] = at(-box.width / 2, box.height / 2)
  return [
    (x1 - x0) / box.width,
    (y1 - y0) / box.width,
    (x2 - x0) / box.height,
    (y2 - y0) / box.height,
    x0,
    y0,
  ]
}

/** the fly-through a track was last drawn with (planes get only the track) */
const flyThroughs = new WeakMap<Track, CanvasFlyThrough>()
/** and by its stops, for a host that made its own track of the same stops (a still's, a render's) */
const byStops = new Map<string, CanvasFlyThrough>()
const stopsKey = (track: Track) => track.stops.map((s) => s.id).join('\n')
export function rememberCanvas(track: Track, flyThrough: CanvasFlyThrough): void {
  flyThroughs.set(track, flyThrough)
  const key = stopsKey(track)
  byStops.delete(key)
  byStops.set(key, flyThrough)
  // a few fly-throughs at once (a deck, a website's pages)
  if (byStops.size > 32) byStops.delete(byStops.keys().next().value!)
}

/**
 * The slides laid out at t (10.4): every board whose box meets the frame (with a 10 % margin),
 * at most six, the stop nearest t in front
 */
export function canvasPlanes(track: Track, t: number): PlaneShot[] {
  if (track.scenery) return []
  const made = trackFlyThrough(track)
  const flyThrough =
    flyThroughs.get(track) ??
    byStops.get(stopsKey(track)) ??
    (made?.kind === 'canvas' ? made : { kind: 'canvas' })
  const cam = cameraAt(flyThrough, track, t)
  const frame = { width: track.width, height: track.height }
  const mx = frame.width * 0.1
  const my = frame.height * 0.1
  return (
    canvasBoards(flyThrough, track)
      .map((board, index) => ({ board, index, far: Math.abs(index - t) }))
      // a camera stop has no slide to lay out (11.2)
      .filter(({ board }) => !board.camera)
      .filter(({ board }) => {
        const m = nodeMatrix(cam, board, frame, frame)
        const xs = [m[4], m[4] + m[0] * frame.width, m[4] + m[2] * frame.height]
        const ys = [m[5], m[5] + m[1] * frame.width, m[5] + m[3] * frame.height]
        xs.push(xs[1]! + xs[2]! - xs[0]!)
        ys.push(ys[1]! + ys[2]! - ys[0]!)
        return (
          Math.max(...xs) > -mx &&
          Math.min(...xs) < frame.width + mx &&
          Math.max(...ys) > -my &&
          Math.min(...ys) < frame.height + my
        )
      })
      .sort((a, b) => a.far - b.far)
      .slice(0, MAX_PLANES)
      .map(({ board, index, far }) => ({
        index,
        transform: canvasTransform(cam, board),
        opacity: 1,
        z: Math.round(1000 - far * 100),
      }))
  )
}
