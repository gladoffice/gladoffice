// SPDX-License-Identifier: Apache-2.0
/**
 * The built-in sounds an agent finds by words (docs/spec/sound-effects.md, What the agent
 * sees): the app's `sound_search`, the CLI's and MCP's `guide audio sounds`. Loaded with the
 * list and the measured lengths, peaks and bands on the first search.
 */
import { queryPositions } from '@gladoffice/platform/search-lexicon'
import type { SfxId } from './ids'
import { SFX, SFX_CATEGORIES, sfxInfo, type SfxCategory } from './list'
import { SFX_META } from './meta'
import { searchSfx, type SfxNames } from './search'

const ENGLISH: SfxNames = {
  sounds: Object.fromEntries(SFX.map((s) => [s.id, s.label])) as Record<SfxId, string>,
  categories: Object.fromEntries(SFX_CATEGORIES.map((c) => [c, c])) as Record<SfxCategory, string>,
}

/** the sounds `query` finds, best first, one a line; the categories with their counts when none */
export async function findSounds(query: string, limit = 12): Promise<string> {
  const found = query.trim()
    ? searchSfx(query, ENGLISH, 'en', await queryPositions(query, 'en'))
    : []
  if (!found.length) {
    const counts = SFX_CATEGORIES.flatMap((c) => {
      const n = SFX.filter((s) => s.category === c).length
      return n ? [`${c} (${n})`] : []
    })
    return `${query.trim() ? `No sound matches "${query}". ` : ''}${SFX.length} built-in sounds; search by a word or a category: ${counts.join(', ')}.`
  }
  const lines = found.slice(0, limit).map((id) => {
    const { label, category, loop } = sfxInfo(id)
    const { seconds, peak, band } = SFX_META[id]
    return `${id}: ${label}, ${category}, ${seconds} s, ${loop ? 'a seamless loop' : `peak at ${peak} s`}, ${band[0]}–${band[1]} Hz`
  })
  if (found.length > limit) lines.push(`and ${found.length - limit} more: add a word`)
  return lines.join('\n')
}
