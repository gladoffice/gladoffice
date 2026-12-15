// SPDX-License-Identifier: Apache-2.0
// Spelling in the documents editor (docs/spec/desktop-electron.md, Spelling in the documents
// editor): the page checks words through the preload; languages and the dictionary are here.
import type { Session } from 'electron'

type SpellSession = Pick<
  Session,
  | 'availableSpellCheckerLanguages'
  | 'getSpellCheckerLanguages'
  | 'setSpellCheckerLanguages'
  | 'addWordToSpellCheckerDictionary'
  | 'setSpellCheckerDictionaryDownloadURL'
>

// Chromium downloads Hunspell dictionaries from Google on Linux, and on Windows for a
// language the system has no proofing for, even with `spellcheck: false` (seen 2026-12-10):
// they come from our own site (tools/spell-dicts.mjs), under lower-case names
const DICTIONARIES = 'https://font0.gladoffice.com/dict/'

/**
 * For a session that shows no page. Each session starts loading the app language's
 * dictionary as it is made, so call this in the same tick (seen 2026-12-13).
 */
export function withoutSpelling<S extends SpellSession>(session: S): S {
  session.setSpellCheckerDictionaryDownloadURL(DICTIONARIES)
  session.setSpellCheckerLanguages([])
  return session
}

/**
 * `changed`: every open tab keeps its own answers, so each is told to check again. On Linux
 * the languages in use wait for `resume()`: the session would download their dictionaries at
 * once, before the no-network switch is read.
 */
export function spellCommands(
  session: SpellSession,
  platform: NodeJS.Platform,
  changed: () => void = () => {},
) {
  session.setSpellCheckerDictionaryDownloadURL(DICTIONARIES)
  const held = platform === 'linux' ? session.getSpellCheckerLanguages() : []
  if (held.length) session.setSpellCheckerLanguages([])
  // macOS ignores the setter and picks the language itself
  const fixed = platform === 'darwin'
  const languages = () =>
    fixed
      ? { active: [], available: [] }
      : {
          active: session.getSpellCheckerLanguages(),
          available: session.availableSpellCheckerLanguages,
        }
  return {
    resume() {
      if (held.length && !session.getSpellCheckerLanguages().length)
        session.setSpellCheckerLanguages(held)
    },
    spell_languages: languages,
    spell_set_languages(wanted: string[]) {
      const kept = fixed
        ? []
        : wanted.filter((code) => session.availableSpellCheckerLanguages.includes(code))
      if (kept.length) session.setSpellCheckerLanguages(kept)
      changed()
      return languages()
    },
    spell_add_word(word: string): boolean {
      const trimmed = word.trim()
      const added = !!trimmed && session.addWordToSpellCheckerDictionary(trimmed)
      if (added) changed()
      return added
    },
  }
}
