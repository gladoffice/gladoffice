// SPDX-License-Identifier: Apache-2.0
// The curve editor's geometry (docs/spec/svg-editor.md, Curve editor): a track's values over
// time, each track scaled to its own range so several overlay in one graph.
import { easingHandles, evalEasing } from '../../engine/easing'
import type { AnimTrack, Easing, Keyframe, Vec2 } from '../../model/types'

/** The time the graph shows, in ms. */
export interface CurveWindow {
  start: number
  end: number
}

export interface CurveScale extends CurveWindow {
  min: number
  max: number
  width: number
  height: number
}

/** Room above and below the values, and around the graph, in px. */
export const PAD = 12

/** The tracks a curve can show: numbers that move smoothly (not path data, nor IK bend). */
export function isCurveTrack(track: AnimTrack): boolean {
  return (
    track.property !== 'ikBend' &&
    track.keyframes.length > 0 &&
    track.keyframes.every((key) => typeof key.value === 'number')
  )
}

/**
 * The track's scale over the window: the range of the keys that draw in it (with their
 * neighbours, so a segment crossing an edge fits), eased overshoots included, never flat.
 */
export function curveScale(
  track: AnimTrack,
  view: CurveWindow,
  width: number,
  height: number,
): CurveScale {
  let min = Infinity
  let max = -Infinity
  const keys = track.keyframes
  const inside = (key: Keyframe | undefined) =>
    key !== undefined && key.time >= view.start && key.time <= view.end
  const before = keys.filter((key) => key.time < view.start).length - 1
  const after = keys.findIndex((key) => key.time > view.end)
  keys.forEach((key, index) => {
    if (
      !inside(key) &&
      !inside(keys[index - 1]) &&
      !inside(keys[index + 1]) &&
      index !== before &&
      index !== after
    )
      return
    const value = key.value as number
    min = Math.min(min, value)
    max = Math.max(max, value)
    const next = keys[index + 1]
    const handles = next && easingHandles(key.easing)
    if (!handles) return
    const span = (next.value as number) - value
    for (const y of [handles.p1.y, handles.p2.y]) {
      min = Math.min(min, value + y * span)
      max = Math.max(max, value + y * span)
    }
  })
  // in proportion for huge values, whose neighbouring numbers are more than 1 apart
  const size = Math.max(1, Math.abs(min), Math.abs(max))
  if (max - min < size * 1e-9) {
    min -= Math.max(1, size * 1e-3)
    max += Math.max(1, size * 1e-3)
  }
  const end = Math.max(view.start + 1, view.end)
  return { start: view.start, end, min, max, width, height }
}

// never zero, so a graph squeezed to its padding still maps every point
const inner = (size: number) => Math.max(1, size - 2 * PAD)

export const toX = (scale: CurveScale, time: number) =>
  PAD + ((time - scale.start) / (scale.end - scale.start)) * inner(scale.width)
export const toY = (scale: CurveScale, value: number) =>
  PAD + ((scale.max - value) / (scale.max - scale.min)) * inner(scale.height)
export const fromX = (scale: CurveScale, x: number) =>
  scale.start + ((x - PAD) / inner(scale.width)) * (scale.end - scale.start)
export const fromY = (scale: CurveScale, y: number) =>
  scale.max - ((y - PAD) / inner(scale.height)) * (scale.max - scale.min)

/** The track's curve as path data: each segment sampled through its easing. */
export function curvePath(track: AnimTrack, scale: CurveScale, samples = 32): string {
  const keys = track.keyframes
  const point = (time: number, value: number) =>
    `${toX(scale, time).toFixed(2)} ${toY(scale, value).toFixed(2)}`
  const first = keys[0]!
  let d = `M ${toX(scale, Math.min(0, scale.start)).toFixed(2)} ${toY(scale, first.value as number).toFixed(2)} L ${point(first.time, first.value as number)}`
  keys.forEach((key, index) => {
    const next = keys[index + 1]
    if (!next) return
    const from = key.value as number
    const span = (next.value as number) - from
    const length = next.time - key.time
    if (key.easing.kind === 'hold') {
      d += ` L ${point(next.time, from)} L ${point(next.time, from + span)}`
      return
    }
    for (let step = 1; step <= samples; step += 1) {
      const t = step / samples
      d += ` L ${point(key.time + t * length, from + evalEasing(key.easing, t) * span)}`
    }
  })
  const last = keys.at(-1)!
  return `${d} L ${point(Math.max(scale.end, last.time), last.value as number)}`
}

/** A segment's handles where the graph draws them, or null when its easing has none. */
export function handlePoints(
  key: Keyframe,
  next: Keyframe,
  scale: CurveScale,
): { p1: Vec2; p2: Vec2 } | null {
  const handles = easingHandles(key.easing)
  if (!handles) return null
  const at = (handle: Vec2): Vec2 => ({
    x: toX(scale, key.time + handle.x * (next.time - key.time)),
    y: toY(
      scale,
      (key.value as number) + handle.y * ((next.value as number) - (key.value as number)),
    ),
  })
  return { p1: at(handles.p1), p2: at(handles.p2) }
}

/**
 * The easing a dragged handle makes: x is the time across the segment (0 to 1), y the share of
 * the value change (−1 to 2, as the easing editor). A flat segment keeps the handle's y.
 */
export function easingWithHandle(
  key: Keyframe,
  next: Keyframe,
  handle: 'p1' | 'p2',
  point: { time: number; value: number },
): Easing {
  const handles = easingHandles(key.easing) ?? easingHandles({ kind: 'linear' })!
  const span = (next.value as number) - (key.value as number)
  const x = Math.min(1, Math.max(0, (point.time - key.time) / (next.time - key.time)))
  const y =
    Math.abs(span) < 1e-9
      ? handles[handle].y
      : Math.min(2, Math.max(-1, (point.value - (key.value as number)) / span))
  return { kind: 'bezier', ...handles, [handle]: { x: round(x), y: round(y) } }
}

/** The easing with one handle moved by a nudge, kept in the easing editor's ranges. */
export function nudgedEasing(easing: Easing, handle: 'p1' | 'p2', dx: number, dy: number): Easing {
  const handles = easingHandles(easing) ?? easingHandles({ kind: 'linear' })!
  const moved = {
    x: round(Math.min(1, Math.max(0, handles[handle].x + dx))),
    y: round(Math.min(2, Math.max(-1, handles[handle].y + dy))),
  }
  return { kind: 'bezier', ...handles, [handle]: moved }
}

const round = (value: number) => Math.round(value * 1000) / 1000

/** About `count` round values (1, 2 or 5 times a power of ten apart) between min and max. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  const rough = (max - min) / count
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((m) => m * power).find((candidate) => candidate >= rough)!
  const ticks: number[] = []
  for (let value = Math.ceil(min / step) * step; value <= max + step * 1e-9; value += step)
    ticks.push(Math.round(value / step) * step)
  return ticks.map((value) => Number(value.toPrecision(12)))
}

/**
 * Where a key dragged or nudged to `time` lands: on a frame, inside the animation, or null
 * when another key of its track is there.
 */
export function keyTime(
  track: AnimTrack,
  key: Keyframe,
  time: number,
  frame: number,
  duration: number,
): number | null {
  const snapped =
    Math.round(Math.min(duration, Math.max(0, Math.round(time / frame) * frame)) * 1000) / 1000
  const taken = track.keyframes.some(
    (other) => other.id !== key.id && Math.abs(other.time - snapped) < frame - 1e-6,
  )
  return taken ? null : snapped
}

/**
 * The window that frames the keys (padded by a tenth each side, at least five frames wide),
 * or the whole animation when there are none.
 */
export function framedWindow(times: number[], frame: number, duration: number): CurveWindow {
  if (times.length === 0) return { start: 0, end: duration }
  const first = Math.min(...times)
  const last = Math.max(...times)
  const pad = Math.max((last - first) / 10, frame * 2.5)
  return { start: first - pad, end: last + pad }
}
