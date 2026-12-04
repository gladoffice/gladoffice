// SPDX-License-Identifier: Apache-2.0
import { ikBoneIds, partMatrices, poseAt } from '../bones/pose'
import type { BoneLocal, PosePatch } from '../bones/types'
import { nodeWithMatrix, nodeWithOverrides, sampledProjectAt } from '../engine/apply'
import { sampleProject } from '../engine/sample'
import {
  compensateTransformForAnchor,
  decomposeMatrix,
  invertMatrix,
  matrixForTransform,
  multiplyMatrices,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type {
  AnimatableProperty,
  BoneId,
  KeyframeValue,
  NodeId,
  Project,
  SceneNode,
  Stroke,
  Transform,
} from '../model/types'
import { SetNodePropsCommand } from './commands'
import type { Command, NodePropsPatch, NodePropsPatches } from './commands'
import { isTrackOf, SetKeyframeCommand } from './track-commands'
import type { TrackTarget } from './track-commands'

interface KeyframeWrite {
  target: TrackTarget
  property: AnimatableProperty
  value: KeyframeValue
  /** at the playhead when absent */
  time?: number
}

/**
 * Auto-key creating a track after time 0 also keys the value before the edit at 0, so the
 * change animates from the start (docs/spec/svg-editor.md, Editing and animation).
 */
function startKey(
  target: TrackTarget,
  property: AnimatableProperty,
  oldValue: KeyframeValue | undefined,
  currentTime: number,
): KeyframeWrite[] {
  return currentTime > 0 && oldValue !== undefined
    ? [{ target, property, value: oldValue, time: 0 }]
    : []
}

function keyframeCommands(writes: KeyframeWrite[], currentTime: number): Command[] {
  return writes.map((write) =>
    SetKeyframeCommand(write.target, write.property, write.time ?? currentTime, write.value),
  )
}

const TRANSFORM_KEYS = [
  'x',
  'y',
  'rotation',
  'scaleX',
  'scaleY',
  'anchorX',
  'anchorY',
  'skewX',
] as const
const UNFOLD_TOLERANCE = 1e-9

function isSharedPatch(patches: NodePropsPatches): patches is NodePropsPatch {
  const fields = new Set([
    'name',
    'visible',
    'locked',
    'opacity',
    'transform',
    'fill',
    'stroke',
    'width',
    'height',
    'rx',
    'ry',
    'x2',
    'y2',
    'points',
    'closed',
    'd',
    'text',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'textAnchor',
    'href',
  ])
  return Object.keys(patches).some((key) => fields.has(key))
}

function patchForNode(patches: NodePropsPatches, nodeId: NodeId): NodePropsPatch | undefined {
  return isSharedPatch(patches)
    ? patches
    : (patches as Partial<Record<NodeId, NodePropsPatch>>)[nodeId]
}

function hasTrack(project: Project, target: TrackTarget, property: AnimatableProperty): boolean {
  return project.tracks.some((track) => isTrackOf(track, target, property))
}

/**
 * The canvas and the Properties panel show an attached part with its bone matrix folded in,
 * so their transform edits are in that displayed space. This takes the bone matrix back out,
 * leaving only the values that really change on the part.
 */
function unfoldTransformPatch(
  patch: NodePropsPatch,
  sampledNode: SceneNode,
  boneMatrix: Matrix,
): NodePropsPatch {
  const inverse = invertMatrix(boneMatrix)
  if (!patch.transform || !inverse) return patch
  const shown = { ...nodeWithMatrix(sampledNode, boneMatrix).transform, ...patch.transform }
  const { transform: decomposed } = decomposeMatrix(
    multiplyMatrices(inverse, matrixForTransform(shown)),
  )
  const base = compensateTransformForAnchor(decomposed, shown.anchorX, shown.anchorY)
  const transform: Partial<Transform> = {}
  for (const key of TRANSFORM_KEYS) {
    const value = base[key] ?? 0
    const before = sampledNode.transform[key] ?? 0
    if (Math.abs(value - before) > UNFOLD_TOLERANCE) transform[key] = value
  }
  const { transform: _shown, ...rest } = patch
  return Object.keys(transform).length > 0 ? { ...rest, transform } : rest
}

/**
 * A bone edit at the playhead (Animate mode): each changed value is keyed when its bone track
 * exists or auto-key is on (as shapes are); the rest is a preview the next seek discards.
 */
function boneAwareCommand(
  command: Command,
  change: NonNullable<Command['bonePoseChange']>,
  project: Project,
  currentTime: number,
  autoKey: boolean,
): Command {
  const { boneId } = change
  const shown = poseAt(project, currentTime)[boneId]
  if (!shown) return { label: command.label, apply: (p) => p, invert: (p) => p }
  const driven = ikBoneIds(project).has(boneId)
  const writes: KeyframeWrite[] = []
  const preview: Partial<BoneLocal> = {}
  for (const property of ['x', 'y', 'rotation'] as const) {
    const value = change.values[property]
    if (typeof value !== 'number' || !Number.isFinite(value) || value === shown[property]) continue
    // A rotation solved by IK cannot be keyed or previewed: the target drives it.
    if (property === 'rotation' && driven) continue
    if (hasTrack(project, { boneId }, property))
      writes.push({ target: { boneId }, property, value })
    else if (autoKey)
      writes.push(...startKey({ boneId }, property, shown[property], currentTime), {
        target: { boneId },
        property,
        value,
      })
    else preview[property] = value
  }
  const commands = keyframeCommands(writes, currentTime)
  const bonePreview: PosePatch | undefined =
    Object.keys(preview).length > 0 ? { [boneId as BoneId]: preview } : undefined
  return {
    label: command.label,
    mergeKey: command.mergeKey,
    ...(bonePreview ? { bonePreview } : {}),
    apply(currentProject) {
      let next = currentProject
      for (const keyframeCommand of commands) next = keyframeCommand.apply(next)
      return next
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

function sameValue(a: KeyframeValue | undefined, b: KeyframeValue): boolean {
  return a === b
}

export function valueOnNode(
  node: SceneNode,
  property: AnimatableProperty,
): KeyframeValue | undefined {
  switch (property) {
    case 'x':
    case 'y':
    case 'rotation':
    case 'scaleX':
    case 'scaleY':
      return node.transform[property]
    case 'opacity':
      return node.opacity
    case 'fillColor':
      return node.fill.kind === 'solid' ? node.fill.color : undefined
    case 'strokeColor':
      return node.stroke?.paint.kind === 'solid' ? node.stroke.paint.color : undefined
    case 'strokeWidth':
      return node.stroke?.width
    case 'dashOffset':
      return node.stroke?.dashOffset
    case 'pathD':
      return node.type === 'path' ? node.d : undefined
  }
}

function touchedValues(
  patch: NodePropsPatch,
  displayedNode: SceneNode,
): Partial<Record<AnimatableProperty, KeyframeValue>> {
  const values: Partial<Record<AnimatableProperty, KeyframeValue>> = {}
  const transformProperties = ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const
  for (const property of transformProperties) {
    const value = patch.transform?.[property]
    if (typeof value === 'number' && !sameValue(valueOnNode(displayedNode, property), value)) {
      values[property] = value
    }
  }
  if (typeof patch.opacity === 'number' && patch.opacity !== displayedNode.opacity) {
    values.opacity = patch.opacity
  }
  if (
    patch.fill?.kind === 'solid' &&
    patch.fill.color !== valueOnNode(displayedNode, 'fillColor')
  ) {
    values.fillColor = patch.fill.color
  }
  if (patch.stroke) {
    if (
      patch.stroke.paint.kind === 'solid' &&
      patch.stroke.paint.color !== valueOnNode(displayedNode, 'strokeColor')
    ) {
      values.strokeColor = patch.stroke.paint.color
    }
    if (patch.stroke.width !== valueOnNode(displayedNode, 'strokeWidth')) {
      values.strokeWidth = patch.stroke.width
    }
    if (patch.stroke.dashOffset !== valueOnNode(displayedNode, 'dashOffset')) {
      values.dashOffset = patch.stroke.dashOffset
    }
  }
  // a gallery shape's outline follows its parameters and is never a path morph
  if (
    typeof patch.d === 'string' &&
    displayedNode.type !== 'shape' &&
    patch.d !== valueOnNode(displayedNode, 'pathD')
  ) {
    values.pathD = patch.d
  }
  return values
}

function stripTrackedValues(
  patch: NodePropsPatch,
  baseNode: SceneNode,
  tracked: Set<AnimatableProperty>,
): NodePropsPatch {
  const result: NodePropsPatch = { ...patch }
  if (result.transform) {
    const transform = { ...result.transform }
    for (const property of ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const) {
      if (tracked.has(property)) delete transform[property]
    }
    if (Object.keys(transform).length === 0) delete result.transform
    else result.transform = transform
  }
  if (tracked.has('opacity')) delete result.opacity
  if (tracked.has('fillColor')) delete result.fill
  if (tracked.has('pathD')) delete result.d

  if (result.stroke && baseNode.stroke) {
    let stroke: Stroke = result.stroke
    if (tracked.has('strokeColor')) stroke = { ...stroke, paint: baseNode.stroke.paint }
    if (tracked.has('strokeWidth')) stroke = { ...stroke, width: baseNode.stroke.width }
    if (tracked.has('dashOffset')) stroke = { ...stroke, dashOffset: baseNode.stroke.dashOffset }
    result.stroke = stroke
  }
  return result
}

export function prepareAnimationAwareCommand(
  command: Command,
  project: Project,
  currentTime: number,
  autoKey: boolean,
): Command {
  if (command.bonePoseChange) {
    return boneAwareCommand(command, command.bonePoseChange, project, currentTime, autoKey)
  }
  const change = command.nodePropsChange
  if (!change) return command

  const sampled = sampleProject(project, currentTime)
  const boneMatrices = project.bones
    ? partMatrices(sampledProjectAt(project, currentTime), currentTime)
    : null
  const basePatches: Partial<Record<NodeId, NodePropsPatch>> = {}
  const writes: KeyframeWrite[] = []
  let protectsAnimatedBase = false
  let unfolded = false

  for (const nodeId of change.nodeIds) {
    const baseNode = project.nodes[nodeId]
    const requested = patchForNode(change.patches, nodeId)
    if (!baseNode || !requested) continue
    const displayedNode = nodeWithOverrides(baseNode, sampled.get(nodeId))
    const boneMatrix = boneMatrices?.get(nodeId)
    const patch = boneMatrix
      ? unfoldTransformPatch(requested, displayedNode, boneMatrix)
      : requested
    if (patch !== requested) unfolded = true
    const touched = touchedValues(patch, displayedNode)
    const tracked = new Set<AnimatableProperty>()

    for (const [property, value] of Object.entries(touched) as Array<
      [AnimatableProperty, KeyframeValue]
    >) {
      const animated = hasTrack(project, nodeId, property)
      if (!animated && !autoKey) continue
      if (!animated)
        writes.push(
          ...startKey(nodeId, property, valueOnNode(displayedNode, property), currentTime),
        )
      writes.push({ target: nodeId, property, value })
      if (animated) tracked.add(property)
    }
    for (const property of ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const) {
      if (patch.transform?.[property] !== undefined && hasTrack(project, nodeId, property)) {
        tracked.add(property)
      }
    }
    if (patch.opacity !== undefined && hasTrack(project, nodeId, 'opacity')) tracked.add('opacity')
    if (patch.d !== undefined && hasTrack(project, nodeId, 'pathD')) tracked.add('pathD')
    if (patch.fill?.kind === 'solid' && hasTrack(project, nodeId, 'fillColor'))
      tracked.add('fillColor')
    if (patch.stroke) {
      const protectedStrokeProperties: AnimatableProperty[] = ['strokeWidth', 'dashOffset']
      if (patch.stroke.paint.kind === 'solid') protectedStrokeProperties.push('strokeColor')
      for (const property of protectedStrokeProperties) {
        if (hasTrack(project, nodeId, property)) tracked.add(property)
      }
    }
    if (tracked.size > 0) protectsAnimatedBase = true
    basePatches[nodeId] = stripTrackedValues(patch, baseNode, tracked)
  }

  if (writes.length === 0 && !protectsAnimatedBase && !unfolded) return command
  const baseCommand = SetNodePropsCommand(change.nodeIds, basePatches)
  const commands = keyframeCommands(writes, currentTime)

  return {
    label: command.label,
    mergeKey: command.mergeKey,
    apply(currentProject) {
      let next = baseCommand.apply(currentProject)
      for (const keyframeCommand of commands) next = keyframeCommand.apply(next)
      return next
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}
