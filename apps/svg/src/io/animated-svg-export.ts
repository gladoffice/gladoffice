// SPDX-License-Identifier: Apache-2.0
import { drawnChildren } from '../model/clip'
import {
  boneAnimation,
  boneChain,
  boneStretch,
  frameTimes,
  groupConjugation,
  MAX_SAMPLED_FRAMES,
  TooManyFramesError,
  unbindMatrix,
} from '../bones/bake'
import type { BoneAnimation } from '../bones/bake'
import { withBakedBends } from '../bones/skin-bake'
import type { BoneId, BoneLocal } from '../bones/types'
import { EASING_PRESETS } from '../engine/easing'
import { arePathDataCompatible } from '../engine/interpolate'
import { drawnPath } from '../engine/path-edit'
import { sampleTrack } from '../engine/sample'
import { sampledProjectAt } from '../engine/apply'
import {
  getNodeWorldMatrix,
  invertMatrix,
  matrixForTransform,
  multiplyMatrices,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type {
  AnimatableProperty,
  AnimTrack,
  Easing,
  Keyframe,
  KeyframeValue,
  NodeId,
  Project,
  SceneNode,
  Transform,
} from '../model/types'
import {
  createSvgSerializationContext,
  fontStyle,
  formatSvgNumber,
  serializeAttributes,
  serializeClipDefinitions,
  serializeMaskDefinitions,
  serializeFilterDefinitions,
  serializeMarkerDefinitions,
  serializeGradientDefinitions,
  serializeNodeElement,
  serializeSvgRoot,
  type SvgSerializationContext,
  type SvgText,
} from './svg-serialization'

const TRANSFORM_PROPERTIES = ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const
type TransformProperty = (typeof TRANSFORM_PROPERTIES)[number]
type CssProperty = 'opacity' | 'fillColor' | 'strokeColor' | 'strokeWidth' | 'dashOffset'

const CSS_PROPERTIES: Record<CssProperty, string> = {
  opacity: 'opacity',
  fillColor: 'fill',
  strokeColor: 'stroke',
  strokeWidth: 'stroke-width',
  dashOffset: 'stroke-dashoffset',
}

interface AnimationPoint {
  time: number
  offset: number
  value: KeyframeValue
  easing: Easing
}

interface AnimatedNode {
  className: string
  pathAnimation: string
  warning: string
}

/**
 * How far apart the two values of a jump are: CSS merges two keyframes at one percentage, and
 * percentages have six decimals.
 */
const JUMP_MS = 0.1

/**
 * In time order; of the keys at one time (a jump), the first and the last stay, a little apart.
 * The one the canvas shows at that time keeps it (`sampleTrack`): the first, or the last where
 * the track ends.
 */
function sortedTrack(track: AnimTrack): AnimTrack {
  const sorted = [...track.keyframes].sort((left, right) => left.time - right.time)
  const start = sorted[0]?.time
  const end = sorted.at(-1)?.time
  const keyframes = sorted.flatMap((keyframe, index) => {
    const { time } = keyframe
    const first = sorted[index - 1]?.time !== time
    const last = sorted[index + 1]?.time !== time
    if (first === last) return first ? [keyframe] : []
    const ending = time === end && time !== start
    if (first) return [ending ? { ...keyframe, time: time - JUMP_MS } : keyframe]
    return [ending ? keyframe : { ...keyframe, time: time + JUMP_MS }]
  })
  return { ...track, keyframes }
}

function easingAt(track: AnimTrack, time: number): Easing {
  const keyframes = track.keyframes
  if (keyframes.length < 2 || time < keyframes[0].time || time >= keyframes.at(-1)!.time) {
    return { kind: 'hold' }
  }
  for (let index = keyframes.length - 2; index >= 0; index -= 1) {
    if (time >= keyframes[index].time) return keyframes[index].easing
  }
  return { kind: 'hold' }
}

/** `ordered`: a `sortedTrack`. */
function animationPoints(ordered: AnimTrack, duration: number): AnimationPoint[] {
  if (duration <= 0) {
    const value = sampleTrack(ordered, 0)
    return [
      { time: 0, offset: 0, value, easing: { kind: 'hold' } },
      { time: 0, offset: 1, value, easing: { kind: 'hold' } },
    ]
  }

  const times = new Set<number>([0, duration])
  for (const keyframe of ordered.keyframes) {
    if (keyframe.time >= 0 && keyframe.time <= duration) times.add(keyframe.time)
  }
  return [...times]
    .sort((left, right) => left - right)
    .map((time) => ({
      time,
      offset: time / duration,
      value: sampleTrack(ordered, time),
      easing: easingAt(ordered, time),
    }))
}

function easingToBezier(easing: Easing): [number, number, number, number] {
  if (easing.kind === 'linear' || easing.kind === 'hold') return [0, 0, 1, 1]
  const controlPoints = easing.kind === 'preset' ? EASING_PRESETS[easing.name] : easing
  return [controlPoints.p1.x, controlPoints.p1.y, controlPoints.p2.x, controlPoints.p2.y]
}

function easingToCss(easing: Easing): string {
  if (easing.kind === 'linear') return 'linear'
  if (easing.kind === 'hold') return 'steps(1, end)'
  const [x1, y1, x2, y2] = easingToBezier(easing)
  return `cubic-bezier(${[x1, y1, x2, y2].map(formatSvgNumber).join(', ')})`
}

function easingToSpline(easing: Easing): string {
  return easingToBezier(easing).map(formatSvgNumber).join(' ')
}

function percentage(offset: number): string {
  return `${formatSvgNumber(offset * 100)}%`
}

function keyframesRule(
  name: string,
  points: AnimationPoint[],
  declaration: (value: KeyframeValue) => string,
): string {
  const frames = points
    .map((point, index) => {
      const timing =
        index < points.length - 1 ? `animation-timing-function:${easingToCss(point.easing)};` : ''
      return `${percentage(point.offset)}{${declaration(point.value)}${timing}}`
    })
    .join('')
  return `@keyframes ${name}{${frames}}`
}

function transformCss(transform: Transform): string {
  return [
    `translate(${formatSvgNumber(transform.x)}px, ${formatSvgNumber(transform.y)}px)`,
    `rotate(${formatSvgNumber(transform.rotation)}deg)`,
    `scale(${formatSvgNumber(transform.scaleX)}, ${formatSvgNumber(transform.scaleY)})`,
    ...(transform.skewX ? [`skewX(${formatSvgNumber(transform.skewX)}deg)`] : []),
  ].join(' ')
}

function transformAt(
  node: SceneNode,
  tracks: ReadonlyMap<AnimatableProperty, AnimTrack>,
  time: number,
): Transform {
  const transform = { ...node.transform }
  for (const property of TRANSFORM_PROPERTIES) {
    const track = tracks.get(property)
    if (!track) continue
    const value = sampleTrack(track, time)
    if (typeof value === 'number') transform[property] = value
  }
  return transform
}

function transformAnimationPoints(
  node: SceneNode,
  tracks: ReadonlyMap<AnimatableProperty, AnimTrack>,
  duration: number,
  fps: number,
): AnimationPoint[] {
  const transformTracks = TRANSFORM_PROPERTIES.map((property) => tracks.get(property)).filter(
    (track): track is AnimTrack => track !== undefined,
  )
  if (duration <= 0) {
    const value = transformCss(transformAt(node, tracks, 0))
    return [
      { time: 0, offset: 0, value, easing: { kind: 'hold' } },
      { time: 0, offset: 1, value, easing: { kind: 'hold' } },
    ]
  }

  return keyedPoints(transformTracks, duration, fps, (time) =>
    transformCss(transformAt(node, tracks, time)),
  )
}

function cssValue(property: CssProperty, value: KeyframeValue): string {
  if (property === 'strokeWidth' || property === 'dashOffset') {
    return `${formatSvgNumber(typeof value === 'number' ? value : 0)}px`
  }
  return typeof value === 'number' ? formatSvgNumber(value) : value
}

function classNameForNode(id: string, used: Set<string>, prefix = 'n'): string {
  const encoded =
    [...id]
      .map((character) =>
        /[a-zA-Z0-9_-]/.test(character) ? character : `-${character.codePointAt(0)!.toString(16)}-`,
      )
      .join('') || 'node'
  const base = `${prefix}-${encoded}`
  let candidate = base
  let suffix = 2
  while (used.has(candidate)) {
    candidate = `${base}-${suffix}`
    suffix += 1
  }
  used.add(candidate)
  return candidate
}

function trackApplies(node: SceneNode, track: AnimTrack): boolean {
  if (track.keyframes.length === 0) return false
  const values = track.keyframes.map((keyframe) => keyframe.value)
  if (
    TRANSFORM_PROPERTIES.includes(track.property as TransformProperty) ||
    track.property === 'opacity'
  ) {
    return values.every((value) => typeof value === 'number')
  }
  if (track.property === 'fillColor') {
    return node.fill.kind === 'solid' && values.every((value) => typeof value === 'string')
  }
  if (track.property === 'strokeColor') {
    return node.stroke?.paint.kind === 'solid' && values.every((value) => typeof value === 'string')
  }
  if (track.property === 'strokeWidth' || track.property === 'dashOffset') {
    return node.stroke !== null && values.every((value) => typeof value === 'number')
  }
  return node.type === 'path' && values.every((value) => typeof value === 'string')
}

function animationProperties(names: readonly string[], duration: number, loop: boolean): string {
  if (names.length === 0) return ''
  return [
    `animation-name:${names.join(',')};`,
    `animation-duration:${formatSvgNumber(Math.max(0, duration))}ms;`,
    `animation-iteration-count:${loop ? 'infinite' : '1'};`,
    'animation-fill-mode:forwards;',
  ].join('')
}

function safeComment(value: string): string {
  return value.replaceAll('--', '- -')
}

function pathSmil(
  track: AnimTrack,
  duration: number,
  loop: boolean,
  node: SceneNode,
): {
  animation: string
  warning: string
} {
  const points = animationPoints(track, duration).map((point) => ({
    ...point,
    value: drawnPath(node, String(point.value)),
  }))
  const pathValues = points.map((point) => String(point.value))
  const compatible = arePathDataCompatible(pathValues)
  if (!compatible) {
    return {
      animation: `<animate${serializeAttributes({
        attributeName: 'd',
        dur: `${formatSvgNumber(Math.max(0, duration))}ms`,
        repeatCount: loop ? 'indefinite' : '1',
        fill: 'freeze',
        calcMode: 'discrete',
        keyTimes: points.map((point) => formatSvgNumber(point.offset)).join(';'),
        values: pathValues.join(';'),
      })}/>`,
      warning: `<!-- Warning: incompatible pathD commands for node ${safeComment(node.id)}; using discrete animation. -->`,
    }
  }

  const splinePoints: AnimationPoint[] = [points[0]]
  const keySplines: string[] = []
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index]
    const end = points[index + 1]
    if (start.easing.kind === 'hold' && start.value !== end.value) {
      splinePoints.push({ ...end, value: start.value })
      keySplines.push(easingToSpline({ kind: 'linear' }))
      splinePoints.push(end)
      keySplines.push(easingToSpline({ kind: 'linear' }))
    } else {
      splinePoints.push(end)
      keySplines.push(easingToSpline(start.easing))
    }
  }

  return {
    animation: `<animate${serializeAttributes({
      attributeName: 'd',
      dur: `${formatSvgNumber(Math.max(0, duration))}ms`,
      repeatCount: loop ? 'indefinite' : '1',
      fill: 'freeze',
      calcMode: 'spline',
      keyTimes: splinePoints.map((point) => formatSvgNumber(point.offset)).join(';'),
      keySplines: keySplines.join(';'),
      values: splinePoints.map((point) => String(point.value)).join(';'),
    })}/>`,
    warning: '',
  }
}

// --- Bones (docs/spec/svg-bones.md, Save and export) ---

/** The groups an attached part is wrapped in, in place: its bone chain and static matrices. */
interface BoneWrapper {
  open: string
  close: string
}

const BONE_PROPERTIES = ['x', 'y', 'rotation'] as const

function matrixAttribute(matrix: Matrix): string {
  const { a, b, c, d, e, f } = matrix
  return `matrix(${[a, b, c, d, e, f].map(matrixNumber).join(' ')})`
}

function boneTransformCss(local: BoneLocal): string {
  return `translate(${formatSvgNumber(local.x)}px, ${formatSvgNumber(local.y)}px) rotate(${formatSvgNumber(local.rotation)}deg)`
}

type KeyedBone = Extract<BoneAnimation, { kind: 'keyframes' }>

function boneKeys(
  animation: KeyedBone,
): Partial<Record<(typeof BONE_PROPERTIES)[number], AnimTrack>> {
  const tracks: Partial<Record<(typeof BONE_PROPERTIES)[number], AnimTrack>> = {}
  for (const property of BONE_PROPERTIES) {
    const keyframes = animation[property]
    if (keyframes && keyframes.length > 0) {
      tracks[property] = sortedTrack({ id: '', nodeId: '', property, keyframes })
    }
  }
  return tracks
}

function keyedBoneAt(
  animation: KeyedBone,
  tracks: Partial<Record<(typeof BONE_PROPERTIES)[number], AnimTrack>>,
  time: number,
): BoneLocal {
  const local = { ...animation.base }
  for (const property of BONE_PROPERTIES) {
    const track = tracks[property]
    if (!track) continue
    const value = sampleTrack(track, time)
    if (typeof value === 'number' && Number.isFinite(value)) local[property] = value
  }
  return local
}

/**
 * How one property moves over `[start, end]` (both on the merged key times, so no key of
 * this property lies strictly inside): `constant`, the CSS easing that reproduces it
 * exactly, or null when no single timing function does (part of a curved segment, or an
 * easing CSS cannot write exactly).
 */
function segmentEasing(
  keyframes: Keyframe[],
  start: number,
  end: number,
): Easing | 'constant' | null {
  if (keyframes.length < 2) return 'constant'
  if (end <= keyframes[0].time || start >= keyframes.at(-1)!.time) return 'constant'
  let index = 0
  while (index < keyframes.length - 2 && keyframes[index + 1].time <= start) index += 1
  const left = keyframes[index]
  const right = keyframes[index + 1]
  if (left.value === right.value) return 'constant'
  const easing = left.easing
  if (easing.kind === 'hold') return end < right.time ? 'constant' : easing
  if (easing.kind === 'linear') return easing
  if (
    easing.kind === 'preset' &&
    (easing.name === 'easeOutBounce' || easing.name === 'easeOutElastic')
  )
    return null
  return left.time === start && right.time === end ? easing : null
}

function sameEasing(left: Easing, right: Easing): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

/** The frame times strictly inside `(start, end)`. */
function frameTimesBetween(start: number, end: number, fps: number): number[] {
  const rate = fps > 0 ? fps : 30
  const frames = Math.ceil(((end - start) * rate) / 1000)
  if (frames > MAX_SAMPLED_FRAMES) throw new TooManyFramesError(frames)
  const times: number[] = []
  // by multiplication, never by adding a step (a sum drifts off the frame)
  for (let frame = Math.floor((start * rate) / 1000) + 1; ; frame += 1) {
    const time = (frame * 1000) / rate
    if (time >= end - 1e-9) break
    if (time > start + 1e-9) times.push(time)
  }
  return times
}

/** The keyframes of a bone's local transform (`keyedPoints`). */
function boneAnimationPoints(
  animation: Exclude<BoneAnimation, { kind: 'static' }>,
  duration: number,
  fps: number,
): AnimationPoint[] {
  if (animation.kind === 'baked') {
    return animation.samples.map((sample) => ({
      time: sample.timeMs,
      offset: sample.timeMs / duration,
      value: boneTransformCss(sample),
      easing: { kind: 'linear' },
    }))
  }
  const tracks = boneKeys(animation)
  return keyedPoints(Object.values(tracks), duration, fps, (time) =>
    boneTransformCss(keyedBoneAt(animation, tracks, time)),
  )
}

/**
 * One transform written from several property tracks: keys keep their easing, and a segment
 * where the tracks need different timing functions is sampled per frame, linearly.
 */
function keyedPoints(
  tracks: AnimTrack[],
  duration: number,
  fps: number,
  valueAt: (time: number) => string,
): AnimationPoint[] {
  const linear: Easing = { kind: 'linear' }
  const times = new Set<number>([0, duration])
  for (const track of tracks) {
    for (const keyframe of track.keyframes) {
      if (keyframe.time >= 0 && keyframe.time <= duration) times.add(keyframe.time)
    }
  }
  const ordered = [...times].sort((left, right) => left - right)
  const point = (time: number, easing: Easing): AnimationPoint => ({
    time,
    offset: time / duration,
    value: valueAt(time),
    easing,
  })
  const points: AnimationPoint[] = []
  for (let index = 0; index < ordered.length - 1; index += 1) {
    const start = ordered[index]
    const end = ordered[index + 1]
    const easings = tracks.map((track) => segmentEasing(track.keyframes, start, end))
    const moving = easings.filter((easing) => easing !== 'constant')
    const shared = moving[0] === undefined ? linear : moving[0]
    if (shared && moving.every((easing) => easing !== null && sameEasing(easing, shared))) {
      points.push(point(start, shared))
      continue
    }
    points.push(point(start, linear))
    for (const time of frameTimesBetween(start, end, fps)) points.push(point(time, linear))
  }
  points.push(point(ordered.at(-1)!, { kind: 'hold' }))
  return points
}

/**
 * The animated groups around attached parts, drawn from one sampled pose per frame: each
 * one's own matrix (`locals`) and the world matrix of each attached part's parent group
 * (`worlds`) at each of `times`, so a group and the wrappers of its parts never disagree.
 */
interface FramedGroups {
  /** every frame's time, and both sides of each jump of the groups' own tracks */
  times: number[]
  locals: Map<NodeId, Matrix[]>
  worlds: Map<NodeId, Matrix[]>
  parentOf: Map<NodeId, NodeId>
}

/**
 * The times around each change at once: a held key's end, and a jump, whose own time still shows
 * the value before it unless it is the track's last (`sampleTrack`).
 */
const jumpTimes = ({ keyframes }: AnimTrack): number[] =>
  keyframes.flatMap((left, index) => {
    const right = keyframes[index + 1]
    if (!right || left.value === right.value) return []
    const around = [right.time - JUMP_MS, right.time]
    if (left.time === right.time) return [...around, right.time + JUMP_MS]
    return left.easing.kind === 'hold' ? around : []
  })

function framedGroups(
  project: Project,
  context: SvgSerializationContext,
  tracksByNode: ReadonlyMap<NodeId, ReadonlyMap<AnimatableProperty, AnimTrack>>,
): FramedGroups {
  const parentOf = new Map<NodeId, NodeId>()
  for (const item of Object.values(project.nodes))
    if (item.type === 'group') for (const child of item.children) parentOf.set(child, item.id)
  const moving = (id: NodeId) =>
    TRANSFORM_PROPERTIES.some((property) => tracksByNode.get(id)?.has(property))
  const groups = new Set<NodeId>()
  const parents = new Set<NodeId>()
  for (const node of context.reachable) {
    if (!node.boneId || !project.bones?.[node.boneId]) continue
    const visited = new Set<NodeId>([node.id])
    let inside = false
    for (
      let parent = parentOf.get(node.id);
      parent !== undefined && !visited.has(parent);
      parent = parentOf.get(parent)
    ) {
      visited.add(parent)
      if (!moving(parent)) continue
      groups.add(parent)
      inside = true
    }
    if (inside) parents.add(parentOf.get(node.id)!)
  }
  const locals = new Map([...groups].map((id) => [id, [] as Matrix[]]))
  const worlds = new Map([...parents].map((id) => [id, [] as Matrix[]]))
  // frames are counted (and refused past MAX_SAMPLED_FRAMES) only when a group needs them
  if (groups.size === 0) return { times: [], locals, worlds, parentOf }
  const { fps, duration } = project
  const jumps = project.tracks
    .filter((track) => groups.has(track.nodeId))
    .flatMap(jumpTimes)
    .filter((time) => time > 0 && time < duration)
  const times = [...new Set([...frameTimes(fps, duration), ...jumps])].sort((a, b) => a - b)
  for (const time of times) {
    const sampled = sampledProjectAt(project, time)
    for (const [id, matrices] of locals)
      matrices.push(matrixForTransform(sampled.nodes[id]!.transform))
    for (const [id, matrices] of worlds) matrices.push(getNodeWorldMatrix(sampled, id))
  }
  return { times, locals, worlds, parentOf }
}

/** A matrix entry with ten significant digits (a fixed count of decimals loses tiny ones). */
function matrixNumber(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0'
  return String(Number(value.toPrecision(10)))
}

function matrixCss({ a, b, c, d, e, f }: Matrix): string {
  return `matrix(${[a, b, c, d, e, f].map(matrixNumber).join(', ')})`
}

/** A class whose transform is `matrices[i]` at `times[i]`, linear in between. */
function matrixRules(
  className: string,
  duration: number,
  times: number[],
  matrices: Matrix[],
  loop: boolean,
  styleRules: string[],
  keyframeRules: string[],
): void {
  const animated = duration > 0
  if (animated) {
    const linear: Easing = { kind: 'linear' }
    const points = matrices.map((matrix, index) => {
      const time = times[index]!
      return { time, offset: time / duration, value: matrixCss(matrix), easing: linear }
    })
    keyframeRules.push(
      keyframesRule(`${className}-pose`, points, (item) => `transform:${String(item)};`),
    )
  }
  styleRules.push(
    `.${className}{transform-box:view-box;transform-origin:0 0;transform:${matrixCss(matrices[0]!)};${animated ? animationProperties([`${className}-pose`], duration, loop) : ''}}`,
  )
}

/**
 * The bone wrappers of every attached part (root bone first, then `W(setup)⁻¹`, with the
 * part's parent-group conjugation around them), and the CSS of each bone they use: a
 * static transform, or one shared `@keyframes` rule.
 */
function boneWrappers(
  project: Project,
  context: SvgSerializationContext,
  framed: FramedGroups,
  usedClasses: Set<string>,
  styleRules: string[],
  keyframeRules: string[],
  loop: boolean,
): Map<string, BoneWrapper> {
  const wrappers = new Map<string, BoneWrapper>()
  if (!project.bones) return wrappers
  const boneClasses = new Map<BoneId, string>()
  const classFor = (boneId: BoneId): string => {
    const known = boneClasses.get(boneId)
    if (known) return known
    const className = classNameForNode(boneId, usedClasses, 'b')
    boneClasses.set(boneId, className)
    const animation = boneAnimation(project, boneId, {
      fps: project.fps,
      durationMs: project.duration,
    })
    if (animation.kind === 'static' || project.duration <= 0) {
      const local =
        animation.kind === 'static'
          ? animation
          : animation.kind === 'baked'
            ? animation.samples[0]
            : keyedBoneAt(animation, boneKeys(animation), 0)
      styleRules.push(
        `.${className}{transform-box:view-box;transform-origin:0 0;transform:${boneTransformCss(local)};}`,
      )
      return className
    }
    const points = boneAnimationPoints(animation, project.duration, project.fps)
    const name = `${className}-pose`
    keyframeRules.push(keyframesRule(name, points, (value) => `transform:${String(value)};`))
    styleRules.push(
      `.${className}{transform-box:view-box;transform-origin:0 0;transform:${String(points[0].value)};${animationProperties([name], project.duration, loop)}}`,
    )
    return className
  }

  /** The class of a bone's own stretch, inside its place: its children do not take it. */
  const stretchClasses = new Map<BoneId, string>()
  const stretchFor = (boneId: BoneId, keyframes: Keyframe[]): string => {
    const known = stretchClasses.get(boneId)
    if (known) return known
    const className = classNameForNode(`${boneId}-stretch`, usedClasses, 'b')
    stretchClasses.set(boneId, className)
    const track = sortedTrack({ id: '', nodeId: '', property: 'scaleX', keyframes })
    const css = (time: number) =>
      matrixCss({ a: Number(sampleTrack(track, time)), b: 0, c: 0, d: 1, e: 0, f: 0 })
    const animated = project.duration > 0
    const name = `${className}-pose`
    if (animated)
      keyframeRules.push(
        keyframesRule(
          name,
          keyedPoints([track], project.duration, project.fps, css),
          (value) => `transform:${String(value)};`,
        ),
      )
    styleRules.push(
      `.${className}{transform-box:view-box;transform-origin:0 0;transform:${css(0)};${animated ? animationProperties([name], project.duration, loop) : ''}}`,
    )
    return className
  }

  /**
   * `P⁻¹` and `W(setup)⁻¹ · P` as one `matrix()` keyframe per frame, `P` the sampled parent
   * world: one animation per parent group, and per parent group and bone.
   */
  const conjugations = new Map<string, string>()
  const conjugation = (parentId: string, boneId: BoneId | null, unbind: Matrix): string => {
    const key = boneId === null ? parentId : `${parentId}\u0000${boneId}`
    const known = conjugations.get(key)
    if (known) return known
    const className = classNameForNode(
      boneId === null ? `${parentId}-before` : `${parentId}-${boneId}-after`,
      usedClasses,
      'bg',
    )
    const matrices = framed.worlds
      .get(parentId)!
      .map((parent) =>
        boneId === null ? (invertMatrix(parent) ?? parent) : multiplyMatrices(unbind, parent),
      )
    matrixRules(
      className,
      project.duration,
      framed.times,
      matrices,
      loop,
      styleRules,
      keyframeRules,
    )
    conjugations.set(key, className)
    return className
  }

  for (const node of context.reachable) {
    if (!node.boneId) continue
    const chain = boneChain(project, node.boneId)
    if (chain.length === 0) continue
    const marker = (boneId: BoneId) => ({ 'data-gladoffice-bone': boneId })
    const unbind = unbindMatrix(project, node.boneId)
    const bones = chain.map((boneId) =>
      serializeAttributes({ class: classFor(boneId), ...marker(boneId) }),
    )
    const stretch = boneStretch(project, node.boneId)
    if (stretch)
      bones.push(
        serializeAttributes({ class: stretchFor(node.boneId, stretch), ...marker(node.boneId) }),
      )
    let groups: string[]
    const parentId = framed.parentOf.get(node.id)
    if (parentId !== undefined && framed.worlds.has(parentId)) {
      groups = [
        serializeAttributes({ class: conjugation(parentId, null, unbind), ...marker(node.boneId) }),
        ...bones,
        serializeAttributes({
          class: conjugation(parentId, node.boneId, unbind),
          ...marker(node.boneId),
        }),
      ]
    } else {
      const conjugation = groupConjugation(project, node.id)
      const inner = conjugation ? multiplyMatrices(unbind, conjugation.after) : unbind
      groups = [
        ...(conjugation
          ? [
              serializeAttributes({
                transform: matrixAttribute(conjugation.before),
                ...marker(node.boneId),
              }),
            ]
          : []),
        ...bones,
        serializeAttributes({ transform: matrixAttribute(inner), ...marker(node.boneId) }),
      ]
    }
    wrappers.set(node.id, {
      open: groups.map((attributes) => `<g${attributes}>`).join(''),
      close: '</g>'.repeat(groups.length),
    })
  }
  return wrappers
}

function renderNode(
  id: string,
  context: SvgSerializationContext,
  animatedNodes: ReadonlyMap<string, AnimatedNode>,
  boneGroups: ReadonlyMap<string, BoneWrapper>,
  ancestors: ReadonlySet<string>,
): string {
  const node = context.project.nodes[id]
  if (!node || !node.visible || ancestors.has(id)) return ''
  const nextAncestors = new Set(ancestors).add(id)
  const children =
    node.type === 'group'
      ? drawnChildren(context.project, node)
          .map((childId) => renderNode(childId, context, animatedNodes, boneGroups, nextAncestors))
          .join('')
      : undefined
  const animated = animatedNodes.get(id)
  const markup = animated
    ? `${animated.warning}<g${serializeAttributes({ class: animated.className })}>${serializeNodeElement(
        node,
        context,
        {
          className: 'n-el',
          includeTransform: false,
          children,
          embeddedContent: animated.pathAnimation,
        },
      )}</g>`
    : serializeNodeElement(node, context, { children })
  const wrapper = boneGroups.get(id)
  return wrapper ? `${wrapper.open}${markup}${wrapper.close}` : markup
}

export function exportAnimatedSvg(
  source: Project,
  /** `text`: fonts embedded or text as outlines (io/svg-text-export.ts) */
  opts: { loop: boolean; metadata?: string; text?: SvgText },
): string {
  const project = withBakedBends(source)
  const context = createSvgSerializationContext(project, { outlines: opts.text?.outlines })
  const reachableIds = new Set(context.reachable.map((node) => node.id))
  const tracksByNode = new Map<string, Map<AnimatableProperty, AnimTrack>>()
  for (const sourceTrack of project.tracks) {
    const node = project.nodes[sourceTrack.nodeId]
    if (!node || !reachableIds.has(node.id) || !trackApplies(node, sourceTrack)) continue
    const tracks = tracksByNode.get(node.id) ?? new Map<AnimatableProperty, AnimTrack>()
    tracks.set(sourceTrack.property, sortedTrack(sourceTrack))
    tracksByNode.set(node.id, tracks)
  }

  const usedClasses = new Set<string>()
  const animatedNodes = new Map<string, AnimatedNode>()
  const styleRules: string[] = []
  const keyframeRules: string[] = []
  const framed = framedGroups(project, context, tracksByNode)

  for (const node of context.reachable) {
    const tracks = tracksByNode.get(node.id)
    if (!tracks || tracks.size === 0) continue
    // Prefer the preserved source id so the generated CSS mirrors the document.
    const className = classNameForNode(node.attrs?.id ?? node.id, usedClasses)
    const wrapperAnimations: string[] = []
    const elementAnimations: string[] = []

    const hasTransformAnimation = TRANSFORM_PROPERTIES.some((property) => tracks.has(property))
    // a group around attached parts: its matrix per frame, from the pose that places them
    const locals = framed.locals.get(node.id)
    if (locals) {
      matrixRules(
        className,
        project.duration,
        framed.times,
        locals,
        opts.loop,
        styleRules,
        keyframeRules,
      )
    } else if (hasTransformAnimation) {
      const name = `${className}-transform`
      wrapperAnimations.push(name)
      keyframeRules.push(
        keyframesRule(
          name,
          transformAnimationPoints(node, tracks, project.duration, project.fps),
          (value) => `transform:${String(value)};`,
        ),
      )
    }

    for (const property of Object.keys(CSS_PROPERTIES) as CssProperty[]) {
      const track = tracks.get(property)
      if (!track) continue
      const name = `${className}-${property}`
      elementAnimations.push(name)
      keyframeRules.push(
        keyframesRule(
          name,
          animationPoints(track, project.duration),
          (value) => `${CSS_PROPERTIES[property]}:${cssValue(property, value)};`,
        ),
      )
    }

    const pathTrack = tracks.get('pathD')
    const path = pathTrack ? pathSmil(pathTrack, project.duration, opts.loop, node) : null
    animatedNodes.set(node.id, {
      className,
      pathAnimation: path?.animation ?? '',
      warning: path?.warning ?? '',
    })

    if (!locals)
      styleRules.push(
        `.${className}{transform-box:view-box;transform-origin:${formatSvgNumber(node.transform.anchorX)}px ${formatSvgNumber(node.transform.anchorY)}px;transform:${transformCss(node.transform)};${animationProperties(wrapperAnimations, project.duration, opts.loop)}}`,
      )
    if (elementAnimations.length > 0) {
      styleRules.push(
        `.${className}>.n-el{${animationProperties(elementAnimations, project.duration, opts.loop)}}`,
      )
    }
  }

  const boneGroups = boneWrappers(
    project,
    context,
    framed,
    usedClasses,
    styleRules,
    keyframeRules,
    opts.loop,
  )

  const css = [...styleRules, ...keyframeRules].join('\n')
  const escapedCss = css.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const style = escapedCss ? `<style>${escapedCss}</style>` : ''
  const gradients = `${serializeGradientDefinitions(context)}${serializeFilterDefinitions(context)}${serializeClipDefinitions(context)}${serializeMaskDefinitions(context, (id) => renderNode(id, context, animatedNodes, boneGroups, new Set()))}${serializeMarkerDefinitions(context)}`
  const content = project.rootIds
    .map((id) => renderNode(id, context, animatedNodes, boneGroups, new Set()))
    .join('')
  return serializeSvgRoot(
    project,
    `${fontStyle(opts.text)}${style}${gradients}`,
    content,
    opts.metadata,
  )
}
