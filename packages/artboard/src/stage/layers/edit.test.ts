// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { CanvasStage, StripStage } from '../../types-stage'
import { stripTheme, themeAssetIds } from '../strip/themes'
import { addLayer, applyPreset, moveLayer, removeLayer, setLayerDepth, setLayers } from './edit'
import { layerAssetIds, layerPreset } from './presets'
import { MAX_LAYERS } from './sanitize'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>'

describe('stage layer edits', () => {
  it("the panel's edits add, reorder, remove and set the depth of a layer", () => {
    const stage: CanvasStage = { kind: 'canvas' }
    addLayer(stage, { colors: ['#abcdef'] })
    addLayer(stage, { asset: 'hill' }, { hill: svg, unused: svg })
    expect(stage.assets).toEqual({ hill: svg })
    moveLayer(stage, 1, 0)
    expect(stage.layers).toEqual([{ asset: 'hill' }, { colors: ['#abcdef'] }])
    setLayerDepth(stage, 0, 3)
    expect(stage.layers?.[0]).toEqual({ asset: 'hill', depth: 2 })
    setLayerDepth(stage, 0, -1)
    expect(stage.layers?.[0]).toEqual({ asset: 'hill' })
    removeLayer(stage, 0)
    expect(stage.layers).toEqual([{ colors: ['#abcdef'] }])
    expect(stage).not.toHaveProperty('assets')

    for (let i = 0; i < MAX_LAYERS; i++) addLayer(stage, { colors: ['#000000'] })
    addLayer(stage, { asset: 'hill' }, { hill: svg })
    expect(stage.layers).toHaveLength(MAX_LAYERS)
    expect(stage).not.toHaveProperty('assets')
    setLayers(stage, null)
    expect(stage).toEqual({ kind: 'canvas' })
  })

  it('a preset fills the layers and copies its SVGs', async () => {
    const preset = layerPreset('platformer-park')!
    const ids = layerAssetIds(preset.layers)
    const existing = ids[0]!
    const stage: CanvasStage = {
      kind: 'canvas',
      layers: [{ asset: 'old' }],
      assets: { old: svg, [existing]: svg },
    }
    const read = vi.fn(async (_id: string) => svg)
    await applyPreset(stage, preset.id, read)
    expect(stage.layers).toEqual(preset.layers)
    expect(Object.keys(stage.assets!).sort()).toEqual([...ids].sort())
    expect(read.mock.calls.flat().sort()).toEqual(ids.slice(1).sort())
    stage.layers![0]!.colors!.push('#abcdef')
    stage.layers!.find((l) => l.pieces)!.pieces!.assets.push('extra')
    expect(preset.layers[0]!.colors).not.toContain('#abcdef')
    expect(layerAssetIds(preset.layers)).not.toContain('extra')
  })

  it("pruning keeps a strip's theme, hero and item assets", () => {
    const theme = stripTheme('park')
    const themeAssets = Object.fromEntries(themeAssetIds(theme).map((id) => [id, svg]))
    const stage: StripStage = {
      kind: 'strip',
      theme: 'park',
      hero: { asset: 'custom-hero' },
      items: [{ id: 'coin', stop: 's1', dx: 0, role: 'coin', asset: 'custom-coin' }],
      layers: [{ pieces: { assets: ['piece'], every: 900, lift: [0, 0] } }, { asset: 'old' }],
      assets: { ...themeAssets, 'custom-hero': svg, 'custom-coin': svg, piece: svg, old: svg },
    }
    removeLayer(stage, 1)
    expect(stage.assets).toEqual({
      ...themeAssets,
      'custom-hero': svg,
      'custom-coin': svg,
      piece: svg,
    })
    setLayers(stage, null)
    expect(stage.assets).toEqual({ ...themeAssets, 'custom-hero': svg, 'custom-coin': svg })

    delete stage.hero
    stage.assets![theme.hero] = svg
    setLayers(stage, null)
    expect(stage.assets).toEqual({ ...themeAssets, [theme.hero]: svg, 'custom-coin': svg })
    stage.hero = null
    setLayers(stage, null)
    expect(stage.assets).toEqual({ ...themeAssets, 'custom-coin': svg })
  })
})
