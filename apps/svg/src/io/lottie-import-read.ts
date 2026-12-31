// SPDX-License-Identifier: Apache-2.0
// Lottie import, part 1 (lottie-import.ts): the import context types, JSON access, animated
// properties and tracks, the layer transform and skew, colours, shape paths and style.
import { sampleTrack } from '../engine/sample'
import type { Clipper } from '../engine/region'
import { applyMatrix, clamp, matrixForTransform } from '../model/geometry'
import type { TranslationMessage, TranslationVars } from '../i18n'
import '../i18n/en-late'
import { bakedTrack, valueAt } from './lottie-import-sample'
import type {
  AnimatableProperty,
  AnimTrack,
  Easing,
  Keyframe,
  Paint,
  SceneNode,
  Stroke,
  Transform,
  Vec2,
} from '../model/types'

export type JsonObject = Record<string, unknown>

export interface ImportContext {
  fps: number
  inFrame: number
  /**
   * The current layer's time map: its keyframe frame `t` is the document's frame
   * `timeOffset + timeScale · t` (a layer's start time `st`, a precomposition's own start
   * and stretch).
   */
  timeOffset: number
  timeScale: number
  warnings: string[]
  warningMessages: TranslationMessage[]
  warningSet: Set<string>
  nodes: Record<string, SceneNode>
  tracks: AnimTrack[]
  usedIds: Set<string>
  /** the boolean ops, for merge paths; without them merged shapes stay separate */
  clipper?: Clipper
}

export interface ParsedKeyframe<T> {
  time: number
  value: T
  easing: Easing
}

export interface ParsedProperty<T> {
  value: T
  keyframes: ParsedKeyframe<T>[] | null
}

export interface TrackSpec<T extends number | string = number | string> {
  property: AnimatableProperty
  keyframes: ParsedKeyframe<T>[]
}

export interface TransformResult {
  transform: Transform
  opacity: number
  tracks: TrackSpec[]
}

export interface BezierShape {
  vertices: Vec2[]
  inTangents: Vec2[]
  outTangents: Vec2[]
  closed: boolean
  sourcePath?: string
}

export interface StyleResult {
  fill: Paint
  stroke: Stroke | null
  tracks: TrackSpec[]
}

export interface GeometryResult {
  node: SceneNode
  tracks: TrackSpec[]
  offset: Vec2
}

export function fail(detail: string): never {
  throw new Error(`Unable to import Lottie: ${detail}.`)
}

export function objectAt(value: unknown, path: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(`${path} must be an object`)
  }
  return value as JsonObject
}

export function arrayAt(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(`${path} must be an array`)
  return value
}

export function numberAt(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${path} must be a finite number`)
  return value
}

export function stringAt(value: unknown, path: string): string {
  if (typeof value !== 'string') fail(`${path} must be a string`)
  return value
}

export function warn(
  context: ImportContext,
  message: string,
  key: string,
  vars?: TranslationVars,
): void {
  if (context.warningSet.has(message)) return
  context.warningSet.add(message)
  context.warnings.push(message)
  context.warningMessages.push(vars ? { key, vars } : { key })
}

function firstNumber(value: unknown, path: string): number {
  if (Array.isArray(value)) {
    if (value.length === 0) fail(`${path} must contain a number`)
    return numberAt(value[0], `${path}[0]`)
  }
  return numberAt(value, path)
}

export function decodeScalar(value: unknown, path: string): number {
  return firstNumber(value, path)
}

export function decodeVector(value: unknown, path: string): number[] {
  const array = arrayAt(value, path)
  if (array.length < 2) fail(`${path} must contain at least two numbers`)
  return array.map((part, index) => numberAt(part, `${path}[${index}]`))
}

function handleCoordinate(value: unknown, path: string): number {
  return firstNumber(value, path)
}

function easingAt(keyframe: JsonObject, path: string): Easing {
  if (keyframe.h === 1) return { kind: 'hold' }
  if (keyframe.o === undefined || keyframe.i === undefined) return { kind: 'linear' }
  const outgoing = objectAt(keyframe.o, `${path}.o`)
  const incoming = objectAt(keyframe.i, `${path}.i`)
  return {
    kind: 'bezier',
    p1: {
      x: handleCoordinate(outgoing.x, `${path}.o.x`),
      y: handleCoordinate(outgoing.y, `${path}.o.y`),
    },
    p2: {
      x: handleCoordinate(incoming.x, `${path}.i.x`),
      y: handleCoordinate(incoming.y, `${path}.i.y`),
    },
  }
}

/** The time (ms from the document's `ip`) of the current layer's frame `frame`. */
export function frameTime(frame: number, context: ImportContext): number {
  return ((context.timeOffset + context.timeScale * frame - context.inFrame) * 1000) / context.fps
}

export function readProperty<T>(
  value: unknown,
  path: string,
  fallback: T,
  decode: (value: unknown, path: string) => T,
  context: ImportContext,
): ParsedProperty<T> {
  if (value === undefined) return { value: fallback, keyframes: null }
  const object = objectAt(value, path)
  if (typeof object.x === 'string' && object.x.trim()) {
    warn(
      context,
      `Expression on ${path} is unsupported and was ignored.`,
      'io.lottie.expressionIgnored',
      { path },
    )
  }
  const rawKeyframes = object.k
  const isAnimated =
    object.a === 1 ||
    (Array.isArray(rawKeyframes) &&
      rawKeyframes.length > 0 &&
      typeof rawKeyframes[0] === 'object' &&
      rawKeyframes[0] !== null &&
      !Array.isArray(rawKeyframes[0]) &&
      't' in rawKeyframes[0])
  if (!isAnimated) {
    return {
      value: rawKeyframes === undefined ? fallback : decode(rawKeyframes, `${path}.k`),
      keyframes: null,
    }
  }

  const entries = arrayAt(rawKeyframes, `${path}.k`)
  if (entries.length === 0) fail(`${path}.k must contain at least one keyframe`)
  const keyframes: ParsedKeyframe<T>[] = []
  let previousEnd: unknown
  entries.forEach((entry, index) => {
    const keyframe = objectAt(entry, `${path}.k[${index}]`)
    const source = keyframe.s ?? previousEnd
    if (source === undefined) fail(`${path}.k[${index}].s is missing`)
    keyframes.push({
      time: frameTime(numberAt(keyframe.t, `${path}.k[${index}].t`), context),
      value: decode(source, `${path}.k[${index}].s`),
      easing: easingAt(keyframe, `${path}.k[${index}]`),
    })
    previousEnd = keyframe.e
  })
  keyframes.sort((left, right) => left.time - right.time)
  return { value: keyframes[0].value, keyframes }
}

export function addTrackSpecs(nodeId: string, specs: TrackSpec[], context: ImportContext): void {
  for (const spec of specs) {
    if (spec.keyframes.length === 0) continue
    const keyframes: Keyframe[] = spec.keyframes.map((keyframe) => ({
      id: crypto.randomUUID(),
      time: keyframe.time,
      value: keyframe.value,
      easing: keyframe.easing,
    }))
    context.tracks.push({ id: crypto.randomUUID(), nodeId, property: spec.property, keyframes })
  }
}

export function propertyTrack<T extends number | string>(
  property: AnimatableProperty,
  parsed: ParsedProperty<T>,
  convert: (value: T) => number | string = (value) => value,
): TrackSpec | null {
  if (!parsed.keyframes) return null
  return {
    property,
    keyframes: parsed.keyframes.map((keyframe) => ({
      ...keyframe,
      value: convert(keyframe.value),
    })),
  }
}

/*
 * Players draw a layer or shape group with `T(p) · R(r) · skewX(-sk) · S(s) · T(-a)` in SVG
 * matrix terms (lottie-web's TransformPropertyFactory; see lottie-export.ts): the anchor
 * lands at `p`. The editor draws `T(x + ax, y + ay) · R(r) · S(s) · skewX(k) · T(-a)`, so
 * `x = p - a` (keyframe by keyframe), `a`, `r` and `s` carry over, and
 * `tan(k) = -tan(sk) · sy / sx`.
 */
export function parseTransform(
  value: unknown,
  path: string,
  context: ImportContext,
): TransformResult {
  const object = value === undefined ? {} : objectAt(value, path)
  const tracks: TrackSpec[] = []
  const anchor = readProperty(object.a, `${path}.a`, [0, 0, 0], decodeVector, context)
  const [anchorX, anchorY] = anchor.value

  let position: ParsedProperty<number[]>
  let positionAt: (time: number) => number[]
  let positionSources: ParsedProperty<unknown>[]
  const positionObject =
    typeof object.p === 'object' && object.p !== null && !Array.isArray(object.p)
      ? (object.p as JsonObject)
      : null
  if (
    positionObject?.s === true &&
    positionObject.x !== undefined &&
    positionObject.y !== undefined
  ) {
    warn(
      context,
      `Split-dimension position at ${path}.p was combined into x/y tracks.`,
      'io.lottie.splitPosition',
      { path },
    )
    const x = readProperty(positionObject.x, `${path}.p.x`, 0, decodeScalar, context)
    const y = readProperty(positionObject.y, `${path}.p.y`, 0, decodeScalar, context)
    const xTrack = propertyTrack('x', x, (number) => number - anchorX)
    const yTrack = propertyTrack('y', y, (number) => number - anchorY)
    if (xTrack) tracks.push(xTrack)
    if (yTrack) tracks.push(yTrack)
    position = { value: [x.value, y.value, 0], keyframes: null }
    positionAt = (time) => [valueAt(x, time), valueAt(y, time)]
    positionSources = [x, y]
  } else {
    position = readProperty(object.p, `${path}.p`, [0, 0, 0], decodeVector, context)
    const parsed = position
    positionAt = (time) => valueAt(parsed, time)
    positionSources = [parsed]
    if (position.keyframes) {
      tracks.push({
        property: 'x',
        keyframes: position.keyframes.map((keyframe) => ({
          ...keyframe,
          value: keyframe.value[0] - anchorX,
        })),
      })
      tracks.push({
        property: 'y',
        keyframes: position.keyframes.map((keyframe) => ({
          ...keyframe,
          value: keyframe.value[1] - anchorY,
        })),
      })
    }
  }

  const scale = readProperty(object.s, `${path}.s`, [100, 100, 100], decodeVector, context)
  if (scale.keyframes) {
    tracks.push({
      property: 'scaleX',
      keyframes: scale.keyframes.map((keyframe) => ({
        ...keyframe,
        value: keyframe.value[0] / 100,
      })),
    })
    tracks.push({
      property: 'scaleY',
      keyframes: scale.keyframes.map((keyframe) => ({
        ...keyframe,
        value: keyframe.value[1] / 100,
      })),
    })
  }
  const rotation = readProperty(object.r ?? object.rz, `${path}.r`, 0, decodeScalar, context)
  const rotationTrack = propertyTrack('rotation', rotation)
  if (rotationTrack) tracks.push(rotationTrack)
  const opacity = readProperty(object.o, `${path}.o`, 100, decodeScalar, context)
  const opacityTrack = propertyTrack('opacity', opacity, (number) => number / 100)
  if (opacityTrack) tracks.push(opacityTrack)

  const skew = readProperty(object.sk, `${path}.sk`, 0, decodeScalar, context)
  const skewAxis = readProperty(object.sa, `${path}.sa`, 0, decodeScalar, context)
  const axisFree = skewAxis.value === 0 && !skewAxis.keyframes
  const [scaleX, scaleY] = scale.value
  const skewX = axisFree ? editorSkew(skew, scale) : 0
  if (skewX === null) {
    warn(
      context,
      `Animated skew at ${path} is unsupported; its first value was used.`,
      'io.lottie.animatedSkew',
      { path },
    )
  }
  if (
    !axisFree &&
    (skew.value !== 0 || skewAxis.value !== 0 || skew.keyframes || skewAxis.keyframes)
  ) {
    warn(
      context,
      `Skew transform at ${path} is unsupported and was ignored.`,
      'io.lottie.skewIgnored',
      { path },
    )
  }
  const firstSkew = skewX ?? skewAt(skew.value, scaleX, scaleY)
  if (anchor.keyframes) {
    // x(t) = p(t) − a₀ + L(t) · (a₀ − a(t)): the editor's anchor stays a₀
    const sources = [anchor, ...positionSources, rotation, scale]
    const axisAt = (axis: 0 | 1) => (time: number) => {
      const linear = matrixForTransform({
        x: 0,
        y: 0,
        rotation: valueAt(rotation, time),
        scaleX: valueAt(scale, time)[0] / 100,
        scaleY: valueAt(scale, time)[1] / 100,
        anchorX: 0,
        anchorY: 0,
        skewX: firstSkew,
      })
      const [ax, ay] = valueAt(anchor, time)
      const moved = applyMatrix(linear, { x: anchorX - ax, y: anchorY - ay })
      return (
        positionAt(time)[axis] - (axis === 0 ? anchorX : anchorY) + (axis === 0 ? moved.x : moved.y)
      )
    }
    const kept = tracks.filter((track) => track.property !== 'x' && track.property !== 'y')
    tracks.length = 0
    tracks.push(
      ...kept,
      bakedTrack('x', sources, axisAt(0), context)!,
      bakedTrack('y', sources, axisAt(1), context)!,
    )
  }
  return {
    transform: {
      x: position.value[0] - anchorX,
      y: position.value[1] - anchorY,
      rotation: rotation.value,
      scaleX: scaleX / 100,
      scaleY: scaleY / 100,
      anchorX,
      anchorY,
      ...(firstSkew !== 0 ? { skewX: cleanAngle(firstSkew) } : {}),
    },
    opacity: clamp(opacity.value / 100),
    tracks,
  }
}

function shapePoint(value: unknown, path: string): Vec2 {
  const parts = arrayAt(value, path)
  if (parts.length < 2) fail(`${path} must contain x and y`)
  return { x: numberAt(parts[0], `${path}[0]`), y: numberAt(parts[1], `${path}[1]`) }
}

export function decodeShape(value: unknown, path: string): BezierShape {
  let source = value
  if (
    Array.isArray(source) &&
    source.length === 1 &&
    typeof source[0] === 'object' &&
    source[0] !== null
  ) {
    source = source[0]
  }
  const object = objectAt(source, path)
  const vertices = arrayAt(object.v, `${path}.v`).map((part, index) =>
    shapePoint(part, `${path}.v[${index}]`),
  )
  const inTangents = arrayAt(object.i, `${path}.i`).map((part, index) =>
    shapePoint(part, `${path}.i[${index}]`),
  )
  const outTangents = arrayAt(object.o, `${path}.o`).map((part, index) =>
    shapePoint(part, `${path}.o[${index}]`),
  )
  if (vertices.length !== inTangents.length || vertices.length !== outTangents.length) {
    fail(`${path} path vertices and tangents must have equal lengths`)
  }
  if (typeof object.c !== 'boolean') fail(`${path}.c must be true or false`)
  return {
    vertices,
    inTangents,
    outTangents,
    closed: object.c,
    ...(typeof object.smD === 'string' ? { sourcePath: object.smD } : {}),
  }
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0'
  return String(Number(value.toFixed(6)))
}

function zeroTangent(value: Vec2): boolean {
  return Math.abs(value.x) < 1e-9 && Math.abs(value.y) < 1e-9
}

/** Path data for a Lottie shape; with `curves`, every segment is a cubic (one structure for all keys). */
export function shapeToPath(shape: BezierShape, curves = false): string {
  if (shape.sourcePath !== undefined) return shape.sourcePath
  if (shape.vertices.length === 0) return ''
  const commands = [`M${formatNumber(shape.vertices[0].x)} ${formatNumber(shape.vertices[0].y)}`]
  for (let index = 1; index < shape.vertices.length; index += 1) {
    const previous = shape.vertices[index - 1]
    const current = shape.vertices[index]
    const outgoing = shape.outTangents[index - 1]
    const incoming = shape.inTangents[index]
    if (!curves && zeroTangent(outgoing) && zeroTangent(incoming)) {
      commands.push(`L${formatNumber(current.x)} ${formatNumber(current.y)}`)
    } else {
      commands.push(
        `C${formatNumber(previous.x + outgoing.x)} ${formatNumber(previous.y + outgoing.y)} ${formatNumber(current.x + incoming.x)} ${formatNumber(current.y + incoming.y)} ${formatNumber(current.x)} ${formatNumber(current.y)}`,
      )
    }
  }
  if (shape.closed) {
    const last = shape.vertices.at(-1)!
    const first = shape.vertices[0]
    const outgoing = shape.outTangents.at(-1)!
    const incoming = shape.inTangents[0]
    if (curves || !zeroTangent(outgoing) || !zeroTangent(incoming)) {
      commands.push(
        `C${formatNumber(last.x + outgoing.x)} ${formatNumber(last.y + outgoing.y)} ${formatNumber(first.x + incoming.x)} ${formatNumber(first.y + incoming.y)} ${formatNumber(first.x)} ${formatNumber(first.y)}`,
      )
    }
    commands.push('Z')
  }
  return commands.join(' ')
}

const MATCH_NAME = /^gladoffice:(group|rect|ellipse|line|polygon|path)$/

export function markerType(value: unknown): SceneNode['type'] | null {
  if (typeof value !== 'string') return null
  const match = value.match(MATCH_NAME)
  return match ? (match[1] as SceneNode['type']) : null
}

export function uniqueId(preferred: unknown, context: ImportContext): string {
  const candidate =
    typeof preferred === 'string' && preferred.trim() ? preferred.trim() : crypto.randomUUID()
  if (!context.usedIds.has(candidate)) {
    context.usedIds.add(candidate)
    return candidate
  }
  const replacement = crypto.randomUUID()
  context.usedIds.add(replacement)
  warn(context, `Duplicate Lottie node id “${candidate}” was replaced.`, 'io.lottie.duplicateId', {
    id: candidate,
  })
  return replacement
}

/** The editor's `skewX` for Lottie's `sk` (with `sa` 0) at scale `sx`, `sy` (percent). */
function skewAt(skew: number, scaleX: number, scaleY: number): number {
  if (skew === 0 || scaleX === 0) return 0
  return (-Math.atan((Math.tan((skew * Math.PI) / 180) * scaleY) / scaleX) * 180) / Math.PI
}

function sampledKeys(keyframes: ParsedKeyframe<number>[], time: number): number {
  const track: AnimTrack = {
    id: '',
    nodeId: '',
    property: 'x',
    keyframes: keyframes.map((keyframe) => ({ id: '', ...keyframe })),
  }
  return sampleTrack(track, time) as number
}

/**
 * The editor's static `skewX`, or null when it would change over time: an animated `sk`
 * or an animated `sx / sy` ratio give one only when they keep `tan(sk) · sy / sx` fixed
 * (as the exporter's per-frame `sk` does).
 */
function editorSkew(skew: ParsedProperty<number>, scale: ParsedProperty<number[]>): number | null {
  const first = skewAt(skew.value, scale.value[0], scale.value[1])
  if (!skew.keyframes && (first === 0 || !scale.keyframes)) return first
  const times = new Set<number>()
  skew.keyframes?.forEach((keyframe) => times.add(keyframe.time))
  scale.keyframes?.forEach((keyframe) => times.add(keyframe.time))
  const axis = (index: number) =>
    scale.keyframes!.map((keyframe) => ({ ...keyframe, value: keyframe.value[index] }))
  for (const time of times) {
    const value = skew.keyframes ? sampledKeys(skew.keyframes, time) : skew.value
    const scaleX = scale.keyframes ? sampledKeys(axis(0), time) : scale.value[0]
    const scaleY = scale.keyframes ? sampledKeys(axis(1), time) : scale.value[1]
    if (Math.abs(skewAt(value, scaleX, scaleY) - first) > 1e-6) return null
  }
  return first
}

/** Round-off from `atan(tan(k))` would spoil an exact round trip. */
function cleanAngle(degrees: number): number {
  return Number(degrees.toFixed(9))
}
