// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { readdirSync } from 'node:fs'
import { LANGS } from '@gladoffice/i18n'
import { browserLanguage, nativeLanguageNames } from '../src/language'
import { en as first } from '../src/i18n/en'
import { enLate } from '../src/i18n/en-late'

describe('interface language', () => {
  it('takes the first supported browser language', () => {
    expect(browserLanguage(['zh-CN', 'en-US'])).toBe('zh')
    expect(browserLanguage(['zh-HK'])).toBe('zh-TW')
    expect(browserLanguage(['pt-BR'])).toBe('pt')
  })

  it('skips languages GladOffice does not offer instead of stopping at English', () => {
    expect(browserLanguage(['sv-SE', 'de-DE'])).toBe('de')
    expect(browserLanguage(['sv-SE'])).toBe('en')
    expect(browserLanguage(['en-GB', 'fr-FR'])).toBe('en')
  })

  it('the language menu starts with English, French and Chinese', () => {
    expect(LANGS.slice(0, 8)).toEqual(['en', 'fr', 'zh', 'zh-TW', 'de', 'es', 'ja', 'ko'])
  })

  it('names every language in its own script', () => {
    expect(Object.keys(nativeLanguageNames).sort()).toEqual([...LANGS].sort())
  })

  it('has shell strings for every language, with placeholders kept', async () => {
    const files = readdirSync(new URL('../src/i18n', import.meta.url))
      .filter((name) => !['runtime.svelte.ts', 'en.ts', 'en-late.ts'].includes(name))
      .map((name) => name.replace(/\.ts$/, ''))
    expect([...files, 'en'].sort()).toEqual([...LANGS].sort())
    const en = { ...first, ...enLate }
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()
    for (const lang of files) {
      const strings = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
      for (const [key, text] of Object.entries(en))
        expect(placeholders(strings[key]!), `${lang}.${key}`).toEqual(placeholders(text))
    }
  })
})
