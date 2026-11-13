// SPDX-License-Identifier: Apache-2.0
/** The recipe format (docs/spec/scene3d.md, Parametric objects; src/recipe/GUIDE.md). */

/** A number, or an expression over the parameters and the enclosing repeat indices. */
export type Num = number | string

export type Vec3 = [Num, Num, Num]

export interface RecipeParam {
  id: string
  label: string
  value: number
  min: number
  max: number
  step?: number
  /** Whole numbers only. */
  integer?: boolean
}

export interface RecipeMaterial {
  color?: string
  metalness?: number
  roughness?: number
  emissive?: string
  emissiveIntensity?: number
  opacity?: number
  doubleSided?: boolean
}

export type ShapeName =
  'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'capsule' | 'prism' | 'lathe' | 'extrude'

export const SHAPES: readonly ShapeName[] = [
  'box',
  'sphere',
  'cylinder',
  'cone',
  'torus',
  'capsule',
  'prism',
  'lathe',
  'extrude',
]

export type CsgOperation = 'union' | 'subtract' | 'intersect'

/** Fields every part takes. */
export interface PartCommon {
  position?: Vec3
  /** Degrees, Euler XYZ. */
  rotation?: Vec3
  /** One number for all axes, or one per axis. */
  scale?: Num | Vec3
  /** A name from the recipe's `materials`, or a material object. */
  material?: string | RecipeMaterial
  name?: string
}

export interface ShapePart extends PartCommon {
  shape: ShapeName
  /** box: `[width, height, depth]`. */
  size?: Vec3
  radius?: Num
  /** cylinder: the top radius (default `radius`). */
  radiusTop?: Num
  height?: Num
  tube?: Num
  /** prism: the number of sides (3 to 64). */
  sides?: Num
  /** lathe: `[radius, y]` pairs; extrude: a closed outline of `[x, z]` pairs. */
  points?: [Num, Num][]
  segments?: Num
}

/** A top-level group that turns while the scene plays (docs/spec/scene3d.md, Spinning groups). */
export interface RecipeSpin {
  axis: 'x' | 'y' | 'z'
  /** turns a minute; rounded to whole turns per loop of the scene */
  rpm: Num
}

export interface GroupPart extends PartCommon {
  group: RecipePart[]
  /** only on a group in the recipe's top-level `parts` */
  spin?: RecipeSpin
}

export interface RepeatPart extends PartCommon {
  repeat: Num
  /** The index name (default `i`). */
  as?: string
  part: RecipePart
}

export interface CsgPart extends PartCommon {
  csg: CsgOperation
  parts: RecipePart[]
}

export interface IfPart extends PartCommon {
  if: Num
  part: RecipePart
}

export type RecipePart = ShapePart | GroupPart | RepeatPart | CsgPart | IfPart

export interface Recipe {
  name: string
  params?: RecipeParam[]
  materials?: Record<string, RecipeMaterial>
  parts: RecipePart[]
}

/** A problem in a recipe: the path of the field (`parts[1].part.size[0]`) and the reason. */
export interface RecipeIssue {
  path: string
  message: string
}

export class RecipeError extends Error {
  override name = 'RecipeError'
  constructor(readonly issues: RecipeIssue[]) {
    super(issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join('\n'))
  }
}

/** Limits (docs/spec/scene3d.md). */
export const RECIPE_LIMITS = {
  params: 24,
  parts: 2000,
  repeat: 500,
  depth: 16,
  triangles: 200_000,
  expressionLength: 200,
} as const
