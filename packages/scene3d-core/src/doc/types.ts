// SPDX-License-Identifier: Apache-2.0
/** The scene document's plain JSON types (docs/spec/scene3d.md, The document). */
import type { Object3D } from 'three'
// type-only: `./doc` loads no recipe code until a recipe node is built
import type { Recipe, RecipeParam } from '../recipe/types'
import type { AnimOp } from '../anim/types'
// type-only: `./doc` loads the mesh code when a `mesh` or `boolean` operation first runs
import type { MeshEdit } from '../mesh/edit'

export type NodeKind = 'group' | 'model' | 'primitive' | 'recipe' | 'light' | 'camera'
export type PrimitiveShape = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane' | 'capsule'
export type Vec3 = [number, number, number]

/** the recipe format (`./recipe`) */
export type { Recipe, RecipeParam }

/** builds a recipe's object (`./recipe` buildRecipe); may be async */
export type RecipeBuilder = (
  recipe: Recipe,
  values?: Record<string, number>,
) => Object3D | Promise<Object3D>

/** `object.userData.gd`; written to glTF extras as `gladoffice` */
export interface NodeData {
  id: string
  kind: NodeKind
  /** primitive */
  shape?: PrimitiveShape
  /** primitive sizes, or the recipe's parameter values */
  params?: Record<string, number>
  /** recipe */
  recipe?: Recipe
  /** a recipe's material overrides, by the recipe material's name (`material` op) */
  materials?: Record<string, MaterialSpec>
  /** in the file only: the node was hidden (glTF has no visibility) */
  hidden?: boolean
  /** in the file only: a light casts shadows */
  castShadow?: boolean
}

export interface MaterialSpec {
  color?: string
  metalness?: number
  roughness?: number
  emissive?: string
  emissiveIntensity?: number
  opacity?: number
  doubleSided?: boolean
  /** an asset id of a picture (`doc.addAsset`), or null for none */
  map?: string | null
}

export type LightType = 'directional' | 'point' | 'spot'
export type CameraType = 'perspective' | 'orthographic'

export interface LightProps {
  light: LightType
  color: string
  intensity: number
  /** metres; 0 is no limit (point and spot) */
  range: number
  /** degrees, the spot's half angle */
  angle: number
  /** 0 to 1 (spot) */
  penumbra: number
  castShadow: boolean
}

export interface CameraProps {
  camera: CameraType
  /** degrees, vertical (perspective) */
  fov: number
  /** metres, the view's height (orthographic) */
  size: number
  near: number
  far: number
}

interface Placement {
  position?: Vec3
  /** degrees, Euler XYZ */
  rotation?: Vec3
  scale?: Vec3
}

/** `add`'s `node` */
export type NodeSpec = Placement &
  (
    | { kind: 'group'; name?: string }
    | {
        kind: 'primitive'
        shape: PrimitiveShape
        params?: Record<string, number>
        material?: MaterialSpec
        name?: string
      }
    | { kind: 'recipe'; recipe: Recipe; params?: Record<string, number>; name?: string }
    | { kind: 'model'; asset: string; name?: string }
    | ({ kind: 'light'; light: LightType; name?: string } & Partial<Omit<LightProps, 'light'>>)
    | ({ kind: 'camera'; camera: CameraType; name?: string } & Partial<Omit<CameraProps, 'camera'>>)
  )

export interface SceneSettings {
  /** `#rrggbb`, or null for none (the view's theme colour) */
  background: string | null
  ambient: number
  ambientColor: string
  /** the id of the render camera, or null */
  activeCamera: string | null
}

export type SceneOp =
  | { op: 'add'; node: NodeSpec; parent?: string | null; index?: number; id?: string }
  | { op: 'remove'; id: string }
  | { op: 'duplicate'; id: string; newId?: string }
  | { op: 'move'; id: string; parent?: string | null; index?: number }
  | { op: 'transform'; id: string; position?: Vec3; rotation?: Vec3; scale?: Vec3 }
  | { op: 'rename'; id: string; name: string }
  | { op: 'visible'; id: string; visible: boolean }
  | { op: 'set'; id: string; params: Record<string, number | string | boolean> }
  | { op: 'material'; id: string; material: MaterialSpec; slot?: string }
  | ({ op: 'scene' } & Partial<SceneSettings>)
  | AnimOp
  | MeshOp

/** union, subtract (b from a) or intersect */
export type BooleanMode = 'union' | 'subtract' | 'intersect'

/** the modelling operations (Phase 2: modelling) */
export type MeshOp =
  | { op: 'mesh'; id: string; part?: number; edit?: MeshEdit }
  | { op: 'boolean'; a: string; b: string; mode: BooleanMode }

export type { MeshEdit }

/** one node of `describe()` */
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
  /** the recipe's name */
  recipe?: string
  /** a primitive's material, or a model's where it has only one (a Boolean's result) */
  material?: MaterialSpec
  /** a model's or a recipe's material names (the `slot`s of `material`) */
  slots?: string[]
  /** a recipe's material overrides, by slot */
  materials?: Record<string, MaterialSpec>
  /** a model's clips (ids of `describeAnimation().clips`), when it has any */
  clips?: string[]
  light?: LightProps
  camera?: CameraProps
  children: SceneNode[]
}

export interface SceneChange {
  ids: string[]
  /** nodes were added, removed or moved */
  structure: boolean
  /** keys, clips or the scene clip's settings changed (only present when true) */
  animation?: true
}

/** `apply`'s options */
export interface ApplyOptions {
  /**
   * Auto key: the playhead's time. A change of a keyable property (transform, visible, a
   * primitive's material colour, opacity and emissive strength, a light's colour and
   * intensity, a camera's field of view) also sets a key there, in the same undo step.
   */
  autoKey?: number
  /** runs `write`, which records the built batch as one step: a throw takes the batch back */
  commit?(write: () => void): void
}
