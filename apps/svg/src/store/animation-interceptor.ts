// SPDX-License-Identifier: Apache-2.0
import { nodeWithOverrides } from '../engine/apply'
import { sampleProject } from '../engine/sample'
import type {
  AnimatableProperty,
  KeyframeValue,
  NodeId,
  Project,
  SceneNode,
  Stroke,
} from '../model/types'
import { SetNodePropsCommand } from './commands'
import type { Command, NodePropsPatch, NodePropsPatches } from './commands'
import { SetKeyframeCommand } from './track-commands'

interface KeyframeWrite {
  nodeId: NodeId
  property: AnimatableProperty
  value: KeyframeValue
}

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

function hasTrack(project: Project, nodeId: NodeId, property: AnimatableProperty): boolean {
  return project.tracks.some((track) => track.nodeId === nodeId && track.property === property)
}

function sameValue(a: KeyframeValue | undefined, b: KeyframeValue): boolean {
  return a === b
}

function valueOnNode(node: SceneNode, property: AnimatableProperty): KeyframeValue | undefined {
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
  if (typeof patch.d === 'string' && patch.d !== valueOnNode(displayedNode, 'pathD')) {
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
  const change = command.nodePropsChange
  if (!change) return command

  const sampled = sampleProject(project, currentTime)
  const basePatches: Partial<Record<NodeId, NodePropsPatch>> = {}
  const writes: KeyframeWrite[] = []
  let protectsAnimatedBase = false

  for (const nodeId of change.nodeIds) {
    const baseNode = project.nodes[nodeId]
    const patch = patchForNode(change.patches, nodeId)
    if (!baseNode || !patch) continue
    const displayedNode = nodeWithOverrides(baseNode, sampled.get(nodeId))
    const touched = touchedValues(patch, displayedNode)
    const tracked = new Set<AnimatableProperty>()

    for (const [property, value] of Object.entries(touched) as Array<
      [AnimatableProperty, KeyframeValue]
    >) {
      const animated = hasTrack(project, nodeId, property)
      if (!animated && !autoKey) continue
      writes.push({ nodeId, property, value })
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

  if (writes.length === 0 && !protectsAnimatedBase) return command
  const baseCommand = SetNodePropsCommand(change.nodeIds, basePatches)
  const keyframeCommands = writes.map((write) =>
    SetKeyframeCommand(write.nodeId, write.property, currentTime, write.value),
  )

  return {
    label: command.label,
    mergeKey: command.mergeKey,
    apply(currentProject) {
      let next = baseCommand.apply(currentProject)
      for (const keyframeCommand of keyframeCommands) next = keyframeCommand.apply(next)
      return next
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}
