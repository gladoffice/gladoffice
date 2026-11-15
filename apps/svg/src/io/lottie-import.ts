// SPDX-License-Identifier: Apache-2.0
import type { TranslationMessage } from '../i18n'
import {
  createEllipse,
  createGroup,
  createLine,
  createPath,
  createPolygon,
  createRect,
} from '../model/factories'
import type { AnimatableProperty, Project, SceneNode, Transform, Vec2 } from '../model/types'
import {
  type JsonObject,
  type ImportContext,
  type TrackSpec,
  type TransformResult,
  type StyleResult,
  type GeometryResult,
  fail,
  objectAt,
  arrayAt,
  numberAt,
  stringAt,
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
  readStyle,
} from './lottie-import-read'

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

function registerNode(node: SceneNode, context: ImportContext): void {
  context.nodes[node.id] = node
}

function importContainer(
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
    if (result) directGeometry.push({ ...result, itemIndex })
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

function containsExpression(value: unknown, visited = new Set<object>()): boolean {
  if (typeof value !== 'object' || value === null) return false
  if (visited.has(value)) return false
  visited.add(value)
  if (Array.isArray(value)) return value.some((entry) => containsExpression(entry, visited))
  const object = value as JsonObject
  if (typeof object.x === 'string' && object.x.trim()) return true
  return Object.values(object).some((entry) => containsExpression(entry, visited))
}

function importLayer(layer: JsonObject, index: number, context: ImportContext): SceneNode | null {
  const path = `lottie.layers[${index}]`
  const name = typeof layer.nm === 'string' && layer.nm.trim() ? layer.nm : `Layer ${index + 1}`
  if (layer.ty !== 4) {
    const labels: Record<number, string> = { 0: 'precomposition', 2: 'image', 5: 'text' }
    const type =
      typeof layer.ty === 'number' ? (labels[layer.ty] ?? `type ${layer.ty}`) : 'unknown type'
    warn(
      context,
      `Unsupported ${type} layer “${name}” was skipped.`,
      'io.lottie.unsupportedLayer',
      { type, name },
    )
    return null
  }
  if (
    layer.hasMask === true ||
    (Array.isArray(layer.masksProperties) && layer.masksProperties.length > 0)
  ) {
    warn(
      context,
      `Masks on layer “${name}” are unsupported and were ignored.`,
      'io.lottie.masksIgnored',
      { name },
    )
  }
  if (layer.tt !== undefined && layer.tt !== 0) {
    warn(
      context,
      `Matte on layer “${name}” is unsupported and was ignored.`,
      'io.lottie.matteIgnored',
      { name },
    )
  }
  if (layer.td !== undefined && layer.td !== 0) {
    warn(
      context,
      `Matte source on layer “${name}” is unsupported and was ignored.`,
      'io.lottie.matteSourceIgnored',
      { name },
    )
  }
  if (layer.ddd === 1)
    warn(context, `3D transform on layer “${name}” was imported as 2D.`, 'io.lottie.threeDLayer', {
      name,
    })
  if (containsExpression(layer))
    warn(
      context,
      `Expressions on layer “${name}” are unsupported and were ignored.`,
      'io.lottie.expressionsIgnored',
      { name },
    )
  const shapes = arrayAt(layer.shapes, `${path}.shapes`).map((value, shapeIndex) =>
    objectAt(value, `${path}.shapes[${shapeIndex}]`),
  )
  const transform = parseTransform(layer.ks, `${path}.ks`, context)
  return importContainer(
    shapes,
    `${path}.shapes`,
    name,
    markerType(layer.mn),
    layer.smId,
    transform,
    layer.hd !== true,
    context,
    markerType(layer.mn) === 'group',
  )
}

/**
 * Wraps a parented layer's node in one group per parent layer (innermost first), each with
 * that parent's transform: players draw a child with `parent · child`. Parents do not pass
 * their opacity or visibility down, so the groups keep opacity 1 and stay visible.
 */
function parentedNode(
  node: SceneNode,
  layer: JsonObject,
  layers: JsonObject[],
  byIndex: Map<number, number>,
  context: ImportContext,
): SceneNode {
  let current = node
  const seen = new Set<number>()
  let parent = layer.parent
  while (typeof parent === 'number' && byIndex.has(parent) && !seen.has(parent)) {
    seen.add(parent)
    const index = byIndex.get(parent)!
    const parentLayer = layers[index]
    const transform = parseTransform(parentLayer.ks, `lottie.layers[${index}].ks`, context)
    const group = createGroup({
      id: uniqueId(undefined, context),
      name:
        typeof parentLayer.nm === 'string' && parentLayer.nm.trim()
          ? parentLayer.nm
          : `Layer ${index + 1}`,
      transform: transform.transform,
      fill: { kind: 'none' },
      stroke: null,
      children: [current.id],
    })
    registerNode(group, context)
    addTrackSpecs(
      group.id,
      transform.tracks.filter((track) => track.property !== 'opacity'),
      context,
    )
    current = group
    parent = parentLayer.parent
  }
  return current
}

/** Import shape layers from the supported Lottie/bodymovin 5.7 subset. */
export function importLottie(json: Record<string, unknown>): {
  project: Project
  warnings: string[]
  warningMessages: TranslationMessage[]
} {
  const root = objectAt(json, 'lottie')
  const version = stringAt(root.v, 'lottie.v')
  const fps = numberAt(root.fr, 'lottie.fr')
  const inFrame = numberAt(root.ip, 'lottie.ip')
  const outFrame = numberAt(root.op, 'lottie.op')
  const width = numberAt(root.w, 'lottie.w')
  const height = numberAt(root.h, 'lottie.h')
  if (fps <= 0) fail('lottie.fr must be greater than zero')
  if (outFrame < inFrame) fail('lottie.op must not be before lottie.ip')
  if (width <= 0 || height <= 0) fail('lottie.w and lottie.h must be greater than zero')
  const warnings: string[] = []
  const warningMessages: TranslationMessage[] = []
  const context: ImportContext = {
    fps,
    inFrame,
    warnings,
    warningMessages,
    warningSet: new Set(),
    nodes: Object.create(null) as Record<string, SceneNode>,
    tracks: [],
    usedIds: new Set(),
  }
  if (!/^5\.7(?:\.|$)/.test(version)) {
    warn(
      context,
      `Lottie version “${version}” is outside the targeted 5.7.x subset; supported shapes were imported where possible.`,
      'io.lottie.version',
      { version },
    )
  }
  if (root.ddd === 1)
    warn(
      context,
      'The Lottie document uses 3D layers; supported shape content was imported as 2D.',
      'io.lottie.document3d',
    )
  if (root.assets !== undefined) {
    const assets = arrayAt(root.assets, 'lottie.assets')
    assets.forEach((asset, index) => {
      const object = objectAt(asset, `lottie.assets[${index}]`)
      const kind =
        object.p !== undefined ? 'image' : object.layers !== undefined ? 'precomposition' : 'asset'
      warn(
        context,
        `Unsupported ${kind} “${String(object.id ?? index)}” was skipped.`,
        'io.lottie.unsupportedAsset',
        { type: kind, id: String(object.id ?? index) },
      )
    })
  }
  if (root.fonts !== undefined || root.chars !== undefined) {
    warn(
      context,
      'Lottie fonts and text glyphs are unsupported and were skipped.',
      'io.lottie.fontsSkipped',
    )
  }
  const layers = arrayAt(root.layers, 'lottie.layers').map((value, index) =>
    objectAt(value, `lottie.layers[${index}]`),
  )
  const byIndex = new Map<number, number>()
  layers.forEach((layer, index) => {
    if (typeof layer.ind === 'number' && !byIndex.has(layer.ind)) byIndex.set(layer.ind, index)
  })
  const importedLayers: SceneNode[] = []
  let background = 'rgba(0,0,0,0)'
  layers.forEach((layer, index) => {
    // A null layer draws nothing; its transform reaches the layers parented to it.
    if (layer.ty === 3) return
    // the editor's own background layer (docs/spec/svg-editor.md, Artboard settings)
    if (layer.ty === 1 && layer.mn === 'gladoffice:background' && typeof layer.sc === 'string') {
      background = layer.sc
      return
    }
    const node = importLayer(layer, index, context)
    if (node) importedLayers.push(parentedNode(node, layer, layers, byIndex, context))
  })
  const rootIds = importedLayers.map((node) => node.id).reverse()
  const project: Project = {
    version: 1,
    id: crypto.randomUUID(),
    name: typeof root.nm === 'string' && root.nm.trim() ? root.nm : 'Imported Lottie',
    width,
    height,
    background,
    fps,
    duration: ((outFrame - inFrame) * 1000) / fps,
    nodes: context.nodes,
    rootIds,
    tracks: context.tracks,
  }
  return { project, warnings, warningMessages }
}
