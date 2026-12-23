// SPDX-License-Identifier: Apache-2.0
/**
 * Reading a model (docs/spec/viewers.md, 3D model) with three.js's own loaders, from the
 * file's bytes. Nothing the file names outside itself is fetched: a glTF's outside buffers
 * stop it with their names, its outside pictures are left blank and named, and an OBJ's
 * material library is named and not read. The decoders a glTF lists load on use
 * (decoders.ts).
 */
import {
  DoubleSide,
  Group,
  LoadingManager,
  Mesh,
  MeshStandardMaterial,
  Texture,
  type AnimationClip,
  type Object3D,
  type WebGLRenderer,
} from 'three'
import { GLTFLoader, type GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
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
import { filePicture, pictureTexture, readPictures } from './pictures'
import { leaveOutExtensions, restOf, type ModelRest } from './rest'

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

/** the surface of a model without materials (STL): a neutral grey, lit from both sides */
const plain = () =>
  new MeshStandardMaterial({ color: 0xb0b0b0, roughness: 0.6, metalness: 0, side: DoubleSide })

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
  if (!withinLimits(bytes, ext)) throw new ModelError('unreadable')
  const buffer = bytes.slice().buffer
  try {
    if (ext === 'stl') {
      const geometry = new STLLoader().parse(buffer)
      const material = plain()
      if (geometry.hasAttribute('color')) material.vertexColors = true
      return {
        object: new Group().add(new Mesh(geometry, material)),
        missing: [],
        animations: [],
      }
    }
    if (ext === 'obj') {
      const text = new TextDecoder().decode(bytes)
      const object = new OBJLoader().parse(text)
      // nothing read from bytes with no OBJ statement: not an OBJ (viewers.md, The viewer frame)
      if (!object.children.length && !OBJ_STATEMENT.test(text)) throw new Error('Not an OBJ')
      const missing = [...text.matchAll(/^\s*mtllib\s+(.+?)\s*$/gm)].map((m) => m[1]!)
      return { object, missing, animations: [] }
    }
  } catch {
    throw new ModelError('unreadable')
  }
  return loadGltf(bytes, buffer, options)
}

/** a line an OBJ file may hold: a statement three's reader knows, or a comment */
const OBJ_STATEMENT = /^[ \t]*(?:#|(?:v|vt|vn|vp|f|l|p|o|g|s|usemtl|mtllib)[ \t])/m

/** triangles a text model (OBJ, ASCII STL) may have: three's readers hold them as plain
 * numbers first, and 3 million took over 2 GB (security review 2026-11-13) */
const MAX_TEXT_TRIANGLES = 1_000_000
/** nodes a glTF may have: the scene document's own limit (LIMITS.nodes) */
const MAX_MODEL_NODES = 10_000

/**
 * Whether a model file is small enough to hand to three.js, judged without reading it: an
 * OBJ's faces and an ASCII STL's facets counted, a glTF's nodes counted from its JSON.
 */
function withinLimits(bytes: Uint8Array, ext: string | undefined): boolean {
  if (ext === 'obj' || (ext === 'stl' && !binaryStl(bytes))) {
    const text = new TextDecoder().decode(bytes)
    let triangles = 0
    if (ext === 'obj') {
      for (const m of text.matchAll(/^[ \t]*f[ \t]+(.*)$/gm)) {
        triangles += Math.max(1, m[1]!.trim().split(/\s+/).length - 2)
        if (triangles > MAX_TEXT_TRIANGLES) return false
      }
    } else {
      for (const _ of text.matchAll(/\bfacet\b/g))
        if (++triangles > MAX_TEXT_TRIANGLES) return false
    }
    return true
  }
  if (ext === 'stl') return true
  try {
    const nodes = (gltfJson(bytes) as { nodes?: unknown }).nodes
    return !Array.isArray(nodes) || nodes.length <= MAX_MODEL_NODES
  } catch {
    // three's reader says why it cannot read it
    return true
  }
}

/** a binary STL: its triangle count matches its length */
const binaryStl = (bytes: Uint8Array) =>
  bytes.length >= 84 &&
  84 + 50 * new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true) ===
    bytes.length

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
