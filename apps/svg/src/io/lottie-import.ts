// SPDX-License-Identifier: Apache-2.0
// Lottie import: the entry (docs/spec/svg-editor.md, Lottie import). The layers are in
// lottie-import-layers.ts, a shape list in lottie-import-shapes.ts.
import type { Clipper } from '../engine/region'
import type { TranslationMessage } from '../i18n'
import '../i18n/en-late'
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
} from './lottie-import-read'
import { importLayers } from './lottie-import-layers'

/** The editor's own background layer (docs/spec/svg-editor.md, Artboard settings). */
function isBackgroundLayer(layer: JsonObject): boolean {
  return layer.ty === 1 && layer.mn === 'gladoffice:background' && typeof layer.sc === 'string'
}

/** The document's assets by id: pictures and precompositions. */
function assetsById(root: JsonObject): Map<string, JsonObject> {
  const assets = new Map<string, JsonObject>()
  if (root.assets === undefined) return assets
  arrayAt(root.assets, 'lottie.assets').forEach((asset, index) => {
    const object = objectAt(asset, `lottie.assets[${index}]`)
    if (typeof object.id === 'string' && !assets.has(object.id)) assets.set(object.id, object)
  })
  return assets
}

/** The document's fonts by name (`fName`). */
function fontsByName(root: JsonObject): Map<string, JsonObject> {
  const fonts = new Map<string, JsonObject>()
  const list = (root.fonts as JsonObject | undefined)?.list
  if (!Array.isArray(list)) return fonts
  for (const font of list) {
    if (typeof font === 'object' && font !== null && typeof (font as JsonObject).fName === 'string')
      fonts.set((font as JsonObject).fName as string, font as JsonObject)
  }
  return fonts
}

/**
 * Import a Lottie (bodymovin 5.x) animation as an editor document. Merge paths combine
 * shapes with the boolean ops only when `options.clipper` is given (loaded by the caller).
 */
export function importLottie(
  json: Record<string, unknown>,
  options: { clipper?: Clipper } = {},
): {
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
    clipper: options.clipper,
  }
  if (!/^5\./.test(version)) {
    warn(
      context,
      `Lottie version “${version}” is outside the targeted 5.x format; supported content was imported where possible.`,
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
  if (root.chars !== undefined) {
    warn(
      context,
      'Lottie text glyph shapes were left out; text layers use their fonts.',
      'io.lottie.glyphsLeftOut',
    )
  }
  const layers = arrayAt(root.layers, 'lottie.layers').map((value, index) =>
    objectAt(value, `lottie.layers[${index}]`),
  )
  const background = layers.find(isBackgroundLayer)
  const nodes = importLayers(
    layers.filter((layer) => !isBackgroundLayer(layer)),
    { assets: assetsById(root), fonts: fontsByName(root), outFrame, stack: [] },
    context,
  )
  const project: Project = {
    schema: 1,
    id: crypto.randomUUID(),
    name: typeof root.nm === 'string' && root.nm.trim() ? root.nm : 'Imported Lottie',
    width,
    height,
    background: background ? (background.sc as string) : 'rgba(0,0,0,0)',
    fps,
    duration: ((outFrame - inFrame) * 1000) / fps,
    nodes: context.nodes,
    rootIds: nodes.map((node) => node.id),
    tracks: context.tracks,
  }
  return { project, warnings, warningMessages }
}
