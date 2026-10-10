// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import test from 'node:test'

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
const source = {
  appProtectFailed: 'Could not update protection settings: {error}',
  appPasswordFailed: 'Could not verify the password: {error}',
  appProtectPasswordUnavailable: 'Password encryption is unavailable for this document.',
}
const dictionaries = Object.fromEntries(
  await Promise.all(
    locales.map(async (locale) => {
      const module = await import(`../src/i18n/app/${locale}.ts`)
      return [locale, module[locale === 'zh-TW' ? 'zhTW' : locale]]
    }),
  ),
)
const englishKeys = Object.keys(dictionaries.en).sort()

test('Docs protection errors preserve the English source', () => {
  for (const [key, value] of Object.entries(source)) {
    assert.equal(dictionaries.en[key], value)
  }
})

for (const locale of locales) {
  test(`Docs app dictionary ${locale} has every English key`, () => {
    assert.deepEqual(Object.keys(dictionaries[locale]).sort(), englishKeys)
  })
  for (const key of Object.keys(source)) {
    test(`Docs protection error ${locale}.${key} keeps the exact source placeholders`, () => {
      const value = dictionaries[locale][key]
      assert.equal(typeof value, 'string', `${locale}.${key} is missing`)
      assert.ok(value.replace(/\{[^{}]+\}/g, '').trim().length > 0, `${locale}.${key} has no label`)
      assert.deepEqual(value.match(/\{[^{}]+\}/g) ?? [], source[key].match(/\{[^{}]+\}/g) ?? [])
    })
  }
}
