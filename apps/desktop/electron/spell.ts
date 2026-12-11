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
>

export function spellCommands(session: SpellSession, platform: NodeJS.Platform) {
  // Chromium would download a Linux language's dictionary at once, and ours are not hosted yet
  const linux = platform === 'linux'
  const languages = () =>
    linux
      ? { active: [], available: [] }
      : {
          active: session.getSpellCheckerLanguages(),
          available: session.availableSpellCheckerLanguages,
        }
  return {
    spell_languages: languages,
    spell_set_languages(wanted: string[]) {
      const kept = linux
        ? []
        : wanted.filter((code) => session.availableSpellCheckerLanguages.includes(code))
      if (kept.length) session.setSpellCheckerLanguages(kept)
      return languages()
    },
    spell_add_word(word: string): boolean {
      const trimmed = word.trim()
      return !!trimmed && session.addWordToSpellCheckerDictionary(trimmed)
    },
  }
}
