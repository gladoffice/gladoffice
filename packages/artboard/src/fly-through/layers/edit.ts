// SPDX-License-Identifier: Apache-2.0
import type { FlyThrough, FlyThroughBackLayer } from '../../types-fly-through'
import type { ReadAsset } from '../strip/choose'
import { stripTheme, themeAssetIds } from '../strip/themes'
import { layerDepth } from './depth'
import { layerAssetIds, layerPreset } from './presets'
import { MAX_LAYERS } from './sanitize'

/** Keep the SVGs drawn by the layers and, for a strip, by the terrain, hero and items. */
export function pruneAssets(flyThrough: FlyThrough): void {
  if (!flyThrough.assets) return
  const kept = new Set(layerAssetIds(flyThrough.layers ?? []))
  if (flyThrough.kind === 'strip') {
    const theme = stripTheme(flyThrough.theme)
    for (const id of themeAssetIds(theme)) kept.add(id)
    if (flyThrough.hero !== null) kept.add(flyThrough.hero?.asset ?? theme.hero)
    for (const item of flyThrough.items ?? []) if (item.asset) kept.add(item.asset)
  }
  const entries = Object.entries(flyThrough.assets)
  const used = entries.filter(([id]) => kept.has(id))
  if (!used.length) delete flyThrough.assets
  else if (used.length < entries.length) flyThrough.assets = Object.fromEntries(used)
}

export function addLayer(
  flyThrough: FlyThrough,
  layer: FlyThroughBackLayer,
  svgs?: Record<string, string>,
): void {
  if ((flyThrough.layers?.length ?? 0) < MAX_LAYERS) {
    flyThrough.layers = [...(flyThrough.layers ?? []), layer]
    if (svgs) flyThrough.assets = { ...flyThrough.assets, ...svgs }
  }
  pruneAssets(flyThrough)
}

export function removeLayer(flyThrough: FlyThrough, index: number): void {
  if (flyThrough.layers?.[index]) flyThrough.layers.splice(index, 1)
  if (!flyThrough.layers?.length) delete flyThrough.layers
  pruneAssets(flyThrough)
}

export function moveLayer(flyThrough: FlyThrough, from: number, to: number): void {
  const layers = flyThrough.layers
  if (layers?.[from] && layers[to] && from !== to) {
    const [layer] = layers.splice(from, 1)
    layers.splice(to, 0, layer!)
  }
  pruneAssets(flyThrough)
}

export function setLayerDepth(flyThrough: FlyThrough, index: number, depth: number): void {
  const layer = flyThrough.layers?.[index]
  if (layer) {
    const value = layerDepth({ depth })
    if (value) layer.depth = value
    else delete layer.depth
  }
  pruneAssets(flyThrough)
}

export function setLayers(flyThrough: FlyThrough, layers: FlyThroughBackLayer[] | null): void {
  if (layers?.length) flyThrough.layers = layers.slice(0, MAX_LAYERS)
  else delete flyThrough.layers
  pruneAssets(flyThrough)
}

export async function applyPreset(
  flyThrough: FlyThrough,
  presetId: string,
  read: ReadAsset,
): Promise<void> {
  const preset = layerPreset(presetId)
  if (!preset) return
  const layers = structuredClone(preset.layers)
  const missing = layerAssetIds(layers).filter((id) => !flyThrough.assets?.[id])
  const entries = await Promise.all(missing.map(async (id) => [id, await read(id)] as const))
  const svgs = entries.filter((entry): entry is readonly [string, string] => !!entry[1])
  if (svgs.length) flyThrough.assets = { ...flyThrough.assets, ...Object.fromEntries(svgs) }
  setLayers(flyThrough, layers)
}
