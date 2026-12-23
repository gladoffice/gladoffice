// SPDX-License-Identifier: Apache-2.0
/**
 * 3D scenes (`.glb`, docs/spec/scene3d.md, AI and outside agents): the scene document of
 * `@gladoffice/scene3d-core` in Node: opening and saving, the shared op catalog and guide,
 * and the checker as the CLI's check envelope. Nothing is rendered here.
 */
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { SceneDoc, type RecipeBuilder } from '@gladoffice/scene3d-core/doc'
import {
  checkScene,
  galleryGuideText,
  recipeGuideText,
  sceneAnimationGuide,
  SCENE_CHECKS,
  sceneGuideIndex,
  sceneOpCatalogBody,
  sceneModellingGuide,
  sceneOpsGuide,
  type ModelLibrary,
  type ModelLibraryHit,
  type RecipeLoader,
  type SceneIssue,
} from '@gladoffice/scene3d-core/agent'
import { dracoFiles } from '@gladoffice/scene3d-core/io/decoders'
import type { IssueDraft } from '../check'
import { realizedPath } from '../fs'
import { withFingerprint, type OpCatalog } from '../op-catalog'
import { dracoDecoderFiles, modelLibraryDir } from '../resources'
import { NewerFormatError } from '@gladoffice/platform/newer-format'
import { CliError, EXIT, newerFormatError } from '../result'

/** the files `model3d read` and `model3d check` open; `apply` and `create` write GLB */
export const SCENE_INPUTS = ['glb', 'gltf', 'obj', 'stl'] as const

/**
 * What recipes need from `./recipe`. Left empty, the core imports it on use; the tests set
 * stand-ins (docs/spec/scene3d.md, AI and outside agents).
 */
export const sceneRecipes: { build?: RecipeBuilder; source?: RecipeLoader } = {}

/**
 * Where the model library's files are (`models/<id>.glb`): the package's own `files/`, which
 * `bun run assets:fetch` fills in a checkout; the npm package has none, so there the library
 * is not installed. The tests set `dir`.
 */
export const sceneLibrary: { dir?: string } = {}

/** the fetched model library, or undefined when its files are not there */
export function cliLibrary(): ModelLibrary | undefined {
  const dir = sceneLibrary.dir ?? modelLibraryDir()
  if (!dir || !existsSync(join(dir, 'models'))) return undefined
  const library = () => import('@gladoffice/model-library')
  return {
    async search(query, options = {}) {
      const { loadCatalogue, search, MODEL_CATEGORIES } = await library()
      const category = options.category as (typeof MODEL_CATEGORIES)[number] | undefined
      if (category !== undefined && !MODEL_CATEGORIES.includes(category))
        throw new Error(`no category "${category}"; the categories: ${MODEL_CATEGORIES.join(', ')}`)
      const found = search(await loadCatalogue(), { query, ...(category ? { category } : {}) })
      return found.slice(0, options.limit ?? 20).map((e): ModelLibraryHit => ({
        id: e.id,
        name: e.name,
        category: e.category,
        size: e.size,
        triangles: e.triangles,
      }))
    },
    async bytes(id) {
      const entry = (await (await library()).loadCatalogue()).models.find((m) => m.id === id)
      if (!entry) throw new Error(`no library model "${id}": find one with model3d_library_search`)
      const path = join(dir, entry.file)
      if (!existsSync(path)) throw new Error(`the library file of "${id}" is missing`)
      return new Uint8Array(readFileSync(path))
    },
  }
}

export async function openScene(bytes: Uint8Array, path: string): Promise<SceneDoc> {
  // three's own relative URLs do not reach the decoder from a bundled chunk
  Object.assign(dracoFiles, dracoDecoderFiles())
  try {
    return await SceneDoc.open(bytes, basename(path), {
      ...(sceneRecipes.build ? { buildRecipe: sceneRecipes.build } : {}),
      // a newer major opens as plain geometry, which a write would put over its extras
      onNewer: (newer) => {
        throw new NewerFormatError(newer)
      },
    })
  } catch (err) {
    const newer = newerFormatError(err)
    if (newer) throw newer
    throw new CliError(
      EXIT.conversion,
      `cannot read ${basename(path)} as a 3D scene: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      { reason: 'invalid_file' },
    )
  }
}

/**
 * A scene is never written over its own file when the file has parts a save leaves out
 * (docs/spec/scene3d.md, Saving and opening): the editor's first Save asks where, the command
 * line needs `--out`.
 */
export function assertKeepsScene(doc: SceneDoc, input: string, output: string): void {
  const { notKept } = doc.rest
  if (!notKept.length || realizedPath(output) !== realizedPath(input)) return
  throw new CliError(
    EXIT.usage,
    `${basename(input)} has parts that saving leaves out: ${notKept.join(', ')}; it is not written over`,
    { not_kept: notKept },
    {
      reason: 'unsupported',
      suggestion: 'write the result to another path (--out); the file itself stays as it is',
    },
  )
}

export function newScene(): SceneDoc {
  return SceneDoc.create(sceneRecipes.build ? { buildRecipe: sceneRecipes.build } : {})
}

let catalog: OpCatalog | undefined
export function sceneOpCatalog(): OpCatalog {
  catalog ??= withFingerprint(sceneOpCatalogBody())
  return catalog
}

/** `guide 3d` (the topics), `guide 3d ops`, `animation` or `modelling` (a group's operations) */
export function sceneGuideText(group?: string): string {
  if (!group) return sceneGuideIndex()
  if (group === 'animation') return sceneAnimationGuide()
  return group === 'modelling' ? sceneModellingGuide() : sceneOpsGuide()
}

/** `guide 3d recipe|gallery`: the texts of `./recipe`, loaded on use */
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
