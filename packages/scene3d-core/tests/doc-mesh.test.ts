// SPDX-License-Identifier: Apache-2.0
/** The `mesh` operation of the document (docs/spec/scene3d.md, Phase 2: modelling). */
import { describe, expect, test } from 'vitest'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, type BufferGeometry } from 'three'
import { SceneDoc, SceneOpError, meshParts, type RecipeBuilder } from '../src/doc/index'
import { writeGlb } from '../src/io/save'
import { fromGeometry, isClosed } from '../src/mesh/index'

const gd = (doc: SceneDoc, id: string) => ({ ...doc.node(id)!.userData.gd })
const geometryOf = (doc: SceneDoc, id: string, part = 0): BufferGeometry =>
  meshParts(doc.node(id)!)[part]!.geometry
const faces = (g: BufferGeometry) => fromGeometry(g).faces.length

/** extrude face `f` of the edit mesh by 0.5 m */
const extrude = (f = 0) => ({
  tool: 'extrude' as const,
  params: { distance: 0.5 },
  selection: { mode: 'face' as const, faces: [f] },
})

async function cubeDoc() {
  const doc = SceneDoc.create()
  await doc.apply([{ op: 'add', id: 'c', node: { kind: 'primitive', shape: 'box' } }])
  return doc
}

/** a builder that makes two boxes of two materials, the second 1 m up */
const twoParts: RecipeBuilder = () => {
  const group = new Group()
  const top = new Mesh(new BoxGeometry(1, 0.2, 1), new MeshStandardMaterial({ color: 0xff0000 }))
  top.position.y = 1
  group.add(new Mesh(new BoxGeometry(0.2, 1, 0.2), new MeshStandardMaterial()), top)
  return group
}

describe('the mesh operation', () => {
  test('a mesh operation is one undo step and undo restores geometry and node data', async () => {
    const doc = await cubeDoc()
    await doc.apply([{ op: 'mesh', id: 'c' }])
    const plain = gd(doc, 'c')
    expect(plain).toEqual({ id: 'c', kind: 'model' })
    const before = geometryOf(doc, 'c')
    const steps = () => (doc.canUndo ? 1 : 0)
    await doc.apply([{ op: 'mesh', id: 'c', edit: extrude() }], 'Extrude')
    const after = geometryOf(doc, 'c')
    expect(after).not.toBe(before)
    expect(faces(after)).toBe(10)
    expect(isClosed(fromGeometry(after))).toBe(true)
    expect(steps()).toBe(1)

    expect(doc.undo()).toBe(true)
    expect(geometryOf(doc, 'c')).toBe(before)
    expect(gd(doc, 'c')).toEqual(plain)
    expect(faces(geometryOf(doc, 'c'))).toBe(6)
    expect(doc.redo()).toBe(true)
    expect(geometryOf(doc, 'c')).toBe(after)

    // the edited mesh saves as plain geometry and opens as a model node with the same faces
    const again = await SceneDoc.open(await doc.save(), 'scene.glb')
    expect(again.describe()[0]).toMatchObject({ id: 'c', kind: 'model' })
    expect(faces(geometryOf(again, 'c'))).toBe(10)
  })

  test('entering edit on a primitive makes it a plain mesh in the same step', async () => {
    const doc = await cubeDoc()
    const object = doc.node('c')!
    const before = { gd: gd(doc, 'c'), geometry: geometryOf(doc, 'c') }
    expect(before.gd).toMatchObject({ kind: 'primitive', shape: 'box' })
    await doc.apply([{ op: 'mesh', id: 'c', edit: extrude(2) }])
    // the same object, now a model node: its sizes no longer apply
    expect(doc.node('c')).toBe(object)
    expect(doc.describe()[0]).toMatchObject({ kind: 'model', slots: expect.any(Array) })
    expect(doc.describe()[0]!.shape).toBeUndefined()
    await expect(doc.apply([{ op: 'set', id: 'c', params: { width: 2 } }])).rejects.toThrow(
      /has no parameters/,
    )
    // one undo gives the primitive back, sizes and geometry
    doc.undo()
    expect(doc.canUndo).toBe(true) // only the add is left
    expect(gd(doc, 'c')).toEqual(before.gd)
    expect(geometryOf(doc, 'c')).toBe(before.geometry)
    doc.undo()
    expect(doc.canUndo).toBe(false)
  })

  test('a recipe becomes one mesh with a material group per part', async () => {
    const doc = SceneDoc.create({ buildRecipe: twoParts })
    await doc.apply([
      { op: 'add', id: 'r', node: { kind: 'recipe', recipe: { name: 'Two', parts: [] } } },
    ])
    const object = doc.node('r')!
    const children = [...object.children]
    await doc.apply([{ op: 'mesh', id: 'r' }])
    expect(doc.node('r')).toBe(object)
    const parts = meshParts(object)
    expect(parts).toHaveLength(1)
    expect(Array.isArray(parts[0]!.material)).toBe(true)
    const mesh = fromGeometry(parts[0]!.geometry)
    expect(mesh.faces).toHaveLength(12)
    expect(new Set(mesh.faces.map((f) => f.m))).toEqual(new Set([0, 1]))
    // the second part keeps its place
    parts[0]!.geometry.computeBoundingBox()
    expect(parts[0]!.geometry.boundingBox!.max.y).toBeCloseTo(1.1)
    doc.undo()
    expect(object.children).toEqual(children)
    expect(gd(doc, 'r')).toMatchObject({ kind: 'recipe' })
  })

  test("a model's parts are addressed by part number", async () => {
    const doc = SceneDoc.create()
    // a model of two parts (no GladOffice extras)
    const asset = await doc.addAsset(
      await writeGlb(twoParts({ name: 'Two', parts: [] }) as Group),
      'two.glb',
    )
    await doc.apply([{ op: 'add', id: 'm', node: { kind: 'model', asset } }])
    expect(meshParts(doc.node('m')!)).toHaveLength(2)
    await expect(doc.apply([{ op: 'mesh', id: 'm', part: 2, edit: extrude() }])).rejects.toThrow(
      /part 2/,
    )
    const first = geometryOf(doc, 'm', 0)
    await doc.apply([{ op: 'mesh', id: 'm', part: 1, edit: extrude() }])
    expect(faces(geometryOf(doc, 'm', 1))).toBe(10)
    expect(geometryOf(doc, 'm', 0)).toBe(first)
    expect(gd(doc, 'm')).toEqual({ id: 'm', kind: 'model' })
  })

  test('a refused edit rejects the batch naming the usage', async () => {
    const doc = await cubeDoc()
    const before = { gd: gd(doc, 'c'), geometry: geometryOf(doc, 'c') }
    const bevel = {
      tool: 'bevel' as const,
      params: { width: 5 },
      selection: { mode: 'edge' as const, edges: [[0, 1]] as [number, number][] },
    }
    const edges = fromGeometry(before.geometry).faces[0]!.v
    bevel.selection.edges = [[edges[0]!, edges[1]!]]
    const error = await doc
      .apply([
        { op: 'rename', id: 'c', name: 'x' },
        { op: 'mesh', id: 'c', edit: bevel },
      ])
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SceneOpError)
    const e = error as SceneOpError
    expect(e.index).toBe(1)
    expect(e.op).toBe('mesh')
    expect(e.usage).toMatch(/op: 'mesh'/)
    expect(e.message).toMatch(/tool: "bevel"/)
    // nothing changed: the name, the primitive and its geometry
    expect(doc.node('c')!.name).toBe('Box')
    expect(gd(doc, 'c')).toEqual(before.gd)
    expect(geometryOf(doc, 'c')).toBe(before.geometry)
    // an unknown tool and a light are refused too
    await expect(
      doc.apply([{ op: 'mesh', id: 'c', edit: { tool: 'melt' } as never }]),
    ).rejects.toThrow(/tool must be one of/)
    await doc.apply([{ op: 'add', id: 'l', node: { kind: 'light', light: 'point' } }])
    await expect(doc.apply([{ op: 'mesh', id: 'l' }])).rejects.toThrow(/a light node has no mesh/)
  })
})
