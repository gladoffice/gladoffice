// SPDX-License-Identifier: Apache-2.0
// The model library's GLB packer (docs/spec/scene3d.md, Model library).
import assert from 'node:assert/strict'
import test from 'node:test'
import { measureGlb, packGlb, parseGlb, pictureSize, scaleGltf } from '../lib/glb.mjs'

// a 2 × 3 PNG: only the header is read
const png = Buffer.alloc(33)
png.writeUInt32BE(0x89504e47, 0)
png.writeUInt32BE(2, 16)
png.writeUInt32BE(3, 20)

/** one triangle, moved by its node, with an external .bin and picture */
function triangleGltf() {
  const positions = Buffer.alloc(36)
  ;[0, 0, 0, 1, 0, 0, 0, 2, 0].forEach((v, i) => positions.writeFloatLE(v, i * 4))
  return {
    json: {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, translation: [5, 0, 0], scale: [2, 1, 1] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
      materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
      textures: [{ source: 0 }],
      images: [{ uri: 'Textures/color%20map.png' }],
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          count: 3,
          type: 'VEC3',
          min: [0, 0, 0],
          max: [1, 2, 0],
        },
      ],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
      buffers: [{ uri: 'tri.bin', byteLength: 36 }],
    },
    files: { 'tri.bin': positions, 'Textures/color map.png': png },
  }
}

test('packs a glTF with external files into one GLB and measures it', () => {
  const { json, files } = triangleGltf()
  const glb = packGlb({ json, resolve: (uri) => files[uri] ?? null })
  const parsed = parseGlb(glb)
  assert.equal(parsed.json.buffers.length, 1)
  assert.equal(parsed.json.buffers[0].uri, undefined)
  assert.equal(parsed.json.images[0].uri, undefined)
  assert.equal(parsed.json.images[0].mimeType, 'image/png')
  assert.equal(parsed.bin.length % 4, 0)
  const measured = measureGlb(glb)
  assert.equal(measured.triangles, 1)
  assert.deepEqual(measured.size, [2, 2, 0])
  assert.deepEqual(measured.pictures, [{ mime: 'image/png', size: [2, 3] }])
  // packing a packed GLB again gives the same bytes
  const again = parseGlb(glb)
  assert.deepEqual(packGlb({ json: again.json, bin: again.bin, resolve: () => null }), glb)
})

test('refuses compressed meshes and missing files', () => {
  const { json, files } = triangleGltf()
  assert.throws(
    () =>
      packGlb({
        json: { ...json, extensionsUsed: ['KHR_draco_mesh_compression'] },
        resolve: () => null,
      }),
    /draco/,
  )
  assert.throws(
    () => packGlb({ json, resolve: (uri) => (uri === 'tri.bin' ? files[uri] : null) }),
    /missing picture/,
  )
})

test('reads picture sizes from PNG, JPEG and WebP headers', () => {
  assert.deepEqual(pictureSize(png), [2, 3])
  const jpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 64, 0, 128, 3, 0, 0, 0, 0, 0, 0, 0,
  ])
  assert.deepEqual(pictureSize(jpeg), [128, 64])
  const webp = Buffer.alloc(30)
  webp.write('RIFF', 0)
  webp.write('WEBPVP8X', 8)
  webp.writeUIntLE(1023, 24, 3)
  webp.writeUIntLE(511, 27, 3)
  assert.deepEqual(pictureSize(webp), [1024, 512])
})

test('scales a model under one new root node, keeping node indices', () => {
  const { json, files } = triangleGltf()
  const scaled = scaleGltf(json, 2)
  assert.equal(scaled.nodes.length, 2)
  assert.deepEqual(scaled.scenes[0].nodes, [1])
  assert.deepEqual(scaled.nodes[1].children, [0])
  const glb = packGlb({ json: scaled, resolve: (uri) => files[uri] ?? null })
  assert.deepEqual(measureGlb(glb).size, [4, 4, 0])
  assert.equal(scaleGltf(json, 1), json)
})
