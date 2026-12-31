// SPDX-License-Identifier: Apache-2.0
// Lottie export, part 1 (lottie-export.ts): the export context types, colours, the background
// layer and the animated properties (tracks, easing, skew, opacity and the layer transform).
import { EASING_PRESETS } from '../engine/easing'
import { hasBackground } from '../model/background'
import { parseColor as parseCssColor } from '@gladoffice/ui/color'
import { clamp } from '../model/geometry'
import { sampleTrack } from '../engine/sample'
import type { TranslationMessage, TranslationVars } from '../i18n'
import '../i18n/en-late'
import type {
  AnimatableProperty,
  AnimTrack,
  BoneId,
  Easing,
  GradientPaint,
  Project,
  SceneNode,
  Vec2,
} from '../model/types'

export type JsonObject = Record<string, unknown>
type TransformProperty = 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'opacity'

export interface ExportContext {
  project: Project
  warnings: string[]
  warningMessages: TranslationMessage[]
  warningSet: Set<string>
  tracks: Map<string, Map<AnimatableProperty, AnimTrack>>
  /** The last layer `ind` handed out. */
  layerIndex: number
  /** The null layer of each bone. */
  boneLayerIndex: Map<BoneId, number>
}

export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

export interface TimedValue<T> {
  time: number
  value: T
  easing: Easing
}

export function warn(
  context: ExportContext,
  message: string,
  key: string,
  vars?: TranslationVars,
): void {
  if (context.warningSet.has(message)) return
  context.warningSet.add(message)
  context.warnings.push(message)
  context.warningMessages.push(vars ? { key, vars } : { key })
}

export function cleanNumber(value: number): number {
  return Math.abs(value) < 1e-12 ? 0 : value
}

/**
 * A gradient's Lottie properties (`t`, `s`, `e`, `h`, `a`, `g`) as lottie-web draws them, in
 * the shape's own coordinates: the colour stops `[offset, r, g, b]`, then the opacity stops
 * `[offset, alpha]` when a stop is not opaque; a radial gradient's focal point as the
 * highlight `h` (percent of the radius) at `a` degrees. Null without a valid stop;
 * `invalidStop` is called for each stop whose colour does not parse.
 */
export function gradientProperties(
  paint: GradientPaint,
  invalidStop: () => void,
): JsonObject | null {
  const stops = paint.stops.flatMap((stop) => {
    const color = parseColor(stop.color)
    if (!color) invalidStop()
    return color
      ? [{ offset: clamp(stop.offset), color, opacity: clamp(stop.opacity) * color.a }]
      : []
  })
  if (stops.length === 0) return null
  stops.sort((left, right) => left.offset - right.offset)
  const colors = stops.flatMap(({ offset, color }) => [offset, color.r, color.g, color.b])
  const alphas = stops.some((stop) => stop.opacity < 1)
    ? stops.flatMap(({ offset, opacity }) => [offset, opacity])
    : []
  const g = { p: stops.length, k: { a: 0, k: [...colors, ...alphas] } }
  const point = (value: Vec2) => ({ a: 0, k: [value.x, value.y] })
  if (paint.kind === 'linear-gradient') return { t: 1, s: point(paint.from), e: point(paint.to), g }
  const { center, radius } = paint
  const focal = paint.focal ?? center
  const distance = Math.hypot(focal.x - center.x, focal.y - center.y)
  const angle = distance === 0 ? 0 : Math.atan2(focal.y - center.y, focal.x - center.x)
  return {
    t: 2,
    s: point(center),
    e: point({ x: center.x + radius, y: center.y }),
    h: { a: 0, k: radius > 0 ? (distance / radius) * 100 : 0 },
    a: { a: 0, k: (angle * 180) / Math.PI },
    g,
  }
}

/** A CSS colour with 0-1 channels (Lottie's), or null. */
export function parseColor(value: string): Rgba | null {
  const color = parseCssColor(value)
  return color && { r: color.r / 255, g: color.g / 255, b: color.b / 255, a: color.a }
}

export function lottieColor(color: Rgba): number[] {
  return [color.r, color.g, color.b, 1]
}

function hexByte(value: number): string {
  return Math.round(clamp(value) * 255)
    .toString(16)
    .padStart(2, '0')
}

/** Marks the artboard background layer, which the importer reads back as the background. */
export const BACKGROUND_LAYER_MATCH = 'gladoffice:background'

/**
 * The artboard background as a solid layer under everything (docs/spec/svg-editor.md,
 * Artboard settings); none for None.
 */
export function backgroundLayer(context: ExportContext): JsonObject | null {
  const { project } = context
  const color = hasBackground(project.background) ? parseColor(project.background) : null
  if (!color) return null
  return {
    ddd: 0,
    ind: ++context.layerIndex,
    ty: 1,
    nm: 'Background',
    mn: BACKGROUND_LAYER_MATCH,
    sr: 1,
    ks: {
      o: { a: 0, k: Math.round(color.a * 100) },
      r: { a: 0, k: 0 },
      p: { a: 0, k: [0, 0, 0] },
      a: { a: 0, k: [0, 0, 0] },
      s: { a: 0, k: [100, 100, 100] },
    },
    ao: 0,
    sc: `#${hexByte(color.r)}${hexByte(color.g)}${hexByte(color.b)}`,
    sw: project.width,
    sh: project.height,
    ip: 0,
    op: (project.duration * project.fps) / 1000,
    st: 0,
    bm: 0,
  }
}

export function sortedTrack(track: AnimTrack): AnimTrack {
  return { ...track, keyframes: [...track.keyframes].sort((left, right) => left.time - right.time) }
}

export function trackFor(
  node: SceneNode,
  property: AnimatableProperty,
  context: ExportContext,
): AnimTrack | undefined {
  const track = context.tracks.get(node.id)?.get(property)
  return track && track.keyframes.length > 0 ? track : undefined
}

function easingHandles(easing: Easing): JsonObject {
  if (easing.kind === 'hold') return { h: 1 }
  const handles =
    easing.kind === 'linear'
      ? { p1: { x: 0, y: 0 }, p2: { x: 1, y: 1 } }
      : easing.kind === 'preset'
        ? EASING_PRESETS[easing.name]
        : easing
  return {
    o: { x: handles.p1.x, y: handles.p1.y },
    i: { x: handles.p2.x, y: handles.p2.y },
  }
}

/**
 * How far apart (frames) the keys of a jump are written: small enough that the segment after
 * the jump, one millionth of a frame shorter, moves nothing visibly.
 */
const JUMP_FRAMES = 1e-6

export function animatedProperty<T>(
  points: TimedValue<T>[],
  context: ExportContext,
  encode: (value: T) => unknown,
  wrapShape = false,
): JsonObject {
  const frame = (time: number) => (time * context.project.fps) / 1000
  const firstTime = points[0]?.time
  const lastTime = points.at(-1)?.time
  // one value throughout (one key, or equal keys at one time): players need two keys or more
  // to animate (lottie-web reads the next key's time), so it is written static
  if (
    points.length > 0 &&
    firstTime === lastTime &&
    points.every((point) => JSON.stringify(point.value) === JSON.stringify(points[0]!.value))
  ) {
    const value = encode(points[0]!.value)
    // a scalar's static value is a number
    return { a: 0, k: Array.isArray(value) && value.length === 1 ? value[0] : value }
  }
  let repeat = 0
  let step = 0
  const keyframes = points.map((point, index) => {
    const encoded = encode(point.value)
    const value = wrapShape ? [encoded] : encoded
    // A jump (keys at one time) shows its first value at that time, as `sampleTrack` does,
    // so each later key there starts a little after the one before: a millionth of a frame,
    // or less when the next key or the next whole frame is nearer, so the keys keep their
    // order and the frame after the jump shows the later value. At the last time
    // the sampler shows the last value, as players do with keys at one time, unless it is
    // the first time too (every key at one time): there the first value shows, then the last.
    if (index > 0 && points[index - 1]!.time === point.time) repeat += 1
    else {
      repeat = 0
      let last = index
      while (points[last + 1]?.time === point.time) last += 1
      const after = points[last + 1]
      const room = after ? frame(after.time) - frame(point.time) : Infinity
      // and before the next whole frame, which must show the later value (review 2026-12-06)
      const at = frame(point.time)
      const toFrame = Math.ceil(at) - at
      step = Math.min(
        JUMP_FRAMES,
        Math.min(room, toFrame > 0 ? toFrame : Infinity) / (last - index + 2),
      )
    }
    const shift = point.time === lastTime && lastTime !== firstTime ? 0 : repeat * step
    const result: JsonObject = {
      t: frame(point.time) + shift,
      s: value,
    }
    const next = points[index + 1]
    if (next) {
      const nextEncoded = encode(next.value)
      result.e = wrapShape ? [nextEncoded] : nextEncoded
      Object.assign(result, easingHandles(point.easing))
    }
    return result
  })
  return { a: 1, k: keyframes }
}

function numberTrackPoints(
  track: AnimTrack,
  context: ExportContext,
  scale = 1,
): TimedValue<number>[] | null {
  const points: TimedValue<number>[] = []
  for (const keyframe of track.keyframes) {
    if (typeof keyframe.value !== 'number' || !Number.isFinite(keyframe.value)) {
      warn(
        context,
        `Animation “${track.property}” on node “${track.nodeId}” contains a non-numeric value and was skipped.`,
        'io.lottie.nonNumericAnimation',
        { property: track.property, node: track.nodeId },
      )
      return null
    }
    points.push({ time: keyframe.time, value: keyframe.value * scale, easing: keyframe.easing })
  }
  return points.sort((left, right) => left.time - right.time)
}

export function scalarProperty(
  node: SceneNode,
  property: TransformProperty | 'strokeWidth' | 'dashOffset',
  baseValue: number,
  context: ExportContext,
  scale = 1,
): JsonObject {
  return scalarFromTrack(trackFor(node, property, context), baseValue, context, scale)
}

export function scalarFromTrack(
  track: AnimTrack | undefined,
  baseValue: number,
  context: ExportContext,
  scale = 1,
): JsonObject {
  if (!track) return { a: 0, k: baseValue * scale }
  const points = numberTrackPoints(track, context, scale)
  return points
    ? animatedProperty(points, context, (value) => [value])
    : { a: 0, k: baseValue * scale }
}

function keyframeEasingAt(track: AnimTrack, time: number): Easing {
  const keyframes = track.keyframes
  for (let index = keyframes.length - 1; index >= 0; index -= 1) {
    if (time >= keyframes[index].time) return keyframes[index].easing
  }
  return keyframes[0]?.easing ?? { kind: 'linear' }
}

function sameTimes(left: AnimTrack | undefined, right: AnimTrack | undefined): boolean {
  if (!left || !right) return true
  const leftTimes = left.keyframes.map((keyframe) => keyframe.time)
  const rightTimes = right.keyframes.map((keyframe) => keyframe.time)
  return (
    leftTimes.length === rightTimes.length &&
    leftTimes.every((time, index) => time === rightTimes[index])
  )
}

function sameEasing(left: Easing, right: Easing): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function vectorProperty(
  node: SceneNode,
  firstProperty: 'x' | 'scaleX',
  secondProperty: 'y' | 'scaleY',
  firstBase: number,
  secondBase: number,
  context: ExportContext,
  scale: number,
  third: number,
  offset: Vec2 = { x: 0, y: 0 },
): JsonObject {
  return vectorFromTracks(
    trackFor(node, firstProperty, context),
    trackFor(node, secondProperty, context),
    firstProperty,
    secondProperty,
    node.name,
    firstBase,
    secondBase,
    context,
    scale,
    third,
    offset,
  )
}

export function vectorFromTracks(
  first: AnimTrack | undefined,
  second: AnimTrack | undefined,
  firstProperty: string,
  secondProperty: string,
  name: string,
  firstBase: number,
  secondBase: number,
  context: ExportContext,
  scale: number,
  third: number,
  offset: Vec2 = { x: 0, y: 0 },
): JsonObject {
  if (!first && !second)
    return { a: 0, k: [firstBase * scale + offset.x, secondBase * scale + offset.y, third] }

  // A position with a jump is written per axis, each with its own keys, so a jump keeps its
  // place in its own track (at its end, too) and no merged key is shifted past another.
  const jumps = (track: AnimTrack | undefined) =>
    track !== undefined &&
    new Set(track.keyframes.map((key) => key.time)).size < track.keyframes.length
  if (firstProperty === 'x' && (jumps(first) || jumps(second))) {
    const axis = (track: AnimTrack | undefined, base: number, shift: number): JsonObject => {
      const points = track && numberTrackPoints(track, context, scale)
      return points
        ? animatedProperty(
            points.map((point) => ({ ...point, value: point.value + shift })),
            context,
            (value) => [value],
          )
        : { a: 0, k: base * scale + shift }
    }
    return { s: true, x: axis(first, firstBase, offset.x), y: axis(second, secondBase, offset.y) }
  }

  if (!sameTimes(first, second)) {
    warn(
      context,
      `Animations “${firstProperty}” and “${secondProperty}” on node “${name}” used different keyframe times and were resampled onto their union.`,
      'io.lottie.resampledTracks',
      { first: firstProperty, second: secondProperty, node: name },
    )
  }
  // A time with several keys (a jump) gives as many points, each track's keys there in order,
  // so the value arriving before the jump is kept (players and `sampleTrack` read it so).
  const occurrences = new Map<number, number>()
  for (const track of [first, second]) {
    const counts = new Map<number, number>()
    track?.keyframes.forEach((keyframe) =>
      counts.set(keyframe.time, (counts.get(keyframe.time) ?? 0) + 1),
    )
    for (const [time, count] of counts)
      occurrences.set(time, Math.max(occurrences.get(time) ?? 0, count))
  }
  const orderedTimes = [...occurrences.keys()].sort((left, right) => left - right)
  const keyAt = (track: AnimTrack, time: number, index: number) => {
    const keys = track.keyframes.filter((keyframe) => keyframe.time === time)
    return keys.length > 0 ? keys[Math.min(index, keys.length - 1)] : undefined
  }
  const valueOf = (track: AnimTrack, time: number, index: number) =>
    keyAt(track, time, index)?.value ?? sampleTrack(track, time)
  const easingOf = (track: AnimTrack, time: number, index: number) =>
    keyAt(track, time, index)?.easing ?? keyframeEasingAt(track, time)
  const slots = orderedTimes.flatMap((time) =>
    Array.from({ length: occurrences.get(time)! }, (_, index) => ({ time, index })),
  )
  const points: TimedValue<number[]>[] = slots.map(({ time, index }) => {
    const firstValue = first ? valueOf(first, time, index) : firstBase
    const secondValue = second ? valueOf(second, time, index) : secondBase
    const firstEasing = first ? easingOf(first, time, index) : undefined
    const secondEasing = second ? easingOf(second, time, index) : undefined
    if (firstEasing && secondEasing && !sameEasing(firstEasing, secondEasing)) {
      warn(
        context,
        `Animations “${firstProperty}” and “${secondProperty}” on node “${name}” used different easing and were combined using “${firstProperty}” easing.`,
        'io.lottie.combinedEasing',
        { first: firstProperty, second: secondProperty, node: name },
      )
    }
    return {
      time,
      value: [
        (typeof firstValue === 'number' ? firstValue : firstBase) * scale + offset.x,
        (typeof secondValue === 'number' ? secondValue : secondBase) * scale + offset.y,
        third,
      ],
      easing: firstEasing ?? secondEasing ?? { kind: 'linear' },
    }
  })
  return animatedProperty(points, context, (value) => value)
}

/** The times (ms) of every frame a player shows, for values baked per frame. */
function frameTimes(context: ExportContext): number[] {
  const { fps, duration } = context.project
  const frames = Math.ceil((duration * fps) / 1000 - 1e-9)
  return Array.from({ length: frames + 1 }, (_, frame) => Math.min(duration, (frame * 1000) / fps))
}

function numberAt(track: AnimTrack | undefined, base: number, time: number): number {
  const value = track ? sampleTrack(track, time) : base
  return typeof value === 'number' ? value : base
}

/*
 * How players compose a transform. lottie-web's TransformPropertyFactory builds the matrix
 * from `a`, `s`, `sk`/`sa`, `r` and `p` (angles in degrees, turned into radians) as
 * `reset().translate(-a).scale(s).skewFromAxis(-sk, sa).rotate(-r).translate(p)`; its
 * Matrix appends each step after the previous one and its `rotate(θ)` turns by -θ in SVG
 * terms. In SVG matrix terms a layer or group is therefore drawn with
 *
 *   T(p) · R(r) · Sk · S(s) · T(-a)
 *
 * where R(r) turns clockwise like SVG `rotate(r)` and Sk, with `sa` 0, is SVG
 * `skewX(-sk)`: `x' = x - tan(sk)·y`. The editor draws a node with
 * `T(x + ax, y + ay) · R(r) · S(s) · skewX(k) · T(-a)` (`matrixForTransform`), so the
 * anchor lands at `p = (x + ax, y + ay)`, `a`, `r` and `s` carry over, and
 * `skewX(-sk) · S = S · skewX(k)` gives `tan(sk) = -tan(k) · sx / sy` — exact as long as
 * `sy` is not 0 (a node squashed flat draws as a line either way).
 */
function lottieSkew(skewX: number, scaleX: number, scaleY: number): number {
  if (skewX === 0 || scaleY === 0) return 0
  const tangent = (Math.tan((skewX * Math.PI) / 180) * scaleX) / scaleY
  return cleanNumber((-Math.atan(tangent) * 180) / Math.PI)
}

/** `sk` for the node; baked per frame when an animated scale changes `sx / sy`. */
function skewProperty(node: SceneNode, context: ExportContext): JsonObject {
  const transform = node.transform
  const skewX = transform.skewX ?? 0
  const scaleX = trackFor(node, 'scaleX', context)
  const scaleY = trackFor(node, 'scaleY', context)
  const fixed = { a: 0, k: lottieSkew(skewX, transform.scaleX, transform.scaleY) }
  if (skewX === 0 || (!scaleX && !scaleY)) return fixed
  const linear: Easing = { kind: 'linear' }
  const points = frameTimes(context).map((time) => ({
    time,
    value: lottieSkew(
      skewX,
      numberAt(scaleX, transform.scaleX, time),
      numberAt(scaleY, transform.scaleY, time),
    ),
    easing: linear,
  }))
  if (points.every((point) => Math.abs(point.value - points[0].value) < 1e-9))
    return { a: 0, k: points[0].value }
  return animatedProperty(points, context, (value) => [value])
}

/**
 * The opacity of a layer drawn for the last of `nodes`. Lottie parenting does not pass
 * opacity down, so the split groups around it (the others) are multiplied in: a static
 * factor scales the one animated track, and two or more animated tracks are baked per frame.
 */
export function opacityProperty(nodes: SceneNode[], context: ExportContext): JsonObject {
  const own = nodes.at(-1)!
  if (nodes.length === 1) return scalarProperty(own, 'opacity', own.opacity, context, 100)
  let factor = 1
  const animated: Array<{ node: SceneNode; track: AnimTrack }> = []
  for (const node of nodes) {
    const track = trackFor(node, 'opacity', context)
    if (track && numberTrackPoints(track, context)) animated.push({ node, track })
    else factor *= node.opacity
  }
  if (animated.length === 0) return { a: 0, k: factor * 100 }
  if (animated.length === 1)
    return scalarFromTrack(animated[0].track, animated[0].node.opacity, context, factor * 100)
  const linear: Easing = { kind: 'linear' }
  const points = frameTimes(context).map((time) => ({
    time,
    value: animated.reduce(
      (product, { node, track }) => product * numberAt(track, node.opacity, time),
      factor * 100,
    ),
    easing: linear,
  }))
  return animatedProperty(points, context, (value) => [value])
}

export function transformProperty(
  node: SceneNode,
  context: ExportContext,
  opacity: JsonObject = opacityProperty([node], context),
): JsonObject {
  const transform = node.transform
  const anchor = { x: transform.anchorX, y: transform.anchorY }
  return {
    a: { a: 0, k: [anchor.x, anchor.y, 0] },
    p: vectorProperty(node, 'x', 'y', transform.x, transform.y, context, 1, 0, anchor),
    s: vectorProperty(
      node,
      'scaleX',
      'scaleY',
      transform.scaleX,
      transform.scaleY,
      context,
      100,
      100,
    ),
    r: scalarProperty(node, 'rotation', transform.rotation, context),
    o: opacity,
    sk: skewProperty(node, context),
    sa: { a: 0, k: 0 },
  }
}
