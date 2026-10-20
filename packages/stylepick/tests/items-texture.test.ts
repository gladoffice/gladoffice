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
})
