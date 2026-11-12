// SPDX-License-Identifier: Apache-2.0
/**
 * 3D scenes (`.glb`, docs/spec/scene3d.md, AI and outside agents): the scene document of
 * `@gladoffice/scene3d-core` in Node: opening and saving, the shared op catalog and guide,
 * and the checker as the CLI's check envelope. Nothing is rendered here.
 */
import { basename } from 'node:path'
import { SceneDoc, type RecipeBuilder } from '../../../scene3d-core/src/doc/index'
import {
  checkScene,
  galleryGuideText,
  recipeGuideText,
  sceneAnimationGuide,
  SCENE_CHECKS,
  sceneGuideIndex,
  sceneOpCatalogBody,
  sceneOpsGuide,
  type RecipeLoader,
  type SceneIssue,
} from '../../../scene3d-core/src/agent/index'
import type { IssueDraft } from '../check'
import { withFingerprint, type OpCatalog } from '../op-catalog'
import { CliError, EXIT } from '../result'

/** the files `scene read` and `scene check` open; `apply` and `create` write GLB */
export const SCENE_INPUTS = ['glb', 'gltf', 'obj', 'stl'] as const

/**
 * What recipes need from `./recipe`. Left empty, the core imports it on use; the tests set
 * stand-ins (docs/spec/scene3d.md, AI and outside agents).
 */
export const sceneRecipes: { build?: RecipeBuilder; source?: RecipeLoader } = {}

export async function openScene(bytes: Uint8Array, path: string): Promise<SceneDoc> {
  try {
    return await SceneDoc.open(
      bytes,
      basename(path),
      sceneRecipes.build ? { buildRecipe: sceneRecipes.build } : {},
    )
  } catch (err) {
    throw new CliError(
      EXIT.conversion,
      `cannot read ${basename(path)} as a 3D scene: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      { reason: 'invalid_file' },
    )
  }
}

/**
 * The scene as GLB. three.js's exporter reads its blobs with the global FileReader; once
 * another command has installed jsdom (src/dom.ts), that is jsdom's, which refuses Node's
 * Blob. For the save, the global is taken away so the core puts its Node reader there, and
 * then jsdom's is put back.
 */
export async function saveScene(doc: SceneDoc): Promise<Uint8Array> {
  const g = globalThis as { FileReader?: unknown }
  const dom = Object.getOwnPropertyDescriptor(g, 'FileReader')
  if (!dom?.configurable) return doc.save()
  delete g.FileReader
  try {
    return await doc.save()
  } finally {
    Object.defineProperty(g, 'FileReader', dom)
  }
}

export function newScene(): SceneDoc {
  return SceneDoc.create(sceneRecipes.build ? { buildRecipe: sceneRecipes.build } : {})
}

let catalog: OpCatalog | undefined
export function sceneOpCatalog(): OpCatalog {
  catalog ??= withFingerprint(sceneOpCatalogBody())
  return catalog
}

/** `guide scene` (the topics), `guide scene ops` or `guide scene animation` (a group's operations) */
export function sceneGuideText(group?: string): string {
  if (!group) return sceneGuideIndex()
  return group === 'animation' ? sceneAnimationGuide() : sceneOpsGuide()
}

/** `guide scene recipe|gallery`: the texts of `./recipe`, loaded on use */
export async function sceneRecipeGuide(topic: 'recipe' | 'gallery'): Promise<string> {
  const load = sceneRecipes.source
  try {
    return topic === 'recipe' ? await recipeGuideText(load) : await galleryGuideText(load)
  } catch (err) {
    throw new CliError(
      EXIT.file,
      `the ${topic} guide is not available: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      { reason: 'unsupported' },
    )
  }
}

export const SCENE_CHECK_CODES = [...SCENE_CHECKS]

export function sceneIssueDrafts(doc: SceneDoc): IssueDraft[] {
  return checkScene(doc).map((i: SceneIssue) => ({
    code: i.code,
    level: i.level,
    path: i.id ? `node ${i.id}` : i.ids ? `nodes ${i.ids.join(', ')}` : 'scene',
    message: i.message,
    ...(i.ids ? { ids: i.ids } : i.id ? { ids: [i.id] } : {}),
  }))
}
