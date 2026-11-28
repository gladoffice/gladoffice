// SPDX-License-Identifier: Apache-2.0
import type { Stage, StageBackLayer } from '../../types-stage'
import type { ReadAsset } from '../strip/choose'
import { stripTheme, themeAssetIds } from '../strip/themes'
import { layerDepth } from './depth'
import { layerAssetIds, layerPreset } from './presets'
import { MAX_LAYERS } from './sanitize'

/** Keep the SVGs drawn by the layers and, for a strip, by the terrain, hero and items. */
export function pruneAssets(stage: Stage): void {
  if (!stage.assets) return
  const kept = new Set(layerAssetIds(stage.layers ?? []))
  if (stage.kind === 'strip') {
    const theme = stripTheme(stage.theme)
    for (const id of themeAssetIds(theme)) kept.add(id)
    if (stage.hero !== null) kept.add(stage.hero?.asset ?? theme.hero)
    for (const item of stage.items ?? []) if (item.asset) kept.add(item.asset)
  }
  const entries = Object.entries(stage.assets)
  const used = entries.filter(([id]) => kept.has(id))
  if (!used.length) delete stage.assets
  else if (used.length < entries.length) stage.assets = Object.fromEntries(used)
}

export function addLayer(stage: Stage, layer: StageBackLayer, svgs?: Record<string, string>): void {
  if ((stage.layers?.length ?? 0) < MAX_LAYERS) {
    stage.layers = [...(stage.layers ?? []), layer]
    if (svgs) stage.assets = { ...stage.assets, ...svgs }
  }
  pruneAssets(stage)
}

export function removeLayer(stage: Stage, index: number): void {
  if (stage.layers?.[index]) stage.layers.splice(index, 1)
  if (!stage.layers?.length) delete stage.layers
  pruneAssets(stage)
}

export function moveLayer(stage: Stage, from: number, to: number): void {
  const layers = stage.layers
  if (layers?.[from] && layers[to] && from !== to) {
    const [layer] = layers.splice(from, 1)
    layers.splice(to, 0, layer!)
  }
  pruneAssets(stage)
}

export function setLayerDepth(stage: Stage, index: number, depth: number): void {
  const layer = stage.layers?.[index]
  if (layer) {
    const value = layerDepth({ depth })
    if (value) layer.depth = value
    else delete layer.depth
  }
  pruneAssets(stage)
}

export function setLayers(stage: Stage, layers: StageBackLayer[] | null): void {
  if (layers?.length) stage.layers = layers.slice(0, MAX_LAYERS)
  else delete stage.layers
  pruneAssets(stage)
}

export async function applyPreset(stage: Stage, presetId: string, read: ReadAsset): Promise<void> {
  const preset = layerPreset(presetId)
  if (!preset) return
  const layers = structuredClone(preset.layers)
  const missing = layerAssetIds(layers).filter((id) => !stage.assets?.[id])
  const entries = await Promise.all(missing.map(async (id) => [id, await read(id)] as const))
  const svgs = entries.filter((entry): entry is readonly [string, string] => !!entry[1])
  if (svgs.length) stage.assets = { ...stage.assets, ...Object.fromEntries(svgs) }
  setLayers(stage, layers)
}
