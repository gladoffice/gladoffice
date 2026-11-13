// SPDX-License-Identifier: Apache-2.0
import { EASING_PRESETS } from '../engine/easing'
import { hasBackground } from '../model/background'
import { boneAnimation, unbindMatrix } from '../bones/bake'
import { orderedBoneIds } from '../bones/pose'
import { pathDataToCubicPaths, type CubicPath } from '../engine/path'
import { sampleTrack } from '../engine/sample'
import type { Matrix } from '../model/geometry'
import type { TranslationMessage, TranslationVars } from '../i18n'
import type {
  AnimatableProperty,
  AnimTrack,
  BoneId,
  Easing,
  GroupNode,
  Keyframe,
  Paint,
  Project,
  SceneNode,
  Stroke,
  Vec2,
} from '../model/types'

type JsonObject = Record<string, unknown>
type TransformProperty = 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'opacity'

interface ExportContext {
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

interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

interface TimedValue<T> {
  time: number
  value: T
  easing: Easing
}

function warn(context: ExportContext, message: string, key: string, vars?: TranslationVars): void {
  if (context.warningSet.has(message)) return
  context.warningSet.add(message)
  context.warnings.push(message)
  context.warningMessages.push(vars ? { key, vars } : { key })
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

function parseColor(value: string): Rgba | null {
  const text = value.trim()
  const hex = text.match(/^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i)
  if (hex) {
    let digits = hex[1]
    if (digits.length === 3 || digits.length === 4) {
      digits = digits
        .split('')
        .map((digit) => digit + digit)
        .join('')
    }
    return {
      r: Number.parseInt(digits.slice(0, 2), 16) / 255,
      g: Number.parseInt(digits.slice(2, 4), 16) / 255,
      b: Number.parseInt(digits.slice(4, 6), 16) / 255,
      a: digits.length === 8 ? Number.parseInt(digits.slice(6, 8), 16) / 255 : 1,
    }
  }

  const functional = text.match(/^rgba?\((.*)\)$/i)
  if (!functional) return null
  const body = functional[1].trim()
  const slash = body.split('/').map((part) => part.trim())
  const components = slash[0].includes(',')
    ? slash[0].split(',').map((part) => part.trim())
    : slash[0].split(/\s+/)
  if (slash.length === 1 && components.length === 4) slash.push(components.pop()!)
  if (components.length !== 3 || slash.length > 2) return null
  const component = (part: string): number | null => {
    const parsed = Number.parseFloat(part)
    if (!Number.isFinite(parsed)) return null
    return clamp(parsed / (part.endsWith('%') ? 100 : 255))
  }
  const red = component(components[0])
  const green = component(components[1])
  const blue = component(components[2])
  const alphaText = slash[1]
  const alpha =
    alphaText === undefined
      ? 1
      : clamp(Number.parseFloat(alphaText) / (alphaText.endsWith('%') ? 100 : 1))
  if (red === null || green === null || blue === null || !Number.isFinite(alpha)) return null
  return {
    r: red,
    g: green,
    b: blue,
    a: alpha,
  }
}

function lottieColor(color: Rgba): number[] {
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
function backgroundLayer(context: ExportContext): JsonObject | null {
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

function sortedTrack(track: AnimTrack): AnimTrack {
  return { ...track, keyframes: [...track.keyframes].sort((left, right) => left.time - right.time) }
}

function trackFor(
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

function animatedProperty<T>(
  points: TimedValue<T>[],
  context: ExportContext,
  encode: (value: T) => unknown,
  wrapShape = false,
): JsonObject {
  const keyframes = points.map((point, index) => {
    const encoded = encode(point.value)
    const value = wrapShape ? [encoded] : encoded
    const result: JsonObject = {
      t: (point.time * context.project.fps) / 1000,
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

function scalarProperty(
  node: SceneNode,
  property: TransformProperty | 'strokeWidth' | 'dashOffset',
  baseValue: number,
  context: ExportContext,
  scale = 1,
): JsonObject {
  return scalarFromTrack(trackFor(node, property, context), baseValue, context, scale)
}

function scalarFromTrack(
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

function vectorFromTracks(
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

  if (!sameTimes(first, second)) {
    warn(
      context,
      `Animations “${firstProperty}” and “${secondProperty}” on node “${name}” used different keyframe times and were resampled onto their union.`,
      'io.lottie.resampledTracks',
      { first: firstProperty, second: secondProperty, node: name },
    )
  }
  const times = new Set<number>()
  first?.keyframes.forEach((keyframe) => times.add(keyframe.time))
  second?.keyframes.forEach((keyframe) => times.add(keyframe.time))
  const orderedTimes = [...times].sort((left, right) => left - right)
  const points: TimedValue<number[]>[] = orderedTimes.map((time) => {
    const firstValue = first ? sampleTrack(first, time) : firstBase
    const secondValue = second ? sampleTrack(second, time) : secondBase
    const firstEasing = first ? keyframeEasingAt(first, time) : undefined
    const secondEasing = second ? keyframeEasingAt(second, time) : undefined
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
function opacityProperty(nodes: SceneNode[], context: ExportContext): JsonObject {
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

function transformProperty(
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

function shapeFromCubic(path: CubicPath, sourcePath?: string): JsonObject {
  return {
    i: path.inTangents.map((value) => [value.x, value.y]),
    o: path.outTangents.map((value) => [value.x, value.y]),
    v: path.vertices.map((value) => [value.x, value.y]),
    c: path.closed,
    ...(sourcePath === undefined ? {} : { smD: sourcePath }),
  }
}

function emptyShape(sourcePath?: string): JsonObject {
  return { i: [], o: [], v: [], c: false, ...(sourcePath === undefined ? {} : { smD: sourcePath }) }
}

function shapeForPath(path: string, node: SceneNode, context: ExportContext): JsonObject {
  const paths = pathDataToCubicPaths(path)
  if (!paths || paths.length === 0) {
    if (path.trim())
      warn(
        context,
        `Path data on node “${node.name}” is malformed and was exported as an empty path.`,
        'io.lottie.malformedPath',
        { node: node.name },
      )
    return emptyShape(path)
  }
  if (paths.length > 1) {
    warn(
      context,
      `Path node “${node.name}” contains multiple subpaths; only the first subpath was exported.`,
      'io.lottie.multipleSubpaths',
      { node: node.name },
    )
  }
  return shapeFromCubic(paths[0], path)
}

function sameShapeTopology(left: JsonObject, right: JsonObject): boolean {
  const leftVertices = left.v
  const rightVertices = right.v
  return (
    Array.isArray(leftVertices) &&
    Array.isArray(rightVertices) &&
    leftVertices.length === rightVertices.length &&
    left.c === right.c
  )
}

function pathProperty(
  node: Extract<SceneNode, { type: 'path' }>,
  context: ExportContext,
): JsonObject {
  const track = trackFor(node, 'pathD', context)
  if (!track) return { a: 0, k: shapeForPath(node.d, node, context) }
  const points: TimedValue<JsonObject>[] = []
  for (const keyframe of track.keyframes) {
    if (typeof keyframe.value !== 'string') {
      warn(
        context,
        `Animation “pathD” on node “${node.name}” contains a non-path value and was skipped.`,
        'io.lottie.nonPathAnimation',
        { node: node.name },
      )
      return { a: 0, k: shapeForPath(node.d, node, context) }
    }
    points.push({
      time: keyframe.time,
      value: shapeForPath(keyframe.value, node, context),
      easing: keyframe.easing,
    })
  }
  points.sort((left, right) => left.time - right.time)
  if (
    points.some((point, index) => index > 0 && !sameShapeTopology(points[0].value, point.value))
  ) {
    warn(
      context,
      `Path animation on node “${node.name}” has incompatible vertex topology and was exported as hold keyframes.`,
      'io.lottie.incompatibleTopology',
      { node: node.name },
    )
    points.forEach((point) => {
      point.easing = { kind: 'hold' }
    })
  }
  return animatedProperty(points, context, (value) => value, true)
}

function pointShape(points: Vec2[], closed: boolean): JsonObject {
  return shapeFromCubic({
    vertices: points,
    inTangents: points.map(() => ({ x: 0, y: 0 })),
    outTangents: points.map(() => ({ x: 0, y: 0 })),
    closed,
  })
}

function shapeItem(node: SceneNode, context: ExportContext): JsonObject | null {
  if (node.type === 'rect') {
    return {
      ty: 'rc',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:rect',
      smId: node.id,
      p: { a: 0, k: [node.width / 2, node.height / 2] },
      s: { a: 0, k: [node.width, node.height] },
      r: { a: 0, k: node.rx },
    }
  }
  if (node.type === 'ellipse') {
    return {
      ty: 'el',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:ellipse',
      smId: node.id,
      p: { a: 0, k: [0, 0] },
      s: { a: 0, k: [node.rx * 2, node.ry * 2] },
    }
  }
  if (node.type === 'line') {
    return {
      ty: 'sh',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:line',
      smId: node.id,
      ks: {
        a: 0,
        k: pointShape(
          [
            { x: 0, y: 0 },
            { x: node.x2, y: node.y2 },
          ],
          false,
        ),
      },
    }
  }
  if (node.type === 'polygon') {
    return {
      ty: 'sh',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:polygon',
      smId: node.id,
      ks: { a: 0, k: pointShape(node.points, node.closed) },
    }
  }
  if (node.type === 'path') {
    return {
      ty: 'sh',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:path',
      smId: node.id,
      ks: pathProperty(node, context),
    }
  }
  return null
}

function solidPaint(
  paint: Paint,
  target: 'fill' | 'stroke',
  node: SceneNode,
  context: ExportContext,
): Rgba | null {
  if (paint.kind === 'none') return null
  if (paint.kind === 'linear-gradient') {
    warn(
      context,
      `The ${target} gradient on node “${node.name}” was approximated with its first stop.`,
      'io.lottie.gradientApproximation',
      { target, node: node.name },
    )
    const first = paint.stops[0]
    if (!first) return null
    const color = parseColor(first.color)
    if (!color)
      warn(
        context,
        `The first ${target} gradient stop on node “${node.name}” has an invalid color and was skipped.`,
        'io.lottie.invalidGradientStop',
        { target, node: node.name },
      )
    return color ? { ...color, a: color.a * clamp(first.opacity) } : null
  }
  const color = parseColor(paint.color)
  if (!color)
    warn(
      context,
      `The ${target} color “${paint.color}” on node “${node.name}” is invalid and was skipped.`,
      'io.lottie.invalidPaint',
      { target, color: paint.color, node: node.name },
    )
  return color
}

function colorProperty(
  node: SceneNode,
  property: 'fillColor' | 'strokeColor',
  base: Rgba,
  context: ExportContext,
): JsonObject {
  const track = trackFor(node, property, context)
  if (!track) return { a: 0, k: lottieColor(base) }
  const points: TimedValue<Rgba>[] = []
  for (const keyframe of track.keyframes) {
    if (typeof keyframe.value !== 'string') {
      warn(
        context,
        `Animation “${property}” on node “${node.name}” contains a non-color value and was skipped.`,
        'io.lottie.nonColorAnimation',
        { property, node: node.name },
      )
      return { a: 0, k: lottieColor(base) }
    }
    const color = parseColor(keyframe.value)
    if (!color) {
      warn(
        context,
        `Animation “${property}” on node “${node.name}” contains an invalid color and was skipped.`,
        'io.lottie.invalidColorAnimation',
        { property, node: node.name },
      )
      return { a: 0, k: lottieColor(base) }
    }
    if (Math.abs(color.a - base.a) > 1e-6) {
      warn(
        context,
        `Animated color alpha on node “${node.name}” was approximated with a fixed paint opacity.`,
        'io.lottie.fixedColorAlpha',
        { node: node.name },
      )
    }
    points.push({ time: keyframe.time, value: color, easing: keyframe.easing })
  }
  points.sort((left, right) => left.time - right.time)
  return animatedProperty(points, context, lottieColor)
}

function fillItem(node: SceneNode, context: ExportContext): JsonObject | null {
  const color = solidPaint(node.fill, 'fill', node, context)
  if (!color) return null
  return {
    ty: 'fl',
    nm: `${node.name} Fill`,
    c: colorProperty(node, 'fillColor', color, context),
    o: { a: 0, k: color.a * 100 },
    r: 1,
  }
}

function dashItems(
  node: SceneNode,
  stroke: Stroke,
  context: ExportContext,
): JsonObject[] | undefined {
  // Named as After Effects names them: lottie-web's expression builds draw nothing for
  // unnamed dash entries.
  const values: JsonObject[] = stroke.dash.map((value, index) => {
    const pair = Math.floor(index / 2)
    const suffix = pair === 0 ? '' : String(pair + 1)
    return index % 2 === 0
      ? { n: 'd', nm: `dash${suffix}`, v: { a: 0, k: value } }
      : { n: 'g', nm: `gap${suffix}`, v: { a: 0, k: value } }
  })
  const dashOffset = trackFor(node, 'dashOffset', context)
  if (stroke.dashOffset !== 0 || dashOffset) {
    values.push({
      n: 'o',
      nm: 'offset',
      v: scalarProperty(node, 'dashOffset', stroke.dashOffset, context),
    })
  }
  return values.length > 0 ? values : undefined
}

function strokeItem(node: SceneNode, context: ExportContext): JsonObject | null {
  if (!node.stroke) return null
  const color = solidPaint(node.stroke.paint, 'stroke', node, context)
  if (!color) return null
  const lineCaps: Record<Stroke['cap'], number> = { butt: 1, round: 2, square: 3 }
  const lineJoins: Record<Stroke['join'], number> = { miter: 1, round: 2, bevel: 3 }
  const dashes = dashItems(node, node.stroke, context)
  return {
    ty: 'st',
    nm: `${node.name} Stroke`,
    c: colorProperty(node, 'strokeColor', color, context),
    o: { a: 0, k: color.a * 100 },
    w: scalarProperty(node, 'strokeWidth', node.stroke.width, context),
    lc: lineCaps[node.stroke.cap],
    lj: lineJoins[node.stroke.join],
    ml: 4,
    ...(dashes ? { d: dashes } : {}),
  }
}

function shapeContents(node: SceneNode, context: ExportContext): JsonObject[] {
  const geometry = shapeItem(node, context)
  if (!geometry) return []
  // The first item is on top in Lottie: the stroke goes before the fill so it covers it.
  const result = [geometry]
  const fill = fillItem(node, context)
  const stroke = strokeItem(node, context)
  if (stroke) result.push(stroke)
  if (fill) result.push(fill)
  return result
}

/** `attrs` have no Lottie equivalent; clipping and effects are worth one warning. */
const VISUAL_ATTRIBUTES = ['clip-path', 'mask', 'filter']

function noteIgnoredAttributes(node: SceneNode, context: ExportContext): void {
  if (!VISUAL_ATTRIBUTES.some((name) => node.attrs?.[name] !== undefined)) return
  warn(
    context,
    'Clipping, masking and filter attributes are unsupported by the Lottie subset and were ignored.',
    'io.lottie.attrsIgnored',
  )
}

function transformShapeItem(node: SceneNode, context: ExportContext): JsonObject {
  return { ty: 'tr', nm: `${node.name} Transform`, ...transformProperty(node, context) }
}

/** A group's children as shape items, top first (the reverse of SVG order). */
function groupItems(
  node: GroupNode,
  context: ExportContext,
  ancestors: ReadonlySet<string>,
): JsonObject[] {
  return node.children
    .flatMap((childId) => {
      const child = nestedNode(childId, context, ancestors)
      return child ? [child] : []
    })
    .reverse()
}

function nestedNode(
  id: string,
  context: ExportContext,
  ancestors: ReadonlySet<string>,
): JsonObject | null {
  const node = context.project.nodes[id]
  if (!node || ancestors.has(id)) return null
  if (node.type === 'foreign') {
    warn(
      context,
      `Foreign element “${node.name}” is unsupported by the Lottie subset and was skipped.`,
      'io.lottie.foreignSkipped',
      { node: node.name },
    )
    return null
  }
  if (node.type === 'text') {
    warn(
      context,
      `Text node “${node.name}” is unsupported by the Lottie subset and was skipped.`,
      'io.lottie.unsupportedNode',
      { type: 'Text', node: node.name },
    )
    return null
  }
  if (node.type === 'image') {
    warn(
      context,
      `Image node “${node.name}” is unsupported by the Lottie subset and was skipped.`,
      'io.lottie.unsupportedNode',
      { type: 'Image', node: node.name },
    )
    return null
  }
  noteIgnoredAttributes(node, context)
  const nextAncestors = new Set(ancestors).add(id)
  const items =
    node.type === 'group' ? groupItems(node, context, nextAncestors) : shapeContents(node, context)
  items.push(transformShapeItem(node, context))
  return {
    ty: 'gr',
    nm: node.name,
    mn: `gladoffice:${node.type}`,
    smId: node.id,
    hd: !node.visible,
    it: items,
  }
}

function rootLayer(
  node: SceneNode,
  index: number,
  context: ExportContext,
  groups: SceneNode[] = [],
): JsonObject | null {
  if (node.type === 'foreign') {
    warn(
      context,
      `Foreign element “${node.name}” is unsupported by the Lottie subset and was skipped.`,
      'io.lottie.foreignSkipped',
      { node: node.name },
    )
    return null
  }
  if (node.type === 'text') {
    warn(
      context,
      `Text node “${node.name}” is unsupported by the Lottie subset and was skipped.`,
      'io.lottie.unsupportedNode',
      { type: 'Text', node: node.name },
    )
    return null
  }
  if (node.type === 'image') {
    warn(
      context,
      `Image node “${node.name}” is unsupported by the Lottie subset and was skipped.`,
      'io.lottie.unsupportedNode',
      { type: 'Image', node: node.name },
    )
    return null
  }
  noteIgnoredAttributes(node, context)
  const shapes =
    node.type === 'group'
      ? groupItems(node, context, new Set([node.id]))
      : shapeContents(node, context)
  return {
    ddd: 0,
    ind: index,
    ty: 4,
    nm: node.name,
    mn: `gladoffice:${node.type}`,
    smId: node.id,
    hd: !node.visible,
    sr: 1,
    ks: transformProperty(node, context, opacityProperty([...groups, node], context)),
    ao: 0,
    shapes,
    ip: 0,
    op: (context.project.duration * context.project.fps) / 1000,
    st: 0,
    bm: 0,
  }
}

// Bones (docs/spec/svg-bones.md, Save and export → Lottie): a null layer per bone, parented
// to its parent bone's layer. An attached part's layer hangs below a null holding
// `W(setup)⁻¹` (then one null per group around the part, replaying `P`), so the part's own
// transform and tracks are written unchanged. A group holding attached parts becomes a null
// layer and its children become layers, to keep the draw order; players do not pass a null
// layer's opacity down, so each child layer carries the groups' opacity.

function attachedBone(node: SceneNode, context: ExportContext): BoneId | null {
  const boneId = node.boneId
  return boneId && context.project.bones?.[boneId] ? boneId : null
}

function carriesPart(node: SceneNode, context: ExportContext, seen = new Set<string>()): boolean {
  if (attachedBone(node, context)) return true
  if (node.type !== 'group' || seen.has(node.id)) return false
  seen.add(node.id)
  return node.children.some((id) => {
    const child = context.project.nodes[id]
    return child ? carriesPart(child, context, seen) : false
  })
}

function nullLayer(
  name: string,
  match: string,
  ks: JsonObject,
  parent: number | undefined,
  context: ExportContext,
  ind = ++context.layerIndex,
): JsonObject {
  return {
    ddd: 0,
    ind,
    ty: 3,
    nm: name,
    mn: match,
    sr: 1,
    ks,
    ao: 0,
    ip: 0,
    op: (context.project.duration * context.project.fps) / 1000,
    st: 0,
    bm: 0,
    ...(parent === undefined ? {} : { parent }),
  }
}

function cleanNumber(value: number): number {
  return Math.abs(value) < 1e-12 ? 0 : value
}

/** A matrix as a Lottie transform: `translate · rotate · skew · scale`, anchor at the origin. */
function matrixTransform(matrix: Matrix): JsonObject {
  const scaleX = Math.hypot(matrix.a, matrix.b)
  const radians = scaleX > 1e-12 ? Math.atan2(matrix.b, matrix.a) : 0
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const scaleY = scaleX > 1e-12 ? (matrix.a * matrix.d - matrix.b * matrix.c) / scaleX : 0
  const shear = cos * matrix.c + sin * matrix.d
  // Lottie players skew by `x' = x - tan(sk)·y` (with `sa` 0).
  const skew = Math.abs(scaleY) > 1e-12 ? (-Math.atan(shear / scaleY) * 180) / Math.PI : 0
  return {
    a: { a: 0, k: [0, 0, 0] },
    p: { a: 0, k: [cleanNumber(matrix.e), cleanNumber(matrix.f), 0] },
    s: { a: 0, k: [cleanNumber(scaleX * 100), cleanNumber(scaleY * 100), 100] },
    r: { a: 0, k: cleanNumber((radians * 180) / Math.PI) },
    o: { a: 0, k: 100 },
    sk: { a: 0, k: cleanNumber(skew) },
    sa: { a: 0, k: 0 },
  }
}

function keyTrack(
  property: AnimatableProperty,
  keyframes: Keyframe[] | undefined,
): AnimTrack | undefined {
  if (!keyframes || keyframes.length === 0) return undefined
  return sortedTrack({ id: '', nodeId: '', property, keyframes })
}

function boneTransform(boneId: BoneId, context: ExportContext): JsonObject {
  const { project } = context
  const name = project.bones![boneId].name
  const animation = boneAnimation(project, boneId, {
    fps: project.fps,
    durationMs: project.duration,
  })
  const fixed = { a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } }
  const rest = { o: { a: 0, k: 100 }, sk: { a: 0, k: 0 }, sa: { a: 0, k: 0 } }
  if (animation.kind === 'static') {
    return {
      ...fixed,
      p: { a: 0, k: [animation.x, animation.y, 0] },
      r: { a: 0, k: animation.rotation },
      ...rest,
    }
  }
  if (animation.kind === 'keyframes') {
    const { base } = animation
    return {
      a: fixed.a,
      p: vectorFromTracks(
        keyTrack('x', animation.x),
        keyTrack('y', animation.y),
        'x',
        'y',
        name,
        base.x,
        base.y,
        context,
        1,
        0,
      ),
      s: fixed.s,
      r: scalarFromTrack(keyTrack('rotation', animation.rotation), base.rotation, context),
      ...rest,
    }
  }
  const linear: Easing = { kind: 'linear' }
  const samples = animation.samples
  return {
    a: fixed.a,
    p: animatedProperty(
      samples.map((sample) => ({
        time: sample.timeMs,
        value: [sample.x, sample.y, 0],
        easing: linear,
      })),
      context,
      (value) => value,
    ),
    s: fixed.s,
    r: animatedProperty(
      samples.map((sample) => ({ time: sample.timeMs, value: sample.rotation, easing: linear })),
      context,
      (value) => [value],
    ),
    ...rest,
  }
}

/** One null layer per bone, first in the list; empty without bones. */
function boneLayers(context: ExportContext): JsonObject[] {
  const bones = context.project.bones ?? {}
  const ids = orderedBoneIds(context.project)
  for (const id of ids) context.boneLayerIndex.set(id, ++context.layerIndex)
  // As `boneWorldMatrices`: a bone whose parent is missing or closes a cycle is a root.
  const parents = new Map<BoneId, BoneId | null>()
  const visiting = new Set<BoneId>()
  const visit = (id: BoneId): void => {
    if (parents.has(id)) return
    visiting.add(id)
    const parentId = bones[id].parentId
    const linked = parentId && bones[parentId] && !visiting.has(parentId) ? parentId : null
    if (linked) visit(linked)
    visiting.delete(id)
    parents.set(id, linked)
  }
  ids.forEach(visit)
  return ids.map((id) => {
    const bone = bones[id]
    const parentId = parents.get(id)
    const parent = parentId ? context.boneLayerIndex.get(parentId) : undefined
    return nullLayer(
      bone.name,
      'gladoffice:bone',
      boneTransform(id, context),
      parent,
      context,
      context.boneLayerIndex.get(id),
    )
  })
}

/**
 * Writes the node's layers in draw order (top first). `parent` is the layer the node hangs
 * from, `groups` the split groups around it (outermost first).
 */
function emitNode(
  id: string,
  parent: number | undefined,
  groups: SceneNode[],
  hidden: boolean,
  context: ExportContext,
  out: JsonObject[],
): void {
  const node = context.project.nodes[id]
  if (!node || groups.some((group) => group.id === id)) return
  const boneId = attachedBone(node, context)
  if (boneId) {
    let chain = nullLayer(
      `${node.name} Bind`,
      'gladoffice:bind',
      matrixTransform(unbindMatrix(context.project, boneId)),
      context.boneLayerIndex.get(boneId),
      context,
    )
    out.push(chain)
    for (const group of groups) {
      chain = nullLayer(
        group.name,
        'gladoffice:group',
        transformProperty(group, context, { a: 0, k: 100 }),
        chain.ind as number,
        context,
      )
      out.push(chain)
    }
    parent = chain.ind as number
  } else if (node.type === 'group' && carriesPart(node, context)) {
    const layer = nullLayer(
      node.name,
      'gladoffice:group',
      // Its opacity is multiplied into the child layers.
      transformProperty(node, context, { a: 0, k: 100 }),
      parent,
      context,
    )
    out.push(layer)
    const inside = [...groups, node]
    for (const child of [...node.children].reverse()) {
      emitNode(child, layer.ind as number, inside, hidden || !node.visible, context, out)
    }
    return
  }
  const layer = rootLayer(node, ++context.layerIndex, context, groups)
  if (!layer) return
  if (hidden) layer.hd = true
  out.push(parent === undefined ? layer : { ...layer, parent })
}

/** Export the editor scene graph to the supported Lottie/bodymovin 5.7 subset. */
export function exportLottie(project: Project): {
  lottie: Record<string, unknown>
  warnings: string[]
  warningMessages: TranslationMessage[]
} {
  const warnings: string[] = []
  const warningMessages: TranslationMessage[] = []
  const tracks = new Map<string, Map<AnimatableProperty, AnimTrack>>()
  for (const sourceTrack of project.tracks) {
    // Bone tracks (`nodeId` '') are written on the bone layers.
    if (sourceTrack.keyframes.length === 0 || sourceTrack.boneId !== undefined) continue
    const nodeTracks = tracks.get(sourceTrack.nodeId) ?? new Map<AnimatableProperty, AnimTrack>()
    nodeTracks.set(sourceTrack.property, sortedTrack(sourceTrack))
    tracks.set(sourceTrack.nodeId, nodeTracks)
  }
  const context: ExportContext = {
    project,
    warnings,
    warningMessages,
    warningSet: new Set(),
    tracks,
    layerIndex: 0,
    boneLayerIndex: new Map(),
  }
  const layers = boneLayers(context)
  for (const id of [...project.rootIds].reverse())
    emitNode(id, undefined, [], false, context, layers)
  // the first layer is drawn on top: the background goes last
  const background = backgroundLayer(context)
  if (background) layers.push(background)
  const lottie: JsonObject = {
    v: '5.7.0',
    fr: project.fps,
    ip: 0,
    op: (project.duration * project.fps) / 1000,
    w: project.width,
    h: project.height,
    nm: project.name,
    ddd: 0,
    assets: [],
    layers,
  }
  return { lottie, warnings, warningMessages }
}
