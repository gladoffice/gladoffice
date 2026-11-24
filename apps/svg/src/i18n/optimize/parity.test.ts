// SPDX-License-Identifier: Apache-2.0
import { LANGS } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'
import { loadOptimizeStrings, optimizeEnglish } from '.'

const PLACEHOLDER = /\{([a-zA-Z][\w]*)\}/g
const placeholders = (value: string) => [...value.matchAll(PLACEHOLDER)].map((m) => m[1]).sort()
const keys = Object.keys(optimizeEnglish).sort()

describe('the Optimized SVG panel strings', () => {
  it.each(LANGS.filter((lang) => lang !== 'en'))(
    '%s has every key with the same placeholders, in its own words',
    async (lang) => {
      const map: Record<string, string> = await loadOptimizeStrings(lang)
      expect(Object.keys(map).sort()).toEqual(keys)
      for (const key of keys) {
        expect(placeholders(map[key]!), key).toEqual(
          placeholders(optimizeEnglish[key as keyof typeof optimizeEnglish]),
        )
        expect(map[key]!.trim(), key).not.toBe('')
      }
      expect(map['export.optimize.advanced']).not.toBe(optimizeEnglish['export.optimize.advanced'])
    },
  )
})
