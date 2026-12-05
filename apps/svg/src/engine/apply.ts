// SPDX-License-Identifier: Apache-2.0
import { partMatrices } from '../bones/pose'
import type { Pose, PosePatch } from '../bones/types'
import {
  compensateTransformForAnchor,
  decomposeMatrix,
  matrixForTransform,
  multiplyMatrices,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import { setKeptValue, STROKE_PARTS } from '../model/kept-paint'
import type { NodeId, Project, SceneNode, Transform } from '../model/types'
import { sampleProject } from './sample'
import type { Overrides } from './sample'

const TRANSFORM_PROPERTIES = ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const

export function nodeWithOverrides(node: SceneNode, overrides: Overrides | undefined): SceneNode {
  if (!overrides) return node

  let transform: Transform | undefined
  for (const property of TRANSFORM_PROPERTIES) {
    const value = overrides[property]
    if (typeof value !== 'number') continue
    transform ??= { ...node.transform }
    transform[property] = value
  }

  let fill = node.fill
  if (typeof overrides.fillColor === 'string' && node.fill.kind === 'solid') {
    fill = { ...node.fill, color: overrides.fillColor }
  }

  let stroke = node.stroke
  if (stroke) {
    const strokeWidth = overrides.strokeWidth
    const dashOffset = overrides.dashOffset
    const strokeColor = overrides.strokeColor
    if (
      typeof strokeWidth === 'number' ||
      typeof dashOffset === 'number' ||
      (typeof strokeColor === 'string' && stroke.paint.kind === 'solid')
    ) {
      stroke = {
        ...stroke,
        width: typeof strokeWidth === 'number' ? strokeWidth : stroke.width,
        dashOffset: typeof dashOffset === 'number' ? dashOffset : stroke.dashOffset,
        paint:
          typeof strokeColor === 'string' && stroke.paint.kind === 'solid'
            ? { ...stroke.paint, color: strokeColor }
            : stroke.paint,
      }
    }
  }

  // a kept part is what the canvas and the export draw: it takes the sampled value
  let attrs = node.attrs
  const sampled = [
    typeof overrides.strokeWidth === 'number' && 'stroke-width',
    typeof overrides.dashOffset === 'number' && 'stroke-dashoffset',
  ].filter((name): name is string => name !== false && attrs?.[name] !== undefined)
  if (stroke && attrs && sampled.length > 0) {
    attrs = { ...attrs }
    for (const name of sampled) setKeptValue(attrs, name, STROKE_PARTS[name]!.write(stroke))
  }

  const opacity = typeof overrides.opacity === 'number' ? overrides.opacity : node.opacity
  const pathD =
    node.type === 'path' && typeof overrides.pathD === 'string' ? overrides.pathD : undefined
  const changed =
    transform !== undefined ||
    fill !== node.fill ||
    stroke !== node.stroke ||
    opacity !== node.opacity ||
    pathD !== undefined
  if (!changed) return node

  return {
    ...node,
    transform: transform ?? node.transform,
    opacity,
    fill,
    stroke,
    ...(attrs ? { attrs } : {}),
    ...(pathD === undefined ? {} : { d: pathD }),
  } as SceneNode
}

/** The node with `matrix` (in its parent's space) folded in front of its own transform; anchor kept. */
export function nodeWithMatrix(node: SceneNode, matrix: Matrix): SceneNode {
  const { transform } = decomposeMatrix(
    multiplyMatrices(matrix, matrixForTransform(node.transform)),
  )
  return {
    ...node,
    transform: compensateTransformForAnchor(
      transform,
      node.transform.anchorX,
      node.transform.anchorY,
    ),
  }
}

/** Every animated node property sampled at `timeMs`; the same object when nothing is animated. */
export function sampledProjectAt(project: Project, timeMs: number): Project {
  const overrides = sampleProject(project, timeMs)
  if (overrides.size === 0) return project
  return {
    ...project,
    nodes: Object.fromEntries(
      Object.entries(project.nodes).map(([id, node]) => [
        id,
        nodeWithOverrides(node, overrides.get(id)),
      ]),
    ),
  }
}

/**
 * The document as it looks at `timeMs`: every animated property sampled, then each attached
 * part's bone matrix (`P⁻¹ · D · P`, `P` from the sampled groups) folded into its transform.
 * The canvas and the static SVG and PNG exports all show this. `patch` is a pose preview.
 * `setupPose` (Design mode) samples no bone track: the bones keep the setup pose, IK solved.
 * Without tracks and bones the same project object comes back.
 */
export function displayProjectAt(
  project: Project,
  timeMs: number,
  patch?: PosePatch,
  /** `pose`: the bones' pose at `timeMs`, already sampled (`cachedPoseAt`) */
  options: { setupPose?: boolean; pose?: Pose } = {},
): Project {
  const sampled = sampledProjectAt(project, timeMs)
  const matrices = partMatrices(sampled, options.setupPose ? null : timeMs, patch, options.pose)
  if (matrices.size === 0) return sampled
  const nodes: Record<NodeId, SceneNode> = { ...sampled.nodes }
  for (const [id, matrix] of matrices) nodes[id] = nodeWithMatrix(nodes[id], matrix)
  return { ...sampled, nodes }
}
