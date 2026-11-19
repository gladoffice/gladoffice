// SPDX-License-Identifier: Apache-2.0
/**
 * The built-in sounds' names in a UI language, for an editor outside the artboard (the Audio
 * editor's Import audio, docs/spec/audio.md, Sound effects): only the artboard dictionary of
 * that language is fetched, the same chunk the artboard loads, never the dictionary module
 * with its English table and runes.
 */
import { uiLang } from '@gladoffice/i18n/lazy-strings'
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import { SOUND_LABELS } from './labels'

const dictionaries = import.meta.glob<{ default: Record<string, string> }>([
  '../i18n/locales/*.ts',
  '!../i18n/locales/*.test.ts',
])

/**
 * each sound's name in `lang`; English (the key without its context) where it has none or
 * still holds the English placeholder (the key itself, docs/spec/i18n.md)
 */
export async function soundLabelsIn(lang: string): Promise<Record<SfxId, string>> {
  const code = uiLang(lang)
  const load = code === 'en' ? undefined : dictionaries[`../i18n/locales/${code}.ts`]
  const table = load ? (await load()).default : {}
  const ids = Object.keys(SOUND_LABELS) as SfxId[]
  return Object.fromEntries(
    ids.map((id) => {
      const key = SOUND_LABELS[id]
      const name = table[key]
      return [id, name && name !== key ? name : key.split('|')[0]!]
    }),
  ) as Record<SfxId, string>
}
