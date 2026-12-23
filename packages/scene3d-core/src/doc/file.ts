// SPDX-License-Identifier: Apache-2.0
/**
 * Saving and opening the scene document (docs/spec/scene3d.md, Saving and opening): a GLB
 * whose nodes carry `extras.gladoffice` (NodeData) and whose scene carries the settings.
 * A primitive or a recipe is written as its mesh and built again on opening.
 */
import type { Camera, Light, Mesh, Object3D } from 'three'
import type { NewerFormat } from '@gladoffice/platform/newer-format'
import { bindToUuids, type AnimExtras } from '../anim/model'
import { disposeObject } from '../io/dispose'
import { loadModel, type LoadOptions } from '../io/load'
import { takeOwnName } from '../io/rest'
import { writeGlb } from '../io/save'
import type { SceneDoc } from './doc'
import { carryMaterials, toStandard } from './material'
import { dataOf } from './nodes'
import { SHAPES, primitiveDefaults, primitiveError, primitiveGeometry } from './primitives'
import type { NodeData, Recipe, RecipeBuilder, SceneSettings } from './types'

const ID = /^[A-Za-z0-9_-]{1,32}$/
const COLOR = /^#[0-9a-f]{6}$/i
const SCENE_FORMAT = 'glad-scene3d'
const SCENE_VERSION = { schema: 1, minor: 0 } as const

type SceneExtras = Partial<SceneSettings> &
  AnimExtras & { format?: string; schema?: number; minor?: number; version?: number }

export interface SceneDocOptions {
  /** builds recipe nodes; by default `buildRecipe` of `./recipe`, loaded on first use */
  buildRecipe?: RecipeBuilder
  renderer?: LoadOptions['renderer'] // `open`: KTX2 textures' renderer (`./io` loadModel)
  onNewerMinor?(version: { schema: number; minor: number }): void // `open`: first Save copies
  /**
   * `open`: a scene of a newer major. It opens as the file's plain geometry, what this
   * version reads of it, and must stay read-only: its first Save is a Save As, so the newer
   * scene's extras are never written over (docs/spec/scene3d.md, Saving and opening).
   */
  onNewer?(newer: NewerFormat): void
}

export async function saveDoc(doc: SceneDoc): Promise<Uint8Array> {
  const root = doc.root
  // clips go through GLTFExporter; the scene clip's own keys and every clip's settings
  // go in the scene's extras (docs/spec/scene3d.md, Phase 2: animation, Saving)
  const { animations, extras } = doc.animation.toFile()
  const written = new Map<Object3D, Record<string, unknown>>()
  root.traverse((o) => {
    const gd = dataOf(o)
    if (!gd) return
    // in one order, so that the same document gives the same bytes
    const data: NodeData = {
      id: gd.id,
      kind: gd.kind,
      shape: gd.shape,
      params: gd.params,
      recipe: gd.recipe,
      materials: gd.materials,
      hidden: o.visible ? undefined : true,
      castShadow: gd.kind === 'light' && (o as Light).castShadow ? true : undefined,
    }
    const { gd: _, ...rest } = o.userData
    written.set(o, { ...rest, gladoffice: data })
  })
  written.set(root, {
    ...root.userData,
    gladoffice: {
      format: SCENE_FORMAT,
      schema: SCENE_VERSION.schema,
      ...(SCENE_VERSION.minor > 0 ? { minor: SCENE_VERSION.minor } : {}),
      ...doc.scene,
      ...extras,
    },
  })
  const { scenes, copyright } = doc.rest
  // the ambient light is a scene setting; glTF has no ambient light
  const ambient = doc.ambientLight
  // the writer reads these in place of the scene's own: a frame drawn or a click between
  // its awaits sees the scene as it is
  const sceneParts = (writer: SceneWriter) => {
    const serialize = writer.serializeUserData.bind(writer)
    const processNode = writer.processNodeAsync.bind(writer)
    writer.serializeUserData = (o, def) => {
      const userData = written.get(o as Object3D)
      serialize(userData ? { userData } : o, def)
    }
    writer.processNodeAsync = (o) => (o === ambient ? Promise.resolve(null) : processNode(o))
    return { name: 'gladoffice_scene' }
  }
  const options = {
    trs: true,
    onlyVisible: false,
    // with several scenes the writer takes a list of clips for each
    animations: scenes.length ? [animations] : animations,
    copyright,
  }
  return writeGlb([root, ...scenes], options, sceneParts as never)
}

/** the parts of three's GLTFWriter `saveDoc` replaces */
interface SceneWriter {
  serializeUserData(o: { userData: Record<string, unknown> }, def: object): void
  processNodeAsync(o: Object3D): Promise<number | null>
}

export async function openInto(
  doc: SceneDoc,
  bytes: Uint8Array,
  name: string,
  build: RecipeBuilder,
  options?: SceneDocOptions,
): Promise<void> {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
  if (!['glb', 'gltf', 'obj', 'stl'].includes(ext))
    throw new Error(`${name}: not a 3D file (glb, gltf, obj or stl)`)
  const { object, animations, rest } = await loadModel(bytes, name, {
    renderer: options?.renderer,
    keepOutside: true,
  })
  if (rest) doc.rest = rest
  // before `adopt` gives nodes the file's names, which the clips do not use
  const clips = bindToUuids(animations, object)
  let extras: AnimExtras | undefined
  if (ext === 'obj' || ext === 'stl') {
    object.name = name.replace(/\.[^.]+$/, '')
    object.userData = { gd: { id: '', kind: 'model' } }
    doc.root.add(object)
  } else {
    const settings = object.userData.gladoffice as SceneExtras | undefined
    const supported =
      settings &&
      (settings.format === SCENE_FORMAT
        ? settings.schema === SCENE_VERSION.schema
        : settings.format === undefined && settings.schema === undefined && settings.version === 1)
    if (supported) {
      doc.setScene(checkedSettings(settings))
      extras = settings
      const { minor } = settings
      if (typeof minor === 'number' && Number.isInteger(minor) && minor > SCENE_VERSION.minor)
        options?.onNewerMinor?.({ schema: SCENE_VERSION.schema, minor })
    } else {
      if (
        settings?.format === SCENE_FORMAT &&
        typeof settings.schema === 'number' &&
        settings.schema > SCENE_VERSION.schema
      )
        options?.onNewer?.({
          format: SCENE_FORMAT,
          fileSchema: settings.schema,
          appSchema: SCENE_VERSION.schema,
        })
      object.traverse((node) => delete node.userData.gladoffice)
    }
    const { gladoffice: _, ...own } = object.userData
    doc.root.userData = own
    for (const child of [...object.children]) await adopt(child, doc.root, build)
  }
  // the file's ids when unique and well formed; new ones for the rest
  const taken = new Set<string>()
  const unnamed: NodeData[] = []
  doc.root.traverse((o) => {
    const gd = dataOf(o)
    if (!gd) return
    if (typeof gd.id === 'string' && ID.test(gd.id) && !taken.has(gd.id)) taken.add(gd.id)
    else unnamed.push(gd)
  })
  for (const gd of unnamed) gd.id = doc.mintId(taken)
  const camera = doc.scene.activeCamera
  if (camera && dataOf(doc.node(camera) ?? doc.root)?.kind !== 'camera')
    doc.setScene({ activeCamera: null })
  doc.animation.open(clips, extras)
}

/** the settings of a file that are well formed */
function checkedSettings(s: Partial<SceneSettings>): Partial<SceneSettings> {
  const out: Partial<SceneSettings> = {}
  if (s.background === null || (typeof s.background === 'string' && COLOR.test(s.background)))
    out.background = s.background
  if (typeof s.ambient === 'number' && Number.isFinite(s.ambient) && s.ambient >= 0)
    out.ambient = s.ambient
  if (typeof s.ambientColor === 'string' && COLOR.test(s.ambientColor))
    out.ambientColor = s.ambientColor
  if (s.activeCamera === null || typeof s.activeCamera === 'string')
    out.activeCamera = s.activeCamera
  return out
}

/** puts a node read from a file under `parent`, as the kind its extras name or as found */
async function adopt(o: Object3D, parent: Object3D, build: RecipeBuilder) {
  const data = o.userData.gladoffice as Partial<NodeData> | undefined
  delete o.userData.gladoffice
  takeOwnName(o)
  parent.add(o)
  const id = typeof data?.id === 'string' ? data.id : ''
  const set = (gd: Omit<NodeData, 'id'>) => (o.userData.gd = { id, ...gd })
  if (data?.hidden) o.visible = false
  const light = (o as Light).isLight
  const camera = (o as Camera).isCamera

  if (data?.kind === 'group' && !light && !camera && !(o as Mesh).isMesh) {
    set({ kind: 'group' })
    for (const child of [...o.children]) await adopt(child, o, build)
    return
  }
  if (data?.kind === 'primitive' && (await asPrimitive(o as Mesh, data))) return
  if (data?.kind === 'recipe' && (await asRecipe(o, data, build))) return
  if (light) {
    // the exporter writes a light's target as an empty child; the reader adds its own
    for (const child of [...o.children])
      if (
        child !== (o as Light & { target?: Object3D }).target &&
        !child.children.length &&
        !dataOf(child)
      )
        child.removeFromParent()
    if (data?.castShadow) o.castShadow = true
    set({ kind: 'light' })
    return
  }
  set({ kind: camera ? 'camera' : 'model' })
}

async function asPrimitive(mesh: Mesh, data: Partial<NodeData>): Promise<boolean> {
  const shape = data.shape
  const params = data.params ?? {}
  if (!mesh.isMesh || !shape || !SHAPES.includes(shape)) return false
  if (primitiveError(shape, { ...primitiveDefaults[shape], ...params })) return false
  mesh.geometry.dispose()
  mesh.geometry = primitiveGeometry(shape, params)
  if (!Array.isArray(mesh.material)) mesh.material = toStandard(mesh.material)
  mesh.userData.gd = { id: data.id ?? '', kind: 'primitive', shape, params: { ...params } }
  return true
}

async function asRecipe(
  o: Object3D,
  data: Partial<NodeData>,
  build: RecipeBuilder,
): Promise<boolean> {
  const recipe = data.recipe as Recipe | undefined
  if (!recipe || typeof recipe !== 'object' || (o as Mesh).isMesh) return false
  const params: Record<string, number> = {}
  for (const p of Array.isArray(recipe.params) ? recipe.params : []) params[p.id] = p.value
  Object.assign(params, data.params)
  let built: Object3D
  try {
    built = await build(recipe, params)
  } catch {
    // a recipe this version cannot build stays the geometry the file has
    return false
  }
  // the overridden slots keep the materials the file has (Material overrides)
  const materials =
    data.materials && typeof data.materials === 'object' ? data.materials : undefined
  const saved = [...o.children]
  carryMaterials(saved, built, Object.keys(materials ?? {}))
  const kept = new Set<unknown>()
  built.traverse((n) => {
    const m = (n as Mesh).material
    for (const one of m ? [m].flat() : []) kept.add(one)
  })
  for (const child of saved) {
    child.removeFromParent()
    // the carried materials live on in the rebuild
    child.traverse((n) => {
      const mesh = n as Mesh
      if (mesh.isMesh && [mesh.material].flat().some((m) => kept.has(m))) mesh.material = []
    })
    disposeObject(child)
  }
  o.add(built)
  o.userData.gd = {
    id: data.id ?? '',
    kind: 'recipe',
    recipe,
    params,
    ...(materials ? { materials } : {}),
  }
  return true
}
