// SPDX-License-Identifier: Apache-2.0
// A map's camera (docs/spec/map-element.md, 7): its stops as one keyframes step of the
// `View` group, a scale about the map's centre and a move.
import type { ElementAnimation } from '../types'
import { MAP_ZOOM_MAX, type MapCameraStop } from '../types-map'
import { easing } from '../animation/easing'
import { KEYFRAME_LIMITS, MAX_KEYFRAMES } from '../animation/effects/keyframes'

/** a frame in the map's px: [x0, y0, x1, y1] */
export type Rect = [number, number, number, number]
interface Shot {
  s: number
  cx: number
  cy: number
  frame: Rect
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

/**
 * the largest scale about (cx, cy) whose keyframe the reader and the document check keep:
 * the keyframes clamp a larger scale or move, which the other fields would not follow (an
 * easing's overshoot past a stop included)
 */
const mostScale = (cx: number, cy: number, w: number, h: number) =>
  Math.min(
    MAP_ZOOM_MAX,
    KEYFRAME_LIMITS.scale[1],
    KEYFRAME_LIMITS.x[1] / Math.max(1, Math.abs(w / 2 - cx)),
    KEYFRAME_LIMITS.y[1] / Math.max(1, Math.abs(h / 2 - cy)),
  )

/** each stop's frame and the scale that fits it to the map */
export const cameraShots = (
  stops: MapCameraStop[],
  frameOf: (view: MapCameraStop['view']) => Rect,
  w: number,
  h: number,
): Shot[] =>
  stops.map(({ view }) => {
    const frame = frameOf(view)
    const [x0, y0, x1, y1] = frame
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2]
    const fit = Math.min(w / Math.max(x1 - x0, 1), h / Math.max(y1 - y0, 1))
    return { s: Math.max(1, Math.min(mostScale(cx, cy, w, h), fit)), cx, cy, frame }
  })

/** ms on the map's clock when the camera's last move ends (map-element.md, 7) */
export function cameraEnd(stops: MapCameraStop[]): number {
  let end = 0
  for (const stop of stops.slice(1))
    end = Math.max(end, stop.at ?? end + 500) + (stop.duration ?? 2000)
  return end
}

/** the View group's step: its stops held and moved between, on the map's clock from 0 */
export function cameraStep(
  stops: MapCameraStop[],
  shots: Shot[],
  w: number,
  h: number,
): ElementAnimation {
  const frame = (t: number, { s: eased, cx, cy }: Pick<Shot, 's' | 'cx' | 'cy'>) => {
    const s = Math.min(eased, mostScale(cx, cy, w, h))
    return { t, scale: r3(s), x: r3(s * (w / 2 - cx)), y: r3(s * (h / 2 - cy)) }
  }
  const moves = Math.max(1, stops.length - 1)
  const samples = Math.max(2, Math.min(10, Math.floor((MAX_KEYFRAMES - 1) / moves) - 1))
  const list = [frame(0, shots[0]!)]
  let end = 0
  for (let i = 1; i < stops.length; i++) {
    const stop = stops[i]!
    const start = Math.max(end, stop.at ?? end + 500)
    const duration = stop.duration ?? 2000
    const ease = easing(stop.easing ?? 'glide')
    const [a, b] = [shots[i - 1]!, shots[i]!]
    if (start > end) list.push(frame(start, a))
    for (let j = 1; j <= samples; j++) {
      const u = j / samples
      const e = ease(u)
      const s = a.s ** (1 - e) * b.s ** e
      // the centre moves with the window's size, so the place zoomed to stays in view
      const k = Math.abs(a.s - b.s) < 1e-6 ? e : (1 / s - 1 / a.s) / (1 / b.s - 1 / a.s)
      list.push(
        frame(start + u * duration, {
          s,
          cx: a.cx + (b.cx - a.cx) * k,
          cy: a.cy + (b.cy - a.cy) * k,
        }),
      )
    }
    end = start + duration
  }
  const total = Math.max(end, 1)
  // a starting view alone: held at the end too, or the step's end would show the whole map
  if (list.length === 1) list.push(frame(total, shots[0]!))
  const kf = list.map(({ t, ...k }) => ({ offset: Math.round((t / total) * 1e4) / 1e4, ...k }))
  return {
    effect: 'keyframes',
    duration: Math.round(total),
    delay: 0,
    trigger: 'auto',
    order: 0,
    params: { kf: JSON.stringify(kf) },
  }
}

export const cameraScales = (camera: ElementAnimation): { offset: number; scale: number }[] =>
  JSON.parse(String(camera.params?.kf ?? '[]'))

/** the camera's largest scale from `t0` to `t1` ms on its clock, its keyframes interpolated */
export function cameraMostBetween(camera: ElementAnimation, t0: number, t1: number): number {
  const kf = cameraScales(camera).map((k) => ({ t: k.offset * camera.duration, s: k.scale }))
  const at = (t: number) => {
    const i = kf.findIndex((k) => k.t >= t)
    if (i <= 0) return kf.at(i)?.s ?? 1
    const [a, b] = [kf[i - 1]!, kf[i]!]
    return a.s + ((b.s - a.s) * (t - a.t)) / Math.max(b.t - a.t, 1e-6)
  }
  return Math.max(at(t0), at(t1), ...kf.filter((k) => k.t > t0 && k.t < t1).map((k) => k.s))
}

// docs/spec/map-element.md, 7, Sizes on screen: `origin` is the anchor in % of the part's box
export function counterStep(
  camera: ElementAnimation,
  viewId: string,
  [ox, oy]: [number, number],
): ElementAnimation {
  const scales = cameraScales(camera)
  const kf = scales.map(({ offset, scale }, i) => {
    // the camera's scale is linear between its keyframes, so its inverse runs on
    // r·u / (1 + (r − 1)·u): a bezier with that curve's slopes at both ends
    const r = (scales[i + 1]?.scale ?? scale) / scale
    const ease = `cubic-bezier(0.333, ${r3(r / 3)}, 0.667, ${r3(1 - 1 / (3 * r))})`
    return { offset, scale: r3(1 / scale), ...(Math.abs(r - 1) > 1e-3 ? { ease } : {}) }
  })
  const params: Record<string, string | boolean> = { kf: JSON.stringify(kf), add: true }
  if (ox !== 50 || oy !== 50) params.origin = `${r3(ox)} ${r3(oy)}`
  return { ...camera, sync: viewId, params }
}
