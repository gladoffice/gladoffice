// SPDX-License-Identifier: Apache-2.0
/**
 * Our own glTF 2.0 packer for the model library (docs/spec/scene3d.md, Model library):
 * a GLB or a glTF with its .bin and pictures becomes one self-contained GLB (one buffer,
 * every picture in it), and is measured: triangles, bounding box, picture sizes. No
 * dependency; nothing is decoded but picture headers.
 */

const MAGIC = 0x46546c67 // 'glTF'
const JSON_CHUNK = 0x4e4f534a
const BIN_CHUNK = 0x004e4942
/** extensions that need a decoder the editor does not ship in phase 1 */
const REFUSED = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu']

const pad4 = (n) => (n + 3) & ~3

/** { json, bin } of a GLB file; bin is null when it has no BIN chunk. */
export function parseGlb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== MAGIC) throw new Error('not a GLB file')
  if (view.getUint32(4, true) !== 2) throw new Error('not glTF 2.0')
  let at = 12
  let json = null
  let bin = null
  while (at + 8 <= bytes.length) {
    const length = view.getUint32(at, true)
    const type = view.getUint32(at + 4, true)
    const chunk = bytes.subarray(at + 8, at + 8 + length)
    if (type === JSON_CHUNK) json = JSON.parse(Buffer.from(chunk).toString('utf8'))
    else if (type === BIN_CHUNK && !bin) bin = Buffer.from(chunk)
    at += 8 + length
  }
  if (!json) throw new Error('GLB without JSON')
  return { json, bin }
}

/** A GLB file of `json` and one binary buffer. */
export function writeGlb(json, bin) {
  const text = Buffer.from(JSON.stringify(json), 'utf8')
  const jsonLength = pad4(text.length)
  const binLength = bin?.length ? pad4(bin.length) : 0
  const total = 12 + 8 + jsonLength + (binLength ? 8 + binLength : 0)
  const out = Buffer.alloc(total)
  out.writeUInt32LE(MAGIC, 0)
  out.writeUInt32LE(2, 4)
  out.writeUInt32LE(total, 8)
  out.writeUInt32LE(jsonLength, 12)
  out.writeUInt32LE(JSON_CHUNK, 16)
  text.copy(out, 20)
  out.fill(0x20, 20 + text.length, 20 + jsonLength)
  if (binLength) {
    const at = 20 + jsonLength
    out.writeUInt32LE(binLength, at)
    out.writeUInt32LE(BIN_CHUNK, at + 4)
    bin.copy(out, at + 8)
  }
  return out
}

function dataUri(uri) {
  const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(uri)
  if (!match) return null
  return {
    mime: match[1],
    bytes: match[2] ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3])),
  }
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }

/** The MIME type of picture bytes, from their signature. */
export function pictureType(bytes) {
  if (bytes.length > 8 && bytes.readUInt32BE(0) === 0x89504e47) return 'image/png'
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  if (
    bytes.length > 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp'
  return null
}

/** [width, height] of a PNG, JPEG or WebP picture from its header, or null. */
export function pictureSize(bytes) {
  const type = pictureType(bytes)
  if (type === 'image/png') return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
  if (type === 'image/jpeg') {
    let at = 2
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) {
        at++
        continue
      }
      const marker = bytes[at + 1]
      const length = bytes.readUInt16BE(at + 2)
      // start of frame, any kind but DHT (c4), JPG (c8) and DAC (cc)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)]
      at += 2 + length
    }
    return null
  }
  if (type === 'image/webp') {
    const chunk = bytes.toString('ascii', 12, 16)
    if (chunk === 'VP8 ') return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff]
    if (chunk === 'VP8L') {
      const bits = bytes.readUInt32LE(21)
      return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]
    }
    if (chunk === 'VP8X') return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1]
  }
  return null
}

/**
 * Packs a glTF into one self-contained GLB. `json` is the glTF (from a .gltf file or a
 * GLB), `bin` the GLB's own BIN chunk if any, `resolve(uri)` returns the bytes of an
 * external file named relative to the model (a Buffer, or null when missing). Only
 * buffer views and pictures are copied; every view keeps 4-byte alignment.
 */
export function packGlb({ json, bin = null, resolve }) {
  const gltf = structuredClone(json)
  for (const name of [...(gltf.extensionsUsed ?? []), ...(gltf.extensionsRequired ?? [])])
    if (REFUSED.includes(name)) throw new Error(`uses ${name}`)
  const buffers = (gltf.buffers ?? []).map((buffer, index) => {
    if (buffer.uri == null) {
      if (index !== 0 || !bin) throw new Error(`buffer ${index} has no data`)
      return bin
    }
    const inline = dataUri(buffer.uri)
    if (inline) return inline.bytes
    const bytes = resolve(decodeURIComponent(buffer.uri))
    if (!bytes) throw new Error(`missing ${buffer.uri}`)
    return bytes
  })
  const parts = []
  let length = 0
  const append = (bytes) => {
    const offset = length
    parts.push(bytes)
    length += bytes.length
    const gap = pad4(length) - length
    if (gap) {
      parts.push(Buffer.alloc(gap))
      length += gap
    }
    return offset
  }
  for (const view of gltf.bufferViews ?? []) {
    const source = buffers[view.buffer]
    const start = view.byteOffset ?? 0
    const bytes = source.subarray(start, start + view.byteLength)
    if (bytes.length !== view.byteLength) throw new Error('a buffer view runs past its buffer')
    view.buffer = 0
    view.byteOffset = append(bytes)
  }
  for (const [index, image] of (gltf.images ?? []).entries()) {
    if (image.uri == null) continue
    const inline = dataUri(image.uri)
    const bytes = inline ? inline.bytes : resolve(decodeURIComponent(image.uri))
    if (!bytes) throw new Error(`missing picture ${image.uri}`)
    const mime =
      pictureType(bytes) ?? MIME[image.uri.split('.').pop()?.toLowerCase()] ?? inline?.mime
    if (!mime) throw new Error(`picture ${index}: unknown type`)
    gltf.bufferViews ??= []
    gltf.bufferViews.push({ buffer: 0, byteOffset: append(bytes), byteLength: bytes.length })
    delete image.uri
    image.bufferView = gltf.bufferViews.length - 1
    image.mimeType = mime
  }
  const packed = Buffer.concat(parts, length)
  gltf.buffers = length ? [{ byteLength: length }] : []
  if (!length) delete gltf.buffers
  return writeGlb(gltf, length ? packed : null)
}

/**
 * The glTF with every scene's roots under one new node scaled by `factor` (a kit drawn at
 * toy scale brought near real size). Node indices stay, so animations and skins still
 * point at their nodes.
 */
export function scaleGltf(json, factor) {
  if (factor === 1) return json
  const gltf = structuredClone(json)
  gltf.nodes ??= []
  for (const scene of gltf.scenes ?? []) {
    gltf.nodes.push({ name: 'scale', scale: [factor, factor, factor], children: scene.nodes ?? [] })
    scene.nodes = [gltf.nodes.length - 1]
  }
  return gltf
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

function multiply(a, b) {
  const out = new Array(16).fill(0)
  for (let col = 0; col < 4; col++)
    for (let row = 0; row < 4; row++)
      for (let k = 0; k < 4; k++) out[col * 4 + row] += a[k * 4 + row] * b[col * 4 + k]
  return out
}

function localMatrix(node) {
  if (node.matrix) return node.matrix
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1]
  const [sx, sy, sz] = node.scale ?? [1, 1, 1]
  const [tx, ty, tz] = node.translation ?? [0, 0, 0]
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ]
}

const TRIANGLES = (mode, count) =>
  mode === undefined || mode === 4
    ? Math.floor(count / 3)
    : mode === 5 || mode === 6
      ? Math.max(0, count - 2)
      : 0

/**
 * Measures a GLB: triangles drawn by the default scene (a mesh used twice counts twice),
 * the bounding box size [x, y, z] from the position accessors' min and max through the
 * node transforms (in glTF units, metres), and every picture's size.
 */
export function measureGlb(bytes) {
  const { json, bin } = parseGlb(bytes)
  const accessors = json.accessors ?? []
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  let triangles = 0
  const visit = (index, parent) => {
    const node = json.nodes[index]
    const world = multiply(parent, localMatrix(node))
    const mesh = node.mesh != null ? json.meshes[node.mesh] : null
    for (const primitive of mesh?.primitives ?? []) {
      const position = accessors[primitive.attributes.POSITION]
      const count = primitive.indices != null ? accessors[primitive.indices].count : position.count
      triangles += TRIANGLES(primitive.mode, count)
      if (!position.min || !position.max) throw new Error('a position accessor without min and max')
      for (let corner = 0; corner < 8; corner++) {
        const p = [0, 1, 2].map((axis) =>
          corner & (1 << axis) ? position.max[axis] : position.min[axis],
        )
        for (let axis = 0; axis < 3; axis++) {
          const v =
            world[axis] * p[0] + world[4 + axis] * p[1] + world[8 + axis] * p[2] + world[12 + axis]
          min[axis] = Math.min(min[axis], v)
          max[axis] = Math.max(max[axis], v)
        }
      }
    }
    for (const child of node.children ?? []) visit(child, world)
  }
  const scene = json.scenes?.[json.scene ?? 0]
  for (const root of scene?.nodes ?? []) visit(root, IDENTITY)
  const pictures = (json.images ?? []).map((image) => {
    const view = json.bufferViews[image.bufferView]
    const data = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)
    return { mime: image.mimeType, size: pictureSize(data) }
  })
  const round = (n) => Math.round(n * 1000) / 1000
  const size = Number.isFinite(min[0]) ? [0, 1, 2].map((a) => round(max[a] - min[a])) : [0, 0, 0]
  return { triangles, size, pictures }
}
