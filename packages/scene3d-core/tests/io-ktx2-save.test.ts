// SPDX-License-Identifier: Apache-2.0
// KTX2 in a browser (docs/spec/scene3d.md, Saving and opening › Textures): a picture read with
// a renderer's transcoder is a compressed texture three's writer cannot read back, so its
// original bytes are what Save As GLB writes.
import { CompressedTexture, RGBA_ASTC_4x4_Format } from 'three'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { glbPictures, texturedGlb } from './io-node-helpers'

// a stand-in for three's KTX2Loader: what the transcoder would hand back, never the bytes
vi.mock('../src/io/decoders', () => ({
  useDecoders: async (loader: { setKTX2Loader(l: unknown): void }) => {
    loader.setKTX2Loader({
      isKTX2Loader: true,
      parse(_: ArrayBuffer, done: (t: CompressedTexture) => void) {
        const mip = { data: new Uint8Array(16), width: 4, height: 4 }
        done(new CompressedTexture([mip as never], 4, 4, RGBA_ASTC_4x4_Format))
      },
    })
    return () => {}
  },
}))

// the browser's branch of the picture reader (three's reader also names `self`)
vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('not in this test')))
vi.stubGlobal('self', globalThis)
afterAll(() => vi.unstubAllGlobals())

const { loadModel, saveModel } = await import('../src/io')

describe('KTX2 with a transcoder', () => {
  it('a KTX2 texture read with a transcoder is written back unchanged', async () => {
    const ktx2 = new Uint8Array(32)
    ktx2.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a])
    const { object, missing } = await loadModel(texturedGlb(ktx2, 'image/ktx2'), 'c.glb', {
      renderer: {} as never,
    })
    expect(missing).toEqual([])
    let map: unknown
    object.traverse((o) => (map ??= (o as { material?: { map?: unknown } }).material?.map))
    expect(map).toBeInstanceOf(CompressedTexture)
    const out = glbPictures(await saveModel(object, 'glb'))
    expect(out.images).toEqual([{ mimeType: 'image/ktx2', bytes: ktx2 }])
    expect(out.json.textures[0].extensions.KHR_texture_basisu.source).toBe(0)
    expect(out.json.extensionsRequired).toContain('KHR_texture_basisu')
  })
})
