// SPDX-License-Identifier: Apache-2.0
/**
 * The scene guide (docs/spec/scene3d.md, AI and outside agents): the topics `ops` (the
 * scene's operations with their usage and fields), `animation` (the keys, clips and
 * duration), `modelling` (`mesh` and `boolean`, with the mesh tools' usage), `recipe` (the recipe authoring guide
 * of `./recipe`) and `gallery` (the built-in recipes and their parameters).
 */
import { didYouMean, opGroupTopics, type GuideTopic } from '@gladoffice/platform/op-catalog'
import type { Recipe } from '../doc/types'
import { MESH_USAGE } from '../mesh/usage'
import { sceneOpCatalogBody, type SceneOpGroup } from './catalog'

/** what the agent needs of `./recipe`; tests and the CLI may inject one */
export interface RecipeSource {
  recipeGuide(): Promise<string>
  galleryList(): { id: string }[]
  loadGalleryRecipe(id: string): Promise<Recipe>
}
export type RecipeLoader = () => Promise<RecipeSource>

/** `./recipe`, imported on first use */
export const defaultRecipes: RecipeLoader = async () => {
  const module = (await import('../recipe/index')) as unknown as Partial<RecipeSource>
  if (!module.recipeGuide || !module.galleryList || !module.loadGalleryRecipe)
    throw new Error('recipes are not available')
  return module as RecipeSource
}

/** the guide's topics with one line each (the guide tool lists them) */
export const SCENE_GUIDE_TOPICS = [
  {
    name: 'ops',
    summary:
      'the scene operations (add, remove, transform, set, material…) with their usage and fields',
  },
  {
    name: 'animation',
    summary: 'animation: keys of the scene clip, model clips, duration and frame rate',
  },
  {
    name: 'modelling',
    summary: "modelling: edits of a node's mesh (extrude, bevel, loop cut…) and boolean",
  },
  {
    name: 'recipe',
    summary: 'the recipe format for parametric objects: parameters, parts, expressions, CSG',
  },
  {
    name: 'gallery',
    summary: 'the built-in recipes and their parameters; add one by its id',
  },
] as const

export type SceneGuideTopic = (typeof SCENE_GUIDE_TOPICS)[number]['name']

const INTRO = [
  'Scene operations (model3d_apply ops): a JSON array; every entry has "op". A batch is one undo step: a rejected operation names its index, reason and usage, and in a strict batch (the default) nothing changes.',
  "Units are metres, Y is up, right-handed (glTF); angles are degrees, Euler XYZ; colours are #rrggbb. A primitive's position is the bottom centre of its shape: a sphere of radius r at y = h touches y = h and its centre is at h + r; to stack, put the next one at the top of the one below. The front faces +Z (the front view looks from +Z): put faces and fronts on +Z. Lights and cameras face -Z; one added without rotation faces the origin.",
  'Nodes are addressed by the ids model3d_read lists; an add may name its own id to use it later in the batch. A parent is the scene (left out or null) or a group.',
  'A parametric object is an add of a recipe node: a recipe object (guide recipe), or a gallery id such as "table" (guide gallery). Its params change with set.',
]

const ANIMATION_INTRO = [
  'Animation is glTF animation. The scene has one clip of its own, the scene clip (id "scene", 5 s at 30 frames per second by default), that holds the keys: a track is one property of one node, a key is a time in seconds (0 to the duration), a value and an ease to the next key (linear, step or smooth).',
  "Keyable properties: position, rotation (degrees), scale, visible; a primitive's color, opacity, emissiveIntensity; a light's color and intensity; a perspective camera's fov; a model's morph:<target name>. Two keys make a motion: key the start and the end.",
  "A model file's own clips (c1, c2, …) play as they are: trim, loop, speed, play or remove them with clip and clipRemove; their keys are not edited.",
  'model3d_read reports the animation compactly (duration, fps, model clips, tracks with their key counts); model3d_read with keys "<node id>" gives that node\'s keys in full.',
]

const MODELLING_INTRO = [
  "Modelling edits a node's polygon mesh: one mesh operation is one tool on the selection it names, one undo step. A primitive or a recipe becomes a plain mesh (a model node) first, in the same step: its sizes or parameters no longer apply. A model's meshes are its parts, numbered from 0.",
  'A selection is { mode: "vertex", verts: [...] }, { mode: "edge", edges: [[a, b], ...] } or { mode: "face", faces: [...] }, by the vertex and face numbers of the mesh as it is now; a tool\'s new elements are numbered after the old ones. A refused edit names the reason and the tool\'s usage.',
  'boolean joins b to a, cuts it from a or intersects them; a keeps the result as one mesh and b is removed.',
]

/** `modelling`: how mesh edits work, the mesh tools' usage, then each modelling operation */
export const sceneModellingGuide = (): string =>
  groupGuide('modelling', [
    ...MODELLING_INTRO,
    '',
    'Mesh tools (edit):',
    ...Object.values(MESH_USAGE).map((usage) => `  ${usage}`),
  ])

/** one group's text: the intro, its usage lines, then each operation's note, fields and examples */
function groupGuide(group: SceneOpGroup, intro: string[]): string {
  const catalog = sceneOpCatalogBody()
  const usage = catalog.ops.filter((e) => e.group === group).map((e) => `  ${e.op} ${e.signature}`)
  const text = opGroupTopics(catalog)
    .find((t) => t.name === group)!
    .text()
  return [...intro, '', 'Usage:', ...usage, '', text].join('\n')
}

/** `ops`: the intro, then each scene operation with its usage line, note, fields and examples */
export const sceneOpsGuide = (): string => groupGuide('ops', INTRO)

/** `animation`: how animation works, then each animation operation as `ops` shows them */
export const sceneAnimationGuide = (): string => groupGuide('animation', ANIMATION_INTRO)

/** the guide's index: the topics */
export function sceneGuideIndex(): string {
  return [
    'The scene guide (`.glb` scenes). Topics:',
    ...SCENE_GUIDE_TOPICS.map((t) => `  ${t.name}: ${t.summary}`),
    `Operations: ${sceneOpCatalogBody()
      .ops.map((e) => e.op)
      .join(', ')}.`,
  ].join('\n')
}

/** `recipe`: the authoring guide of `./recipe` */
export async function recipeGuideText(recipes: RecipeLoader = defaultRecipes): Promise<string> {
  const guide = await (await recipes()).recipeGuide()
  return [
    guide.trim(),
    '',
    'Add one: {"op":"add","node":{"kind":"recipe","recipe":{…the recipe…},"params":{…values…}}}; change its values with {"op":"set","id":"<id>","params":{…}}.',
  ].join('\n')
}

const range = (p: NonNullable<Recipe['params']>[number]) =>
  `${p.id} ${p.value} (${p.min} to ${p.max}${p.integer ? ', whole' : ''})`

/** `gallery`: each built-in recipe's id, name and parameters */
export async function galleryGuideText(recipes: RecipeLoader = defaultRecipes): Promise<string> {
  const source = await recipes()
  const lines = await Promise.all(
    source.galleryList().map(async ({ id }) => {
      const recipe = await source.loadGalleryRecipe(id)
      const params = (recipe.params ?? []).map(range).join(', ')
      return `  ${id}: "${recipe.name}"${params ? `; ${params}` : ''}`
    }),
  )
  return [
    'The gallery: built-in recipes, by id. Add one with its id as the recipe and the values you want; the rest keep their defaults:',
    '  {"op":"add","node":{"kind":"recipe","recipe":"table","params":{"width":1.6}}}',
    'A changed design is a recipe object of its own (guide recipe).',
    '',
    ...lines,
  ].join('\n')
}

/** the guide tool's topics (the texts of recipe and gallery load on use: see `sceneGuide`) */
export function sceneGuideTopics(): GuideTopic[] {
  return SCENE_GUIDE_TOPICS.map((t) => ({
    ...t,
    text:
      t.name === 'ops'
        ? sceneOpsGuide
        : t.name === 'animation'
          ? sceneAnimationGuide
          : t.name === 'modelling'
            ? sceneModellingGuide
            : () => `Read with guide {"topic": "${t.name}"}.`,
  }))
}

/** a topic's text, or a refusal that lists the topics */
export async function sceneGuide(
  topic: unknown,
  recipes: RecipeLoader = defaultRecipes,
): Promise<{ output: string; isError?: true }> {
  const name = typeof topic === 'string' ? topic.trim() : ''
  try {
    if (name === 'ops') return { output: sceneOpsGuide() }
    if (name === 'animation') return { output: sceneAnimationGuide() }
    if (name === 'modelling') return { output: sceneModellingGuide() }
    if (name === 'recipe') return { output: await recipeGuideText(recipes) }
    if (name === 'gallery') return { output: await galleryGuideText(recipes) }
  } catch (error) {
    return { output: error instanceof Error ? error.message : String(error), isError: true }
  }
  const names = SCENE_GUIDE_TOPICS.map((t) => t.name)
  const guess = name ? didYouMean(name, names) : undefined
  return {
    output: `${name ? `Unknown topic "${name}"` : 'topic is required'}${guess ? ` (did you mean "${guess}"?)` : ''}. Topics: ${names.join(', ')}.`,
    isError: true,
  }
}
