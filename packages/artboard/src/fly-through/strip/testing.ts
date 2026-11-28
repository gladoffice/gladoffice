// SPDX-License-Identifier: Apache-2.0
// Test helpers of the platformer: library assets read from the fetched library
// (`bun run assets:fetch` puts it in apps/svg/library), and a fly-through of each theme. Never a
// package export.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { StripItem, StripFlyThrough } from '../../types-fly-through'
import { flyThroughTrack, type Track } from '../track'
import { chooseTheme } from './choose'

const BUNDLES = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../apps/svg/library/bundles/',
)

/** the fetched library is here (tests that draw real assets skip without it) */
export const hasLibrary = existsSync(BUNDLES)

let library: Map<string, string> | null = null

/** a library asset's SVG by id */
export async function readLibraryAsset(id: string): Promise<string | undefined> {
  if (!library) {
    library = new Map()
    for (const name of readdirSync(BUNDLES).filter((n) => n.endsWith('.json'))) {
      const bundle = JSON.parse(readFileSync(BUNDLES + name, 'utf8')) as {
        assets: Record<string, string>
      }
      for (const [key, svg] of Object.entries(bundle.assets)) library.set(key, svg)
    }
  }
  return library.get(id)
}

/** three stops on a 1920 × 1080 frame */
export const FRAME = { width: 1920, height: 1080 }
export const STOPS = [{ id: 's1' }, { id: 's2' }, { id: 's3' }]

/** a few items between the first and second stops: a block, a coin, a gap, a hazard, a step */
export const ITEMS: StripItem[] = [
  { id: 'b1', stop: 's1', dx: 1500, role: 'block' },
  { id: 'c1', stop: 's1', dx: 1800, role: 'coin', y: 330 },
  { id: 'g1', stop: 's1', dx: 2300, role: 'gap' },
  { id: 'h1', stop: 's2', dx: 1300, role: 'hazard' },
  { id: 'p1', stop: 's2', dx: 1600, role: 'step', w: 760 },
  { id: 'f1', stop: 's2', dx: 300, role: 'prop' },
]

/** a fly-through of the theme with the items above, and its track */
export async function themedFlyThrough(
  theme: string,
): Promise<{ flyThrough: StripFlyThrough; track: Track }> {
  const flyThrough = await chooseTheme(
    { kind: 'strip', theme, items: ITEMS },
    theme,
    readLibraryAsset,
  )
  return { flyThrough, track: flyThroughTrack(flyThrough, STOPS, FRAME) }
}
