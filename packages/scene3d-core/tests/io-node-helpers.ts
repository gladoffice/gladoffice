// SPDX-License-Identifier: Apache-2.0
/**
 * Textured test models written in code (docs/spec/scene3d.md, Saving and opening, Textures
 * in Node): a 2 × 2 PNG by hand and a one-triangle glTF that uses it as its base colour,
 * as a GLB (the picture in the binary chunk) or as a .gltf with `data:` URIs only.
 */
import { deflateSync } from 'node:zlib'

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (bytes: Uint8Array) => {
  let c = 0xffffffff
  for (const b of bytes) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(new TextEncoder().encode(type), 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** a 2 × 2 RGB PNG: red, green / blue, white */
export function png2x2(): Uint8Array {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, 2)
  view.setUint32(4, 2)
  header.set([8, 2, 0, 0, 0], 8) // 8 bits, RGB, deflate, no filter, not interlaced
  const rows = new Uint8Array([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255])
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', new Uint8Array(deflateSync(rows))),
    chunk('IEND', new Uint8Array()),
  ]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) out.set(p, (at += p.length) - p.length)
  return out
}

const pad4 = (bytes: Uint8Array, fill = 0) => {
  const out = new Uint8Array(4 * Math.ceil(bytes.length / 4)).fill(fill)
  out.set(bytes)
  return out
}

/** one triangle with UVs: positions (36 bytes), then UVs (24 bytes) */
function triangle(): Uint8Array {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
  const uvs = new Float32Array([0, 1, 1, 1, 0, 0])
  const out = new Uint8Array(60)
  out.set(new Uint8Array(positions.buffer), 0)
  out.set(new Uint8Array(uvs.buffer), 36)
  return out
}

/** the glTF JSON of the textured triangle; `image` is the picture's entry */
function texturedJson(image: object, buffer: object) {
  return {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'tile' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }],
    materials: [
      {
        name: 'tiles',
        pbrMetallicRoughness: { baseColorTexture: { index: 0 }, roughnessFactor: 0.7 },
      },
    ],
    // nearest, clamped and mirrored: settings the default sampler does not have
    samplers: [{ magFilter: 9728, minFilter: 9728, wrapS: 33071, wrapT: 33648 }],
    textures: [{ sampler: 0, source: 0 }],
    images: [image],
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
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 24 },
      ...('uri' in image ? [] : [{ buffer: 0, byteOffset: 60, byteLength: -1 }]),
    ],
    buffers: [buffer],
  }
}

/**
 * a GLB of the textured triangle with `picture` (default the 2 × 2 PNG) in its binary chunk;
 * a KTX2 picture is used through KHR_texture_basisu, as glTF asks; a string `picture` is an
 * address outside the file
 */
export function texturedGlb(
  picture: Uint8Array | string = png2x2(),
  mimeType = 'image/png',
): Uint8Array {
  const outside = typeof picture === 'string'
  const json: Record<string, any> = texturedJson(
    outside ? { uri: picture } : { bufferView: 2, mimeType },
    {},
  )
  if (mimeType === 'image/ktx2') {
    json.textures = [{ sampler: 0, extensions: { KHR_texture_basisu: { source: 0 } } }]
    json.extensionsUsed = json.extensionsRequired = ['KHR_texture_basisu']
  }
  if (!outside) json.bufferViews[2]!.byteLength = picture.length
  const bin = pad4(new Uint8Array([...triangle(), ...(outside ? [] : picture)]))
  json.buffers[0] = { byteLength: bin.length }
  return glbOf(json, bin)
}

function glbOf(json: object, bin: Uint8Array): Uint8Array {
  const text = pad4(new TextEncoder().encode(JSON.stringify(json)), 0x20)
  const out = new Uint8Array(28 + text.length + bin.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true) // 'glTF'
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, text.length, true)
  view.setUint32(16, 0x4e4f534a, true) // 'JSON'
  out.set(text, 20)
  view.setUint32(20 + text.length, bin.length, true)
  view.setUint32(24 + text.length, 0x004e4942, true) // 'BIN'
  out.set(bin, 28 + text.length)
  return out
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

/** a .gltf of the textured triangle whose buffer and picture are `data:` URIs */
export function texturedGltf(): Uint8Array {
  const json: Record<string, any> = texturedJson(
    { uri: `data:image/png;base64,${base64(png2x2())}` },
    { byteLength: 60, uri: `data:application/octet-stream;base64,${base64(triangle())}` },
  )
  return new TextEncoder().encode(JSON.stringify(json))
}

/** `texturedGltf` with its JSON changed by `change` */
export function gltfWith(change: (json: Record<string, any>) => unknown): Uint8Array {
  const json = JSON.parse(new TextDecoder().decode(texturedGltf()))
  change(json)
  return new TextEncoder().encode(JSON.stringify(json))
}

/** `texturedGlb` with its JSON changed by `change` */
export function glbWith(change: (json: Record<string, any>) => unknown): Uint8Array {
  const glb = texturedGlb()
  const { json } = glbPictures(glb)
  change(json)
  return glbOf(json, glb.slice(-json.buffers[0].byteLength))
}

interface GlbImage {
  mimeType?: string
  bytes: Uint8Array
}

/** a GLB's JSON and the bytes of each of its embedded pictures */
export function glbPictures(glb: Uint8Array): { json: any; images: GlbImage[] } {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
  const jsonLength = view.getUint32(12, true)
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength)))
  const bin = glb.subarray(28 + jsonLength)
  const images = ((json.images ?? []) as { bufferView?: number; mimeType?: string }[]).flatMap(
    (image) => {
      if (image.bufferView === undefined) return []
      const bv = json.bufferViews[image.bufferView]
      const at = bv.byteOffset ?? 0
      return [{ mimeType: image.mimeType, bytes: bin.slice(at, at + bv.byteLength) }]
    },
  )
  return { json, images }
}
