// SPDX-License-Identifier: Apache-2.0
import { LANGS } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'

import { loadLanguage } from '../src/chrome/i18n'
import { chromeStrings, en } from '../src/chrome/strings'

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort()

describe('every chrome dictionary has every English key with the same placeholders', () => {
  for (const lang of LANGS.filter((code) => code !== 'en')) {
    it(lang, async () => {
      await loadLanguage(lang)
      const strings = chromeStrings(lang)
      // A missing shard falls back to English; every language must have its own.
      expect(strings).not.toBe(en)
      expect(Object.keys(strings).sort()).toEqual(Object.keys(en).sort())
      for (const [key, text] of Object.entries(en)) {
        const translated = strings[key as keyof typeof en]
        expect(translated.trim(), key).not.toBe('')
        expect(placeholders(translated), key).toEqual(placeholders(text))
      }
    })
  }
})

describe('the shared font picker', () => {
  it('has a chrome key for every string it shows without filters', async () => {
    const { CJK_STYLE_LABELS, FONT_CATEGORIES, FONT_PICKER_STRINGS, SCRIPT_FILTERS } =
      await import('@gladoffice/fonts')
    const filterOnly = new Set<string>([
      'Filter by script',
      ...FONT_CATEGORIES.map((c) => c.label),
      ...SCRIPT_FILTERS.map((s) => s.label),
      ...Object.values(CJK_STYLE_LABELS),
    ])
    const shown = FONT_PICKER_STRINGS.filter((source) => !filterOnly.has(source))
    expect(shown.filter((source) => !(source in en))).toEqual([])
  })
})
