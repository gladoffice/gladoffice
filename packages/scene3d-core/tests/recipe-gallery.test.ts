// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  buildRecipe,
  galleryList,
  loadGalleryRecipe,
  validateRecipe,
  type Recipe,
} from '../src/recipe'
import { bounds, triangleCount } from './recipe-helpers'

const GALLERY_DIR = new URL('../src/recipe/gallery/', import.meta.url)

const usesCsg = (r: Recipe) => JSON.stringify(r.parts).includes('"csg"')

describe('the gallery', () => {
  it('lists every gallery file once, with a name key, without loading them', () => {
    const files = readdirSync(GALLERY_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''))
    const list = galleryList()
    expect(list.map((e) => e.id).sort()).toEqual(files.sort())
    for (const e of list) expect(e.nameKey).toMatch(/^recipe[A-Z][A-Za-z]+$/)
    expect(list.find((e) => e.id === 'door-frame')?.nameKey).toBe('recipeDoorFrame')
  })

  it('every gallery recipe builds at its default, minimum and maximum values', async () => {
    let csg = 0
    for (const { id } of galleryList()) {
      const recipe = await loadGalleryRecipe(id)
      const raw = readFileSync(new URL(`${id}.json`, GALLERY_DIR), 'utf8')
      expect(JSON.parse(raw), id).toEqual(recipe)
      const params = recipe.params ?? []
      expect(params.length, id).toBeGreaterThanOrEqual(3)
      expect(params.length, id).toBeLessThanOrEqual(6)
      if (usesCsg(recipe)) csg++
      const min = Object.fromEntries(params.map((p) => [p.id, p.min]))
      const max = Object.fromEntries(params.map((p) => [p.id, p.max]))
      for (const values of [undefined, min, max]) {
        const label = `${id} ${JSON.stringify(values ?? 'default')}`
        expect(validateRecipe(recipe, values), label).toEqual([])
        const obj = await buildRecipe(recipe, values)
        expect(triangleCount(obj), label).toBeGreaterThan(0)
        expect(triangleCount(obj), label).toBeLessThanOrEqual(200_000)
        const b = bounds(obj)
        // resting on the ground, centred on the origin in x and z
        expect(b.min.y, label).toBeCloseTo(0, 2)
        expect(Math.abs(b.min.x + b.max.x) / 2, label).toBeLessThan(0.01)
        expect(Math.abs(b.min.z + b.max.z) / 2, label).toBeLessThan(0.01)
        // a real-world size in metres
        const size = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z)
        expect(size, label).toBeGreaterThan(0.05)
        expect(size, label).toBeLessThan(100)
      }
    }
    expect(csg).toBeGreaterThanOrEqual(5)
  }, 300_000)

  it('an unknown gallery id is an error', async () => {
    await expect(loadGalleryRecipe('spaceship')).rejects.toThrow(/no gallery recipe/)
  })
})
