// SPDX-License-Identifier: Apache-2.0
// Only English is in the first-open bundle; other languages load on demand
// (editors.md, Sheets chrome, First open).
import { LANGS } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'
import { loadLanguage, translator } from '../src/chrome/i18n'
import { chromeStrings, en as chromeEn } from '../src/chrome/strings'
import { englishStrings, loadSheetsStrings, translateSheets } from '../src/renderer/i18n/strings'

describe('Sheets loads the dictionaries of the UI language on demand', () => {
  it('shows English until a language has loaded, then that language', async () => {
    expect(translateSheets('fr', 'appZoomOut')).toBe(englishStrings.appZoomOut)
    expect(translator('fr')('numberFormat')).toBe(chromeEn.numberFormat)
    await loadLanguage('fr')
    expect(translateSheets('fr', 'appZoomOut')).not.toBe(englishStrings.appZoomOut)
    expect(translator('fr')('numberFormat')).toBe('Format de nombre')
  })

  it('pending delimited-save labels fall back to English in a loaded language', async () => {
    await loadSheetsStrings('fr')
    expect(translateSheets('fr', 'appDelimitedSaveKeep', { format: 'TSV' })).toBe('Save as TSV')
  })

  it('has every key in every language', async () => {
    for (const lang of LANGS) {
      await loadSheetsStrings(lang)
      for (const key of Object.keys(englishStrings) as (keyof typeof englishStrings)[])
        expect(translateSheets(lang, key), `${lang} ${key}`).not.toBe(key)
      await loadLanguage(lang)
      if (lang !== 'en') expect(chromeStrings(lang), lang).not.toBe(chromeEn)
    }
  }, 60_000)
})
