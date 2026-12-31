// SPDX-License-Identifier: Apache-2.0
import { LANGS } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'
import { DICTIONARIES, getLocaleMap, loadLocale, translate } from '.'
import { en as first } from './en'
import { enLate } from './en-late'

const en = { ...first, ...enLate }

const PLACEHOLDER = /\{([a-zA-Z][\w]*)\}/g

function placeholders(value: string): string[] {
  return [...value.matchAll(PLACEHOLDER)].map((match) => match[1]).sort()
}

const englishKeys = Object.keys(en).sort()
const translated = LANGS.filter((lang) => lang !== 'en')

describe('locale parity', () => {
  it('no English word is in both parts', () => {
    expect(Object.keys(first).filter((key) => key in enLate)).toEqual([])
  })

  it('has a dictionary for every GladOffice language', () => {
    expect(Object.keys(DICTIONARIES).sort()).toEqual([...translated].sort())
  })

  describe.each(translated)('%s', (lang) => {
    it('every dictionary has every English key with the same placeholders', async () => {
      const map: Record<string, string> = (await DICTIONARIES[lang]()).default
      expect(Object.keys(map).sort()).toEqual(englishKeys)
      const mismatched = englishKeys.filter(
        (key) =>
          placeholders(map[key] ?? '').join(',') !==
          placeholders(en[key as keyof typeof en]).join(','),
      )
      expect(mismatched).toEqual([])
      expect(englishKeys.filter((key) => (map[key] ?? '').trim() === '')).toEqual([])
    })

    it('switching to each language renders without missing keys', async () => {
      expect(await loadLocale(lang)).toBe(lang)
      const map = getLocaleMap(lang)
      expect(map).toBeDefined()
      expect(map).not.toBe(getLocaleMap('en'))
      // every key reads from this language's own dictionary, never the English fallback
      expect(englishKeys.filter((key) => translate(lang, key) !== map![key])).toEqual([])
      expect(translate(lang, 'side.properties')).not.toBe(en['side.properties'])
    })
  })
})
