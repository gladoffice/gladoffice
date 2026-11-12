// SPDX-License-Identifier: Apache-2.0
/**
 * What a glTF asks for before three.js reads it (docs/spec/viewers.md, 3D model): the
 * outside files it names (never fetched) and the decoders it lists (loaded on use).
 * No three.js here.
 */

/** why a model does not open: `names` are the outside files or the decoders that did not load */
export class ModelError extends Error {
  constructor(
    readonly code: 'outside' | 'decoder' | 'unreadable',
    readonly names: string[] = [],
  ) {
    super(`${code}${names.length ? `: ${names.join(', ')}` : ''}`)
    this.name = 'ModelError'
  }
}

export interface GltfJson {
  buffers?: { uri?: string }[]
  images?: { uri?: string; name?: string }[]
  textures?: { extensions?: { KHR_texture_basisu?: { source?: number } } }[]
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

const DECODERS: Record<string, Decoder> = {
  KHR_draco_mesh_compression: 'Draco',
  KHR_texture_basisu: 'KTX2',
  EXT_meshopt_compression: 'meshopt',
  KHR_meshopt_compression: 'meshopt',
}

/** a decoder `./io` loads on use (decoders.ts) */
export type Decoder = 'Draco' | 'meshopt' | 'KTX2'

/** the decoders the glTF lists (used or required), each once */
export function neededDecoders(json: GltfJson): Decoder[] {
  const names = [...(json.extensionsRequired ?? []), ...(json.extensionsUsed ?? [])]
    .map((x) => DECODERS[x])
    .filter((x): x is Decoder => !!x)
  return [...new Set(names)]
}

/** whether the glTF requires `decoder` (it has no fallback without it) */
export const requires = (json: GltfJson, decoder: Decoder) =>
  (json.extensionsRequired ?? []).some((x) => DECODERS[x] === decoder)

/** the names of the KTX2 pictures the glTF's textures use: name, file or `image <n>.ktx2` */
export function ktx2Pictures(json: GltfJson): string[] {
  const sources = (json.textures ?? [])
    .map((t) => t.extensions?.KHR_texture_basisu?.source)
    .filter((x): x is number => typeof x === 'number')
  return [...new Set(sources)].map((n) => {
    const image = json.images?.[n]
    if (image?.uri && !inside(image.uri)) return image.uri
    return image?.name || `image ${n}.ktx2`
  })
}
