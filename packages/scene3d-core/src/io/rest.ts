// SPDX-License-Identifier: Apache-2.0
/**
 * What a glTF holds beside the scene that is shown, so that saving it again loses nothing
 * unasked (docs/spec/scene3d.md, Saving and opening › What a file holds beside its scene).
 */
import { Scene, type DirectionalLight, type Light, type Object3D } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { GltfJson } from './gltf'

/** who made the model, as a glTF's `asset` says it; `extras` often has author, license and source */
export interface Credit {
  copyright?: string
  extras?: unknown
}

export interface ModelRest {
  credit: Credit
  /** the shown scene's name */
  name: string
  /** the file's other scenes, written back after the shown one */
  scenes: Scene[]
  /** what a save leaves out: extension names, and `OTHER_ANIMATIONS` */
  notKept: string[]
}

/** in `ModelRest.notKept`: the animations that move nodes of the file's other scenes */
export const OTHER_ANIMATIONS = 'animations of other scenes'

/** the extensions three's writer (with pictures.ts) writes from what its reader made of them */
const WRITTEN = new Set([
  'EXT_materials_bump',
  'EXT_mesh_gpu_instancing',
  'EXT_meshopt_compression',
  'EXT_texture_avif',
  'EXT_texture_webp',
  'KHR_draco_mesh_compression',
  'KHR_lights_punctual',
  'KHR_materials_anisotropy',
  'KHR_materials_clearcoat',
  'KHR_materials_dispersion',
  'KHR_materials_emissive_strength',
  'KHR_materials_ior',
  'KHR_materials_iridescence',
  'KHR_materials_sheen',
  'KHR_materials_specular',
  'KHR_materials_transmission',
  'KHR_materials_unlit',
  'KHR_materials_volume',
  'KHR_mesh_quantization',
  'KHR_meshopt_compression',
  'KHR_texture_basisu',
  'KHR_texture_transform',
])
/** three's reader draws it, its writer does not know it */
const READ_ONLY = 'KHR_materials_diffuse_roughness'
/** a second version of the material, which programs that know it draw in place of an edited one */
const OVERRIDES = 'KHR_materials_pbrSpecularGlossiness'

/**
 * Whether extension data can be written back as it is: glTF refers to its other parts by
 * index or by JSON pointer, and a save numbers them anew. A whole number that is no index
 * counts as one too: asking once too often beats a wrong reference.
 */
const standsAlone = (value: unknown): boolean => {
  if (typeof value === 'number') return !Number.isInteger(value) || value < 0
  if (typeof value === 'string') return !value.startsWith('/')
  return !value || typeof value !== 'object' || Object.values(value).every(standsAlone)
}

interface Part {
  extensions?: Record<string, unknown>
  extras?: { gltfExtensions?: unknown }
}

/**
 * Leaves in `json`, before three reads it, only the unknown extensions a save can write back:
 * three's reader keeps those of a node, a material and a scene in `userData.gltfExtensions`,
 * from where its writer takes them (save.ts). The names of the others.
 */
export function leaveOutExtensions(json: GltfJson): string[] {
  const lost = new Set<string>()
  const carriers = new Set<unknown>([json.nodes, json.materials, json.scenes].flat())
  const walk = (part: unknown) => {
    if (!part || typeof part !== 'object') return
    const { extensions, extras } = part as Part
    // an earlier export's leftover: its references are to the file it was read from
    if (extras && typeof extras === 'object') delete extras.gltfExtensions
    for (const [name, data] of Object.entries(extensions ?? {})) {
      if (WRITTEN.has(name)) continue
      if (name !== READ_ONLY) {
        const never = name === OVERRIDES || json.extensionsRequired?.includes(name)
        if (carriers.has(part) && !never && standsAlone(data)) continue
        delete extensions![name]
      }
      lost.add(name)
    }
    for (const [key, child] of Object.entries(part)) if (key !== 'extras') walk(child)
  }
  walk(json)
  return [...lost]
}

/** whether an animation moves a node of a scene other than the shown one */
function animatesOthers(json: GltfJson, shown: number): boolean {
  const others = new Set<number>()
  const reach = (node: number) => {
    if (others.has(node)) return
    others.add(node)
    json.nodes?.[node]?.children?.forEach(reach)
  }
  json.scenes?.forEach((scene, i) => i !== shown && scene.nodes?.forEach(reach))
  return !!json.animations?.some((a) => a.channels.some((c) => others.has(c.target.node ?? -1)))
}

/** the reader makes names unique and safe for animation paths; the node takes the file's back */
export function takeOwnName(o: Object3D): void {
  if (typeof o.userData.name === 'string') o.name = o.userData.name
  delete o.userData.name
}

/**
 * the writer writes a light's target as an empty node and the reader adds its own: without
 * this a light would gain a child on every save
 */
export function dropOldTargets(o: Object3D): void {
  if (!(o as Light).isLight) return
  const { target } = o as DirectionalLight
  for (const child of [...o.children])
    if (child !== target && child.type === 'Object3D' && !child.name && !child.children.length)
      child.removeFromParent()
}

/** what `gltf` holds beside its shown scene; `notKept` is what `leaveOutExtensions` gave */
export function restOf(gltf: GLTF, json: GltfJson, notKept: string[]): ModelRest {
  const nameOf = (scene: number) => String(json.scenes?.[scene]?.name ?? '')
  const shown = json.scene ?? 0
  const scenes = gltf.scenes.flatMap((group, i) => {
    if (group === gltf.scene) return []
    // the writer takes a Scene as a scene, the reader's groups as nodes of one
    const scene = new Scene()
    for (const child of [...group.children]) scene.add(child)
    scene.traverse((o) => {
      takeOwnName(o)
      dropOldTargets(o)
    })
    scene.name = nameOf(i)
    scene.userData = group.userData
    return [scene]
  })
  const { copyright, extras } = json.asset ?? {}
  return {
    credit: {
      ...(typeof copyright === 'string' ? { copyright } : {}),
      ...(extras === undefined ? {} : { extras }),
    },
    name: nameOf(shown),
    scenes,
    notKept: animatesOthers(json, shown) ? [...notKept, OTHER_ANIMATIONS] : notKept,
  }
}
