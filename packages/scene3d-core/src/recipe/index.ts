// SPDX-License-Identifier: Apache-2.0
/** @gladoffice/scene3d-core/recipe: parametric objects (docs/spec/scene3d.md). */
export { buildRecipe, recipeParamDefaults, validateRecipe } from './build'
export { evaluate, ExpressionError, MAX_EXPRESSION_LENGTH } from './expr'
export { galleryList, loadGalleryRecipe, type GalleryEntry } from './gallery'
export {
  RECIPE_LIMITS,
  RecipeError,
  SHAPES,
  type CsgOperation,
  type CsgPart,
  type GroupPart,
  type IfPart,
  type Num,
  type PartCommon,
  type Recipe,
  type RecipeIssue,
  type RecipeMaterial,
  type RecipeParam,
  type RecipePart,
  type RepeatPart,
  type ShapeName,
  type ShapePart,
  type Vec3,
} from './types'

/** The recipe authoring guide (`GUIDE.md`) as Markdown text, for the AI and the CLI. */
export async function recipeGuide(): Promise<string> {
  return (await import('./GUIDE.md?raw')).default
}
