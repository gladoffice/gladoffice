// SPDX-License-Identifier: Apache-2.0
import type { TranslationMessage } from '../i18n'
import { createGroup } from '../model/factories'
import type { Project, SceneNode } from '../model/types'
import {
  type JsonObject,
  type ImportContext,
  fail,
  objectAt,
  arrayAt,
  numberAt,
  stringAt,
  warn,
  addTrackSpecs,
  parseTransform,
  markerType,
  uniqueId,
} from './lottie-import-read'
import { importContainer, registerNode } from './lottie-import-shapes'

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
    timeOffset: 0,
    timeScale: 1,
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
