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
