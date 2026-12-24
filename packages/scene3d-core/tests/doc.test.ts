// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test, vi } from 'vitest'
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector3,
  Box3,
  type Object3D,
  type OrthographicCamera,
  type SpotLight,
} from 'three'
import { loadModel } from '../src/io/load'
import { writeGlb } from '../src/io/save'
import { triangles } from '../src/io/stats'
import { gltfJson } from '../src/io/gltf'
import { saveDoc } from '../src/doc/file'
import {
  LIMITS,
  SceneDoc,
  SceneOpError,
  primitiveDefaults,
  type PrimitiveShape,
  type Recipe,
  type RecipeBuilder,
  type SceneOp,
} from '../src/doc/index'

/** a stand-in for `./recipe`: a box of the recipe's width, height and depth */
const buildRecipe: RecipeBuilder = async (_recipe, values = {}) => {
  const group = new Group()
  const { width = 1, height = 1, depth = 1 } = values
  group.add(
    new Mesh(
      new BoxGeometry(width, height, depth).translate(0, height / 2, 0),
      new MeshStandardMaterial({ color: 0xb5894f }),
    ),
  )
  return group
}
const TABLE: Recipe = {
  name: 'Table',
  params: [
    { id: 'width', label: 'Width', value: 1.2, min: 0.4, max: 3, step: 0.05 },
    { id: 'height', label: 'Height', value: 0.72, min: 0.3, max: 1.2, step: 0.01 },
  ],
  parts: [],
}

const newDoc = () => SceneDoc.create({ buildRecipe })
/** the described tree, the settings and every mesh's colour (a model's parts are not described) */
const state = (doc: SceneDoc) => {
  const colors: string[] = []
  doc.root.traverse((o) => {
    const m = (o as Mesh).material as MeshStandardMaterial | undefined
    if (m?.color) colors.push(m.color.getHexString())
  })
  return JSON.parse(JSON.stringify({ tree: doc.describe(), scene: doc.scene, colors })) as unknown
}
const box = (o: Object3D) => {
  o.updateWorldMatrix(true, true)
  return new Box3().setFromObject(o)
}

async function glbWithSceneExtras(version: Record<string, unknown>): Promise<Uint8Array> {
  const scene = new Scene()
  scene.userData.gladoffice = { ...version, background: '#203040' }
  const mesh = new Mesh(new BoxGeometry(3, 1, 1))
  mesh.userData.gladoffice = {
    id: 'box',
    kind: 'primitive',
    shape: 'box',
    params: { width: 2 },
  }
  scene.add(mesh)
  return writeGlb(scene)
}

const OBJ = `o part
v 0 0 0
v 1 0 0
v 1 1 0
f 1 2 3
`
const STL = `solid t
facet normal 0 0 1
 outer loop
  vertex 0 0 0
  vertex 1 0 0
  vertex 0 1 0
 endloop
endfacet
endsolid t
`

describe('the scene document', () => {
  test('a new document adds every primitive resting on the ground', async () => {
    const doc = newDoc()
    const shapes = Object.keys(primitiveDefaults) as PrimitiveShape[]
    await doc.apply(shapes.map((shape) => ({ op: 'add', node: { kind: 'primitive', shape } })))
    const tree = doc.describe()
    expect(tree.map((n) => n.shape)).toEqual(shapes)
    for (const node of tree) {
      const b = box(doc.node(node.id)!)
      expect(b.min.y, node.shape).toBeCloseTo(0, 6)
      const size = b.getSize(new Vector3())
      expect(Math.max(size.x, size.z), node.shape).toBeGreaterThan(0.5)
      expect(Math.max(size.x, size.y, size.z), node.shape).toBeLessThanOrEqual(1.0001)
      expect(node.params).toEqual(primitiveDefaults[node.shape!])
    }
    expect(new Set(tree.map((n) => n.id)).size).toBe(shapes.length)
    expect(doc.canUndo).toBe(true)
    expect(doc.dirty).toBe(true)
  })

  test('a file that is neither a model nor an image is refused without repeating its name', async () => {
    await expect(newDoc().addAsset(new Uint8Array([1, 2, 3]), 'model.fbx')).rejects.toThrow(
      /^not a model or an image$/,
    )
  })

  test('each operation undoes and redoes to the same described tree', async () => {
    const doc = newDoc()
    const model = await doc.addAsset(new TextEncoder().encode(OBJ), 'part.obj')
    await doc.apply([
      { op: 'add', id: 'g', node: { kind: 'group', position: [1, 0, 0] } },
      { op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } },
      { op: 'add', id: 's', node: { kind: 'primitive', shape: 'sphere' }, parent: 'g' },
      { op: 'add', id: 'r', node: { kind: 'recipe', recipe: TABLE } },
      { op: 'add', id: 'm', node: { kind: 'model', asset: model } },
      { op: 'add', id: 'l', node: { kind: 'light', light: 'spot' } },
      { op: 'add', id: 'c', node: { kind: 'camera', camera: 'perspective' } },
    ])
    const ops: SceneOp[] = [
      { op: 'add', node: { kind: 'primitive', shape: 'torus', position: [0, 1, 0] }, index: 0 },
      { op: 'add', node: { kind: 'light', light: 'point', intensity: 5 }, parent: 'g' },
      { op: 'remove', id: 'g' },
      { op: 'duplicate', id: 'g' },
      { op: 'move', id: 'b', parent: 'g', index: 0 },
      { op: 'move', id: 'c', index: 0 },
      { op: 'transform', id: 'b', position: [1, 2, 3], rotation: [10, 20, 30], scale: [2, 2, 2] },
      { op: 'rename', id: 'b', name: 'Crate' },
      { op: 'visible', id: 's', visible: false },
      { op: 'set', id: 'b', params: { width: 2, depth: 0.5 } },
      { op: 'set', id: 'r', params: { width: 2 } },
      {
        op: 'set',
        id: 'l',
        params: { color: '#ff8800', intensity: 7, angle: 20, castShadow: true },
      },
      { op: 'set', id: 'c', params: { fov: 35, far: 50 } },
      { op: 'set', id: 'c', params: { camera: 'orthographic', size: 8 } },
      {
        op: 'material',
        id: 'b',
        material: { color: '#336699', metalness: 0.5, doubleSided: true },
      },
      { op: 'material', id: 'm', material: { color: '#00ff00' } },
      { op: 'scene', background: '#202020', ambient: 0.8, activeCamera: 'c' },
    ]
    for (const op of ops) {
      const before = state(doc)
      await doc.apply([op])
      const after = state(doc)
      expect(after, op.op).not.toEqual(before)
      expect(doc.undo()).toBe(true)
      expect(state(doc), `undo ${op.op}`).toEqual(before)
      expect(doc.redo()).toBe(true)
      expect(state(doc), `redo ${op.op}`).toEqual(after)
      expect(doc.undo()).toBe(true)
    }
    expect(doc.redo()).toBe(true)
    expect(doc.redo()).toBe(false)
  })

  test('a light or a camera put at a position without a rotation faces the origin', async () => {
    const doc = SceneDoc.create()
    await doc.apply([
      { op: 'add', id: 'sun', node: { kind: 'light', light: 'directional', position: [2, 4, 3] } },
      {
        op: 'add',
        id: 'cam',
        node: { kind: 'camera', camera: 'perspective', position: [0, 2, 6] },
      },
      { op: 'add', id: 'bulb', node: { kind: 'light', light: 'spot', position: [-3, 3, 0] } },
    ])
    for (const id of ['sun', 'cam', 'bulb']) {
      const o = doc.node(id)!
      o.updateMatrixWorld(true)
      const facing = o.getWorldDirection(new Vector3())
      // lights and cameras face -Z: getWorldDirection is +Z for a light, -Z for a camera
      const forward = (o as unknown as { isCamera?: boolean }).isCamera ? facing : facing.negate()
      const toOrigin = o.getWorldPosition(new Vector3()).negate().normalize()
      expect(forward.dot(toOrigin)).toBeCloseTo(1, 5)
    }
    doc.dispose()
  })

  test('a batch with a bad operation changes nothing and names the operation', async () => {
    const doc = newDoc()
    await doc.apply([{ op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } }])
    doc.markSaved()
    const before = state(doc)
    const changes: unknown[] = []
    doc.onChange((c) => changes.push(c))
    const error = await doc
      .apply([
        { op: 'add', node: { kind: 'primitive', shape: 'cone' } },
        { op: 'transform', id: 'b', position: [3, 0, 0] },
        { op: 'set', id: 'b', params: { radius: 2 } },
      ])
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SceneOpError)
    const e = error as SceneOpError
    expect(e.index).toBe(2)
    expect(e.message).toMatch(/^operation 2 \(set\): box has no parameter "radius"/)
    expect(e.message).toContain("Usage: { op: 'set', id, params")
    expect(state(doc)).toEqual(before)
    expect(doc.dirty).toBe(false)
    expect(changes).toEqual([])
    // an unknown operation and a missing node are named too
    await expect(doc.apply([{ op: 'paint' } as unknown as SceneOp])).rejects.toThrow(
      /operation 0 \(paint\): unknown operation/,
    )
    await expect(doc.apply([{ op: 'remove', id: 'nope' }])).rejects.toThrow(/no node "nope"/)
  })

  test('move keeps the world transform under a new parent', async () => {
    const doc = newDoc()
    await doc.apply([
      {
        op: 'add',
        id: 'g',
        node: { kind: 'group', position: [1, 2, 3], rotation: [0, 90, 0], scale: [2, 2, 2] },
      },
      {
        op: 'add',
        id: 'b',
        node: { kind: 'primitive', shape: 'box', position: [4, 0, 0], rotation: [0, 0, 45] },
      },
    ])
    const world = (id: string) => {
      const o = doc.node(id)!
      o.updateWorldMatrix(true, false)
      return { p: o.getWorldPosition(new Vector3()), q: o.getWorldQuaternion(new Quaternion()) }
    }
    const before = world('b')
    await doc.apply([{ op: 'move', id: 'b', parent: 'g' }])
    expect(doc.describe().map((n) => n.id)).toEqual(['g'])
    expect(doc.describe()[0]!.children.map((n) => n.id)).toEqual(['b'])
    const after = world('b')
    expect(after.p.distanceTo(before.p)).toBeLessThan(1e-9)
    expect(Math.abs(after.q.dot(before.q))).toBeCloseTo(1, 9)
    expect(doc.describe()[0]!.children[0]!.scale).toEqual([0.5, 0.5, 0.5])
    // and back to the scene, keeping it again
    await doc.apply([{ op: 'move', id: 'b', parent: null, index: 0 }])
    expect(doc.describe().map((n) => n.id)).toEqual(['b', 'g'])
    expect(world('b').p.distanceTo(before.p)).toBeLessThan(1e-9)
    await expect(doc.apply([{ op: 'move', id: 'g', parent: 'g' }])).rejects.toThrow(/into itself/)
    await expect(doc.apply([{ op: 'move', id: 'g', parent: 'b' }])).rejects.toThrow(/not a group/)
  })

  test("set rebuilds a primitive's geometry from its parameters", async () => {
    const doc = newDoc()
    await doc.apply([
      { op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } },
      { op: 'add', id: 's', node: { kind: 'primitive', shape: 'sphere', params: { segments: 8 } } },
    ])
    await doc.apply([{ op: 'set', id: 'b', params: { width: 2, height: 3 } }])
    const size = box(doc.node('b')!).getSize(new Vector3())
    expect([size.x, size.y, size.z]).toEqual([2, 3, 1])
    expect(box(doc.node('b')!).min.y).toBeCloseTo(0, 9)
    const few = triangles(doc.node('s')!)
    await doc.apply([{ op: 'set', id: 's', params: { segments: 64, radius: 2 } }])
    expect(triangles(doc.node('s')!)).toBeGreaterThan(few)
    expect(doc.describe()[1]!.params).toEqual({ radius: 2, segments: 64 })
    const bad: Record<string, number>[] = [
      { segments: 200 },
      { segments: 7.5 },
      { radius: 0 },
      { radius: Number.NaN },
    ]
    for (const params of bad)
      await expect(doc.apply([{ op: 'set', id: 's', params }])).rejects.toThrow(
        /operation 0 \(set\)/,
      )
    // a recipe rebuilds from its values too
    await doc.apply([{ op: 'add', id: 'r', node: { kind: 'recipe', recipe: TABLE } }])
    await doc.apply([{ op: 'set', id: 'r', params: { width: 2.5 } }])
    expect(box(doc.node('r')!).getSize(new Vector3()).x).toBeCloseTo(2.5, 9)
    await expect(doc.apply([{ op: 'set', id: 'r', params: { width: 9 } }])).rejects.toThrow(
      /width must be from 0.4 to 3/,
    )
  })

  test('a saved document opens with the same tree, parameters, materials, lights and cameras', async () => {
    const doc = newDoc()
    await doc.apply([
      {
        op: 'add',
        id: 'g',
        node: { kind: 'group', name: 'Room', position: [1, 0, -2], rotation: [0, 30, 0] },
      },
      {
        op: 'add',
        id: 'b',
        parent: 'g',
        node: {
          kind: 'primitive',
          shape: 'box',
          params: { width: 2 },
          material: {
            color: '#336699',
            metalness: 0.25,
            roughness: 0.75,
            emissive: '#110000',
            opacity: 0.5,
            doubleSided: true,
          },
          scale: [1, 2, 1],
        },
      },
      {
        op: 'add',
        id: 'cyl',
        node: { kind: 'primitive', shape: 'cylinder', params: { segments: 12 } },
      },
      {
        op: 'add',
        id: 'r',
        node: { kind: 'recipe', recipe: TABLE, params: { width: 2 }, position: [3, 0, 0] },
      },
      {
        op: 'add',
        id: 'sun',
        node: {
          kind: 'light',
          light: 'directional',
          color: '#fff0e0',
          intensity: 2,
          castShadow: true,
        },
      },
      {
        op: 'add',
        id: 'spot',
        node: { kind: 'light', light: 'spot', angle: 25, penumbra: 0.5, range: 12 },
      },
      {
        op: 'add',
        id: 'lamp',
        node: { kind: 'light', light: 'point', intensity: 15, position: [0, 3, 0] },
      },
      {
        op: 'add',
        id: 'cam',
        node: { kind: 'camera', camera: 'perspective', fov: 40, near: 0.5, far: 200 },
      },
      {
        op: 'add',
        id: 'top',
        node: {
          kind: 'camera',
          camera: 'orthographic',
          size: 6,
          position: [0, 10, 0],
          rotation: [-90, 0, 0],
        },
      },
      { op: 'visible', id: 'cyl', visible: false },
      {
        op: 'scene',
        background: '#203040',
        ambient: 0.6,
        ambientColor: '#ccddee',
        activeCamera: 'cam',
      },
    ])
    const saved = await doc.save()
    const again = await SceneDoc.open(saved, 'scene.glb', { buildRecipe })
    expect(state(again)).toEqual(state(doc))
    expect(again.dirty).toBe(false)
    expect(again.canUndo).toBe(false)
    // the recipe is a recipe again, rebuilt from its values
    expect(again.node('r')!.userData.gd.recipe).toEqual(TABLE)
    expect(box(again.node('r')!).getSize(new Vector3()).x).toBeCloseTo(2, 6)
    // and the same document saves to the same bytes
    expect(await again.save()).toEqual(saved)
  })

  test('a saved primitive is plain geometry to a reader that ignores extras', async () => {
    const doc = newDoc()
    await doc.apply([
      {
        op: 'add',
        node: {
          kind: 'primitive',
          shape: 'box',
          params: { width: 2 },
          material: { color: '#ff0000' },
        },
      },
    ])
    const glb = await doc.save()
    const json = gltfJson(glb) as unknown as {
      nodes: { mesh?: number; extras?: { gladoffice?: { kind: string } } }[]
      meshes: unknown[]
      materials: { pbrMetallicRoughness: { baseColorFactor: number[] } }[]
    }
    expect(json.meshes).toHaveLength(1)
    expect(json.nodes[0]!.mesh).toBe(0)
    expect(json.nodes[0]!.extras?.gladoffice?.kind).toBe('primitive')
    expect(json.materials[0]!.pbrMetallicRoughness.baseColorFactor.slice(0, 3)).toEqual([1, 0, 0])
    const { object } = await loadModel(glb, 'box.glb')
    expect(triangles(object)).toBe(12)
    const b = box(object)
    expect(b.getSize(new Vector3()).toArray()).toEqual([2, 1, 1])
    expect(b.min.y).toBe(0)
  })

  test('a GLB without extras opens as model nodes, lights and cameras', async () => {
    const scene = new Scene()
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ name: 'paint' }))
    mesh.name = 'Crate'
    const group = new Group()
    group.name = 'Chairs'
    group.add(new Mesh(new BoxGeometry()), new Mesh(new BoxGeometry()))
    const sun = new DirectionalLight(0xffffff, 2)
    sun.add(sun.target)
    sun.target.position.set(0, 0, -1)
    const camera = new PerspectiveCamera(40, 1.5, 0.1, 100)
    camera.name = 'View'
    scene.add(mesh, group, sun, camera)
    const glb = await writeGlb(scene)
    const doc = await SceneDoc.open(glb, 'outside.glb', { buildRecipe })
    const tree = doc.describe()
    expect(tree.map((n) => n.kind)).toEqual(['model', 'model', 'light', 'camera'])
    expect(tree.map((n) => n.name)).toEqual(['Crate', 'Chairs', 'light_0', 'View'])
    expect(tree[0]!.slots).toEqual(['paint'])
    expect(tree[1]!.children).toEqual([])
    expect(triangles(doc.node(tree[1]!.id)!)).toBe(24)
    expect(tree[2]!.light).toMatchObject({ light: 'directional', intensity: 2 })
    expect(doc.node(tree[2]!.id)!.children).toHaveLength(1)
    expect(tree[3]!.camera).toMatchObject({ camera: 'perspective', fov: 40, near: 0.1, far: 100 })
    expect(new Set(tree.map((n) => n.id)).size).toBe(4)
    // a model takes a material on one slot, by name
    await doc.apply([
      { op: 'material', id: tree[0]!.id, slot: 'paint', material: { roughness: 0.1 } },
    ])
    await expect(
      doc.apply([{ op: 'material', id: tree[0]!.id, slot: 'nope', material: { roughness: 0.1 } }]),
    ).rejects.toThrow(/no material named "nope"/)
  })

  test('writes schema 1 scene extras', async () => {
    const doc = newDoc()
    await doc.apply([{ op: 'scene', background: '#203040' }])
    const json = gltfJson(await doc.save()) as unknown as {
      scenes: { extras: { gladoffice: object } }[]
    }
    const extras = json.scenes[0]!.extras.gladoffice
    expect(Object.keys(extras).slice(0, 2)).toEqual(['format', 'schema'])
    expect(extras).toMatchObject({ format: 'glad-scene3d', schema: 1, background: '#203040' })
    expect(extras).not.toHaveProperty('version')
    expect(extras).not.toHaveProperty('minor')
  })

  test('opens legacy scene extras with their settings and editable nodes', async () => {
    const glb = await glbWithSceneExtras({ version: 1 })
    const doc = await SceneDoc.open(glb, 'legacy.glb', { buildRecipe })
    expect(doc.scene.background).toBe('#203040')
    expect(doc.describe()[0]).toMatchObject({ id: 'box', kind: 'primitive', shape: 'box' })
    expect(box(doc.node('box')!).getSize(new Vector3()).x).toBe(2)
  })

  test("opens a newer major as the file's own geometry", async () => {
    const glb = await glbWithSceneExtras({ format: 'glad-scene3d', schema: 2 })
    // the editor keeps such a scene read-only: it never writes over the newer extras
    const onNewer = vi.fn()
    const doc = await SceneDoc.open(glb, 'future.glb', { buildRecipe, onNewer })
    expect(onNewer).toHaveBeenCalledWith({ format: 'glad-scene3d', fileSchema: 2, appSchema: 1 })
    expect(doc.scene).toEqual(newDoc().scene)
    const node = doc.describe()[0]!
    expect(node.kind).toBe('model')
    expect(box(doc.node(node.id)!).getSize(new Vector3()).x).toBe(3)
  })

  test('reports a newer minor and opens its known scene settings', async () => {
    const glb = await glbWithSceneExtras({
      format: 'glad-scene3d',
      schema: 1,
      minor: 2,
      future: true,
    })
    const onNewerMinor = vi.fn()
    const doc = await SceneDoc.open(glb, 'future.glb', { buildRecipe, onNewerMinor })
    expect(doc.scene.background).toBe('#203040')
    expect(doc.describe()[0]).toMatchObject({ kind: 'primitive' })
    expect(onNewerMinor).toHaveBeenCalledWith({ schema: 1, minor: 2 })
  })

  test('an OBJ and an STL open as one model node', async () => {
    for (const [text, name] of [
      [OBJ, 'part.obj'],
      [STL, 'part.stl'],
    ] as const) {
      const doc = await SceneDoc.open(new TextEncoder().encode(text), name, { buildRecipe })
      const tree = doc.describe()
      expect(tree, name).toHaveLength(1)
      expect(tree[0]).toMatchObject({ kind: 'model', name: 'part', children: [] })
      expect(triangles(doc.node(tree[0]!.id)!)).toBe(1)
      // and it saves as GLB and opens again the same
      const again = await SceneDoc.open(await doc.save(), 'part.glb', { buildRecipe })
      expect(again.describe()).toEqual(tree)
    }
  })

  test('an operation that passes the triangle limit is rejected', async () => {
    // a recipe whose object has just under the limit (an index of bytes keeps the test light)
    const heavy = LIMITS.triangles - 5
    const builder: RecipeBuilder = () => {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(9), 3))
      geometry.setIndex(new BufferAttribute(new Uint8Array(heavy * 3), 1))
      return new Mesh(geometry)
    }
    const doc = SceneDoc.create({ buildRecipe: builder })
    await doc.apply([{ op: 'add', node: { kind: 'recipe', recipe: { name: 'Heavy', parts: [] } } }])
    const before = state(doc)
    const error = await doc
      .apply([
        { op: 'add', node: { kind: 'group' } },
        { op: 'add', node: { kind: 'primitive', shape: 'box' } },
      ])
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SceneOpError)
    expect((error as SceneOpError).index).toBe(1)
    expect((error as Error).message).toMatch(/5,000,007 triangles, over 5,000,000/)
    expect(state(doc)).toEqual(before)
  })

  test("a running save leaves the nodes' data and the ambient light in the scene", async () => {
    const doc = SceneDoc.create()
    await doc.apply([{ op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } }])
    // what a frame drawn or a click sees between the writer's awaits
    const saving = saveDoc(doc)
    expect(doc.node('b')!.userData.gd.id).toBe('b')
    expect(doc.ambientLight.parent).toBe(doc.root)
    const json = gltfJson(await saving) as unknown as {
      nodes: { extras?: { gladoffice?: { id: string }; gd?: unknown } }[]
    }
    // the ambient light, a scene setting, is no node of the file
    expect(json.nodes.map((n) => n.extras?.gladoffice?.id)).toEqual(['b'])
    expect(json.nodes[0]!.extras?.gd).toBeUndefined()
  })

  test('a value nobody changed keeps its full precision, and undo brings back the exact one', async () => {
    const doc = SceneDoc.create()
    await doc.apply([
      { op: 'add', id: 'l', node: { kind: 'light', light: 'spot' } },
      { op: 'add', id: 'c', node: { kind: 'camera', camera: 'perspective' } },
      { op: 'add', id: 'o', node: { kind: 'camera', camera: 'orthographic' } },
      { op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } },
    ])
    // as another program's file has them
    const light = doc.node('l') as SpotLight
    light.color.setRGB(0.123456789, 0.5, 0.25)
    Object.assign(light, { intensity: 1.651492765, distance: 7.123456789, angle: 0.612345678901 })
    Object.assign(doc.node('c')!, { fov: 39.5977527, near: 0.0123456789 })
    const ortho = { top: 1.23456789, bottom: -1.23456789, left: -2.3456789, right: 2.3456789 }
    Object.assign(doc.node('o')!, ortho)
    const box = doc.node('b')!
    box.position.set(0.123456789, 2, 3.987654321)
    box.rotation.set(0.1, 0.2, 0.3)
    box.scale.set(1.123456789, 1, 1)
    const exact = () => {
      const { color, intensity, distance, angle, penumbra } = light
      const { fov, near, far } = doc.node('c') as PerspectiveCamera
      const { top, bottom, left, right } = doc.node('o') as OrthographicCamera
      return {
        light: [color.toArray(), intensity, distance, angle, penumbra],
        camera: [fov, near, far, top, bottom, left, right],
        box: [box.position.toArray(), box.quaternion.toArray(), box.scale.toArray()],
      }
    }
    const before = exact()
    // sent back as they are described, all of them stay
    for (const { id, light, camera } of doc.describe()) {
      const { light: _kind, ...values } = { light: '', ...light }
      if (light) await doc.apply([{ op: 'set', id, params: values }])
      if (camera) await doc.apply([{ op: 'set', id, params: { ...camera } }])
    }
    expect(exact()).toEqual(before)
    const ops: SceneOp[] = [
      { op: 'set', id: 'l', params: { penumbra: 0.7 } },
      { op: 'set', id: 'l', params: { color: '#ff0000', intensity: 3, range: 2, angle: 10 } },
      { op: 'set', id: 'c', params: { fov: 60 } },
      { op: 'set', id: 'c', params: { far: 70 } },
      { op: 'set', id: 'o', params: { size: 3 } },
      { op: 'set', id: 'c', params: { camera: 'orthographic' } },
      { op: 'transform', id: 'b', position: [1, 1, 1], rotation: [5, 6, 7], scale: [2, 2, 2] },
    ]
    for (const op of ops) {
      await doc.apply([op])
      const after = exact()
      doc.undo()
      expect(exact(), `undo ${JSON.stringify(op)}`).toEqual(before)
      doc.redo()
      expect(exact(), `redo ${JSON.stringify(op)}`).toEqual(after)
      doc.undo()
      expect(exact(), `undo again ${JSON.stringify(op)}`).toEqual(before)
    }
    await doc.apply([ops[0]!, ops[3]!])
    const [color, intensity, distance, angle] = before.light
    expect(exact().light).toEqual([color, intensity, distance, angle, 0.7])
    expect(exact().camera.slice(0, 3)).toEqual([39.5977527, 0.0123456789, 70])
    // another kind of camera keeps them too
    await doc.apply([ops[5]!])
    expect(doc.node('c')).toMatchObject({ near: 0.0123456789, far: 70 })
    // one axis moved: the panel and the gizmo send the other values as they show them
    const { position, rotation, scale } = doc.describe().find((node) => node.id === 'b')!
    await doc.apply([
      { op: 'transform', id: 'b', position: [position[0], 9, position[2]], rotation, scale },
    ])
    expect(box.position.toArray()).toEqual([0.123456789, 9, 3.987654321])
    expect(exact().box.slice(1)).toEqual(before.box.slice(1))
  })

  test('undoing every kept step after more than 100 edits leaves the document dirty', async () => {
    const doc = SceneDoc.create()
    await doc.apply([{ op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } }])
    for (let i = 1; i <= LIMITS.undo; i++)
      await doc.apply([{ op: 'transform', id: 'b', position: [i, 0, 0] }])
    while (doc.undo());
    // the first step was dropped and is still applied: the box is there
    expect(doc.node('b')).toBeDefined()
    expect(doc.dirty).toBe(true)
  })
})
