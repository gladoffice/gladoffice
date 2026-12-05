// SPDX-License-Identifier: Apache-2.0
// Lottie import: baking what the editor cannot animate directly (a value computed from
// several Lottie properties) into editor keyframes.
import { evalEasing } from '../engine/easing'
import type { AnimatableProperty, Vec2 } from '../model/types'
import type { BezierShape, ImportContext, ParsedProperty, TrackSpec } from './lottie-import-read'

type Sampled = number | number[]

function lerp<T extends Sampled>(left: T, right: T, t: number): T {
  if (typeof left === 'number') return (left + ((right as number) - left) * t) as T
  return (left as number[]).map(
    (value, index) => value + (((right as number[])[index] ?? value) - value) * t,
  ) as T
}

/**
 * A parsed Lottie property's value at `timeMs`, eased as players ease it; `mix` blends two
 * values of another kind (a path).
 */
export function valueAt<T>(
  property: ParsedProperty<T>,
  timeMs: number,
  mix: (left: T, right: T, t: number) => T = lerp as never,
): T {
  const keys = property.keyframes
  if (!keys || keys.length === 0) return property.value
  if (timeMs <= keys[0].time) return keys[0].value
  for (let index = 0; index < keys.length - 1; index += 1) {
    const left = keys[index]
    const right = keys[index + 1]
    if (timeMs >= right.time) continue
    const duration = right.time - left.time
    if (duration <= 0 || left.easing.kind === 'hold') return left.value
    return mix(left.value, right.value, evalEasing(left.easing, (timeMs - left.time) / duration))
  }
  return keys.at(-1)!.value
}

/** Two paths with the same vertices blended point by point (players morph them so). */
export function mixShapes(left: BezierShape, right: BezierShape, t: number): BezierShape {
  const points = (from: Vec2[], to: Vec2[]) =>
    from.map((point, index) => ({
      x: point.x + ((to[index] ?? point).x - point.x) * t,
      y: point.y + ((to[index] ?? point).y - point.y) * t,
    }))
  return {
    vertices: points(left.vertices, right.vertices),
    inTangents: points(left.inTangents, right.inTangents),
    outTangents: points(left.outTangents, right.outTangents),
    closed: left.closed,
  }
}

/** The key times (ms) of the animated properties among `sources`, sorted, without repeats. */
function keyTimes(sources: ReadonlyArray<ParsedProperty<unknown>>): number[] {
  const times = new Set<number>()
  for (const source of sources) source.keyframes?.forEach((keyframe) => times.add(keyframe.time))
  return [...times].sort((left, right) => left - right)
}

/** Whether the animated properties among `sources` have their keys at the same times, eased alike. */
export function sharedKeys(sources: ReadonlyArray<ParsedProperty<unknown>>): boolean {
  const animated = sources.filter((source) => source.keyframes)
  const [first, ...rest] = animated
  if (!first) return true
  const keys = (source: ParsedProperty<unknown>) =>
    JSON.stringify(source.keyframes!.map((key) => [key.time, key.easing]))
  return rest.every((source) => keys(source) === keys(first))
}

/**
 * One editor track whose value `compute(timeMs)` reads several Lottie properties.
 * Null when none of `sources` is animated. With `affine` (the value moves in a straight line
 * with the one animated source) and one animated source, its own keys and easings are kept;
 * so are several sources keyed at the same times and eased alike when they are `independent`
 * (each moves its own part of the value, as the contours of a compound path);
 * otherwise the value is sampled at every frame between the first and the last key, with
 * linear steps (`ip`..`op` frames, as players draw them).
 */
export function bakedTrack(
  property: AnimatableProperty,
  sources: ReadonlyArray<ParsedProperty<unknown>>,
  compute: (timeMs: number) => number | string,
  context: ImportContext,
  affine = false,
  independent = false,
): TrackSpec | null {
  const animated = sources.filter((source) => source.keyframes)
  if (animated.length === 0) return null
  if (affine && (animated.length === 1 || (independent && sharedKeys(animated)))) {
    return {
      property,
      keyframes: animated[0].keyframes!.map((keyframe) => ({
        time: keyframe.time,
        value: compute(keyframe.time),
        easing: keyframe.easing,
      })),
    }
  }
  const times = keyTimes(animated)
  const first = times[0]
  const last = times.at(-1)!
  const step = 1000 / context.fps
  const frames: number[] = []
  for (let index = 0; first + index * step < last - 1e-6; index += 1)
    frames.push(first + index * step)
  frames.push(last)
  return {
    property,
    keyframes: frames.map((time) => ({
      time,
      value: compute(time),
      easing: { kind: 'linear' as const },
    })),
  }
}
