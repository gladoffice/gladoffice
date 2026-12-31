// SPDX-License-Identifier: Apache-2.0
// Lottie import, part 4: a composition's layers (shape, solid, image, null, precomposition,
// text) with their times, parents, masks and mattes (docs/spec/svg-editor.md, Lottie import).
import { createGroup, createImage, createRect } from '../model/factories'
import type { SceneNode } from '../model/types'
import {
  type ImportContext,
  type JsonObject,
  type TransformResult,
  addTrackSpecs,
  arrayAt,
  markerType,
  objectAt,
  parseTransform,
  uniqueId,
  warn,
} from './lottie-import-read'
import { applyMasks, matteClip } from './lottie-import-masks'
import { importContainer, registerNode } from './lottie-import-shapes'
import { importText } from './lottie-import-text'
import '../i18n/en-late'

/** What a composition's layers share: the document's assets and fonts and the nesting. */
export interface LayerScope {
  assets: Map<string, JsonObject>
  fonts: Map<string, JsonObject>
  /** the document's last frame (exclusive), in the document's frames */
  outFrame: number
  /** the precompositions being imported, outermost first */
  stack: string[]
}

/** The deepest precomposition nesting imported. */
const MAX_DEPTH = 16
const IMAGE_DATA = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]*$/

function layerName(layer: JsonObject, index: number): string {
  return typeof layer.nm === 'string' && layer.nm.trim() ? layer.nm : `Layer ${index + 1}`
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

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/** Runs `body` with the layer's own time map (its start time in the composition's map). */
function inLayerTime<T>(layer: JsonObject, context: ImportContext, body: () => T): T {
  const offset = context.timeOffset
  context.timeOffset = offset + context.timeScale * finite(layer.st, 0)
  try {
    return body()
  } finally {
    context.timeOffset = offset
  }
}

/** A node with the layer's transform, opacity and tracks. */
function placed<T extends SceneNode>(
  node: T,
  transform: TransformResult,
  context: ImportContext,
): T {
  const result = { ...node, opacity: transform.opacity, transform: transform.transform }
  registerNode(result, context)
  addTrackSpecs(result.id, transform.tracks, context)
  return result
}

function solidLayer(
  layer: JsonObject,
  name: string,
  transform: TransformResult,
  context: ImportContext,
): SceneNode {
  const color =
    typeof layer.sc === 'string' && /^#[0-9a-f]{3,8}$/i.test(layer.sc) ? layer.sc : '#000000'
  return placed(
    createRect({
      id: uniqueId(layer.smId, context),
      name,
      width: Math.max(0, finite(layer.sw, 0)),
      height: Math.max(0, finite(layer.sh, 0)),
      fill: { kind: 'solid', color },
      stroke: null,
    }),
    transform,
    context,
  )
}

/** The asset's picture as a data URL; null for a picture outside the file. */
function imageSource(asset: JsonObject): string | null {
  const path = typeof asset.p === 'string' ? asset.p : ''
  return IMAGE_DATA.test(path) ? path : null
}

function imageLayer(
  layer: JsonObject,
  name: string,
  transform: TransformResult,
  scope: LayerScope,
  context: ImportContext,
): SceneNode | null {
  const id = String(layer.refId ?? '')
  const asset = scope.assets.get(id)
  const href = asset ? imageSource(asset) : null
  if (!asset || !href) {
    warn(
      context,
      `Image “${id}” of layer “${name}” is not inside the file and was left out.`,
      'io.lottie.externalImage',
      { id, name },
    )
    return null
  }
  return placed(
    createImage({
      id: uniqueId(layer.smId, context),
      name,
      href,
      width: Math.max(0, finite(asset.w, 0)),
      height: Math.max(0, finite(asset.h, 0)),
      fill: { kind: 'none' },
      stroke: null,
    }),
    transform,
    context,
  )
}

function precompositionLayer(
  layer: JsonObject,
  name: string,
  transform: TransformResult,
  scope: LayerScope,
  context: ImportContext,
): SceneNode | null {
  const id = String(layer.refId ?? '')
  const asset = scope.assets.get(id)
  if (!asset || !Array.isArray(asset.layers)) {
    warn(
      context,
      `Precomposition “${id}” of layer “${name}” is missing and was left out.`,
      'io.lottie.missingPrecomposition',
      { id, name },
    )
    return null
  }
  if (scope.stack.includes(id) || scope.stack.length >= MAX_DEPTH) {
    warn(
      context,
      `Precomposition “${id}” nests in itself or too deep and was left out.`,
      'io.lottie.precompositionDepth',
      { id },
    )
    return null
  }
  if (layer.tm !== undefined)
    warn(
      context,
      `Time remapping on layer “${name}” is unsupported; the precomposition plays in its own time.`,
      'io.lottie.timeRemapIgnored',
      { name },
    )
  const offset = context.timeOffset
  const scale = context.timeScale
  const stretch = finite(layer.sr, 1) || 1
  // the layer's start time is in the context already (importLayer); its stretch slows the
  // precomposition's own time
  context.timeScale = scale * stretch
  let children: SceneNode[]
  try {
    children = importLayers(
      asset.layers.map((value, index) => objectAt(value, `lottie.assets.${id}.layers[${index}]`)),
      { ...scope, stack: [...scope.stack, id] },
      context,
    )
  } finally {
    context.timeOffset = offset
    context.timeScale = scale
  }
  return placed(
    createGroup({
      id: uniqueId(layer.smId, context),
      name,
      fill: { kind: 'none' },
      stroke: null,
      children: children.map((node) => node.id),
    }),
    transform,
    context,
  )
}

/** The layer's own content with its transform; null when it draws nothing. */
function layerContent(
  layer: JsonObject,
  index: number,
  path: string,
  scope: LayerScope,
  context: ImportContext,
): SceneNode | null {
  const name = layerName(layer, index)
  if (layer.ty === 4) {
    const shapes = arrayAt(layer.shapes ?? [], `${path}.shapes`).map((value, shapeIndex) =>
      objectAt(value, `${path}.shapes[${shapeIndex}]`),
    )
    return importContainer(
      shapes,
      `${path}.shapes`,
      name,
      markerType(layer.mn),
      layer.smId,
      parseTransform(layer.ks, `${path}.ks`, context),
      true,
      context,
      markerType(layer.mn) === 'group',
    )
  }
  const handled = layer.ty === 0 || layer.ty === 1 || layer.ty === 2 || layer.ty === 5
  if (!handled) {
    const labels: Record<number, string> = { 6: 'audio', 13: 'camera' }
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
  const transform = parseTransform(layer.ks, `${path}.ks`, context)
  if (layer.ty === 1) return solidLayer(layer, name, transform, context)
  if (layer.ty === 2) return imageLayer(layer, name, transform, scope, context)
  if (layer.ty === 5) {
    const node = importText(layer, name, scope.fonts, context)
    return node ? placed(node, transform, context) : null
  }
  return precompositionLayer(layer, name, transform, scope, context)
}

/**
 * Wraps a parented layer's node in one group per parent layer (innermost first), each with
 * that parent's transform (read in that parent's own time): players draw a child with
 * `parent · child`. Parents do not pass their opacity or visibility down, so the groups
 * keep opacity 1 and stay visible.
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
    const transform = inLayerTime(parentLayer, context, () =>
      parseTransform(parentLayer.ks, `lottie.layers[${index}].ks`, context),
    )
    const group = createGroup({
      id: uniqueId(undefined, context),
      name: layerName(parentLayer, index),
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

/**
 * Hides `node` outside the layer's `ip`..`op` with hold keys on its opacity (on a group
 * around it when it already animates its opacity). Null when the layer never shows.
 */
function withinTimes(
  node: SceneNode,
  layer: JsonObject,
  scope: LayerScope,
  context: ImportContext,
): SceneNode | null {
  const start = context.timeOffset + context.timeScale * finite(layer.ip, -Infinity)
  const end = context.timeOffset + context.timeScale * finite(layer.op, Infinity)
  if (end <= context.inFrame || start >= scope.outFrame || end <= start) return null
  const showsLate = start > context.inFrame
  const endsEarly = end < scope.outFrame
  if (!showsLate && !endsEarly) return node
  let target = node
  if (context.tracks.some((track) => track.nodeId === node.id && track.property === 'opacity')) {
    target = createGroup({
      id: uniqueId(undefined, context),
      name: node.name,
      fill: { kind: 'none' },
      stroke: null,
      children: [node.id],
    })
    registerNode(target, context)
  }
  const time = (frame: number) => ((frame - context.inFrame) * 1000) / context.fps
  const hold = { kind: 'hold' } as const
  const keyframes = [
    ...(showsLate ? [{ time: 0, value: 0, easing: hold }] : []),
    { time: showsLate ? time(start) : 0, value: target.opacity, easing: hold },
    ...(endsEarly ? [{ time: time(end), value: 0, easing: hold }] : []),
  ]
  addTrackSpecs(target.id, [{ property: 'opacity', keyframes }], context)
  return target
}

/** A layer as players draw it: content, masks, parents and times; null when it draws nothing. */
function importLayer(
  layers: JsonObject[],
  index: number,
  byIndex: Map<number, number>,
  scope: LayerScope,
  context: ImportContext,
): SceneNode | null {
  const layer = layers[index]
  const path = scope.stack.length
    ? `lottie.assets.${scope.stack.at(-1)}.layers[${index}]`
    : `lottie.layers[${index}]`
  const name = layerName(layer, index)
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
  let node = inLayerTime(layer, context, () => {
    const content = layerContent(layer, index, path, scope, context)
    if (!content) return null
    if (layer.hd === true) content.visible = false
    return applyMasks(content, layer, name, path, context)
  })
  if (!node) return null
  node = parentedNode(node, layer, layers, byIndex, context)
  return withinTimes(node, layer, scope, context)
}

/** The layer that `layer`'s track matte reads: its `tp`, else the layer above it. */
function matteSourceIndex(
  layers: JsonObject[],
  index: number,
  byIndex: Map<number, number>,
): number | null {
  const layer = layers[index]
  if (typeof layer.tp === 'number') return byIndex.get(layer.tp) ?? null
  return index > 0 && layers[index - 1].td === 1 ? index - 1 : null
}

/** A composition's layers (top first in Lottie) as editor nodes, bottom first. */
export function importLayers(
  layers: JsonObject[],
  scope: LayerScope,
  context: ImportContext,
): SceneNode[] {
  const byIndex = new Map<number, number>()
  layers.forEach((layer, index) => {
    if (typeof layer.ind === 'number' && !byIndex.has(layer.ind)) byIndex.set(layer.ind, index)
  })
  const nodes: SceneNode[] = []
  layers.forEach((layer, index) => {
    // A null layer draws nothing; its transform reaches the layers parented to it. A matte
    // source is drawn only as the matte of the layer that uses it.
    if (layer.ty === 3 || layer.td === 1) return
    const node = importLayer(layers, index, byIndex, scope, context)
    if (!node) return
    const matte = typeof layer.tt === 'number' && layer.tt !== 0 ? layer.tt : null
    const sourceIndex = matte === null ? null : matteSourceIndex(layers, index, byIndex)
    if (matte === null) {
      nodes.push(node)
      return
    }
    const source =
      sourceIndex === null ? null : importLayer(layers, sourceIndex, byIndex, scope, context)
    nodes.push(matteClip(node, source, matte, layerName(layer, index), context))
  })
  return nodes.reverse()
}
