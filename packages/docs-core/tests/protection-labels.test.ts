// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'

const locales = [
  'en',
  'zh',
  'zh-TW',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'pt',
  'it',
  'nl',
  'pl',
  'cs',
  'ru',
  'ar',
  'he',
  'hi',
  'th',
  'vi',
  'id',
  'ms',
]
const source: Record<string, string> = {
  appProtectFailed: 'Could not update protection settings: {error}',
  appPasswordFailed: 'Could not verify the password: {error}',
  appProtectPasswordUnavailable: 'Password encryption is unavailable for this document.',
}
const dictionaries: Record<string, Record<string, string>> = Object.fromEntries(
  await Promise.all(
    locales.map(async (locale) => {
      const module = await import(`../src/i18n/app/${locale}.ts`)
      return [locale, module[locale === 'zh-TW' ? 'zhTW' : locale]]
    }),
  ),
)
const englishKeys = Object.keys(dictionaries.en!).sort()
const placeholders = (value: string) => value.match(/\{[^{}]+\}/g) ?? []

it('Docs protection errors preserve the English source', () => {
  for (const [key, value] of Object.entries(source)) expect(dictionaries.en![key]).toBe(value)
})

for (const locale of locales) {
  it(`Docs app dictionary ${locale} has every English key`, () => {
    expect(Object.keys(dictionaries[locale]!).sort()).toEqual(englishKeys)
  })
  for (const key of Object.keys(source)) {
    it(`Docs protection error ${locale}.${key} keeps the exact source placeholders`, () => {
      const value = dictionaries[locale]![key]
      expect(typeof value, `${locale}.${key} is missing`).toBe('string')
      const label = value!.replace(/\{[^{}]+\}/g, '').trim()
      expect(label.length, `${locale}.${key} has no label`).toBeGreaterThan(0)
      expect(placeholders(value!)).toEqual(placeholders(source[key]!))
    })
  }
}
