// SPDX-License-Identifier: Apache-2.0
// Lottie import, part 2: a shape list (a shape layer's or a group's items) as editor nodes.
import {
  createEllipse,
  createGroup,
  createLine,
  createPath,
  createPolygon,
  createRect,
} from '../model/factories'
import type { AnimatableProperty, SceneNode, Transform, Vec2 } from '../model/types'
import {
  type JsonObject,
  type ImportContext,
  type TrackSpec,
  type TransformResult,
  type StyleResult,
  type GeometryResult,
  objectAt,
  arrayAt,
  warn,
  decodeScalar,
  decodeVector,
  readProperty,
  addTrackSpecs,
  parseTransform,
  decodeShape,
  shapeToPath,
  markerType,
  uniqueId,
} from './lottie-import-read'
import { readStyle, shiftStyle } from './lottie-import-style'

function identityTransform(): Transform {
  return { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, anchorX: 0, anchorY: 0 }
}

function geometryNode(
  item: JsonObject,
  path: string,
  style: StyleResult,
  name: string,
  preferredId: unknown,
  context: ImportContext,
): GeometryResult | null {
  const type = item.ty
  const id = uniqueId(preferredId ?? item.smId, context)
  const common = {
    id,
    name,
    fill: style.fill,
    stroke: style.stroke,
    transform: identityTransform(),
  }
  if (type === 'rc') {
    const position = readProperty(item.p, `${path}.p`, [0, 0], decodeVector, context)
    const size = readProperty(item.s, `${path}.s`, [0, 0], decodeVector, context)
    const radius = readProperty(item.r, `${path}.r`, 0, decodeScalar, context)
    if (position.keyframes || size.keyframes || radius.keyframes) {
      warn(
        context,
        `Animated rectangle geometry at ${path} is unsupported; its first values were used.`,
        'io.lottie.animatedGeometry',
        { shape: 'rectangle', path },
      )
    }
    const width = Math.max(0, size.value[0])
    const height = Math.max(0, size.value[1])
    return {
      node: createRect({ ...common, width, height, rx: Math.max(0, radius.value) }),
      tracks: [...style.tracks],
      offset: { x: position.value[0] - width / 2, y: position.value[1] - height / 2 },
    }
  }
  if (type === 'el') {
    const position = readProperty(item.p, `${path}.p`, [0, 0], decodeVector, context)
    const size = readProperty(item.s, `${path}.s`, [0, 0], decodeVector, context)
    if (position.keyframes || size.keyframes) {
      warn(
        context,
        `Animated ellipse geometry at ${path} is unsupported; its first values were used.`,
        'io.lottie.animatedGeometry',
        { shape: 'ellipse', path },
      )
    }
    return {
      node: createEllipse({
        ...common,
        rx: Math.max(0, size.value[0] / 2),
        ry: Math.max(0, size.value[1] / 2),
      }),
      tracks: [...style.tracks],
      offset: { x: position.value[0], y: position.value[1] },
    }
  }
  if (type !== 'sh') return null
  const shape = readProperty(
    item.ks,
    `${path}.ks`,
    {
      vertices: [],
      inTangents: [],
      outTangents: [],
      closed: false,
    },
    decodeShape,
    context,
  )
  const marker = markerType(item.mn)
  let node: SceneNode
  if (marker === 'line' && shape.value.vertices.length >= 2 && !shape.keyframes) {
    const first = shape.value.vertices[0]
    const second = shape.value.vertices[1]
    node = createLine({
      ...common,
      fill: { kind: 'none' },
      x2: second.x - first.x,
      y2: second.y - first.y,
    })
    return { node, tracks: [...style.tracks], offset: first }
  }
  if (marker === 'polygon' && !shape.keyframes) {
    node = createPolygon({ ...common, points: shape.value.vertices, closed: shape.value.closed })
    return { node, tracks: [...style.tracks], offset: { x: 0, y: 0 } }
  }
  node = createPath({ ...common, d: shapeToPath(shape.value) })
  const tracks = [...style.tracks]
  if (shape.keyframes) {
    tracks.push({
      property: 'pathD',
      keyframes: shape.keyframes.map((keyframe) => ({
        ...keyframe,
        value: shapeToPath(keyframe.value),
      })),
    })
  }
  return { node, tracks, offset: { x: 0, y: 0 } }
}

/**
 * The geometry's own origin sits at `offset` in the layer's (or group's) space: the editor
 * anchor moves by `-offset` so that it stays the same point, and `x`/`y` (and their keys,
 * `p - a`) by `+offset`.
 */
function combineOffset(transform: Transform, offset: Vec2): Transform {
  return {
    ...transform,
    x: transform.x + offset.x,
    y: transform.y + offset.y,
    anchorX: transform.anchorX - offset.x,
    anchorY: transform.anchorY - offset.y,
  }
}

function offsetTracks(tracks: TrackSpec[], offset: Vec2): TrackSpec[] {
  return tracks.map((track) =>
    track.property === 'x' || track.property === 'y'
      ? {
          ...track,
          keyframes: track.keyframes.map((keyframe) => ({
            ...keyframe,
            value: (keyframe.value as number) + offset[track.property as 'x' | 'y'],
          })),
        }
      : track,
  )
}

const IDENTITY_TRANSFORM = identityTransform()
const TRANSFORM_PROPERTIES = new Set<AnimatableProperty>([
  'x',
  'y',
  'rotation',
  'scaleX',
  'scaleY',
  'opacity',
])

/** A node whose own transform and opacity change nothing, so a layer can take its place. */
function isPlainGroup(node: SceneNode, context: ImportContext): boolean {
  const transform = node.transform
  return (
    node.opacity === 1 &&
    (Object.keys(IDENTITY_TRANSFORM) as Array<keyof Transform>).every(
      (key) => (transform[key] ?? 0) === IDENTITY_TRANSFORM[key],
    ) &&
    (transform.skewX ?? 0) === 0 &&
    !context.tracks.some(
      (track) => track.nodeId === node.id && TRANSFORM_PROPERTIES.has(track.property),
    )
  )
}

export function registerNode(node: SceneNode, context: ImportContext): void {
  context.nodes[node.id] = node
}

export function importContainer(
  items: JsonObject[],
  path: string,
  name: string,
  marker: SceneNode['type'] | null,
  preferredId: unknown,
  transformResult: TransformResult,
  visible: boolean,
  context: ImportContext,
  forceGroup: boolean,
): SceneNode | null {
  const supportedTypes = new Set(['gr', 'rc', 'el', 'sh', 'fl', 'st', 'tr', 'gf', 'gs'])
  items.forEach((item, index) => {
    if (typeof item.ty === 'string' && !supportedTypes.has(item.ty)) {
      warn(
        context,
        `Unsupported shape type “${item.ty}” at ${path}[${index}] was skipped.`,
        'io.lottie.unsupportedShape',
        { type: String(item.ty), path: `${path}[${index}]` },
      )
    }
  })
  const style = readStyle(items, path, context)
  const childNodes: SceneNode[] = []
  // Each child's place in `items`, to keep groups and direct geometry in their item order.
  const itemIndexOf = new Map<SceneNode, number>()
  items.forEach((item, index) => {
    if (item.ty !== 'gr') return
    const child = importGroup(item, `${path}[${index}]`, context)
    if (child) {
      childNodes.push(child)
      itemIndexOf.set(child, index)
    }
  })
  const geometryItems = items.filter(
    (item) => item.hd !== true && (item.ty === 'rc' || item.ty === 'el' || item.ty === 'sh'),
  )
  const directGeometry: Array<GeometryResult & { itemIndex: number }> = []
  geometryItems.forEach((item, index) => {
    const itemIndex = items.indexOf(item)
    const result = geometryNode(
      item,
      `${path}[${itemIndex}]`,
      style,
      marker && marker !== 'group' && geometryItems.length === 1 && childNodes.length === 0
        ? name
        : String(item.nm ?? `${name} Shape ${index + 1}`),
      marker && marker !== 'group' && geometryItems.length === 1 && childNodes.length === 0
        ? preferredId
        : item.smId,
      context,
    )
    if (result) directGeometry.push({ ...shiftStyle(result), itemIndex })
  })

  const shouldGroup =
    forceGroup || marker === 'group' || childNodes.length + directGeometry.length !== 1
  if (!shouldGroup && directGeometry.length === 1) {
    const geometry = directGeometry[0]
    const node = {
      ...geometry.node,
      name,
      visible,
      opacity: transformResult.opacity,
      transform: combineOffset(transformResult.transform, geometry.offset),
    } as SceneNode
    registerNode(node, context)
    addTrackSpecs(
      node.id,
      [...geometry.tracks, ...offsetTracks(transformResult.tracks, geometry.offset)],
      context,
    )
    return node
  }
  if (!shouldGroup && childNodes.length === 1 && isPlainGroup(childNodes[0], context)) {
    const child = childNodes[0]
    const node = {
      ...child,
      name,
      visible,
      opacity: transformResult.opacity,
      transform: transformResult.transform,
    } as SceneNode
    registerNode(node, context)
    addTrackSpecs(node.id, transformResult.tracks, context)
    return node
  }

  directGeometry.forEach((geometry) => {
    const node = {
      ...geometry.node,
      transform: combineOffset(geometry.node.transform, geometry.offset),
    } as SceneNode
    registerNode(node, context)
    addTrackSpecs(node.id, geometry.tracks, context)
    childNodes.push(node)
    itemIndexOf.set(node, geometry.itemIndex)
  })
  // The first Lottie item is on top; SVG children run bottom first.
  childNodes.sort((left, right) => itemIndexOf.get(right)! - itemIndexOf.get(left)!)
  const group = createGroup({
    id: uniqueId(preferredId, context),
    name,
    visible,
    opacity: transformResult.opacity,
    transform: transformResult.transform,
    fill: { kind: 'none' },
    stroke: null,
    children: childNodes.map((node) => node.id),
  })
  registerNode(group, context)
  addTrackSpecs(group.id, transformResult.tracks, context)
  return group
}

function importGroup(item: JsonObject, path: string, context: ImportContext): SceneNode | null {
  const items = arrayAt(item.it, `${path}.it`).map((value, index) =>
    objectAt(value, `${path}.it[${index}]`),
  )
  const transformIndex = items.findIndex((child) => child.ty === 'tr')
  const transform =
    transformIndex >= 0
      ? parseTransform(items[transformIndex], `${path}.it[${transformIndex}]`, context)
      : parseTransform(undefined, `${path}.tr`, context)
  const marker = markerType(item.mn)
  return importContainer(
    items,
    `${path}.it`,
    typeof item.nm === 'string' && item.nm.trim() ? item.nm : 'Group',
    marker,
    item.smId,
    transform,
    item.hd !== true,
    context,
    marker === null,
  )
}
