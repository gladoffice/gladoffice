// SPDX-License-Identifier: MIT
/**
 * Beats for video template authors (docs/spec/video.md, 3, Beat grid): the grid of a
 * template's library music, from the music library's catalogue, and the engine's own
 * conversions, so an authoring script writes `at: beatsToMs(grid, 16)` instead of ms.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  beatGrid,
  beatTimes,
  beatsToMs,
  msToBeats,
  nearestBeat,
  tempoOf,
} from '../../../artboard/src/video/beats.ts'

export { beatTimes, beatsToMs, msToBeats, nearestBeat }

const CATALOG = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'music-library',
  'library',
  'catalog.json',
)

/**
 * The beat grid of `template`'s music (its earliest-starting Music clip whose piece the
 * catalogue knows, or that gives its own `bpm`), or null. `catalog`: the catalogue's path.
 */
export function templateBeatGrid(template, catalog = CATALOG) {
  const pieces = existsSync(catalog) ? JSON.parse(readFileSync(catalog, 'utf8')).pieces : []
  const byId = new Map(pieces.map((p) => [p.id, p]))
  return beatGrid(template, (id) => (byId.has(id) ? tempoOf(byId.get(id)) : null))
}
