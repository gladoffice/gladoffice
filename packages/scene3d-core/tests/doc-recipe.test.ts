// SPDX-License-Identifier: Apache-2.0
/** Recipe nodes with the real `./recipe` builder (no builder injected). */
import { describe, expect, test } from 'vitest'
import { Box3, type Object3D } from 'three'
import { SceneDoc, SceneOpError, type RecipeBuilder } from '../src/doc/index'
import { loadGalleryRecipe } from '../src/recipe/gallery'

const width = (o: Object3D) => {
  o.updateWorldMatrix(true, true)
  const b = new Box3().setFromObject(o)
  return b.max.x - b.min.x
}

describe('recipe nodes', () => {
  test('a gallery recipe node adds, changes through set, saves and opens again adjustable', async () => {
    const doc = SceneDoc.create()
    const recipe = await loadGalleryRecipe('table')
    await doc.apply([{ op: 'add', id: 't', node: { kind: 'recipe', recipe } }])
    expect(width(doc.node('t')!)).toBeCloseTo(1.2, 3)
    await doc.apply([{ op: 'set', id: 't', params: { width: 2 } }])
    expect(width(doc.node('t')!)).toBeCloseTo(2, 3)
    expect(doc.describe()[0]).toMatchObject({ kind: 'recipe', recipe: 'Table' })

    const again = await SceneDoc.open(await doc.save(), 'scene.glb')
    const t = again.describe()[0]!
    expect(t).toMatchObject({ id: 't', kind: 'recipe', recipe: 'Table' })
    expect(t.params?.width).toBe(2)
    await again.apply([{ op: 'set', id: 't', params: { width: 1 } }])
    expect(width(again.node('t')!)).toBeCloseTo(1, 3)
    again.undo()
    expect(width(again.node('t')!)).toBeCloseTo(2, 3)
  })

  test('set on a recipe awaits its build, and a failing build rejects the batch unchanged', async () => {
    let calls = 0
    // a slow build (CSG takes seconds) that fails on its third call
    const builder: RecipeBuilder = async (recipe, values) => {
      calls++
      await new Promise((r) => setTimeout(r, 20))
      if (calls === 3) throw new Error('the build failed')
      const { buildRecipe } = await import('../src/recipe/build')
      return buildRecipe(recipe, values)
    }
    const doc = SceneDoc.create({ buildRecipe: builder })
    const recipe = await loadGalleryRecipe('table')
    await doc.apply([{ op: 'add', id: 't', node: { kind: 'recipe', recipe } }])
    // awaited: when apply resolves, the new geometry is in place
    await doc.apply([{ op: 'set', id: 't', params: { width: 2.5 } }])
    expect(width(doc.node('t')!)).toBeCloseTo(2.5, 3)
    const before = JSON.stringify(doc.describe())
    const children = [...doc.node('t')!.children]
    const error = await doc
      .apply([
        { op: 'transform', id: 't', position: [1, 0, 0] },
        { op: 'set', id: 't', params: { width: 0.5 } },
      ])
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SceneOpError)
    expect((error as SceneOpError).index).toBe(1)
    expect((error as Error).message).toMatch(/the build failed/)
    expect(JSON.stringify(doc.describe())).toBe(before)
    expect(doc.node('t')!.children).toEqual(children)
    expect(width(doc.node('t')!)).toBeCloseTo(2.5, 3)
    expect(doc.undo()).toBe(true)
    expect(width(doc.node('t')!)).toBeCloseTo(1.2, 3)
  })
})
