// SPDX-License-Identifier: Apache-2.0
/**
 * What a glTF asks for before three.js reads it (docs/spec/viewers.md, 3D model): the
 * outside files it names (never fetched) and the decoders it needs that are not included.
 * No three.js here.
 */

/** why a model does not open: `names` are the outside files or the decoders */
export class ModelError extends Error {
  constructor(
    readonly code: 'outside' | 'decoder' | 'unreadable',
    readonly names: string[] = [],
  ) {
    super(`${code}${names.length ? `: ${names.join(', ')}` : ''}`)
    this.name = 'ModelError'
  }
}

interface GltfJson {
  buffers?: { uri?: string; byteLength?: number }[]
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number }[]
  images?: { uri?: string; bufferView?: number; mimeType?: string }[]
  extensionsRequired?: string[]
  extensionsUsed?: string[]
}

/** a URI the viewer reads itself (inside the file); anything else would be a request */
export const inside = (uri: string) => /^(data|blob):/i.test(uri)

/** the glTF's JSON, from a .gltf or from a .glb's first chunk */
export function gltfJson(bytes: Uint8Array): GltfJson {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const glb = bytes.length >= 20 && view.getUint32(0, true) === 0x46546c67 // 'glTF'
  const text = glb
    ? new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true)))
    : new TextDecoder().decode(bytes)
  try {
    return JSON.parse(text) as GltfJson
  } catch {
    throw new ModelError('unreadable')
  }
}

/** the outside files a glTF names: buffers first, then images */
export function outsideFiles(json: GltfJson): string[] {
  const uris = [...(json.buffers ?? []), ...(json.images ?? [])].map((x) => x.uri)
  return uris.filter((uri): uri is string => !!uri && !inside(uri))
}

const DECODERS: Record<string, string> = {
  KHR_draco_mesh_compression: 'Draco',
  KHR_texture_basisu: 'KTX2',
  EXT_meshopt_compression: 'meshopt',
  KHR_meshopt_compression: 'meshopt',
}

/** the decoders the glTF requires that the viewer does not include */
export function missingDecoders(json: GltfJson): string[] {
  const names = (json.extensionsRequired ?? [])
    .map((x) => DECODERS[x])
    .filter((x): x is string => !!x)
  return [...new Set(names)]
}

/** a data: URL's type and bytes; null when it cannot be read */
function dataBytes(uri: string): { type: string; bytes: Uint8Array } | null {
  const match = /^data:([^,]*?)(;base64)?,(.*)$/is.exec(uri)
  if (!match) return null
  try {
    const text = match[2] ? atob(match[3]!) : decodeURIComponent(match[3]!)
    return {
      type: match[1]!.split(';')[0] || 'application/octet-stream',
      bytes: Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff),
    }
  } catch {
    return null
  }
}

const pad4 = (n: number) => (n + 3) & ~3

/**
 * A .gltf whose buffers and pictures are inside it as data: URLs, repacked as a GLB: one
 * binary chunk holds them all, so three.js reads them without a fetch. The web CSP keeps
 * data: out of connect-src (docs/spec/viewers.md, 3D model). Null for a GLB, or when
 * nothing is inline or a buffer is not readable as data:.
 */
export function inlineAsGlb(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length >= 4 && view.getUint32(0, true) === 0x46546c67) return null
  const json = gltfJson(bytes)
  const buffers = json.buffers ?? []
  const images = json.images ?? []
  const inline = (uri?: string) => !!uri && /^data:/i.test(uri)
  if (!buffers.some((b) => inline(b.uri)) && !images.some((i) => inline(i.uri))) return null
  const parts: { at: number; part: Uint8Array }[] = []
  let length = 0
  const append = (part: Uint8Array) => {
    const at = length
    parts.push({ at, part })
    length = pad4(length + part.length)
    return at
  }
  const base: number[] = []
  for (const buffer of buffers) {
    const data = buffer.uri ? dataBytes(buffer.uri) : null
    if (!data) return null
    base.push(append(data.bytes))
  }
  const views = (json.bufferViews ?? []).map((v) => ({
    ...v,
    buffer: 0,
    byteOffset: (v.byteOffset ?? 0) + base[v.buffer]!,
  }))
  const pictures = images.map((image) => {
    const data = inline(image.uri) ? dataBytes(image.uri!) : null
    if (!data) return image
    views.push({ buffer: 0, byteOffset: append(data.bytes), byteLength: data.bytes.length })
    const { uri: _uri, ...rest } = image
    return { ...rest, bufferView: views.length - 1, mimeType: image.mimeType ?? data.type }
  })
  const packed = { ...json, buffers: [{ byteLength: length }], bufferViews: views }
  if (json.images) packed.images = pictures
  const text = new TextEncoder().encode(JSON.stringify(packed))
  const jsonLength = pad4(text.length)
  const glb = new Uint8Array(12 + 8 + jsonLength + 8 + length)
  const out = new DataView(glb.buffer)
  out.setUint32(0, 0x46546c67, true)
  out.setUint32(4, 2, true)
  out.setUint32(8, glb.length, true)
  out.setUint32(12, jsonLength, true)
  out.setUint32(16, 0x4e4f534a, true) // JSON
  glb.fill(0x20, 20, 20 + jsonLength)
  glb.set(text, 20)
  out.setUint32(20 + jsonLength, length, true)
  out.setUint32(24 + jsonLength, 0x004e4942, true) // BIN
  for (const { at, part } of parts) glb.set(part, 28 + jsonLength + at)
  return glb
}
