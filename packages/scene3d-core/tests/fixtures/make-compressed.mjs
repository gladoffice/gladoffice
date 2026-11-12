// SPDX-License-Identifier: Apache-2.0
/**
 * Writes the compressed test models next to this script (docs/spec/scene3d.md, Saving and
 * opening): the same 1 × 2 × 3 box (8 corners, 12 triangles) as a Draco-compressed GLB and
 * as a meshopt-compressed GLB. Run with `node packages/scene3d-core/tests/fixtures/make-compressed.mjs`.
 *
 * meshopt: meshoptimizer's own encoder (installed with @types/three). Draco: no encoder is
 * installed, so the bitstream is written here in Draco's simplest form, a sequential mesh
 * (bitstream 2.2) with uncompressed connectivity and the positions as raw float32 values,
 * which every Draco decoder reads.
 */
import { writeFileSync } from 'node:fs'
import { MeshoptEncoder } from 'meshoptimizer'

const here = new URL('./', import.meta.url)

/** the box's corners and triangles (counter-clockwise from outside) */
const POSITIONS = new Float32Array(
  [
    [-0.5, -1, -1.5],
    [0.5, -1, -1.5],
    [0.5, 1, -1.5],
    [-0.5, 1, -1.5],
    [-0.5, -1, 1.5],
    [0.5, -1, 1.5],
    [0.5, 1, 1.5],
    [-0.5, 1, 1.5],
  ].flat(),
)
const INDICES = new Uint16Array(
  [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [3, 7, 6],
    [3, 6, 2],
    [0, 4, 7],
    [0, 7, 3],
    [1, 2, 6],
    [1, 6, 5],
  ].flat(),
)
const position = {
  componentType: 5126,
  type: 'VEC3',
  count: 8,
  min: [-0.5, -1, -1.5],
  max: [0.5, 1, 1.5],
}
const indices = { componentType: 5123, type: 'SCALAR', count: 36 }

const pad4 = (n) => (n + 3) & ~3

/** a GLB of `json` with `bin` as its one buffer */
function glb(json, bin) {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const jsonLength = pad4(text.length)
  const binLength = pad4(bin.length)
  const out = new Uint8Array(12 + 8 + jsonLength + 8 + binLength)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true) // 'glTF'
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, jsonLength, true)
  view.setUint32(16, 0x4e4f534a, true) // 'JSON'
  out.fill(0x20, 20, 20 + jsonLength)
  out.set(text, 20)
  view.setUint32(20 + jsonLength, binLength, true)
  view.setUint32(24 + jsonLength, 0x004e4942, true) // 'BIN'
  out.set(bin, 28 + jsonLength)
  return out
}

/** Draco: a sequential triangular mesh, raw connectivity, raw float32 positions */
function dracoBox() {
  const bytes = [...new TextEncoder().encode('DRACO')]
  bytes.push(2, 2) // bitstream version 2.2
  bytes.push(1) // encoder type: triangular mesh
  bytes.push(0) // method: sequential
  bytes.push(0, 0) // flags: no metadata
  bytes.push(12, 8) // faces, points (varints)
  bytes.push(1) // connectivity: uncompressed, one byte per index (under 256 points)
  bytes.push(...INDICES)
  bytes.push(1) // one attributes decoder
  bytes.push(1) // with one attribute (varint)
  bytes.push(0, 9, 3, 0) // POSITION, float32, 3 components, not normalized
  bytes.push(0) // unique id 0 (varint)
  bytes.push(0) // sequential decoder: generic (raw values)
  bytes.push(...new Uint8Array(POSITIONS.buffer))
  return new Uint8Array(bytes)
}

function writeDraco() {
  const draco = dracoBox()
  const json = {
    asset: { version: '2.0', generator: 'GladOffice test fixture' },
    extensionsUsed: ['KHR_draco_mesh_compression'],
    extensionsRequired: ['KHR_draco_mesh_compression'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'box' }],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0 },
            indices: 1,
            extensions: {
              KHR_draco_mesh_compression: { bufferView: 0, attributes: { POSITION: 0 } },
            },
          },
        ],
      },
    ],
    accessors: [position, indices],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: draco.length }],
    buffers: [{ byteLength: pad4(draco.length) }],
  }
  writeFileSync(new URL('box-draco.glb', here), glb(json, draco))
}

async function writeMeshopt() {
  await MeshoptEncoder.ready
  const vertices = MeshoptEncoder.encodeGltfBuffer(
    new Uint8Array(POSITIONS.buffer),
    8,
    12,
    'ATTRIBUTES',
  )
  const triangles = MeshoptEncoder.encodeGltfBuffer(
    new Uint8Array(INDICES.buffer),
    36,
    2,
    'TRIANGLES',
  )
  const at = pad4(vertices.length)
  const bin = new Uint8Array(at + triangles.length)
  bin.set(vertices)
  bin.set(triangles, at)
  const json = {
    asset: { version: '2.0', generator: 'GladOffice test fixture' },
    extensionsUsed: ['EXT_meshopt_compression'],
    extensionsRequired: ['EXT_meshopt_compression'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'box' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { ...position, bufferView: 0 },
      { ...indices, bufferView: 1 },
    ],
    bufferViews: [
      {
        buffer: 1,
        byteOffset: 0,
        byteLength: 96,
        byteStride: 12,
        target: 34962,
        extensions: {
          EXT_meshopt_compression: {
            buffer: 0,
            byteOffset: 0,
            byteLength: vertices.length,
            byteStride: 12,
            count: 8,
            mode: 'ATTRIBUTES',
          },
        },
      },
      {
        buffer: 1,
        byteOffset: 96,
        byteLength: 72,
        target: 34963,
        extensions: {
          EXT_meshopt_compression: {
            buffer: 0,
            byteOffset: at,
            byteLength: triangles.length,
            byteStride: 2,
            count: 36,
            mode: 'TRIANGLES',
          },
        },
      },
    ],
    buffers: [
      { byteLength: pad4(bin.length) },
      { byteLength: 168, extensions: { EXT_meshopt_compression: { fallback: true } } },
    ],
  }
  writeFileSync(new URL('box-meshopt.glb', here), glb(json, bin))
}

writeDraco()
await writeMeshopt()
