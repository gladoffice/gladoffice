// SPDX-License-Identifier: Apache-2.0
/**
 * Reading a model (docs/spec/viewers.md, 3D model) with three.js's own loaders, from the
 * file's bytes. Nothing the file names outside itself is fetched: a glTF's outside buffers
 * stop it with their names, its outside pictures are left blank and named, and an OBJ's
 * material library is named and not read. The decoders a glTF lists load on use
 * (decoders.ts).
 */
import {
  LoadingManager,
  Texture,
  type AnimationClip,
  type Object3D,
  type WebGLRenderer,
} from 'three'
import { GLTFLoader, type GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {
  ModelError,
  dataBytes,
  type GltfJson,
  gltfJson,
  inlineAsGlb,
  inside,
  ktx2Pictures,
  neededDecoders,
  outsideFiles,
  requires,
} from './gltf'
import { readObj } from './obj'
import { filePicture, pictureTexture, readPictures } from './pictures'
import { leaveOutExtensions, restOf, type ModelRest } from './rest'
import { readStl } from './stl'

export interface LoadedModel {
  object: Object3D
  /** outside files the model names, not loaded */
  missing: string[]
  /** the file's animations (glTF; none for OBJ and STL), tracks naming nodes by name */
  animations: AnimationClip[]
  /** what a glTF holds beside `object` */
  rest?: ModelRest
}

/** a transparent 1 × 1 PNG, in place of a picture the model names outside itself */
const BLANK =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

export interface LoadOptions {
  /** the view's renderer, for KTX2 textures; without it they are left blank and named */
  renderer?: WebGLRenderer
  /**
   * the model is saved as the file it was read from: its outside pictures, blank here, are
   * written as the addresses the file has. A model that goes elsewhere never carries them.
   */
  keepOutside?: boolean
}

export async function loadModel(
  bytes: Uint8Array,
  name: string,
  options: LoadOptions = {},
): Promise<LoadedModel> {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase()
  try {
    if (ext === 'stl') return { ...readStl(bytes), animations: [] }
    if (ext === 'obj') return { ...readObj(bytes), animations: [] }
  } catch {
    throw new ModelError('unreadable')
  }
  if (!withinLimits(bytes)) throw new ModelError('unreadable')
  return loadGltf(bytes, bytes.slice().buffer, options)
}

/** nodes a glTF may have: the scene document's own limit (LIMITS.nodes) */
const MAX_MODEL_NODES = 10_000

/** Whether a glTF is small enough to hand to three.js: its nodes counted from its JSON. */
function withinLimits(bytes: Uint8Array): boolean {
  try {
    const nodes = (gltfJson(bytes) as { nodes?: unknown }).nodes
    return !Array.isArray(nodes) || nodes.length <= MAX_MODEL_NODES
  } catch {
    // three's reader says why it cannot read it
    return true
  }
}

/**
 * in place of three's KTX2 reader where nothing transcodes: each KTX2 texture blank, its
 * picture kept as bytes when it is inside the file (written back unchanged, pictures.ts)
 */
const blankKtx2 = (keepOutside: boolean) => (parser: GLTFParser) => ({
  name: 'KHR_texture_basisu',
  loadTexture(index: number) {
    const json = parser.json as GltfJson
    const source = json.textures?.[index]?.extensions?.KHR_texture_basisu?.source
    if (source === undefined) return null
    return filePicture(parser, source, keepOutside).then((picture) => {
      const texture = picture
        ? pictureTexture({ ...picture, mimeType: 'image/ktx2' })
        : new Texture()
      texture.flipY = false
      parser.associations.set(texture, { textures: index })
      return texture
    })
  },
})

async function loadGltf(
  bytes: Uint8Array,
  buffer: ArrayBuffer,
  options: LoadOptions,
): Promise<LoadedModel> {
  const json = gltfJson(bytes)
  const outside = outsideFiles(json)
  // without its buffers there is no geometry: say which files the model needs
  if (json.buffers?.some((b) => b.uri && !inside(b.uri))) throw new ModelError('outside', outside)
  const missing: string[] = []
  const blobs: string[] = []
  const manager = new LoadingManager()
  // every URL the loader would still request: only data: and blob: parts pass, and a data:
  // one is read through a blob: URL, since the web CSP keeps data: out of connect-src
  manager.setURLModifier((url) => {
    if (/^blob:/i.test(url)) return url
    if (!inside(url) && !missing.includes(url)) missing.push(url)
    const data = (inside(url) && dataBytes(url)) || dataBytes(BLANK)!
    const blob = URL.createObjectURL(new Blob([data.bytes as BlobPart], { type: data.type }))
    blobs.push(blob)
    return blob
  })
  const { renderer, keepOutside = false } = options
  let notKept: string[] = []
  const loader = new GLTFLoader(manager).register(readPictures(keepOutside)).register((parser) => {
    notKept = leaveOutExtensions(parser.json as GltfJson)
    return { name: 'gladoffice_rest' }
  })
  // KTX2 is transcoded for a renderer; without one its pictures are left blank and named
  const names = neededDecoders(json).filter((decoder) => decoder !== 'KTX2' || renderer)
  if (!renderer && requires(json, 'KTX2')) {
    loader.register(blankKtx2(keepOutside))
    missing.push(...ktx2Pictures(json))
  }
  const dispose = names.length
    ? await (await import('./decoders')).useDecoders(loader, names, renderer)
    : null
  // the file's own data: parts as one GLB, read without a fetch (gltf.ts, inlineAsGlb)
  const packed = inlineAsGlb(bytes)
  try {
    const gltf = await loader.parseAsync(packed ? packed.slice().buffer : buffer, '')
    return {
      object: gltf.scene,
      missing: outside.length ? outside : missing,
      animations: gltf.animations,
      rest: restOf(gltf, json, notKept),
    }
  } catch {
    throw new ModelError('unreadable')
  } finally {
    dispose?.()
    for (const blob of blobs) URL.revokeObjectURL(blob)
  }
}
