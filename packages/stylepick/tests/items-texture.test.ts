// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { TEXTURE_KINDS, textureTile, type TextureValues } from '../src/items/texture'
import type { ItemOption } from '../src/items/types'
import { readJson } from '../tools/lib/data'
import { checkTexture } from '../tools/lib/item-checks'

const options = readJson<ItemOption<TextureValues>[]>('data/items/texture.json')
const colour = '#5A3E2B'

describe('texture library', () => {
  test('thirty options, one per kind', () => {
    expect(options).toHaveLength(30)
    expect(options.map((o) => o.values.kind).sort()).toEqual([...TEXTURE_KINDS, 'none'].sort())
  })

  test('every option passes the checker', () => {
    const bad: string[] = []
    for (const o of options) checkTexture(o.values, (m) => bad.push(`${o.id}: ${m}`))
    expect(bad).toEqual([])
  })

  test('tiles are deterministic per seed and differ between seeds', () => {
    const v = options.find((o) => o.values.kind === 'grain-fine')!.values
    expect(textureTile(v, colour, 7)).toEqual(textureTile(v, colour, 7))
    expect(textureTile(v, colour, 7)!.src).not.toBe(textureTile(v, colour, 8)!.src)
  })

  test('every tile is a small SVG in the role colour only', () => {
    for (const o of options.filter((o) => o.values.kind !== 'none')) {
      const tile = textureTile(o.values, colour, 1)!
      expect(tile.src.startsWith('data:image/svg+xml,'), o.id).toBe(true)
      expect(tile.src.length, o.id).toBeLessThan(8192)
      const colours = decodeURIComponent(tile.src).match(/#[0-9A-Fa-f]{6}/g) ?? []
      expect(new Set(colours), o.id).toEqual(new Set([colour]))
    }
  })

  test('none gives no tile', () => {
    expect(textureTile({ kind: 'none', scale: 1, strength: 0, role: 'text' }, colour, 1)).toBeNull()
  })

  test('dot textures repeat without a seam', () => {
    for (const kind of ['halftone-fine', 'halftone-bold', 'riso-dots', 'dot-grid'] as const) {
      const tile = textureTile({ kind, scale: 1, strength: 0.2, role: 'text' }, '#000000', 1)!
      const size = tile.tile.width
      const svg = decodeURIComponent(tile.src.slice('data:image/svg+xml,'.length))
      const dots = [...svg.matchAll(/<circle cx='([\d.]+)' cy='([\d.]+)' r='([\d.]+)'/g)].map(
        (m) => [Number(m[1]), Number(m[2]), Number(m[3])],
      )
      // the regular dots share one radius (riso-dots adds random specks)
      const radii = dots.map(([, , r]) => r!)
      const r0 = radii.sort(
        (a, b) => radii.filter((x) => x === b).length - radii.filter((x) => x === a).length,
      )[0]
      const grid = dots.filter(([, , r]) => r === r0)
      const rows = [...new Set(grid.map(([, y]) => y!))].sort((a, b) => a - b)
      // offset rows alternate, so their count must be even
      if (kind !== 'dot-grid') expect(rows.length % 2, kind).toBe(0)
      const gaps = rows.map((y, i) => (i ? y - rows[i - 1]! : y + size - rows.at(-1)!))
      expect(new Set(gaps.map((g) => g.toFixed(1))).size, kind).toBe(1)
      // a dot cut by an edge is drawn once: the tile's wrapped copies complete it, so a
      // second dot one tile across would paint the edge twice (a visible seam)
      for (const [x, y] of grid)
        expect(
          grid.some(([x2, y2]) => y2 === y && Math.abs(Math.abs(x2! - x!) - size) < 0.01),
          `${kind} ${x},${y}`,
        ).toBe(false)
      expect(svg, kind).toContain("<use href='#t'")
    }
  })
})
