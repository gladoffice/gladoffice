// SPDX-License-Identifier: Apache-2.0
// The camera's way over one element (docs/spec/video.md, 15): places to look at become Custom
// motion steps that scale and move it. Pure; a screen recording's zooms and the zoomPath op.
import { MAX_KEYFRAMES, keyframesParam, type Keyframe } from '../animation/effects/keyframes'
import type { ElementAnimation } from '../types'

export interface ZoomStop {
  /** ms on the scene's clock: the camera is there from `at` to `until` */
  at: number
  until: number
  /** the place, % of the element */
  x: number
  y: number
  scale: number
}

/** ms the camera takes in, out and at least between two places */
export const ZOOM_MOVE = 800
export const ZOOM_PAN = 300
/** the first and the last keyframe, and two for each place */
const STOPS_A_STEP = (MAX_KEYFRAMES - 2) / 2

const EASE = 'ease-in-out'

/** no time to come back to rest between them */
const near = (before: ZoomStop, stop: ZoomStop) => stop.at - before.until < 2 * ZOOM_MOVE

/**
 * The stops of a longer recording in its scene from `from` to `to` (ms), on the scene's clock. A
 * cut never falls on the camera's way: it stays for the cut and leaves after it.
 */
export function stopsBetween(stops: readonly ZoomStop[], from: number, to: number): ZoomStop[] {
  return stops.flatMap((stop, i) => {
    const next = stops[i + 1]
    const gone = next && near(stop, next) ? next.at : stop.until + ZOOM_MOVE
    const leavesAt = (cut: number) => stop.until <= cut && cut <= gone
    const until = leavesAt(from) ? from + 1 : leavesAt(to) ? to : Math.min(stop.until, to)
    if (until <= from || stop.at >= to) return []
    // one that begins right at a cut was not come to before it
    const comes = stop.at > from || (from > 0 && stop.at === from)
    const at = comes ? Math.max(stop.at - from, ZOOM_PAN + 1) : 0
    return [{ ...stop, at, until: until - from }]
  })
}

/** the places the camera goes to without coming back to rest between them */
function trips(stops: readonly ZoomStop[]): ZoomStop[][] {
  const out: ZoomStop[][] = []
  for (const stop of stops) {
    const trip = out.at(-1)
    if (!trip || !near(trip.at(-1)!, stop)) out.push([stop])
    else if (trip.length < STOPS_A_STEP) trip.push(stop)
    // no time to come back to rest before it: the next one with time begins the next step
  }
  return out
}

/** The steps, to be put on an element of this size in a scene `length` ms long; stops in order. */
export function zoomSteps(
  stops: readonly ZoomStop[],
  { width, height }: { width: number; height: number },
  length: number,
  order: number,
): ElementAnimation[] {
  /** the place in the middle, as far as the element still covers its own box */
  const move = (percent: number, size: number, scale: number) => {
    const most = ((scale - 1) * size) / 2
    const by = ((50 - percent) / 100) * size * scale
    return Math.round(Math.min(most, Math.max(-most, by)) * 100) / 100 + 0
  }
  return trips(stops).map((trip) => {
    const first = trip[0]!
    const last = trip.at(-1)!
    const start = Math.round(Math.max(0, first.at - ZOOM_MOVE))
    const comesBack = last.until + ZOOM_MOVE <= length
    const end = Math.round(comesBack ? last.until + ZOOM_MOVE : Math.max(last.until, first.at + 1))
    const rest = { x: 0, y: 0, scale: 1 }
    const key = (at: number, to: typeof rest, ease?: string): Keyframe => ({
      offset: Math.round(((at - start) / (end - start)) * 1e6) / 1e6,
      ...to,
      ...(ease ? { ease } : {}),
    })
    const kf = [
      ...(first.at > start ? [key(start, rest, EASE)] : []),
      ...trip.flatMap((stop) => {
        const { scale } = stop
        const to = { x: move(stop.x, width, scale), y: move(stop.y, height, scale), scale }
        const leaves = stop !== last || comesBack
        return [key(stop.at, to), key(stop.until, to, leaves ? EASE : undefined)]
      }),
      ...(comesBack ? [key(end, rest)] : []),
    ]
    return {
      effect: 'keyframes',
      duration: end - start,
      delay: 0,
      trigger: 'auto',
      order,
      at: start,
      params: { kf: keyframesParam(kf), zoomPath: true },
    }
  })
}

/** whether a step was written here */
export const isZoomStep = (step: ElementAnimation) => step.params?.zoomPath === true
