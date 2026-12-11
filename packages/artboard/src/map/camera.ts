// SPDX-License-Identifier: Apache-2.0
// A map's camera (docs/spec/map-element.md, 7): its stops as one keyframes step of the
// `View` group, a scale about the map's centre and a move.
import type { ElementAnimation } from '../types'
import type { MapCameraStop } from '../types-map'
import { easing } from '../animation/easing'
import { MAX_KEYFRAMES } from '../animation/effects/keyframes'

/** a frame in the map's px: [x0, y0, x1, y1] */
export type Rect = [number, number, number, number]
interface Shot {
  s: number
  cx: number
  cy: number
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

/** the View group's step: its stops held and moved between, on the map's clock from 0 */
export function cameraStep(
  stops: MapCameraStop[],
  frameOf: (view: MapCameraStop['view']) => Rect,
  w: number,
  h: number,
): ElementAnimation {
  const shots = stops.map(({ view }): Shot => {
    const [x0, y0, x1, y1] = frameOf(view)
    const s = Math.max(1, Math.min(w / Math.max(x1 - x0, 1), h / Math.max(y1 - y0, 1)))
    return { s, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }
  })
  const frame = (t: number, { s, cx, cy }: Shot) => ({
    t,
    scale: r3(s),
    x: r3(s * (w / 2 - cx)),
    y: r3(s * (h / 2 - cy)),
  })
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
