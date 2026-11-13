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

describe('recipe material overrides', () => {
  const colours = (o: Object3D) => {
    const out: Record<string, string> = {}
    o.traverse((n) => {
      const m = (n as import('three').Mesh).material as
        import('three').MeshStandardMaterial | undefined
      if ((n as import('three').Mesh).isMesh && m) out[m.name] = `#${m.color.getHexString()}`
    })
    return out
  }

  test('a recipe node takes a material override that survives rebuilds, undo and a save', async () => {
    const doc = SceneDoc.create()
    const recipe = await loadGalleryRecipe('table')
    await doc.apply([{ op: 'add', id: 't', node: { kind: 'recipe', recipe } }])
    const node = () => doc.node('t')!
    expect(doc.describe()[0]!.slots).toEqual(['wood', 'legs'])
    const { wood, legs } = colours(node())

    await doc.apply([{ op: 'material', id: 't', material: { color: '#c92a2a' }, slot: 'wood' }])
    expect(colours(node())).toEqual({ wood: '#c92a2a', legs })
    // merged op after op; the recipe itself is the gallery's, untouched
    await doc.apply([{ op: 'material', id: 't', material: { roughness: 0.2 } }])
    expect(doc.describe()[0]).toMatchObject({
      recipe: 'Table',
      materials: { wood: { color: '#c92a2a', roughness: 0.2 }, legs: { roughness: 0.2 } },
    })
    expect((node().userData.gd as { recipe: unknown }).recipe).toEqual(recipe)

    // a rebuild keeps it
    await doc.apply([{ op: 'set', id: 't', params: { width: 2 } }])
    expect(width(node())).toBeCloseTo(2, 3)
    expect(colours(node())).toEqual({ wood: '#c92a2a', legs })

    // saved and opened again: rebuilt, still red, still adjustable
    const again = await SceneDoc.open(await doc.save(), 'scene.glb')
    expect(again.describe()[0]).toMatchObject({
      recipe: 'Table',
      materials: { wood: { color: '#c92a2a', roughness: 0.2 }, legs: { roughness: 0.2 } },
    })
    expect(colours(again.node('t')!)).toEqual({ wood: '#c92a2a', legs })
    await again.apply([{ op: 'set', id: 't', params: { width: 1 } }])
    expect(colours(again.node('t')!)).toEqual({ wood: '#c92a2a', legs })

    // undo, step by step: the width, the roughness, the colour
    doc.undo()
    expect(width(node())).toBeCloseTo(1.2, 3)
    expect(colours(node())).toEqual({ wood: '#c92a2a', legs })
    doc.undo()
    doc.undo()
    expect(colours(node())).toEqual({ wood, legs })
    expect(doc.describe()[0]!.materials).toBeUndefined()
    doc.redo()
    expect(colours(node())).toEqual({ wood: '#c92a2a', legs })
    expect(doc.describe()[0]!.materials).toEqual({ wood: { color: '#c92a2a' } })

    // a slot the recipe lacks is refused, naming the slots
    await expect(
      doc.apply([{ op: 'material', id: 't', material: { color: '#000000' }, slot: 'metal' }]),
    ).rejects.toThrow(/no material named "metal" \(the node has wood, legs\)/)
  })
})
