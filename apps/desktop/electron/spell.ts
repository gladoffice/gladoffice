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

/** `changed`: every open tab keeps its own answers, so each is told to check again */
export function spellCommands(
  session: SpellSession,
  platform: NodeJS.Platform,
  changed: () => void = () => {},
) {
  // Chromium downloads Hunspell dictionaries from Google on Linux, and on Windows for a
  // language the system has no proofing for, even with `spellcheck: false` (seen 2026-12-10):
  // they come from our own site, which hosts none yet
  session.setSpellCheckerDictionaryDownloadURL('https://font0.gladoffice.com/dict/')
  const linux = platform === 'linux'
  if (linux) session.setSpellCheckerLanguages([])
  // Linux would fetch a dictionary at once; macOS ignores the setter and picks the language itself
  const fixed = linux || platform === 'darwin'
  const languages = () =>
    fixed
      ? { active: [], available: [] }
      : {
          active: session.getSpellCheckerLanguages(),
          available: session.availableSpellCheckerLanguages,
        }
  return {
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
