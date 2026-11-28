// SPDX-License-Identifier: Apache-2.0
// The background layer presets (docs/spec/slides-stage.md, 12.4).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PARALLAX } from '../strip/world'
import { STRIP_THEMES, stripTheme } from '../strip/themes'
import { hasLibrary } from '../strip/testing'
import { LAYER_PRESETS, layerAssetIds, themeLayers } from './presets'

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
})
