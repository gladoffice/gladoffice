// SPDX-License-Identifier: Apache-2.0
// The scene operations' results (docs/spec/scene3d.md, Operations): each operation leaves the
// values it was given in the described tree, and `material` sets and removes a picture and
// changes one slot of a model.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Scene } from 'three'
import { writeGlb } from '../src/io/save'
import { SceneDoc } from '../src/doc/index'
import { png2x2 } from './io-node-helpers'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** the meshes under node `id`, by their material's name */
function materials(doc: SceneDoc, id: string) {
  const out: Record<string, MeshStandardMaterial> = {}
  doc.node(id)!.traverse((o) => {
    const m = (o as Mesh).material as MeshStandardMaterial | undefined
    if ((o as Mesh).isMesh && m) out[m.name] = m
  })
  return out
}

describe('scene operations', () => {
  test('each operation leaves the values it was given in the described tree', async () => {
    const doc = SceneDoc.create()
    const find = (id: string) => {
      const walk = (list: ReturnType<SceneDoc['describe']>): ReturnType<SceneDoc['describe']> =>
        list.flatMap((n) => [n, ...walk(n.children)])
      return walk(doc.describe()).find((n) => n.id === id)
    }
    await doc.apply([
      {
        op: 'add',
        id: 'b',
        node: {
          kind: 'primitive',
          shape: 'box',
          name: 'Crate',
          params: { width: 2 },
          position: [1, 0, 0],
        },
      },
      { op: 'add', id: 'g', node: { kind: 'group', name: 'Shelf' } },
      { op: 'add', id: 'l', node: { kind: 'light', light: 'spot', position: [0, 3, 0] } },
      { op: 'add', id: 'c', node: { kind: 'camera', camera: 'perspective', position: [0, 1, 5] } },
    ])
    expect(find('b')).toMatchObject({
      kind: 'primitive',
      shape: 'box',
      name: 'Crate',
      position: [1, 0, 0],
      params: { width: 2, height: 1, depth: 1 },
    })
    await doc.apply([{ op: 'duplicate', id: 'b', newId: 'b2' }])
    expect(find('b2')).toMatchObject({ name: 'Crate', params: { width: 2 } })
    await doc.apply([{ op: 'move', id: 'b2', parent: 'g', index: 0 }])
    expect(find('g')!.children.map((n) => n.id)).toEqual(['b2'])
    await doc.apply([
      { op: 'transform', id: 'b', position: [1, 2, 3], rotation: [10, 20, 30], scale: [2, 1, 0.5] },
    ])
    expect(find('b')).toMatchObject({ position: [1, 2, 3], rotation: [10, 20, 30] })
    expect(find('b')!.scale).toEqual([2, 1, 0.5])
    await doc.apply([
      { op: 'rename', id: 'b', name: 'Big crate' },
      { op: 'visible', id: 'b2', visible: false },
      { op: 'set', id: 'b', params: { depth: 0.5 } },
      {
        op: 'set',
        id: 'l',
        params: {
          color: '#ff8800',
          intensity: 7,
          range: 12,
          angle: 20,
          penumbra: 0.4,
          castShadow: true,
        },
      },
      { op: 'set', id: 'c', params: { fov: 35, near: 0.5, far: 50 } },
      {
        op: 'material',
        id: 'b',
        material: {
          color: '#336699',
          metalness: 0.5,
          roughness: 0.25,
          emissive: '#110000',
          emissiveIntensity: 2,
          opacity: 0.5,
          doubleSided: true,
        },
      },
      { op: 'scene', background: '#202020', ambient: 0.8, ambientColor: '#ffeedd' },
      { op: 'scene', activeCamera: 'c' },
    ])
    expect(find('b')).toMatchObject({ name: 'Big crate', params: { width: 2, depth: 0.5 } })
    expect(find('b2')!.visible).toBe(false)
    expect(find('l')!.light).toEqual({
      light: 'spot',
      color: '#ff8800',
      intensity: 7,
      range: 12,
      angle: 20,
      penumbra: 0.4,
      castShadow: true,
    })
    expect(find('c')!.camera).toMatchObject({ camera: 'perspective', fov: 35, near: 0.5, far: 50 })
    expect(find('b')!.material).toEqual({
      color: '#336699',
      metalness: 0.5,
      roughness: 0.25,
      emissive: '#110000',
      emissiveIntensity: 2,
      opacity: 0.5,
      doubleSided: true,
      map: null,
    })
    expect(doc.scene).toEqual({
      background: '#202020',
      ambient: 0.8,
      ambientColor: '#ffeedd',
      activeCamera: 'c',
    })
    await doc.apply([{ op: 'set', id: 'c', params: { camera: 'orthographic', size: 8 } }])
    expect(find('c')!.camera).toMatchObject({ camera: 'orthographic', size: 8 })
    await doc.apply([{ op: 'remove', id: 'g' }])
    expect(find('g')).toBeUndefined()
    expect(find('b2')).toBeUndefined()
    doc.dispose()
  })

  test("material sets a picture as the primitive's map, and null removes it, each one undo step", async () => {
    // Node has no image decoder: a 2 × 2 bitmap stands in for the decoded PNG
    vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 2, close() {} }))
    const doc = SceneDoc.create()
    await doc.apply([{ op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } }])
    const picture = await doc.addAsset(png2x2(), 'tile.png')
    const map = () => (doc.node('b') as Mesh<BoxGeometry, MeshStandardMaterial>).material.map
    await doc.apply([{ op: 'material', id: 'b', material: { map: picture } }])
    expect(doc.describe()[0]!.material!.map).toBe(picture)
    expect(map()?.image).toMatchObject({ width: 2, height: 2 })
    await doc.apply([{ op: 'material', id: 'b', material: { map: null } }])
    expect(doc.describe()[0]!.material!.map).toBeNull()
    expect(map()).toBeNull()
    expect(doc.undo()).toBe(true)
    expect(doc.describe()[0]!.material!.map).toBe(picture)
    expect(doc.undo()).toBe(true)
    expect(map()).toBeNull()
    // a map that is not a picture of the document is refused
    await expect(
      doc.apply([{ op: 'material', id: 'b', material: { map: 'nope' } }]),
    ).rejects.toThrow(/map must be the id of an image/)
    doc.dispose()
  })

  test("material on a model's slot changes only that slot's meshes, and undo puts it back", async () => {
    const scene = new Scene()
    const group = new Group()
    group.name = 'Lamp'
    const shade = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ name: 'paint' }))
    const stand = new Mesh(
      new BoxGeometry(),
      new MeshStandardMaterial({ name: 'metal', color: 0x808080, roughness: 0.3 }),
    )
    group.add(shade, stand)
    scene.add(group)
    const doc = await SceneDoc.open(await writeGlb(scene), 'lamp.glb')
    const [lamp] = doc.describe()
    expect(lamp).toMatchObject({ kind: 'model', slots: ['paint', 'metal'] })
    await doc.apply([
      {
        op: 'material',
        id: lamp!.id,
        slot: 'paint',
        material: { color: '#c92a2a', roughness: 0.1 },
      },
    ])
    const after = materials(doc, lamp!.id)
    expect(after.paint!.color.getHexString()).toBe('c92a2a')
    expect(after.paint!.roughness).toBe(0.1)
    expect(after.metal!.color.getHexString()).toBe('808080')
    expect(after.metal!.roughness).toBeCloseTo(0.3)
    // without a slot, every material of the model
    await doc.apply([{ op: 'material', id: lamp!.id, material: { metalness: 1 } }])
    expect(Object.values(materials(doc, lamp!.id)).map((m) => m.metalness)).toEqual([1, 1])
    doc.undo()
    doc.undo()
    expect(materials(doc, lamp!.id).paint!.color.getHexString()).toBe('ffffff')
    expect(materials(doc, lamp!.id).paint!.roughness).toBe(1)
    doc.dispose()
  })
})
