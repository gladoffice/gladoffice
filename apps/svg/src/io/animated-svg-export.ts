// SPDX-License-Identifier: Apache-2.0
import { EASING_PRESETS } from '../engine/easing'
import { arePathDataCompatible } from '../engine/interpolate'
import { sampleTrack } from '../engine/sample'
import type {
  AnimatableProperty,
  AnimTrack,
  Easing,
  KeyframeValue,
  Project,
  SceneNode,
  Transform,
} from '../model/types'
import {
  createSvgSerializationContext,
  formatSvgNumber,
  serializeAttributes,
  serializeGradientDefinitions,
  serializeNodeElement,
  serializeSvgRoot,
  type SvgSerializationContext,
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

function sortedTrack(track: AnimTrack): AnimTrack {
  return { ...track, keyframes: [...track.keyframes].sort((left, right) => left.time - right.time) }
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

function animationPoints(track: AnimTrack, duration: number): AnimationPoint[] {
  const ordered = sortedTrack(track)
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

function transformEasingAt(tracks: readonly AnimTrack[], time: number): Easing {
  for (const track of tracks) {
    const exactIndex = track.keyframes.findIndex((keyframe) => keyframe.time === time)
    if (exactIndex >= 0 && exactIndex < track.keyframes.length - 1) {
      return track.keyframes[exactIndex].easing
    }
  }
  for (const track of tracks) {
    const easing = easingAt(track, time)
    if (easing.kind !== 'hold') return easing
  }
  return { kind: 'hold' }
}

function transformAnimationPoints(
  node: SceneNode,
  tracks: ReadonlyMap<AnimatableProperty, AnimTrack>,
  duration: number,
): AnimationPoint[] {
  const transformTracks = TRANSFORM_PROPERTIES.map((property) => tracks.get(property))
    .filter((track): track is AnimTrack => track !== undefined)
    .map(sortedTrack)
  if (duration <= 0) {
    const value = transformCss(transformAt(node, tracks, 0))
    return [
      { time: 0, offset: 0, value, easing: { kind: 'hold' } },
      { time: 0, offset: 1, value, easing: { kind: 'hold' } },
    ]
  }

  const times = new Set<number>([0, duration])
  for (const track of transformTracks) {
    for (const keyframe of track.keyframes) {
      if (keyframe.time >= 0 && keyframe.time <= duration) times.add(keyframe.time)
    }
  }
  return [...times]
    .sort((left, right) => left - right)
    .map((time) => ({
      time,
      offset: time / duration,
      value: transformCss(transformAt(node, tracks, time)),
      easing: transformEasingAt(transformTracks, time),
    }))
}

function cssValue(property: CssProperty, value: KeyframeValue): string {
  if (property === 'strokeWidth' || property === 'dashOffset') {
    return `${formatSvgNumber(typeof value === 'number' ? value : 0)}px`
  }
  return typeof value === 'number' ? formatSvgNumber(value) : value
}

function classNameForNode(id: string, used: Set<string>): string {
  const encoded =
    [...id]
      .map((character) =>
        /[a-zA-Z0-9_-]/.test(character) ? character : `-${character.codePointAt(0)!.toString(16)}-`,
      )
      .join('') || 'node'
  const base = `n-${encoded}`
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
  nodeId: string,
): {
  animation: string
  warning: string
} {
  const points = animationPoints(track, duration)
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
      warning: `<!-- Warning: incompatible pathD commands for node ${safeComment(nodeId)}; using discrete animation. -->`,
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

function renderNode(
  id: string,
  context: SvgSerializationContext,
  animatedNodes: ReadonlyMap<string, AnimatedNode>,
  ancestors: ReadonlySet<string>,
): string {
  const node = context.project.nodes[id]
  if (!node || !node.visible || ancestors.has(id)) return ''
  const nextAncestors = new Set(ancestors).add(id)
  const children =
    node.type === 'group'
      ? node.children
          .map((childId) => renderNode(childId, context, animatedNodes, nextAncestors))
          .join('')
      : undefined
  const animated = animatedNodes.get(id)
  if (!animated) return serializeNodeElement(node, context, { children })

  const element = serializeNodeElement(node, context, {
    className: 'n-el',
    includeTransform: false,
    children,
    embeddedContent: animated.pathAnimation,
  })
  return `${animated.warning}<g${serializeAttributes({ class: animated.className })}>${element}</g>`
}

export function exportAnimatedSvg(
  project: Project,
  opts: { loop: boolean; metadata?: string },
): string {
  const context = createSvgSerializationContext(project)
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

  for (const node of context.reachable) {
    const tracks = tracksByNode.get(node.id)
    if (!tracks || tracks.size === 0) continue
    // Prefer the preserved source id so the generated CSS mirrors the document.
    const className = classNameForNode(node.attrs?.id ?? node.id, usedClasses)
    const wrapperAnimations: string[] = []
    const elementAnimations: string[] = []

    const hasTransformAnimation = TRANSFORM_PROPERTIES.some((property) => tracks.has(property))
    if (hasTransformAnimation) {
      const name = `${className}-transform`
      wrapperAnimations.push(name)
      keyframeRules.push(
        keyframesRule(
          name,
          transformAnimationPoints(node, tracks, project.duration),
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
    const path = pathTrack ? pathSmil(pathTrack, project.duration, opts.loop, node.id) : null
    animatedNodes.set(node.id, {
      className,
      pathAnimation: path?.animation ?? '',
      warning: path?.warning ?? '',
    })

    styleRules.push(
      `.${className}{transform-box:view-box;transform-origin:${formatSvgNumber(node.transform.anchorX)}px ${formatSvgNumber(node.transform.anchorY)}px;transform:${transformCss(node.transform)};${animationProperties(wrapperAnimations, project.duration, opts.loop)}}`,
    )
    if (elementAnimations.length > 0) {
      styleRules.push(
        `.${className}>.n-el{${animationProperties(elementAnimations, project.duration, opts.loop)}}`,
      )
    }
  }

  const css = [...styleRules, ...keyframeRules].join('\n')
  const escapedCss = css.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const style = escapedCss ? `<style>${escapedCss}</style>` : ''
  const gradients = serializeGradientDefinitions(context)
  const content = project.rootIds
    .map((id) => renderNode(id, context, animatedNodes, new Set()))
    .join('')
  return serializeSvgRoot(project, `${style}${gradients}`, content, opts.metadata)
}
