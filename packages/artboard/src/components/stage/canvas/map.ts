// SPDX-License-Identifier: Apache-2.0
/**
 * The canvas's overview map in Stage mode (docs/spec/slides-stage.md, 10.8), pure: the map's
 * camera (the whole plane fitted to the view, then the user's zoom and pan), screen points to
 * plane units, and the gestures (move, scale, turn) applied to a board or a decoration.
 */
import type { CanvasStage } from '../../../types-stage'
import type { Track } from '../../../stage/track'
import { canvasBoards, unitPx, type Camera } from '../../../stage/canvas/camera'
import { canvasExtent } from '../../../stage/canvas/paint'
import { setCanvasBoard } from '../../../stage/canvas/edit'

type Size = { width: number; height: number }

/** what the map has selected: a stop's board or a decoration (its element id) */
export type MapPick = { board: string } | { decoration: string }

/** the user's view of the map: zoom over the fitted one, pan in screen px */
export interface MapView {
  zoom: number
  x: number
  y: number
}

/** the map's camera: the plane's extent fitted to `view` with a margin, then the user's view */
export function mapCamera(stage: CanvasStage, track: Track, view: Size, user: MapView): Camera {
  const unit = unitPx(track)
  const box = canvasExtent(stage, track) ?? { x: 0, y: 0, w: track.width / unit, h: 1080 }
  const fit = 0.92 * Math.min(view.width / box.w, view.height / box.h)
  const zoom = (fit * user.zoom) / unit
  return {
    x: box.x + box.w / 2 - user.x / (zoom * unit),
    y: box.y + box.h / 2 - user.y / (zoom * unit),
    rotation: 0,
    zoom,
    tiltX: 0,
    tiltY: 0,
    perspective: 0,
    unit,
  }
}

/** a point of the view (px from its top left) on the plane, units */
export function toPlane(cam: Camera, view: Size, px: number, py: number) {
  const k = cam.zoom * cam.unit
  return { x: cam.x + (px - view.width / 2) / k, y: cam.y + (py - view.height / 2) / k }
}

/** a plane point in the view, px */
export function toView(cam: Camera, view: Size, x: number, y: number) {
  const k = cam.zoom * cam.unit
  return { x: view.width / 2 + (x - cam.x) * k, y: view.height / 2 + (y - cam.y) * k }
}

/** a picked thing's centre, turn and size factor as it stands (units, degrees) */
export function pickedPlace(stage: CanvasStage, track: Track, pick: MapPick) {
  if ('board' in pick) {
    const i = track.stops.findIndex((s) => s.id === pick.board)
    const b = canvasBoards(stage, track)[i]
    return b ? { x: b.x, y: b.y, rotation: b.rotation, scale: b.scale } : null
  }
  const el = stage.decorations?.find((d) => d.element.id === pick.decoration)?.element
  return el
    ? { x: el.x + el.width / 2, y: el.y + el.height / 2, rotation: el.rotation ?? 0, scale: 1 }
    : null
}

/** a gesture from where the thing stood (`base`, `pickedPlace`): moved, scaled and turned */
export interface Gesture {
  dx?: number
  dy?: number
  /** a factor of the size it had */
  scale?: number
  /** degrees added to its turn */
  turn?: number
}

const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round = (v: number) => Math.round(v * 100) / 100

/**
 * Put the picked thing where `base` moved by `g` puts it, on a draft stage (the editor's
 * `mapDocument`): a board's place is written (a board without one gets one); a decoration's
 * element is moved, scaled about its centre and turned
 */
export function applyGesture(
  stage: CanvasStage,
  pick: MapPick,
  base: { x: number; y: number; rotation: number; scale: number; width?: number; height?: number },
  g: Gesture,
): void {
  const x = round(base.x + (g.dx ?? 0))
  const y = round(base.y + (g.dy ?? 0))
  const rotation = round(wrap(base.rotation + (g.turn ?? 0)))
  if ('board' in pick) {
    const own = stage.boards?.[pick.board]
    const scale = round(clamp(base.scale * (g.scale ?? 1), 0.05, 20))
    setCanvasBoard(stage, pick.board, {
      ...own,
      x,
      y,
      ...(rotation ? { rotation } : {}),
      ...(scale !== 1 ? { scale } : {}),
    })
    if (!rotation) delete stage.boards?.[pick.board]?.rotation
    if (scale === 1) delete stage.boards?.[pick.board]?.scale
    return
  }
  const el = stage.decorations?.find((d) => d.element.id === pick.decoration)?.element
  if (!el) return
  const k = g.scale ?? 1
  const width = round(Math.max(1, (base.width ?? el.width) * k))
  const height = round(Math.max(1, (base.height ?? el.height) * k))
  Object.assign(el, { x: round(x - width / 2), y: round(y - height / 2), width, height, rotation })
}
