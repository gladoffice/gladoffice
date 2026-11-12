// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { BoxGeometry, Mesh, MeshStandardMaterial, type Texture } from 'three'
import type { ModelError } from '../src/io/gltf'
import { loadModel } from '../src/io/load'
import { saveModel } from '../src/io/save'
import { modelStats } from '../src/io/stats'

// the decoders' module, watched: which decoders a file loads (decoders.ts)
vi.mock(import('../src/io/decoders'), async (original) => {
  const actual = await original()
  return { ...actual, useDecoders: vi.fn(actual.useDecoders) }
})
const { useDecoders } = await import('../src/io/decoders')

/** the fixtures of tests/fixtures/make-compressed.mjs: a 1 × 2 × 3 box, 8 corners */
const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)))

/** a GLB of `json` with `parts` (each a multiple of 4 bytes) as its buffer */
function glb(json: object, parts: Uint8Array[]): Uint8Array {
  const text = new TextEncoder().encode(
    JSON.stringify(json).padEnd(4 * Math.ceil(JSON.stringify(json).length / 4)),
  )
  const bin = parts.reduce((n, part) => n + part.length, 0)
  const out = new Uint8Array(28 + text.length + bin)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true) // 'glTF'
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, text.length, true)
  view.setUint32(16, 0x4e4f534a, true) // 'JSON'
  out.set(text, 20)
  view.setUint32(20 + text.length, bin, true)
  view.setUint32(24 + text.length, 0x004e4942, true) // 'BIN'
  let at = 28 + text.length
  for (const part of parts) out.set(part, (at += part.length) - part.length)
  return out
}

const rounded = (size: number[]) => size.map((n) => Math.round(n * 1000) / 1000)

afterEach(() => {
  vi.clearAllMocks()
  vi.doUnmock('three/examples/jsm/libs/meshopt_decoder.module.js')
  vi.resetModules()
})

describe('3D model decoders', () => {
  test('a meshopt-compressed GLB opens with the same triangles', async () => {
    const { object, missing } = await loadModel(fixture('box-meshopt.glb'), 'box.glb')
    expect(missing).toEqual([])
    expect(modelStats(object)).toMatchObject({ triangles: 12, vertices: 8 })
    expect(rounded(modelStats(object).size)).toEqual([1, 2, 3])
    expect(vi.mocked(useDecoders).mock.calls[0]?.[1]).toEqual(['meshopt'])
  })

  test('a Draco-compressed GLB opens with the same triangles', async () => {
    const { object, missing } = await loadModel(fixture('box-draco.glb'), 'box.glb')
    expect(missing).toEqual([])
    expect(modelStats(object)).toMatchObject({ triangles: 12, vertices: 8 })
    expect(rounded(modelStats(object).size)).toEqual([1, 2, 3])
    expect(vi.mocked(useDecoders).mock.calls[0]?.[1]).toEqual(['Draco'])
  })

  test('a file without compression loads no decoder', async () => {
    const glb = await saveModel(
      new Mesh(new BoxGeometry(1, 2, 3), new MeshStandardMaterial()),
      'glb',
    )
    const { object } = await loadModel(glb, 'box.glb')
    expect(modelStats(object).triangles).toBe(12)
    expect(useDecoders).not.toHaveBeenCalled()
  })

  test('a KTX2 texture without a renderer is left blank and named', async () => {
    // a triangle whose base colour is a KTX2 picture inside the file (never transcoded here)
    const positions = new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)
    const ktx2 = new Uint8Array([
      0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
    ])
    const gltf = {
      asset: { version: '2.0' },
      extensionsUsed: ['KHR_texture_basisu'],
      extensionsRequired: ['KHR_texture_basisu'],
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
      materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
      textures: [{ extensions: { KHR_texture_basisu: { source: 0 } } }],
      images: [{ name: 'wood.ktx2', mimeType: 'image/ktx2', bufferView: 1 }],
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          count: 3,
          type: 'VEC3',
          min: [0, 0, 0],
          max: [1, 1, 0],
        },
      ],
      bufferViews: [
        { buffer: 0, byteLength: 36 },
        { buffer: 0, byteOffset: 36, byteLength: 12 },
      ],
      buffers: [{ byteLength: 48 }],
    }
    const { object, missing } = await loadModel(glb(gltf, [positions, ktx2]), 'wood.glb')
    expect(missing).toEqual(['wood.ktx2'])
    let map: Texture | null = null
    object.traverse((node) => {
      if (node instanceof Mesh) map = (node.material as MeshStandardMaterial).map
    })
    expect(map).not.toBeNull()
    // blank: no pixels, only the picture's size; its bytes are kept for saving (pictures.ts)
    expect(Object.keys(map!.image as object).sort()).toEqual(['height', 'width'])
    expect(useDecoders).not.toHaveBeenCalled()
  })

  test('a decoder that cannot load is named in the error', async () => {
    vi.doMock('three/examples/jsm/libs/meshopt_decoder.module.js', () => {
      throw new Error('offline')
    })
    const { loadModel: load } = await import('../src/io/load')
    const error = await load(fixture('box-meshopt.glb'), 'box.glb').catch((e: unknown) => e)
    // a fresh module graph: its own ModelError class
    expect((error as Error).name).toBe('ModelError')
    expect((error as ModelError).code).toBe('decoder')
    expect((error as ModelError).names).toEqual(['meshopt'])
  })
})
