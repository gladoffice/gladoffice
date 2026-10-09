// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'

/**
 * Chrome labels the Sheets dictionaries lack. English is the source and defines
 * the key set; every other language lives in `./i18n/<lang>.ts` and declares
 * `satisfies Record<ChromeStringKey, string>`.
 */
export const en = {
  numberFormat: 'Number format',
  colorOptions: '{label} options',
}
export type ChromeStringKey = keyof typeof en
export type ChromeStrings = Record<ChromeStringKey, string>

const shards = import.meta.glob<{ default: ChromeStrings }>('./i18n/*.ts', { eager: true })

/** The chrome's own strings for a language; English when no shard exists. */
export function chromeStrings(lang: Lang): ChromeStrings {
  return shards[`./i18n/${lang}.ts`]?.default ?? en
}
