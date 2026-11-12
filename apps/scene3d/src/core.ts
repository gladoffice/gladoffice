// SPDX-License-Identifier: Apache-2.0
/**
 * The editor's one door into `@gladoffice/scene3d-core` (docs/spec/scene3d.md): the types the
 * editor uses, declared from the spec, and every call into core. The controller and the
 * components are written against `SceneDocLike` and `SceneViewLike`, so unit tests run with
 * a small in-memory document and a fake view.
 */
import * as docModule from '@gladoffice/scene3d-core/doc'
import * as recipeModule from '@gladoffice/scene3d-core/recipe'
import * as viewModule from '@gladoffice/scene3d-core/view'
import * as ioModule from '@gladoffice/scene3d-core/io'

export type Vec3 = [number, number, number]
export type NodeKind = 'group' | 'model' | 'primitive' | 'recipe' | 'light' | 'camera'
export type PrimitiveShape = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane' | 'capsule'
export const PRIMITIVE_SHAPES: PrimitiveShape[] = [
  'box',
  'sphere',
  'cylinder',
  'cone',
  'torus',
  'plane',
  'capsule',
]
export type LightType = 'directional' | 'point' | 'spot'
export type CameraType = 'perspective' | 'orthographic'

/** a recipe parameter (Parametric objects) */
export interface RecipeParam {
  id: string
  label: string
  value: number
  min: number
  max: number
  step?: number
  integer?: boolean
}
/** a recipe as the editor reads it: its name and parameters; the parts stay core's */
export interface Recipe {
  name: string
  params: RecipeParam[]
  [part: string]: unknown
}

export interface MaterialProps {
  color?: string
  metalness?: number
  roughness?: number
  emissive?: string
  emissiveIntensity?: number
  opacity?: number
  doubleSided?: boolean
  /** an asset id to set a picture, null to remove it; in `describe()` true when it has one */
  map?: string | boolean | null
}

export interface LightProps {
  light: LightType
  color: string
  intensity: number
  range?: number
  angle?: number
  penumbra?: number
  castShadow?: boolean
}

export interface CameraProps {
  camera: CameraType
  fov?: number
  size?: number
  near: number
  far: number
}

/** one node of `SceneDoc.describe()` */
export interface SceneNode {
  id: string
  kind: NodeKind
  name: string
  visible: boolean
  position: Vec3
  /** degrees, Euler XYZ */
  rotation: Vec3
  scale: Vec3
  shape?: PrimitiveShape
  params?: Record<string, number>
  recipe?: Recipe
  material?: MaterialProps
  light?: LightProps
  camera?: CameraProps
  children: SceneNode[]
}

/** the scene's own settings (`scene` operation) */
export interface SceneSettings {
  background: string
  ambient: number
  ambientColor: string
  activeCamera: string | null
}

type Transform = { position?: Vec3; rotation?: Vec3; scale?: Vec3 }
export type NewNode = Transform &
  (
    | { kind: 'group'; name?: string }
    | {
        kind: 'primitive'
        shape: PrimitiveShape
        params?: Record<string, number>
        material?: MaterialProps
        name?: string
      }
    | { kind: 'recipe'; recipe: Recipe; params?: Record<string, number>; name?: string }
    | { kind: 'model'; asset: string; name?: string }
    | {
        kind: 'light'
        light: LightType
        color?: string
        intensity?: number
        range?: number
        angle?: number
        penumbra?: number
        name?: string
      }
    | {
        kind: 'camera'
        camera: CameraType
        fov?: number
        size?: number
        near?: number
        far?: number
        name?: string
      }
  )

export type SceneOp =
  | { op: 'add'; node: NewNode; parent?: string; index?: number; id?: string }
  | { op: 'remove'; id: string }
  | { op: 'duplicate'; id: string; newId?: string }
  | { op: 'move'; id: string; parent?: string; index?: number }
  | ({ op: 'transform'; id: string } & Transform)
  | { op: 'rename'; id: string; name: string }
  | { op: 'visible'; id: string; visible: boolean }
  /** numbers for sizes and recipe values; light and camera properties may be strings or booleans */
  | { op: 'set'; id: string; params: Record<string, number | string | boolean> }
  | { op: 'material'; id: string; material: MaterialProps; slot?: string }
  | ({ op: 'scene' } & Partial<SceneSettings>)

/** what the editor needs of `SceneDoc` */
export interface SceneDocLike {
  /** the scene graph the view draws (a three.js `Scene`) */
  readonly root: unknown
  describe(): SceneNode[]
  settings(): SceneSettings
  apply(ops: SceneOp[], label?: string): Promise<void>
  undo(): boolean
  redo(): boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly dirty: boolean
  markSaved(): void
  save(): Promise<Uint8Array>
  /** the three.js object of a node */
  node(id: string): unknown
  addAsset(bytes: Uint8Array, name: string): Promise<string>
  onChange(listener: (change: { ids: string[]; structure: boolean }) => void): () => void
  dispose(): void
}

export type GizmoMode = 'move' | 'rotate' | 'scale'
export type ViewDirection = 'front' | 'right' | 'top'
export type Shading = 'solid' | 'wireframe' | 'rendered'

/** what the editor needs of `SceneView` */
export interface SceneViewLike {
  readonly canvas: HTMLCanvasElement
  attach(host: HTMLElement): void
  pick(x: number, y: number): string | null
  select(ids: string[]): void
  gizmo(mode: GizmoMode | null): void
  setCamera(camera: unknown): void
  lights: 'rig' | 'scene'
  setGrid(on: boolean): void
  setWireframe(on: boolean): void
  resetView(): void
  render(): void
  focus(): void
  dispose(): void
  /** beyond the spec: Solid, Wireframe or Rendered (shadows on) */
  setShading?(mode: Shading): void
  /** beyond the spec: the gizmo's steps (metres, degrees), or null for none */
  setSnap?(step: { move: number; rotate: number } | null): void
  /** beyond the spec: the orbit camera looks from the front, the right or the top */
  viewFrom?(direction: ViewDirection): void
  /** beyond the spec: the orbit camera frames these nodes (all when empty) */
  frame?(ids: string[]): void
}

export interface ViewOptions {
  /** a gizmo drag: `done` on release (scene3d.md, The view) */
  onTransform(id: string, transform: Required<Transform>, done: boolean): void
}

export interface GalleryEntry {
  id: string
  /** the name's translation key, or the English name */
  name: string
}

/* ---------- the calls into core ---------- */

interface DocExports {
  SceneDoc: {
    create(): SceneDocLike
    open(bytes: Uint8Array, name: string): Promise<SceneDocLike>
  }
  primitiveDefaults: Record<PrimitiveShape, Record<string, number>>
}
interface ViewExports {
  SceneView: new (root: unknown, options?: ViewOptions & { editor: true }) => SceneViewLike
}
interface RecipeExports {
  galleryList(): GalleryEntry[] | Promise<GalleryEntry[]>
  loadGalleryRecipe(id: string): Promise<Recipe>
}
interface IoExports {
  saveModel(object: unknown, format: 'glb' | 'obj' | 'stl'): Promise<Uint8Array>
}
const docs = docModule as unknown as Partial<DocExports>
const views = viewModule as unknown as Partial<ViewExports>
const recipes = recipeModule as unknown as Partial<RecipeExports>
const io = ioModule as unknown as Partial<IoExports>

function missing(name: string): never {
  throw new Error(`@gladoffice/scene3d-core has no ${name} yet`)
}

export const createDoc = (): SceneDocLike => (docs.SceneDoc ?? missing('SceneDoc')).create()
export const openDoc = (bytes: Uint8Array, name: string): Promise<SceneDocLike> =>
  (docs.SceneDoc ?? missing('SceneDoc')).open(bytes, name)

/** a primitive's default sizes */
export const primitiveDefaults = (shape: PrimitiveShape): Record<string, number> =>
  docs.primitiveDefaults?.[shape] ?? {}

/** throws when the browser has no WebGL */
export const createView = (root: unknown, options: ViewOptions): SceneViewLike =>
  new (views.SceneView ?? missing('SceneView'))(root, { ...options, editor: true })

export const galleryList = async (): Promise<GalleryEntry[]> =>
  (await recipes.galleryList?.()) ?? []
export const loadGalleryRecipe = (id: string): Promise<Recipe> =>
  (recipes.loadGalleryRecipe ?? missing('loadGalleryRecipe'))(id)

/** OBJ or STL of the whole scene, through `./io`'s writers (each loaded on use) */
export const exportModel = (doc: SceneDocLike, format: 'obj' | 'stl'): Promise<Uint8Array> =>
  (io.saveModel ?? missing('saveModel'))(doc.root, format)

/**
 * Put a node back where it was before a gizmo drag moved it in the view, so the drag's
 * `transform` operation records the start as what Undo returns to.
 */
export function restoreTransform(doc: SceneDocLike, node: SceneNode): void {
  const object = doc.node(node.id) as
    | {
        position: { set(x: number, y: number, z: number): void }
        rotation: { set(x: number, y: number, z: number): void }
        scale: { set(x: number, y: number, z: number): void }
        updateMatrixWorld?(): void
      }
    | undefined
  if (!object) return
  const rad = Math.PI / 180
  object.position.set(...node.position)
  object.rotation.set(node.rotation[0] * rad, node.rotation[1] * rad, node.rotation[2] * rad)
  object.scale.set(...node.scale)
  object.updateMatrixWorld?.()
}
