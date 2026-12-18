// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  AxesHelper,
  BoxGeometry,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  Scene,
  type Material,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { ModelError, outsideFiles } from '../src/io/gltf'
import { png2x2, texturedGlb } from './io-node-helpers'
import { loadModel } from '../src/io/load'
import { saveModel } from '../src/io/save'
import { modelStats, triangles } from '../src/io/stats'

const utf8 = (s: string) => new TextEncoder().encode(s)

/** two facets: a unit square in the z = 0 plane */
const STL = `solid square
facet normal 0 0 1
 outer loop
  vertex 0 0 0
  vertex 1 0 0
  vertex 1 1 0
 endloop
endfacet
facet normal 0 0 1
 outer loop
  vertex 0 0 0
  vertex 1 1 0
  vertex 0 1 0
 endloop
endfacet
endsolid square
`

/** a quad (two triangles) and a triangle on five vertices, 2 × 1 × 1 */
const OBJ = `mtllib house.mtl
v 0 0 0
v 2 0 0
v 2 1 0
v 0 1 0
v 1 1 1
f 1 2 3 4
f 4 3 5
`

afterEach(() => vi.restoreAllMocks())

describe('3D model', () => {
  test('an STL and an OBJ give their triangle counts', async () => {
    const stl = await loadModel(utf8(STL), 'square.stl')
    expect(modelStats(stl.object)).toMatchObject({ triangles: 2, vertices: 4 })
    const obj = await loadModel(utf8(OBJ), 'house.obj')
    const stats = modelStats(obj.object)
    expect(stats).toMatchObject({ triangles: 3, vertices: 5 })
    expect(stats.size.map((n) => Math.round(n * 1000) / 1000)).toEqual([2, 1, 1])
    // an OBJ's material library is an outside file: named, not fetched
    expect(obj.missing).toEqual(['house.mtl'])
  })

  test('a glTF naming outside files reports them and fetches nothing', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch')
    const gltf = {
      asset: { version: '2.0' },
      buffers: [
        { uri: 'mesh.bin', byteLength: 36 },
        { uri: 'data:application/octet-stream;base64,AAAA', byteLength: 3 },
      ],
      images: [
        { uri: 'textures/wood.png' },
        { uri: 'https://example.com/x.jpg' },
        { bufferView: 0, mimeType: 'image/png' },
      ],
    }
    expect(outsideFiles(gltf)).toEqual([
      'mesh.bin',
      'textures/wood.png',
      'https://example.com/x.jpg',
    ])
    const error = await loadModel(utf8(JSON.stringify(gltf)), 'scene.gltf').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ModelError)
    expect((error as ModelError).code).toBe('outside')
    expect((error as ModelError).names).toEqual([
      'mesh.bin',
      'textures/wood.png',
      'https://example.com/x.jpg',
    ])
    expect(fetch).not.toHaveBeenCalled()
  })

  test('a self-contained glTF opens without fetching data: URLs', async () => {
    // the web CSP keeps data: out of connect-src: a fetch of a data: URL fails there
    const real = globalThis.fetch
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.startsWith('data:')) return Promise.reject(new TypeError('blocked by CSP'))
      return real(input, init)
    })
    // two triangles on four vertices, the buffer inside the file as base64
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0])
    const indices = new Uint16Array([0, 1, 2, 0, 2, 3])
    const bytes = new Uint8Array(positions.byteLength + indices.byteLength)
    bytes.set(new Uint8Array(positions.buffer), 0)
    bytes.set(new Uint8Array(indices.buffer), positions.byteLength)
    const gltf = {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      buffers: [
        {
          byteLength: bytes.length,
          uri: `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`,
        },
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
        { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength },
      ],
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          count: 4,
          type: 'VEC3',
          min: [0, 0, 0],
          max: [1, 1, 0],
        },
        { bufferView: 1, componentType: 5123, count: 6, type: 'SCALAR' },
      ],
    }
    const { object, missing } = await loadModel(utf8(JSON.stringify(gltf)), 'square.gltf')
    expect(missing).toEqual([])
    expect(triangles(object)).toBe(2)
    for (const [input] of fetch.mock.calls) expect(String(input)).not.toMatch(/^data:/)
  })

  test('a glTF whose buffer is inside it opens, and its outside pictures are left blank, named and never fetched', async () => {
    // the browser's path, where three reads pictures with fetch, createImageBitmap and self.URL:
    // Node's own path never asks the loader for an outside picture, so the barrier goes unused
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }))
    vi.stubGlobal('self', globalThis)
    const real = globalThis.fetch
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.startsWith('data:') || url.startsWith('blob:')) return real(input, init)
      return Promise.reject(new TypeError(`network request to ${url}`))
    })
    try {
      const positions = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0])
      const uvs = new Float32Array([0, 0, 1, 0, 1, 1])
      const bytes = new Uint8Array(positions.byteLength + uvs.byteLength)
      bytes.set(new Uint8Array(positions.buffer), 0)
      bytes.set(new Uint8Array(uvs.buffer), positions.byteLength)
      const tracker = 'https://tracker.example/pixel.png'
      const gltf = {
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }],
        materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
        textures: [{ source: 0 }],
        images: [{ uri: tracker }],
        buffers: [
          {
            byteLength: bytes.length,
            uri: `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`,
          },
        ],
        bufferViews: [
          { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
          { buffer: 0, byteOffset: positions.byteLength, byteLength: uvs.byteLength },
        ],
        accessors: [
          {
            bufferView: 0,
            componentType: 5126,
            count: 3,
            type: 'VEC3',
            min: [0, 0, 0],
            max: [1, 1, 0],
          },
          { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' },
        ],
      }
      const { object, missing } = await loadModel(utf8(JSON.stringify(gltf)), 'tracked.gltf')
      expect(triangles(object)).toBe(1)
      expect(missing).toEqual([tracker])
      const mesh = object.children[0] as Mesh
      expect((mesh.material as MeshStandardMaterial).map?.image).toMatchObject({
        width: 1,
        height: 1,
      })
      for (const [input] of fetch.mock.calls) expect(String(input)).toMatch(/^(data|blob):/)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test("a GLB's data: picture loads without fetching data: URLs", async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 2, close() {} }))
    vi.stubGlobal('self', globalThis)
    const real = globalThis.fetch
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.startsWith('blob:')) return real(input, init)
      return Promise.reject(new TypeError(`blocked by CSP: ${url.slice(0, 20)}`))
    })
    try {
      const png = `data:image/png;base64,${Buffer.from(png2x2()).toString('base64')}`
      const { object, missing } = await loadModel(texturedGlb(png), 'inline.glb')
      expect(missing).toEqual([])
      const mesh = object.children[0] as Mesh
      expect((mesh.material as MeshStandardMaterial).map?.image).toMatchObject({ width: 2 })
      expect(fetch).toHaveBeenCalled()
      for (const [input] of fetch.mock.calls) expect(String(input)).toMatch(/^blob:/)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('an OBJ with no OBJ statement is unreadable', async () => {
    const noise = new Uint8Array([0x7d, 0x2e, 0xe8, 0x08, 0x0a, 0x9b, 0xf3, 0x75, 0x16, 0x73, 0x97])
    await expect(loadModel(noise, 'bad.obj')).rejects.toThrow(ModelError)
    // an OBJ of comments is an empty model
    const empty = await loadModel(utf8('# nothing yet\n'), 'empty.obj')
    expect(empty.object.children).toHaveLength(0)
  })

  test('a GLB opens with its triangles', async () => {
    const box = new Mesh(new BoxGeometry(1, 2, 3), new MeshStandardMaterial())
    const glb = await saveModel(box, 'glb')
    const { object, missing } = await loadModel(glb, 'box.glb')
    expect(missing).toEqual([])
    const stats = modelStats(object)
    expect(stats.triangles).toBe(12)
    expect(stats.size.map((n) => Math.round(n * 1000) / 1000)).toEqual([1, 2, 3])
  })

  test('Save As STL reads back with the same triangles', async () => {
    const { object } = await loadModel(utf8(OBJ), 'house.obj')
    const stl = await saveModel(object, 'stl')
    const geometry = new STLLoader().parse(stl.slice().buffer)
    expect(geometry.getAttribute('position').count / 3).toBe(3)
    // and the saved OBJ and GLB open again with them too
    for (const format of ['obj', 'glb'] as const) {
      const again = await loadModel(await saveModel(object, format), `house.${format}`)
      expect(triangles(again.object)).toBe(3)
    }
  })

  test('OBJ and STL leave hidden objects out and write current places', async () => {
    const shown = new Mesh(new BoxGeometry())
    const hidden = new Mesh(new BoxGeometry())
    hidden.visible = false
    const group = new Group().add(shown, hidden)
    group.updateMatrixWorld(true)
    // moved after the last matrix update, as an edit in a tab that has not drawn since
    shown.position.x = 10
    const stl = new STLLoader().parse((await saveModel(group, 'stl')).slice().buffer)
    expect(stl.getAttribute('position').count / 3).toBe(12)
    stl.computeBoundingBox()
    expect(stl.boundingBox!.min.x).toBeCloseTo(9.5)
    const obj = new TextDecoder().decode(await saveModel(group, 'obj'))
    expect(obj.match(/^f /gm)).toHaveLength(12)
    expect(obj).toContain('v 10.5 ')
    expect(group.children).toEqual([shown, hidden])
  })

  test('Save As with the wireframe on writes the model as loaded', async () => {
    const { object } = await loadModel(utf8(OBJ), 'house.obj')
    // the view as the viewer draws it: grid, axes and a light beside the model, wireframe on
    const scene = new Scene().add(object, new GridHelper(4, 20), new AxesHelper(1))
    scene.add(new HemisphereLight(0xffffff, 0x808080, 1.6))
    const all: Material[] = []
    object.traverse((node) => {
      const m = (node as Mesh).material
      if (m) all.push(...(Array.isArray(m) ? m : [m]))
    })
    for (const m of all) (m as Material & { wireframe: boolean }).wireframe = true
    const glb = await saveModel(object, 'glb')
    const json = JSON.parse(
      new TextDecoder().decode(
        glb.subarray(20, 20 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true)),
      ),
    ) as {
      meshes: { primitives: { mode?: number }[] }[]
      nodes: object[]
      extensionsUsed?: string[]
    }
    // triangles (mode 4, the default), never lines; no grid, axes or light nodes
    for (const mesh of json.meshes) for (const p of mesh.primitives) expect(p.mode ?? 4).toBe(4)
    let nodes = 0
    object.traverse(() => nodes++)
    expect(json.nodes.length).toBe(nodes)
    expect(json.extensionsUsed ?? []).not.toContain('KHR_lights_punctual')
    const again = await new GLTFLoader().parseAsync(glb.slice().buffer, '')
    expect(triangles(again.scene)).toBe(3)
    again.scene.traverse((node) => {
      const m = (node as Mesh).material as (Material & { wireframe?: boolean }) | undefined
      if (m) expect(m.wireframe).toBe(false)
    })
    for (const format of ['obj', 'stl'] as const)
      expect(
        triangles((await loadModel(await saveModel(object, format), `x.${format}`)).object),
      ).toBe(3)
    // the view keeps its wireframe and its own materials
    const after: Material[] = []
    object.traverse((node) => {
      const m = (node as Mesh).material
      if (m) after.push(...(Array.isArray(m) ? m : [m]))
    })
    expect(after).toEqual(all)
    for (const m of after) expect((m as Material & { wireframe: boolean }).wireframe).toBe(true)
  })
})

describe('model file limits', () => {
  test('a model past the node or triangle limit is refused before three.js reads it', async () => {
    // an OBJ of 1,000,001 triangles (about 9 MB): three's OBJ reader took over 2 GB at 3 million
    const obj = `v 0 0 0\nv 1 0 0\nv 0 1 0\n${'f 1 2 3\n'.repeat(1_000_001)}`
    const started = process.cpuUsage()
    await expect(loadModel(new TextEncoder().encode(obj), 'big.obj')).rejects.toThrow(ModelError)
    // and quads count twice
    const quads = `v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\n${'f 1 2 3 4\n'.repeat(500_001)}`
    await expect(loadModel(new TextEncoder().encode(quads), 'quads.obj')).rejects.toThrow(
      ModelError,
    )
    const used = process.cpuUsage(started)
    expect((used.user + used.system) / 1000).toBeLessThan(10_000)
    // a glTF of 200,000 nodes that all draw one mesh: past the scene's 10,000 nodes
    const gltf = {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: Array.from({ length: 200_000 }, (_, i) => i) }],
      nodes: Array.from({ length: 200_000 }, () => ({})),
    }
    await expect(
      loadModel(new TextEncoder().encode(JSON.stringify(gltf)), 'many.gltf'),
    ).rejects.toThrow(ModelError)
    // a small OBJ still opens
    const small = await loadModel(
      new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'),
      'a.obj',
    )
    expect(small.object.children.length).toBeGreaterThan(0)
  }, 60_000)
})
