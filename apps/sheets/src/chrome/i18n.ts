// SPDX-License-Identifier: Apache-2.0
import { format, platformShortcuts, type Lang, type Params } from '@gladoffice/i18n'
import { onShellLanguageChanged } from '@gladoffice/ui'
import {
  isSheetsKey,
  loadSheetsStrings,
  translateSheets,
  type StringKey,
} from '../renderer/i18n/strings'
import { chromeStrings, loadChromeStrings, type ChromeStringKey } from './strings'

/** The Sheets dictionaries (21 languages, `zh` defines the key set). */
export type SheetsKey = StringKey
export { isSheetsKey }
/** Any label the chrome shows: a Sheets key, or one of the chrome's own keys. */
export type ChromeKey = SheetsKey | ChromeStringKey
export type Translate = (key: ChromeKey, params?: Params) => string

/** A translator bound to one language; the chrome derives a new one on every switch. */
export function translator(lang: Lang): Translate {
  const own: Record<string, string> = chromeStrings(lang)
  return (key, params) => {
    const text = own[key]
    return text === undefined
      ? translateSheets(lang, key as SheetsKey, params)
      : format(platformShortcuts(text, lang), params)
  }
}

/**
 * Loads every dictionary a language needs. A failed load (offline before the chunk
 * was cached) resolves anyway: the labels then stay English.
 */
export function loadLanguage(lang: Lang): Promise<void> {
  return Promise.all([loadSheetsStrings(lang), loadChromeStrings(lang)]).then(
    () => undefined,
    () => undefined,
  )
}

let latest: Lang | undefined
/**
 * The shell's language switch, delivered once the new language's dictionaries have
 * loaded, so no label shows a key or a mix of languages. A later switch wins over
 * an earlier one still loading; every listener hears the same switch in one task.
 */
export function onLanguageReady(handler: (lang: Lang) => void): () => void {
  return onShellLanguageChanged((next) => {
    latest = next
    void loadLanguage(next).then(() => {
      if (latest === next) handler(next)
    })
  })
}
