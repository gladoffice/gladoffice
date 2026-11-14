// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import {
  ClampToEdgeWrapping,
  MirroredRepeatWrapping,
  NearestFilter,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from 'three'
import { loadModel } from '../src/io/load'
import { pictureSize } from '../src/io/pictures'
import { saveModel } from '../src/io/save'
import { glbPictures, png2x2, texturedGlb, texturedGltf } from './io-node-helpers'

const materialOf = (object: Object3D) => {
  let material: MeshStandardMaterial | undefined
  object.traverse((o) => {
    if ((o as Mesh).isMesh) material = (o as Mesh).material as MeshStandardMaterial
  })
  return material!
}

describe('textures in Node (./io)', () => {
  test('a textured GLB opens and saves in Node with the same picture bytes', async () => {
    const { object } = await loadModel(texturedGlb(), 'tile.glb')
    const map = materialOf(object).map!
    expect(map).toBeTruthy()
    expect(map.image).toMatchObject({ width: 2, height: 2 })
    expect(map.magFilter).toBe(NearestFilter)
    expect(map.wrapS).toBe(ClampToEdgeWrapping)
    expect(map.wrapT).toBe(MirroredRepeatWrapping)

    const saved = await saveModel(object, 'glb')
    const { json, images } = glbPictures(saved)
    expect(images).toEqual([{ mimeType: 'image/png', bytes: png2x2() }])
    expect(json.samplers[json.textures[0].sampler]).toMatchObject({
      magFilter: 9728,
      wrapS: 33071,
      wrapT: 33648,
    })
    // and again: the saved file reads back the same
    const reread = (await loadModel(saved, 'tile.glb')).object
    const again = materialOf(reread).map!
    expect(again.image).toMatchObject({ width: 2, height: 2 })
    expect(glbPictures(await saveModel(reread, 'glb')).images[0]!.bytes).toEqual(png2x2())
  })

  test('a glTF with data: buffers opens in Node', async () => {
    const { object, missing } = await loadModel(texturedGltf(), 'tile.gltf')
    expect(missing).toEqual([])
    const map = materialOf(object).map!
    expect(map.image).toMatchObject({ width: 2, height: 2 })
    expect(glbPictures(await saveModel(object, 'glb')).images[0]!.bytes).toEqual(png2x2())
  })

  test('a JPEG and a WebP picture keep their bytes and type', async () => {
    const jpeg = jpegHeader(3, 5)
    const saved = glbPictures(
      await saveModel((await loadModel(texturedGlb(jpeg, 'image/jpeg'), 'a.glb')).object, 'glb'),
    )
    expect(saved.images).toEqual([{ mimeType: 'image/jpeg', bytes: jpeg }])

    const webp = webpLossless(4, 6)
    const loaded = await loadModel(texturedGlb(webp, 'image/webp'), 'b.glb')
    const out = glbPictures(await saveModel(loaded.object, 'glb'))
    expect(out.images).toEqual([{ mimeType: 'image/webp', bytes: webp }])
    // a WebP picture is only valid glTF through EXT_texture_webp
    expect(out.json.textures[0].extensions.EXT_texture_webp.source).toBe(0)
    expect(out.json.extensionsRequired).toContain('EXT_texture_webp')
  })

  test('a KTX2 picture without a renderer is written back unchanged', async () => {
    const ktx2 = ktx2Header(8, 4)
    const loaded = await loadModel(texturedGlb(ktx2, 'image/ktx2'), 'c.glb')
    expect(loaded.missing).toEqual(['image 0.ktx2'])
    const out = glbPictures(await saveModel(loaded.object, 'glb'))
    expect(out.images).toEqual([{ mimeType: 'image/ktx2', bytes: ktx2 }])
    expect(out.json.textures[0].extensions.KHR_texture_basisu.source).toBe(0)
    expect(out.json.textures[0].source).toBeUndefined()
    expect(out.json.extensionsRequired).toContain('KHR_texture_basisu')
  })

  test('reads picture sizes from PNG, JPEG and WebP headers', () => {
    expect(pictureSize(png2x2())).toEqual({ width: 2, height: 2 })
    expect(pictureSize(jpegHeader(3, 5))).toEqual({ width: 3, height: 5 })
    expect(pictureSize(webpLossless(4, 6))).toEqual({ width: 4, height: 6 })
    expect(pictureSize(ktx2Header(8, 4))).toEqual({ width: 8, height: 4 })
    expect(pictureSize(new Uint8Array([1, 2, 3]))).toEqual({ width: 1, height: 1 })
  })
})

/** a JPEG's start: SOI, an APP0 segment, then a baseline SOF0 with `width` × `height` */
function jpegHeader(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0,
    4,
    0,
    0,
    0xff,
    0xc0,
    0,
    11,
    8,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    1,
    1,
    0x11,
    0,
    0xff,
    0xd9,
  ])
}

/** a lossless WebP's header (VP8L) of `width` × `height` */
function webpLossless(width: number, height: number): Uint8Array {
  const out = new Uint8Array(30)
  const view = new DataView(out.buffer)
  out.set(new TextEncoder().encode('RIFF'), 0)
  view.setUint32(4, 22, true)
  out.set(new TextEncoder().encode('WEBPVP8L'), 8)
  view.setUint32(16, 10, true)
  out[20] = 0x2f
  const bits = (width - 1) | ((height - 1) << 14)
  view.setUint32(21, bits, true)
  return out
}

/** a KTX2 file's header of `width` × `height` (nothing decodes it in these tests) */
function ktx2Header(width: number, height: number): Uint8Array {
  const out = new Uint8Array(32)
  out.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a])
  const view = new DataView(out.buffer)
  view.setUint32(20, width, true)
  view.setUint32(24, height, true)
  return out
}
