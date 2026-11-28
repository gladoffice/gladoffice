// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { CanvasFlyThrough, StripFlyThrough } from '../../types-fly-through'
import { stripTheme, themeAssetIds } from '../strip/themes'
import { addLayer, applyPreset, moveLayer, removeLayer, setLayerDepth, setLayers } from './edit'
import { layerAssetIds, layerPreset } from './presets'
import { MAX_LAYERS } from './sanitize'

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>'

describe('fly-through layer edits', () => {
  it("the panel's edits add, reorder, remove and set the depth of a layer", () => {
    const flyThrough: CanvasFlyThrough = { kind: 'canvas' }
    addLayer(flyThrough, { colors: ['#abcdef'] })
    addLayer(flyThrough, { asset: 'hill' }, { hill: svg, unused: svg })
    expect(flyThrough.assets).toEqual({ hill: svg })
    moveLayer(flyThrough, 1, 0)
    expect(flyThrough.layers).toEqual([{ asset: 'hill' }, { colors: ['#abcdef'] }])
    setLayerDepth(flyThrough, 0, 3)
    expect(flyThrough.layers?.[0]).toEqual({ asset: 'hill', depth: 2 })
    setLayerDepth(flyThrough, 0, -1)
    expect(flyThrough.layers?.[0]).toEqual({ asset: 'hill' })
    removeLayer(flyThrough, 0)
    expect(flyThrough.layers).toEqual([{ colors: ['#abcdef'] }])
    expect(flyThrough).not.toHaveProperty('assets')

    for (let i = 0; i < MAX_LAYERS; i++) addLayer(flyThrough, { colors: ['#000000'] })
    addLayer(flyThrough, { asset: 'hill' }, { hill: svg })
    expect(flyThrough.layers).toHaveLength(MAX_LAYERS)
    expect(flyThrough).not.toHaveProperty('assets')
    setLayers(flyThrough, null)
    expect(flyThrough).toEqual({ kind: 'canvas' })
  })

  it('a preset fills the layers and copies its SVGs', async () => {
    const preset = layerPreset('platformer-park')!
    const ids = layerAssetIds(preset.layers)
    const existing = ids[0]!
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      layers: [{ asset: 'old' }],
      assets: { old: svg, [existing]: svg },
    }
    const read = vi.fn(async (_id: string) => svg)
    await applyPreset(flyThrough, preset.id, read)
    expect(flyThrough.layers).toEqual(preset.layers)
    expect(Object.keys(flyThrough.assets!).sort()).toEqual([...ids].sort())
    expect(read.mock.calls.flat().sort()).toEqual(ids.slice(1).sort())
    flyThrough.layers![0]!.colors!.push('#abcdef')
    flyThrough.layers!.find((l) => l.pieces)!.pieces!.assets.push('extra')
    expect(preset.layers[0]!.colors).not.toContain('#abcdef')
    expect(layerAssetIds(preset.layers)).not.toContain('extra')
  })

  it("pruning keeps a strip's theme, hero and item assets", () => {
    const theme = stripTheme('park')
    const themeAssets = Object.fromEntries(themeAssetIds(theme).map((id) => [id, svg]))
    const flyThrough: StripFlyThrough = {
      kind: 'strip',
      theme: 'park',
      hero: { asset: 'custom-hero' },
      items: [{ id: 'coin', stop: 's1', dx: 0, role: 'coin', asset: 'custom-coin' }],
      layers: [{ pieces: { assets: ['piece'], every: 900, lift: [0, 0] } }, { asset: 'old' }],
      assets: { ...themeAssets, 'custom-hero': svg, 'custom-coin': svg, piece: svg, old: svg },
    }
    removeLayer(flyThrough, 1)
    expect(flyThrough.assets).toEqual({
      ...themeAssets,
      'custom-hero': svg,
      'custom-coin': svg,
      piece: svg,
    })
    setLayers(flyThrough, null)
    expect(flyThrough.assets).toEqual({ ...themeAssets, 'custom-hero': svg, 'custom-coin': svg })

    delete flyThrough.hero
    flyThrough.assets![theme.hero] = svg
    setLayers(flyThrough, null)
    expect(flyThrough.assets).toEqual({ ...themeAssets, [theme.hero]: svg, 'custom-coin': svg })
    flyThrough.hero = null
    setLayers(flyThrough, null)
    expect(flyThrough.assets).toEqual({ ...themeAssets, 'custom-coin': svg })
  })
})
