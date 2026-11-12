// SPDX-License-Identifier: Apache-2.0
/**
 * Reading a model (docs/spec/viewers.md, 3D model) with three.js's own loaders, from the
 * file's bytes. Nothing the file names outside itself is fetched: a glTF's outside buffers
 * stop it with their names, its outside pictures are left blank and named, and an OBJ's
 * material library is named and not read.
 */
import {
  DoubleSide,
  Group,
  LoadingManager,
  Mesh,
  MeshStandardMaterial,
  type AnimationClip,
  type Object3D,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { ModelError, gltfJson, inside, missingDecoders, outsideFiles } from './gltf'

export interface LoadedModel {
  object: Object3D
  /** outside files the model names, not loaded */
  missing: string[]
  /** the file's animations (glTF; none for OBJ and STL), tracks naming nodes by name */
  animations: AnimationClip[]
}

/** a transparent 1 × 1 PNG, in place of a picture the model names outside itself */
const BLANK =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

/** the surface of a model without materials (STL): a neutral grey, lit from both sides */
const plain = () =>
  new MeshStandardMaterial({ color: 0xb0b0b0, roughness: 0.6, metalness: 0, side: DoubleSide })

export async function loadModel(bytes: Uint8Array, name: string): Promise<LoadedModel> {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase()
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
      const missing = [...text.matchAll(/^\s*mtllib\s+(.+?)\s*$/gm)].map((m) => m[1]!)
      return { object, missing, animations: [] }
    }
  } catch {
    throw new ModelError('unreadable')
  }
  return loadGltf(bytes, buffer)
}

async function loadGltf(bytes: Uint8Array, buffer: ArrayBuffer): Promise<LoadedModel> {
  const json = gltfJson(bytes)
  const decoders = missingDecoders(json)
  if (decoders.length) throw new ModelError('decoder', decoders)
  const outside = outsideFiles(json)
  // without its buffers there is no geometry: say which files the model needs
  if (json.buffers?.some((b) => b.uri && !inside(b.uri))) throw new ModelError('outside', outside)
  const missing: string[] = []
  const manager = new LoadingManager()
  // every URL the loader would request: only the file's own data: and blob: parts pass
  manager.setURLModifier((url) => {
    if (inside(url)) return url
    if (!missing.includes(url)) missing.push(url)
    return BLANK
  })
  try {
    const gltf = await new GLTFLoader(manager).parseAsync(buffer, '')
    return {
      object: gltf.scene,
      missing: outside.length ? outside : missing,
      animations: gltf.animations,
    }
  } catch {
    throw new ModelError('unreadable')
  }
}
