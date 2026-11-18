// SPDX-License-Identifier: Apache-2.0
/**
 * Searching the sound effects library (docs/spec/libraries.md, 4): every word of the query
 * must match a sound's name (in the interface language and English), its category's name
 * (both; a category's id is its English name) or one of its tags. A Latin word matches the
 * start of a word, a word in a script without spaces anywhere. Ranked name first, then
 * category, then tag; ties in the order of the names in the interface language. No DOM.
 */
import { SFX, type SfxCategory, type SfxId } from './ids'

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

/**
 * The sounds every word of `query` matches, best first; every sound, in the order of their
 * names in `lang`, for an empty query.
 */
export function searchSfx(query: string, names: SfxNames, lang: string): SfxId[] {
  const terms = [...new Set(normalize(query).split(' ').filter(Boolean))]
  const scored: { id: SfxId; name: string; score: number }[] = []
  for (const sound of SFX) {
    const name = names.sounds[sound.id]
    const fields = [
      normalize(`${name} ${sound.label}`),
      normalize(`${names.categories[sound.category]} ${sound.category}`),
      normalize(sound.tags.join(' ')),
    ]
    let score = 0
    for (const term of terms) {
      const anywhere = NO_SPACES.test(term)
      const field = fields.findIndex((text) =>
        anywhere ? text.includes(term) : ` ${text}`.includes(` ${term}`),
      )
      if (field < 0) {
        score = -1
        break
      }
      score += WEIGHTS[field as 0 | 1 | 2]
    }
    if (score >= 0) scored.push({ id: sound.id, name, score })
  }
  const collator = new Intl.Collator(lang)
  return scored
    .sort((a, b) => b.score - a.score || collator.compare(a.name, b.name))
    .map((entry) => entry.id)
}
