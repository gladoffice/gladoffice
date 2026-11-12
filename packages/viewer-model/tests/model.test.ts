// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  AxesHelper,
  BoxGeometry,
  GridHelper,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  Scene,
  type Material,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { ModelError, outsideFiles } from '../src/gltf'
import { loadModel } from '../src/load'
import { saveModel } from '../src/save'
import { modelStats, triangles } from '../src/stats'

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

  test('a model needing a decoder that is not included says so', async () => {
    const gltf = {
      asset: { version: '2.0' },
      extensionsRequired: ['KHR_draco_mesh_compression'],
      extensionsUsed: ['KHR_draco_mesh_compression'],
    }
    const error = await loadModel(utf8(JSON.stringify(gltf)), 'draco.gltf').catch((e: unknown) => e)
    expect((error as ModelError).code).toBe('decoder')
    expect((error as ModelError).names).toEqual(['Draco'])
  })

  test('a GLB opens with its triangles', async () => {
    const box = new Mesh(new BoxGeometry(1, 2, 3), new MeshStandardMaterial())
    const glb = (await new GLTFExporter().parseAsync(box, { binary: true })) as ArrayBuffer
    const { object, missing } = await loadModel(new Uint8Array(glb), 'box.glb')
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
