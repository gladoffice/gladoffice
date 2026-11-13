// SPDX-License-Identifier: Apache-2.0
/**
 * The built-in recipes (docs/spec/scene3d.md, Gallery): listed here without loading
 * them; each one is its own JSON file under `gallery/`, imported on use.
 */
import type { Recipe } from './types'

export interface GalleryEntry {
  id: string
  /** The interface string key of its name. */
  nameKey: string
}

const LOADERS = {
  table: () => import('./gallery/table.json'),
  chair: () => import('./gallery/chair.json'),
  shelf: () => import('./gallery/shelf.json'),
  stairs: () => import('./gallery/stairs.json'),
  'door-frame': () => import('./gallery/door-frame.json'),
  'window-wall': () => import('./gallery/window-wall.json'),
  house: () => import('./gallery/house.json'),
  fence: () => import('./gallery/fence.json'),
  gear: () => import('./gallery/gear.json'),
  vase: () => import('./gallery/vase.json'),
  bottle: () => import('./gallery/bottle.json'),
  mug: () => import('./gallery/mug.json'),
  tree: () => import('./gallery/tree.json'),
  'rock-pile': () => import('./gallery/rock-pile.json'),
  podium: () => import('./gallery/podium.json'),
  arch: () => import('./gallery/arch.json'),
  'picture-frame': () => import('./gallery/picture-frame.json'),
  lamp: () => import('./gallery/lamp.json'),
  bench: () => import('./gallery/bench.json'),
  'pipe-elbow': () => import('./gallery/pipe-elbow.json'),
  laptop: () => import('./gallery/laptop.json'),
  phone: () => import('./gallery/phone.json'),
  'bar-chart': () => import('./gallery/bar-chart.json'),
  trophy: () => import('./gallery/trophy.json'),
  signpost: () => import('./gallery/signpost.json'),
  crate: () => import('./gallery/crate.json'),
  barrel: () => import('./gallery/barrel.json'),
  'street-lamp': () => import('./gallery/street-lamp.json'),
  car: () => import('./gallery/car.json'),
  bookcase: () => import('./gallery/bookcase.json'),
  'potted-plant': () => import('./gallery/potted-plant.json'),
  cactus: () => import('./gallery/cactus.json'),
  sailboat: () => import('./gallery/sailboat.json'),
  rocket: () => import('./gallery/rocket.json'),
  lighthouse: () => import('./gallery/lighthouse.json'),
  windmill: () => import('./gallery/windmill.json'),
  sofa: () => import('./gallery/sofa.json'),
  desk: () => import('./gallery/desk.json'),
  teapot: () => import('./gallery/teapot.json'),
  bicycle: () => import('./gallery/bicycle.json'),
} satisfies Record<string, () => Promise<{ default: unknown }>>

type GalleryId = keyof typeof LOADERS

/** `door-frame` → `recipeDoorFrame`. */
const nameKey = (id: string) =>
  'recipe' + id.replace(/(^|-)([a-z])/g, (_m, _d: string, c: string) => c.toUpperCase())

/** The gallery in menu order: ids and name keys, without loading any recipe. */
export function galleryList(): GalleryEntry[] {
  return Object.keys(LOADERS).map((id) => ({ id, nameKey: nameKey(id) }))
}

/** Loads one built-in recipe; a fresh copy each time. */
export async function loadGalleryRecipe(id: string): Promise<Recipe> {
  if (!Object.hasOwn(LOADERS, id)) throw new Error(`no gallery recipe "${id}"`)
  const mod = await LOADERS[id as GalleryId]()
  return structuredClone(mod.default as unknown) as Recipe
}
