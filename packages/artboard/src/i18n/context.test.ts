// SPDX-License-Identifier: Apache-2.0
// One English word, two meanings (docs/spec/i18n.md, Dictionaries).
import { LANGS } from '@gladoffice/i18n'
import { afterEach, expect, it } from 'vitest'
import { en } from './en'
import { setLang, t } from './index'

afterEach(() => setLang('en'))

const dicts = import.meta.glob<{ default: Record<string, string> }>('./locales/*.ts', {
  eager: true,
})

it('a key with a |context shows the word without it in English and its own translation elsewhere', async () => {
  expect(t('Bold|icon weight')).toBe('Bold')
  await setLang('ja')
  expect(t('Bold|icon weight')).toBe(dicts['./locales/ja.ts']!.default['Bold|icon weight'])
  const contextKeys = Object.keys(en).filter((k) => k.includes('|'))
  expect(contextKeys.length).toBeGreaterThan(0)
  for (const lang of LANGS.filter((l) => l !== 'en')) {
    const dict = dicts[`./locales/${lang}.ts`]!.default
    for (const key of contextKeys) expect(dict[key], `${lang}: ${key}`).not.toContain('|')
  }
})

it.each(LANGS)('HTML export choices follow the selected interface language (%s)', async (lang) => {
  await setLang(lang)
  for (const key of ['Website folder (.zip)', 'Single HTML file']) {
    const label = t(key)
    const expected = lang === 'en' ? key : dicts[`./locales/${lang}.ts`]!.default[key]
    expect(label).toBe(expected)
    if (lang !== 'en') expect(label).not.toBe(key)
    expect(label).toContain(key.includes('.zip') ? '.zip' : 'HTML')
  }
})
