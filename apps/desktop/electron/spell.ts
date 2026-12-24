// SPDX-License-Identifier: Apache-2.0
// Spelling in the documents editor (docs/spec/desktop-electron.md, Spelling in the documents
// editor): the page checks words through the preload; languages and the dictionary are here.
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { Session } from 'electron'

type SpellSession = Pick<
  Session,
  | 'availableSpellCheckerLanguages'
  | 'getSpellCheckerLanguages'
  | 'setSpellCheckerLanguages'
  | 'addWordToSpellCheckerDictionary'
  | 'listWordsInSpellCheckerDictionary'
  | 'removeWordFromSpellCheckerDictionary'
  | 'setSpellCheckerDictionaryDownloadURL'
>

// Chromium downloads Hunspell dictionaries from Google on Linux, and on Windows for a
// language the system has no proofing for, even with `spellcheck: false` (seen 2026-12-10):
// they come from our own site (tools/spell-dicts.mjs), under lower-case names
const DICTIONARIES = 'https://font0.gladoffice.com/dict/'
// a scheme Chromium's download cannot use: it fails without a request
const NO_SITE = 'gladoffice-offline://font0.gladoffice.com/dict/'

// one address for every session, as Chromium keeps it
let address = DICTIONARIES

/**
 * Work fully offline: the download passes no webRequest guard, so the switch has to take its
 * address away (docs/spec/desktop.md, Offline mode).
 */
export function spellingNetwork(session: SpellSession, on: boolean): void {
  address = on ? DICTIONARIES : NO_SITE
  session.setSpellCheckerDictionaryDownloadURL(address)
}

/**
 * For a session that shows no page. Each session starts loading the app language's
 * dictionary as it is made, so call this in the same tick (seen 2026-12-13).
 */
export function withoutSpelling<S extends SpellSession>(session: S): S {
  session.setSpellCheckerDictionaryDownloadURL(address)
  session.setSpellCheckerLanguages([])
  return session
}

function savedLanguages(file: string, available: string[]): string[] {
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return Array.isArray(saved) ? saved.filter((code) => available.includes(code)) : []
  } catch {
    return [] // none chosen yet
  }
}

/**
 * `file` keeps the chosen languages. The sessions without spelling save their empty list in the
 * same profile, and with it that spelling is off: the next start has the app's language alone and
 * marks nothing until `resume()` sets a list again (seen 2026-12-23, Electron 45.7.0).
 * `changed`: every open tab keeps its own answers, so each is told to check again. On Linux
 * the languages in use wait for `resume()`: the session would download their dictionaries at
 * once, before the no-network switch is read.
 */
export function spellCommands(
  session: SpellSession,
  platform: NodeJS.Platform,
  file: string,
  changed: () => void = () => {},
) {
  session.setSpellCheckerDictionaryDownloadURL(address)
  // macOS ignores the setter and picks the language itself
  const fixed = platform === 'darwin'
  const used = fixed ? [] : session.getSpellCheckerLanguages()
  if (platform === 'linux' && used.length) session.setSpellCheckerLanguages([])
  const languages = () =>
    fixed
      ? { active: [], available: [] }
      : {
          active: session.getSpellCheckerLanguages(),
          available: session.availableSpellCheckerLanguages,
        }
  return {
    resume() {
      if (fixed) return
      const saved = savedLanguages(file, session.availableSpellCheckerLanguages)
      if (saved.length || used.length) session.setSpellCheckerLanguages(saved.length ? saved : used)
    },
    /**
     * While a language in use has no dictionary, Chromium accepts every word, whatever the others
     * say. It is dropped for this run; `file` keeps the choice, and the next start tries again.
     */
    downloadFailed(language: string) {
      const left = session.getSpellCheckerLanguages().filter((code) => code !== language)
      if (!left.length || left.length === session.getSpellCheckerLanguages().length) return
      session.setSpellCheckerLanguages(left)
      changed()
    },
    /** Clear all data: no added words, and the app's language as at a first start. */
    async forget(locale: string) {
      for (const word of await session.listWordsInSpellCheckerDictionary())
        session.removeWordFromSpellCheckerDictionary(word)
      if (!fixed) {
        const available = session.availableSpellCheckerLanguages
        const first =
          available.find((code) => code === locale) ??
          available.find((code) => code.split('-')[0] === locale.split('-')[0])
        session.setSpellCheckerLanguages(first ? [first] : [])
      }
      rmSync(file, { force: true })
    },
    // the added words go with them, as `webFrame.isWordMisspelled` refuses those still (seen
    // 2026-12-23, Electron 45.7.0): the page accepts them itself
    spell_languages: async () => ({
      ...languages(),
      words: await session.listWordsInSpellCheckerDictionary(),
    }),
    spell_set_languages(wanted: string[]) {
      const kept = fixed
        ? []
        : wanted.filter((code) => session.availableSpellCheckerLanguages.includes(code))
      if (kept.length) {
        session.setSpellCheckerLanguages(kept)
        try {
          writeFileSync(file, JSON.stringify(kept))
        } catch {
          // a full disk: the choice holds for this run
        }
      }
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
