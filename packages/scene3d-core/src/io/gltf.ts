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
  buffers?: { uri?: string }[]
  images?: { uri?: string }[]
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
