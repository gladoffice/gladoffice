// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { buildRecipe, validateRecipe, type Recipe } from '../src/recipe'
import { bounds, isClosed, meshes, volume } from './recipe-helpers'

const csgLoads = vi.hoisted(() => ({ count: 0 }))

vi.mock('../src/recipe/csg', async (importOriginal) => {
  csgLoads.count++
  return await importOriginal()
})

const BLOCK: Recipe = {
  name: 'Block with a hole',
  params: [{ id: 'hole', label: 'Hole', value: 0.25, min: 0.05, max: 0.4 }],
  parts: [
    {
      csg: 'subtract',
      position: [0, 0.5, 0],
      parts: [
        { shape: 'box', size: [1, 1, 1] },
        { shape: 'cylinder', radius: 'hole', height: 1.4, segments: 32 },
      ],
    },
  ],
}

describe('recipes with CSG', () => {
  it('a recipe without CSG never imports the CSG module', async () => {
    await buildRecipe({ name: 'Box', parts: [{ shape: 'box', size: [1, 1, 1] }] })
    // validating a CSG recipe does not need the module either
    expect(validateRecipe(BLOCK)).toEqual([])
    expect(csgLoads.count).toBe(0)
    await buildRecipe(BLOCK)
    expect(csgLoads.count).toBe(1)
  })

  it('a subtract cuts a hole: fewer cubic metres, a closed mesh', async () => {
    const block = await buildRecipe(BLOCK)
    const parts = meshes(block)
    expect(parts).toHaveLength(1)
    const g = parts[0]!.geometry
    const hole = Math.PI * 0.25 * 0.25 * 1 * (32 / (2 * Math.PI)) * Math.sin((2 * Math.PI) / 32) // the 32-gon's area
    expect(volume(g)).toBeCloseTo(1 - hole, 3)
    expect(volume(g)).toBeLessThan(0.85)
    expect(isClosed(g)).toBe(true)
    const b = bounds(block)
    expect(b.min.y).toBeCloseTo(0)
    expect(b.max.y).toBeCloseTo(1)
    // a larger hole takes away more
    const wider = await buildRecipe(BLOCK, { hole: 0.4 })
    expect(volume(meshes(wider)[0]!.geometry)).toBeLessThan(volume(g) - 0.2)
  })

  it('union and intersect give the expected volumes', async () => {
    const two = (csg: 'union' | 'intersect') =>
      buildRecipe({
        name: csg,
        parts: [
          {
            csg,
            parts: [
              { shape: 'box', size: [1, 1, 1] },
              { shape: 'box', size: [1, 1, 1], position: [0.5, 0, 0] },
            ],
          },
        ],
      })
    expect(volume(meshes(await two('union'))[0]!.geometry)).toBeCloseTo(1.5, 4)
    expect(volume(meshes(await two('intersect'))[0]!.geometry)).toBeCloseTo(0.5, 4)
  })
})
