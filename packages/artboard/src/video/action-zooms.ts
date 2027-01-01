// SPDX-License-Identifier: Apache-2.0
// Where things happen in a screen recording (docs/spec/video.md, 15): from marks, where the
// pointer moved or the picture changed, to the places the camera looks at. Pure.
import { ZOOM_MOVE, type ZoomStop } from './zoom-path'

export interface ActionMark {
  /** ms */
  at: number
  /** left, top, right, bottom, 0 to 1 of the picture; absent: the view as a whole changed */
  box?: readonly [number, number, number, number]
}

/** the widest place, a share of the picture */
const REACH = 0.45
/** ms: a longer rest ends the place */
const QUIET = 2500
/** ms the camera stays after the last mark */
const LINGER = 1500
/** ms: less is something passing */
const LEAST = 1000
const SCALE = 2
/** the share of the frame the place may fill */
const FILL = 0.8

/** the camera's stops in a recording `length` ms long; marks in order */
export function zoomStops(marks: readonly ActionMark[], length: number): ZoomStop[] {
  const places: { from: number; last: number; end: number; box: number[] }[] = []
  let open = false
  for (const { at, box } of marks) {
    const place = open ? places.at(-1) : undefined
    if (!box) {
      if (place) place.end = Math.min(place.end, at)
      open = false
      continue
    }
    const [l, t, r, b] = box
    const all = place && [
      Math.min(place.box[0]!, l),
      Math.min(place.box[1]!, t),
      Math.max(place.box[2]!, r),
      Math.max(place.box[3]!, b),
    ]
    if (
      place &&
      all &&
      at - place.last <= QUIET &&
      all[2]! - all[0]! <= REACH &&
      all[3]! - all[1]! <= REACH
    )
      Object.assign(place, { last: at, end: at + LINGER, box: all })
    else {
      if (place) place.end = Math.min(place.end, at)
      places.push({ from: at, last: at, end: at + LINGER, box: [...box] })
      open = true
    }
  }
  const stops: ZoomStop[] = []
  for (const { from, last, end, box } of places) {
    if (last - from < LEAST) continue
    const before = stops.at(-1)
    // the one before keeps its least time, then the camera needs its way
    if (before) before.until = Math.min(before.until, Math.max(before.at + LEAST, from - ZOOM_MOVE))
    const at = Math.max(from, before ? before.until + ZOOM_MOVE : 0)
    const until = Math.min(end, length)
    if (until - at < LEAST / 2) continue
    const [l, t, r, b] = box as [number, number, number, number]
    stops.push({
      at: Math.round(at),
      until: Math.round(until),
      x: Math.round((l + r) * 500) / 10,
      y: Math.round((t + b) * 500) / 10,
      scale: Math.round(Math.min(SCALE, FILL / Math.max(r - l, b - t, 0.01)) * 100) / 100,
    })
  }
  return stops
}

/** the size the picture is compared at */
export const WATCH = { width: 320, height: 180 } as const
/** a channel's difference that is more than the video codec's own noise */
const DIFFERS = 24
/** pixels at that size: fewer are a caret or a clock's figure */
const FEW = 10
/** the share of the picture from which the view as a whole changed */
const VIEW = 0.2
/** the squares changes are counted in, px */
const CELL = 20

/** the share of the picture that differs at all from which it moved */
const MOVES = 0.005

/**
 * Whether anything moved between two frames, a camera's noise included. A screen stands still
 * between the things done on it; a film never does.
 */
export function moved(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  let differs = 0
  // green alone: every change of light shows in it
  for (let p = 1; p < a.length; p += 4) if (Math.abs(a[p]! - b[p]!) > 1) differs++
  return differs > (MOVES * a.length) / 4
}

/** what changed between two frames (RGBA, `WATCH` large); null: nothing to look at */
export function changeBetween(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  at: number,
): ActionMark | null {
  const { width, height } = WATCH
  const columns = width / CELL
  const cells = new Uint16Array(columns * (height / CELL))
  const changed: number[] = []
  for (let i = 0; i < width * height; i++) {
    const p = i * 4
    const by = Math.max(
      Math.abs(a[p]! - b[p]!),
      Math.abs(a[p + 1]! - b[p + 1]!),
      Math.abs(a[p + 2]! - b[p + 2]!),
    )
    if (by <= DIFFERS) continue
    changed.push(i)
    cells[Math.floor(i / width / CELL) * columns + Math.floor((i % width) / CELL)]!++
  }
  if (changed.length > VIEW * width * height) return { at }
  // most of it: the fullest square, and what changed as near to it as one place can be
  const fullest = cells.indexOf(Math.max(...cells))
  const cx = ((fullest % columns) + 0.5) * CELL
  const cy = (Math.floor(fullest / columns) + 0.5) * CELL
  let count = 0
  const box: [number, number, number, number] = [width, height, 0, 0]
  for (const i of changed) {
    const x = i % width
    const y = Math.floor(i / width)
    if (Math.abs(x - cx) > (REACH / 2) * width || Math.abs(y - cy) > (REACH / 2) * height) continue
    count++
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], y)
    box[2] = Math.max(box[2], x + 1)
    box[3] = Math.max(box[3], y + 1)
  }
  if (count < FEW) return null
  // thin text that scrolls changes few pixels, but all over
  if (count < changed.length / 2) return { at }
  return { at, box: [box[0] / width, box[1] / height, box[2] / width, box[3] / height] }
}
