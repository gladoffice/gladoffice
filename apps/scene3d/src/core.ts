// SPDX-License-Identifier: Apache-2.0
/**
 * The editor's one door into `@gladoffice/scene3d-core` (docs/spec/scene3d.md): the types the
 * editor uses and every call into core. The controller and the components are written
 * against `SceneDocLike` and `SceneViewLike`, which `SceneDoc` and `SceneView` satisfy, so
 * unit tests run with a small in-memory document and a fake view.
 */
import type { Object3D } from 'three'
import { SceneDoc, primitiveDefaults as defaults, sceneEdits } from '@gladoffice/scene3d-core/doc'
import type {
  AnimProperty,
  AnimationInfo,
  ApplyOptions,
  PrimitiveShape,
  Recipe,
  SceneChange,
  SceneDocOptions,
  SceneNode,
  SceneOp,
  SceneSettings,
} from '@gladoffice/scene3d-core/doc'
import type { RecipeSource } from '@gladoffice/scene3d-core/agent'
import {
  OTHER_ANIMATIONS,
  gltfJson,
  neededDecoders,
  saveModel,
  type LoadOptions,
} from '@gladoffice/scene3d-core/io'
import { SceneView, transcoder } from '@gladoffice/scene3d-core/view'
import type { GizmoMode, OnTransform, Shading, ViewDirection } from '@gladoffice/scene3d-core/view'

export type {
  ApplyOptions,
  CameraType,
  LightType,
  MaterialSpec,
  NodeKind,
  NodeSpec,
  PrimitiveShape,
  Recipe,
  RecipeParam,
  SceneNode,
  SceneOp,
  SceneSettings,
  Vec3,
} from '@gladoffice/scene3d-core/doc'
export type {
  GizmoMode,
  OnTransform,
  Shading,
  Transform,
  ViewDirection,
} from '@gladoffice/scene3d-core/view'

export { OTHER_ANIMATIONS, sceneEdits }
export const PRIMITIVE_SHAPES = Object.keys(defaults) as PrimitiveShape[]

/** what the editor needs of `SceneDoc` */
export interface SceneDocLike {
  /** the scene graph the view draws (a three.js `Scene`) */
  readonly root: unknown
  readonly scene: Readonly<SceneSettings>
  /** `notKept`: what the opened file holds that a save leaves out */
  readonly rest?: { notKept: readonly string[] }
  describe(): SceneNode[]
  /** `options.autoKey`: Auto key's playhead (scene3d.md, Phase 2: animation) */
  apply(ops: SceneOp[], label?: string, options?: ApplyOptions): Promise<void>
  /** the clips, tracks and keys (the timeline reads them) */
  describeAnimation(): AnimationInfo
  /** the properties of a node that take keys */
  keyable(id: string): AnimProperty[]
  undo(): boolean
  redo(): boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly dirty: boolean
  /** the history step the scene is at now */
  readonly stepId: number
  /** that step (by default the current one) is what the file holds */
  markSaved(step?: number): void
  /** every operation asked so far has run */
  settled(): Promise<void>
  save(): Promise<Uint8Array>
  /** the three.js object of a node */
  node(id: string): unknown
  /** `options.renderer`: the view's, for a model's KTX2 textures */
  addAsset(bytes: Uint8Array, name: string, options?: LoadOptions): Promise<string>
  onChange(listener: (change: SceneChange) => void): () => void
  dispose(): void
}

/** what the editor needs of `SceneView` */
export interface SceneViewLike {
  readonly canvas: HTMLCanvasElement
  /** the WebGL renderer, for KTX2 textures (`SceneView.renderer`; the tests' view has none) */
  readonly renderer?: LoadOptions['renderer']
  attach(host: HTMLElement): void
  pick(x: number, y: number): string | null
  select(ids: readonly string[]): void
  gizmo(mode: GizmoMode | null): Promise<void> | void
  setCamera(camera: never): void
  setLights(mode: 'rig' | 'scene'): void
  setGrid(on: boolean): void
  setShading(shading: Shading): void
  setView(direction: ViewDirection): void
  frame(ids?: readonly string[]): void
  snap(move: number | null, rotate: number | null): void
  /** after every document change */
  refresh(): void
  render(): void
  focus(): void
  /** where on x a new object goes to stand beside what it would stand in, or null */
  beside(id: string): number | null
  /** the view's centre on the ground: where a library model is added */
  groundCenter(): [number, number, number]
  dispose(): void
}

export interface ViewOptions {
  /** a gizmo drag: `done` on release, after the view put the node back (scene3d.md, The view) */
  onTransform: OnTransform
}

export type { GalleryEntry } from '@gladoffice/scene3d-core/recipe'
export type {
  ModelLibrary,
  ModelLibraryHit,
  RenderRequest,
  SceneAgentHooks,
} from '@gladoffice/scene3d-core/agent'

/* ---------- the calls into core ---------- */

export const createDoc = (): SceneDocLike => SceneDoc.create()
/**
 * The editor's document as core's own `SceneDoc`, for the parts that take one (the
 * timeline's player, the agent surface). In the app it always is one; the unit tests that
 * mount those parts give the editor a real `SceneDoc`.
 */
export const coreDoc = (doc: SceneDocLike): SceneDoc => doc as unknown as SceneDoc

/** a glTF or GLB whose KTX2 textures need a renderer to be read */
function needsKtx2(bytes: Uint8Array, name: string): boolean {
  if (!/\.(?:glb|gltf)$/i.test(name)) return false
  try {
    return neededDecoders(gltfJson(bytes)).includes('KTX2')
  } catch {
    return false
  }
}

/**
 * The editor opens its file before its view exists: a file with KTX2 textures gets a
 * renderer of its own while it is read (scene3d.md, Decoders); without WebGL they stay
 * blank and named.
 */
export async function openDoc(
  bytes: Uint8Array,
  name: string,
  newer: Pick<SceneDocOptions, 'onNewerMinor' | 'onNewer'> = {},
): Promise<SceneDocLike> {
  let gl: ReturnType<typeof transcoder> | undefined
  if (needsKtx2(bytes, name))
    try {
      gl = transcoder()
    } catch {
      gl = undefined
    }
  try {
    return await SceneDoc.open(bytes, name, {
      ...(gl ? { renderer: gl.renderer } : {}),
      ...newer,
    })
  } finally {
    gl?.dispose()
  }
}

/** a primitive's default sizes */
export const primitiveDefaults = (shape: PrimitiveShape): Record<string, number> => ({
  ...defaults[shape],
})

/** throws when the browser has no WebGL */
export const createView = (root: unknown, options: ViewOptions): SceneViewLike =>
  new SceneView(root as Object3D, {
    lights: 'rig',
    helpers: true,
    ground: true,
    // the editor's accent, and its own arrow keys (they nudge the selection)
    accent: '--kind-scene3d-accent',
    keys: false,
    onTransform: options.onTransform,
  }) as SceneViewLike

/** a look through a scene camera: the view takes the node's three.js camera */
export const lookThrough = (view: SceneViewLike, camera: unknown) =>
  view.setCamera((camera ?? null) as never)

/** the full recipe of a recipe node (`describe()` gives its name only) */
export function recipeOf(doc: SceneDocLike, id: string): Recipe | undefined {
  const object = doc.node(id) as { userData?: { gd?: { recipe?: Recipe } } } | undefined
  return object?.userData?.gd?.recipe
}

/* the gallery (`./recipe`), loaded when the Add menu first opens */
const recipeModule = () => import('@gladoffice/scene3d-core/recipe')
/** `./recipe` for the agent's recipe and gallery guides, loaded on use */
export const agentRecipes = (): Promise<RecipeSource> => recipeModule() as Promise<RecipeSource>
/** `./agent` (the agent surface), loaded on the dock's first call (agent.ts) */
export const loadAgent = () => import('@gladoffice/scene3d-core/agent')
/** `./anim`'s `Player` for Export video when the timeline was never opened, loaded on use */
export const loadAnim = () => import('@gladoffice/scene3d-core/anim')
/** `./render` for the agent's render tool, loaded on use */
export const loadRender = () => import('@gladoffice/scene3d-core/render')
export const galleryList = async () => (await recipeModule()).galleryList()
export const loadGalleryRecipe = async (id: string): Promise<Recipe> =>
  (await recipeModule()).loadGalleryRecipe(id) as unknown as Promise<Recipe>

/** OBJ or STL of the whole scene, through `./io`'s writers (each loaded on use) */
export const exportModel = (doc: SceneDocLike, format: 'obj' | 'stl'): Promise<Uint8Array> =>
  saveModel(doc.root as Object3D, format)
