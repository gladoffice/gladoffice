// SPDX-License-Identifier: Apache-2.0
/**
 * The SVG asset library's browse order (docs/spec/libraries.md, 8): without a search the
 * picker lists the library's assets by the category rail, then the templates that use each
 * (most first), the standard rigs' characters before the assets that move their own way and
 * those before the stills, the newest batch first, and the id. Pure, no DOM.
 */
import usage from '../library-usage.json'

/**
 * The library's batches, oldest first, as their packs were published (svg-asset-library.md,
 * 14). A batch this list does not hold is newer than all of them; add it at the end with the
 * next change here.
 */
export const SVG_BATCHES: readonly string[] = [
  'P1',
  'P2',
  'P3',
  'P4',
  'F2',
  'R3',
  'R5',
  'MP1',
  'PG1-P0',
  'PG1B-B01',
  'PG1B-B02',
  'PG1B-B03',
  'PG1B-B04',
  'PG1B-B05',
  'PG1B-B06',
  'PG1B-B07',
  'PG1B-B08',
  'PG1B-B09',
  'R6',
  'RG2-D00',
  'RG2-D00b',
  'RG2-D01',
  'RG2-D01b',
  'RG2-D01c',
  'RG2-D02',
  'RG2-D04',
  'RG2-D02b',
  'RG2-D03',
  'RG2-D03b',
  'RG2-D04b',
  'RG2-D03c',
  'RG2-D03e',
]

/** what the order reads of an index entry */
export interface OrderedEntry {
  id: string
  category: string
  rig?: string
  batch?: string | null
}

/** how many templates use each asset (`apps/svg/library-usage.json`, the template build's) */
const SVG_ASSET_USES: Readonly<Record<string, number>> = (usage as { uses: Record<string, number> })
  .uses

/** 0 a standard rig's character, 1 an asset that moves its own way, 2 a still */
const rigRank = (rig: string | undefined) =>
  rig === 'humanoid-v1' || rig === 'quadruped-v1' ? 0 : rig === 'parts' || rig === 'frames' ? 1 : 2

/** how new a batch is: higher is newer; an unknown batch the newest, none the oldest */
const batchAge = (batch: string | null | undefined) => {
  if (!batch) return -1
  const at = SVG_BATCHES.indexOf(batch)
  return at < 0 ? SVG_BATCHES.length : at
}

/**
 * `entries` in the browse order: `categories` (the rail; a category it lacks after them), then
 * the uses (`uses`, by id), the rig, the batch and the id.
 */
export function svgBrowseOrder<T extends OrderedEntry>(
  entries: readonly T[],
  categories: readonly string[],
  uses: Readonly<Record<string, number>> = SVG_ASSET_USES,
): T[] {
  const rail = (category: string) => {
    const at = categories.indexOf(category)
    return at < 0 ? categories.length : at
  }
  const count = (id: string) => (Object.hasOwn(uses, id) ? uses[id]! : 0)
  return [...entries].sort(
    (a, b) =>
      rail(a.category) - rail(b.category) ||
      count(b.id) - count(a.id) ||
      rigRank(a.rig) - rigRank(b.rig) ||
      batchAge(b.batch) - batchAge(a.batch) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )
}
