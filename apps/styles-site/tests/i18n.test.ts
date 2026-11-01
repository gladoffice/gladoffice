// SPDX-License-Identifier: Apache-2.0
// The site's strings (docs/spec/styles-site.md, Languages).
import { readdirSync } from 'node:fs'
import { expect, it } from 'vitest'
import en from '../src/i18n/en'
import { SITE_LANGS } from '../src/lib/types'

const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort()

it('every language has every English key with the same placeholders', async () => {
  const files = readdirSync(new URL('../src/i18n/', import.meta.url))
  for (const lang of SITE_LANGS) {
    if (lang === 'en') continue
    expect(files, lang).toContain(`${lang}.ts`)
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect(Object.keys(dictionary).sort(), lang).toEqual(Object.keys(en).sort())
    for (const [key, text] of Object.entries(en))
      expect(placeholders(dictionary[key]!), `${lang} ${key}`).toEqual(placeholders(text))
  }
})

/** "Website template: {name}" with the colon as each language writes it (Style page, The preview bar) */
const COLON: Record<string, RegExp> = {
  en: /^[^:：]+: \{name\}$/,
  fr: /^[^:：\s]+(?: [^:：\s]+)* : \{name\}$/,
  zh: /^[^:：\s]+：\{name\}$/,
  'zh-TW': /^[^:：\s]+：\{name\}$/,
  ja: /^[^:：\s]+：\{name\}$/,
  de: /^[^:：]*[^\s:：]: \{name\}$/,
  es: /^[^:：]*[^\s:：]: \{name\}$/,
  ko: /^[^:：]*[^\s:：]: \{name\}$/,
  pt: /^[^:：]*[^\s:：]: \{name\}$/,
  it: /^[^:：]*[^\s:：]: \{name\}$/,
}

it('the website-template label puts the colon as each language writes it', async () => {
  for (const lang of SITE_LANGS) {
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect(dictionary.websiteTemplateName, lang).toMatch(COLON[lang]!)
  }
})

it('the Use titles name GladOffice untranslated', async () => {
  for (const lang of SITE_LANGS) {
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect(dictionary.useTemplate, lang).toContain('GladOffice')
    expect(dictionary.useWebsiteTemplate, lang).toContain('GladOffice')
  }
})
