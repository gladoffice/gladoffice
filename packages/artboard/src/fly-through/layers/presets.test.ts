// SPDX-License-Identifier: Apache-2.0
// The background layer presets (docs/spec/fly-through.md, 12.4).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PARALLAX } from '../strip/world'
import { STRIP_THEMES, stripTheme } from '../strip/themes'
import { hasLibrary } from '../strip/testing'
import { LAYER_PRESETS, layerAssetIds, presetsFor, themeLayers } from './presets'

const INDEX = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../apps/svg/library/index.json',
)

describe('presets', () => {
  it("a platformer theme's preset draws its old layers at their old factors", () => {
    const park = themeLayers(stripTheme('park'))
    expect(park[0]).toEqual({ colors: ['#9cc5d2', '#e3ede6'], depth: 0 })
    expect(park).toContainEqual({
      asset: 'nature-countryside-layer-mid-flat-cut',
      depth: PARALLAX.far,
      height: 0.3,
      lift: 0.04,
      mirror: true,
    })
    expect(park.find((l) => l.asset === 'buildings-park-layer-mid-flat-cut')?.depth).toBe(
      PARALLAX.mid,
    )
    // the far clouds at the far factor, the front grass at the front's, the lane's own left out
    expect(park.filter((l) => l.pieces).map((l) => l.depth)).toEqual([PARALLAX.far, PARALLAX.front])
    const meadow = themeLayers(stripTheme('meadow'))
    expect(meadow[1]).toEqual({
      asset: 'buildings-pf-backdrop-sky-day-pixel',
      depth: 0,
      repeat: 'none',
      align: 'center',
    })
    expect(meadow.some((l) => l.pieces?.assets.includes('tiles-pf-fence-wood-pixel'))).toBe(false)
  })

  it("the swimming-pool, gymnasium and beach presets draw only their set's layers", () => {
    for (const [id, set, sky] of [
      ['swimming-pool', 'buildings-swimming-pool', ['#a9dcee', '#eaf7f5']],
      ['gymnasium', 'buildings-gymnasium', ['#e8edf1', '#f7f1e4']],
      ['beach', 'nature-beach', ['#86cdee', '#f6f0da']],
    ] as const) {
      const preset = LAYER_PRESETS.find((candidate) => candidate.id === id)
      expect(preset?.layers[0]).toEqual({ colors: sky, depth: 0 })
      expect(layerAssetIds(preset!.layers)).toEqual(
        ['back', 'mid', 'front'].map((band) => `${set}-layer-${band}-flat-cut`),
      )
      expect(preset!.layers.map((layer) => layer.depth)).toEqual([0, 0.2, 0.5, 1.3])
    }
  })

  it("a theme's foreground band is the last layer, drawn in front of the hero", () => {
    const surf = themeLayers(stripTheme('surf-sea')).at(-1)
    expect(surf).toEqual({
      asset: 'nature-breaking-wave-layer-front-rounded-cartoon',
      depth: PARALLAX.front,
      height: 0.17,
      lift: -0.14,
      mirror: true,
    })
    const pool = themeLayers(stripTheme('pool')).at(-1)
    expect(pool).toMatchObject({
      asset: 'nature-pool-surface-layer-front-rounded-cartoon',
      depth: PARALLAX.front,
      mirror: true,
    })
    expect(pool!.opacity).toBeGreaterThan(0)
    expect(pool!.opacity).toBeLessThan(1)
    expect(PARALLAX.front).toBeGreaterThan(1)
  })

  it("the open-water-surf preset draws only its set's layers", () => {
    const preset = LAYER_PRESETS.find((p) => p.id === 'open-water-surf')
    expect(preset?.group).toBe('landscape')
    expect(preset!.layers[0]).toEqual({ colors: ['#7fcff0', '#eaf6f2'], depth: 0 })
    expect(layerAssetIds(preset!.layers)).toEqual(
      ['back', 'mid', 'front'].map((band) => `nature-open-water-layer-${band}-flat-cut`),
    )
    expect(preset!.layers.map((l) => l.depth)).toEqual([0, 0.2, 0.5, 1.3])
  })

  it('the lunar preset is a landscape of a black sky, stars, the Earth and three grey bands, with no scattered pieces', () => {
    const preset = LAYER_PRESETS.find((p) => p.id === 'lunar')
    expect(preset?.group).toBe('landscape')
    const layers = preset!.layers
    expect(layers[0]).toEqual({ colors: ['#000000', '#0a0d16'], depth: 0 })
    expect(layers[1]).toEqual({ asset: 'nature-lunar-stars-flat-cut', depth: 0, repeat: 'both' })
    expect(layers[2]).toEqual({
      asset: 'nature-earth-crescent-flat-cut',
      depth: 0,
      repeat: 'none',
      align: 'top',
      height: 0.2,
      lift: -0.1,
    })
    expect(layerAssetIds(layers.slice(3))).toEqual(
      ['back', 'mid', 'front'].map((band) => `nature-lunar-surface-layer-${band}-flat-cut`),
    )
    expect(layers.slice(3).map((l) => [l.depth, l.height, l.mirror])).toEqual([
      [0, 0.5, true],
      [0, 0.45, true],
      [0, 0.3, true],
    ])
    expect(layers.some((l) => l.pieces)).toBe(false)
  })

  it("the lunar preset's layers all stand, so a 3D object is offered it and a road is not", () => {
    const lunar = LAYER_PRESETS.find((p) => p.id === 'lunar')!
    expect(lunar.layers.every((layer) => (layer.depth ?? 0) === 0)).toBe(true)
    for (const kind of ['model', 'strip', 'canvas', 'space', 'fixed'])
      expect(presetsFor(kind), kind).toContain(lunar)
    // the road takes sky layers only, and the horizon, regolith and rocks are ground
    expect(presetsFor('road')).not.toContain(lunar)
    // no other landscape stands, so a 3D object is offered the Moon alone
    expect(presetsFor('model').map((p) => p.id)).toEqual(['lunar'])
  })

  it.runIf(hasLibrary)("every preset's assets exist in the library and share one style", () => {
    const index = JSON.parse(readFileSync(INDEX, 'utf8')) as {
      assets: { id: string; style?: string }[]
    }
    const style = new Map(index.assets.map((a) => [a.id, a.style]))
    for (const preset of LAYER_PRESETS) {
      const ids = layerAssetIds(preset.layers)
      for (const id of ids) expect(style.has(id), `${preset.id}: ${id}`).toBe(true)
      expect(new Set(ids.map((id) => style.get(id))).size, preset.id).toBeLessThanOrEqual(1)
    }
    expect(LAYER_PRESETS.filter((p) => p.group === 'platformer')).toHaveLength(STRIP_THEMES.length)
  })

  it('a road is offered the all-sky presets and a 3D object the all-standing ones', () => {
    const craters = {
      id: 'craters',
      group: 'landscape' as const,
      layers: [{ colors: ['#000000', '#1a1a2e'] }, { asset: 'craters', height: 0.4 }],
    }
    const night = { id: 'night', group: 'landscape' as const, layers: [{ colors: ['#000'] }] }
    const moon = LAYER_PRESETS.find((p) => p.id === 'lunar')!
    const list = [...LAYER_PRESETS, craters, night]
    expect(presetsFor('canvas', list)).toEqual(list)
    // the Moon's layers all stand too
    expect(presetsFor('model', list)).toEqual([moon, craters, night])
    expect(presetsFor('road', list)).toEqual([night])
  })
})
