// SPDX-License-Identifier: Apache-2.0
// Lottie import, part 5: layer masks and track mattes as clipping groups
// (docs/spec/svg-editor.md, Lottie import).
import { pathDataToCubicPaths } from '../engine/path'
import { shapeToPathData } from '../engine/to-path'
import { isClipShape } from '../model/clip'
import { createGroup, createPath } from '../model/factories'
import { applyMatrix, matrixForTransform, multiplyMatrices, type Matrix } from '../model/geometry'
import type { GroupNode, PathNode, SceneNode } from '../model/types'
import {
  type BezierShape,
  type ImportContext,
  type JsonObject,
  type ParsedProperty,
  addTrackSpecs,
  decodeScalar,
  decodeShape,
  objectAt,
  parseTransform,
  readProperty,
  shapeToPath,
  uniqueId,
  warn,
} from './lottie-import-read'
import { bakedTrack, mixShapes, valueAt } from './lottie-import-sample'
import { registerNode } from './lottie-import-shapes'

const EMPTY_SHAPE: BezierShape = { vertices: [], inTangents: [], outTangents: [], closed: true }

/** A clipping group: `content` cut by `shape` (its top child). */
function clipGroup(
  content: SceneNode,
  shape: SceneNode,
  name: string,
  context: ImportContext,
): GroupNode {
  const group: GroupNode = {
    ...createGroup({
      id: uniqueId(undefined, context),
      name,
      fill: { kind: 'none' },
      stroke: null,
      children: [content.id, shape.id],
    }),
    clip: true,
  }
  registerNode(group, context)
  return group
}

/** The mask's path when it is an add mask the editor can clip with; null (warned) otherwise. */
function addMaskPath(
  mask: JsonObject,
  path: string,
  name: string,
  context: ImportContext,
): ParsedProperty<BezierShape> | null {
  const mode = typeof mask.mode === 'string' ? mask.mode : 'a'
  if (mode === 'n') return null
  const opacity = readProperty(mask.o, `${path}.o`, 100, decodeScalar, context)
  const expansion = readProperty(mask.x, `${path}.x`, 0, decodeScalar, context)
  const plain =
    mode === 'a' &&
    mask.inv !== true &&
    opacity.value >= 100 &&
    !opacity.keyframes &&
    expansion.value === 0 &&
    !expansion.keyframes
  if (!plain) {
    warn(
      context,
      `Masks on layer “${name}” other than add masks are unsupported and were left out.`,
      'io.lottie.maskLeftOut',
      { name },
    )
    return null
  }
  return readProperty(mask.pt, `${path}.pt`, EMPTY_SHAPE, decodeShape, context)
}

/**
 * The layer's add masks as a clipping path around `content`; the path takes the layer's
 * transform and tracks (mask paths are in the layer's space). Other masks warn.
 */
export function applyMasks(
  content: SceneNode,
  layer: JsonObject,
  name: string,
  path: string,
  context: ImportContext,
): SceneNode {
  if (!Array.isArray(layer.masksProperties) || layer.masksProperties.length === 0) return content
  const masks = layer.masksProperties
    .map((value, index) =>
      addMaskPath(
        objectAt(value, `${path}.masksProperties[${index}]`),
        `${path}.masksProperties[${index}]`,
        name,
        context,
      ),
    )
    .filter((mask): mask is ParsedProperty<BezierShape> => mask !== null)
  if (masks.length === 0) return content
  const pathAt = (time: number | null) =>
    masks
      .map((mask) => shapeToPath(time === null ? mask.value : valueAt(mask, time, mixShapes)))
      .join(' ')
  const transform = parseTransform(layer.ks, `${path}.ks`, context)
  const shape = createPath({
    id: uniqueId(undefined, context),
    name: `${name} Mask`,
    d: pathAt(null),
    fill: { kind: 'solid', color: '#000000' },
    stroke: null,
    transform: transform.transform,
  })
  registerNode(shape, context)
  const morph = bakedTrack('pathD', masks, pathAt, context, true)
  addTrackSpecs(
    shape.id,
    [
      ...transform.tracks.filter((track) => track.property !== 'opacity'),
      ...(morph ? [morph] : []),
    ],
    context,
  )
  return clipGroup(content, shape, name, context)
}

function dropNode(node: SceneNode, context: ImportContext): void {
  if (node.type === 'group')
    node.children.forEach((id) => {
      const child = context.nodes[id]
      if (child) dropNode(child, context)
    })
  delete context.nodes[node.id]
  context.tracks = context.tracks.filter((track) => track.nodeId !== node.id)
}

function animated(node: SceneNode, context: ImportContext): boolean {
  return context.tracks.some((track) => track.nodeId === node.id)
}

/** `d` with `matrix` applied to every point. */
function transformedPath(d: string, matrix: Matrix): string {
  const linear = { ...matrix, e: 0, f: 0 }
  return (pathDataToCubicPaths(d) ?? [])
    .map((path) =>
      shapeToPath({
        vertices: path.vertices.map((point) => applyMatrix(matrix, point)),
        inTangents: path.inTangents.map((point) => applyMatrix(linear, point)),
        outTangents: path.outTangents.map((point) => applyMatrix(linear, point)),
        closed: path.closed,
      }),
    )
    .join(' ')
}

/** The outline of a still node and its children in its parent's space; null if it moves. */
function stillOutline(node: SceneNode, parent: Matrix, context: ImportContext): string | null {
  if (animated(node, context) || !node.visible) return node.visible ? null : ''
  const matrix = multiplyMatrices(parent, matrixForTransform(node.transform))
  if (node.type === 'group') {
    const parts: string[] = []
    for (const id of node.children) {
      const part = stillOutline(context.nodes[id]!, matrix, context)
      if (part === null) return null
      if (part) parts.push(part)
    }
    return parts.join(' ')
  }
  if (node.type === 'path') return transformedPath(node.d, matrix)
  if (node.type === 'rect' || node.type === 'ellipse' || node.type === 'polygon')
    return transformedPath(shapeToPathData(node), matrix)
  if (node.type === 'line') return ''
  return null
}

/**
 * The matte layer's node as one clipping shape: itself when it is a shape, else a path of
 * its still children with its own transform and tracks; null when it cannot be one.
 */
function matteShape(source: SceneNode, context: ImportContext): SceneNode | null {
  if (isClipShape(source)) return source
  if (source.type !== 'group') return null
  const identity: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  const parts: string[] = []
  for (const id of source.children) {
    const part = stillOutline(context.nodes[id]!, identity, context)
    if (part === null) return null
    if (part) parts.push(part)
  }
  const shape: PathNode = createPath({
    id: uniqueId(undefined, context),
    name: source.name,
    d: parts.join(' '),
    fill: { kind: 'solid', color: '#000000' },
    stroke: null,
    transform: source.transform,
    opacity: source.opacity,
  })
  registerNode(shape, context)
  context.tracks = context.tracks.map((track) =>
    track.nodeId === source.id ? { ...track, nodeId: shape.id } : track,
  )
  dropNode(source, context)
  return shape
}

/**
 * `node` cut by its track matte `source` (`tt` 1 alpha; 3 luma, approximated as alpha);
 * inverted mattes and a matte the editor cannot make one shape of leave `node` unclipped.
 */
export function matteClip(
  node: SceneNode,
  source: SceneNode | null,
  matte: number,
  name: string,
  context: ImportContext,
): SceneNode {
  const shape = source && (matte === 1 || matte === 3) ? matteShape(source, context) : null
  if (!shape) {
    if (source) dropNode(source, context)
    warn(
      context,
      `Matte on layer “${name}” is unsupported and was ignored.`,
      'io.lottie.matteIgnored',
      { name },
    )
    return node
  }
  if (matte === 3)
    warn(
      context,
      `The luma matte on layer “${name}” was approximated as an alpha matte.`,
      'io.lottie.lumaMatte',
      { name },
    )
  return clipGroup(node, shape, `${name} Matte`, context)
}
