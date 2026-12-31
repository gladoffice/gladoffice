// SPDX-License-Identifier: Apache-2.0
/**
 * Searching the sound effects library (docs/spec/libraries.md, 4): every word of the query
 * must match a sound's name (in the interface language and English), its category's name
 * (both; a category's id is its English name) or one of its tags. A Latin word matches the
 * start of a word, a word in a script without spaces anywhere. Ranked name first, then
 * category, then tag; ties in the order of the names in the interface language. No query
 * lists every sound in the browse order. No DOM.
 */
import type { SfxId } from './ids'
import { SFX, SFX_CATEGORIES, type SfxCategory } from './list'
import usage from './usage.json'

/** how many templates use each sound (`usage.json`, the template build's; libraries.md, 8) */
const USES: Readonly<Record<string, number>> = (usage as { uses: Record<string, number> }).uses

/**
 * Every sound in the browse order (docs/spec/libraries.md, 8): the categories in the rail's
 * order, then the templates that use it (`uses`, most first), the shorter first, the later
 * row of `SFX` first.
 */
export function sfxBrowseOrder(uses: Readonly<Record<string, number>> = USES): SfxId[] {
  const count = (id: string) => (Object.hasOwn(uses, id) ? uses[id]! : 0)
  return SFX.map((sound, row) => ({ sound, row }))
    .sort(
      (a, b) =>
        SFX_CATEGORIES.indexOf(a.sound.category) - SFX_CATEGORIES.indexOf(b.sound.category) ||
        count(b.sound.id) - count(a.sound.id) ||
        a.sound.seconds - b.sound.seconds ||
        b.row - a.row,
    )
    .map(({ sound }) => sound.id)
}

/** the names the interface language gives the sounds and the categories */
export interface SfxNames {
  sounds: Readonly<Record<SfxId, string>>
  categories: Readonly<Record<SfxCategory, string>>
}

/** Lower case, Latin accents dropped, anything but letters and digits a single space. */
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()

const NO_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u

/** a field's weight: name, category, tags */
const WEIGHTS = [4, 2, 1] as const

/** a field's weight for `term`, or -1 when no field has it */
function weightOf(fields: readonly string[], term: string): number {
  const anywhere = NO_SPACES.test(term)
  const field = fields.findIndex((text) =>
    anywhere ? text.includes(term) : ` ${text}`.includes(` ${term}`),
  )
  return field < 0 ? -1 : WEIGHTS[field as 0 | 1 | 2]
}

/**
 * The sounds every word of `query` matches, best first; every sound, in the browse order
 * (`sfxBrowseOrder`), for an empty query. Then the sounds that every one of the query's
 * lexicon `positions` matches through one of its words or English concepts
 * (docs/spec/libraries.md, 9, Search in any language), ranked the same way.
 */
export function searchSfx(
  query: string,
  names: SfxNames,
  lang: string,
  positions: readonly (readonly string[])[] = [],
): SfxId[] {
  const terms = [...new Set(normalize(query).split(' ').filter(Boolean))]
  if (!terms.length) return sfxBrowseOrder()
  const alternatives = positions.map((alts) => alts.map(normalize).filter(Boolean))
  const own: { id: SfxId; name: string; score: number }[] = []
  const more: typeof own = []
  for (const sound of SFX) {
    const name = names.sounds[sound.id]
    const fields = [
      normalize(`${name} ${sound.label}`),
      normalize(`${names.categories[sound.category]} ${sound.category}`),
      normalize(sound.tags.join(' ')),
    ]
    const score = (choices: readonly (readonly string[])[]) => {
      let sum = 0
      for (const alts of choices) {
        const best = Math.max(-1, ...alts.map((alt) => weightOf(fields, alt)))
        if (best < 0) return -1
        sum += best
      }
      return sum
    }
    const plain = score(terms.map((term) => [term]))
    if (plain >= 0) own.push({ id: sound.id, name, score: plain })
    else if (alternatives.length) {
      const extra = score(alternatives)
      if (extra >= 0) more.push({ id: sound.id, name, score: extra })
    }
  }
  const collator = new Intl.Collator(lang)
  const ranked = (list: typeof own) =>
    list
      .sort((a, b) => b.score - a.score || collator.compare(a.name, b.name))
      .map((entry) => entry.id)
  return [...ranked(own), ...ranked(more)]
}
