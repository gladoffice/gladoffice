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
  // the shared font picker (@gladoffice/fonts FONT_PICKER_STRINGS), keyed by its English
  // source; Design's filter labels are left out, as the Sheets picker has no filters
  'On this device': 'On this device',
  'GladOffice fonts': 'GladOffice fonts',
  'In this document': 'In this document',
  'Show all fonts on this device': 'Show all fonts on this device',
  'Not available on this device': 'Not available on this device',
  'Search {count} fonts…': 'Search {count} fonts…',
  'No fonts match': 'No fonts match',
  'Font family': 'Font family',
  // names for Univer's unnamed controls (univer-names.ts)
  nameBox: 'Name Box',
  definedNames: 'Defined names',
  addSheet: 'Add sheet',
  allSheets: 'All sheets',
  previousSheets: 'Previous sheets',
  nextSheets: 'Next sheets',
}
export type ChromeStringKey = keyof typeof en
export type ChromeStrings = Record<ChromeStringKey, string>

// one chunk per language, loaded with the Sheets dictionaries (editors.md, First open)
const shards = import.meta.glob<{ default: ChromeStrings }>('./i18n/*.ts')
const loaded: Partial<Record<Lang, ChromeStrings>> = { en }

/** Loads a language's chrome strings; English needs no load and has no shard. */
export async function loadChromeStrings(lang: Lang): Promise<void> {
  const load = shards[`./i18n/${lang}.ts`]
  if (!loaded[lang] && load) loaded[lang] = (await load()).default
}

/** The chrome's own strings for a loaded language; English otherwise. */
export function chromeStrings(lang: Lang): ChromeStrings {
  return loaded[lang] ?? en
}
