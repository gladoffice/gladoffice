// SPDX-License-Identifier: Apache-2.0
import { createI18n, format, platformShortcuts, type Lang, type Params } from '@gladoffice/i18n'
import { strings } from '../renderer/i18n/strings'
import { chromeStrings, type ChromeStringKey } from './strings'

/** The Sheets dictionaries (21 languages, `zh` defines the key set). */
export type SheetsKey = keyof typeof strings.zh
export const isSheetsKey = (key: string): key is SheetsKey => key in strings.zh
/** Any label the chrome shows: a Sheets key, or one of the chrome's own keys. */
export type ChromeKey = SheetsKey | ChromeStringKey
export type Translate = (key: ChromeKey, params?: Params) => string

const sheets = createI18n(strings)

/** A translator bound to one language; the chrome derives a new one on every switch. */
export function translator(lang: Lang): Translate {
  const own: Record<string, string> = chromeStrings(lang)
  return (key, params) => {
    const text = own[key]
    return text === undefined
      ? sheets(lang, key as SheetsKey, params)
      : format(platformShortcuts(text), params)
  }
}
