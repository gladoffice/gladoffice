// SPDX-License-Identifier: Apache-2.0
/**
 * The sound effects' list (docs/spec/sound-effects.md, Sounds), without any signal code: each
 * id, its English name, the file name written into PowerPoint files (PowerPoint's own for its
 * built-ins, `<id>.wav` for the later sounds), its length in seconds, its author (whoever
 * wrote its recipe), and its category and English search words for the sound library
 * (docs/spec/libraries.md, 4). It loads with what shows or searches the sounds, never at an
 * editor's first open (`ids.ts`).
 */
import { FIRST } from './first'
import type { SfxId } from './ids'
import { SFX1 } from './sfx1/ids'
import { SFX2_ROWS } from './sfx2/list'

/** the sound library's categories, in the rail's order; each id is its English name */
export const SFX_CATEGORIES = [
  'interface',
  'transitions',
  'nature',
  'animals',
  'people',
  'home',
  'kitchen',
  'objects',
  'vehicles',
  'machines',
  'sport',
  'games',
  'music',
  'cartoon',
  'science-fiction',
  'horror-and-magic',
  'ambience',
] as const

export type SfxCategory = (typeof SFX_CATEGORIES)[number]

/** a sound's entry: every one has an author */
export interface SfxInfo {
  id: SfxId
  label: string
  file: string
  seconds: number
  author: string
  source?: string
  category: SfxCategory
  /** English search words */
  tags: readonly string[]
  /** a seamless loop: finished with `finishLoop`, a looped clip on a video's lane */
  loop?: boolean
}

/** one line of `sfx2/list.ts`, whose fields `scripts/sfx-list.ts` writes in this order */
function fromRow(row: string): SfxInfo {
  const [id, category, label, seconds, loop, author, tags] = row.split('|') as string[]
  return {
    id: id as SfxId,
    category: category as SfxCategory,
    tags: tags!.split(','),
    label: label!,
    file: `${id}.wav`,
    seconds: Number(seconds),
    loop: loop === 'loop',
    author: author!,
  }
}

export const SFX: readonly SfxInfo[] = [...FIRST, ...SFX1, ...SFX2_ROWS.map(fromRow)]

const BY_ID = new Map(SFX.map((s) => [s.id, s]))

/** a sound's entry in the list */
export const sfxInfo = (id: SfxId): SfxInfo => BY_ID.get(id)!
