// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import { en } from '../src/i18n/app/en'
import { translate } from '../src/i18n/locale'

const modules = import.meta.glob<Record<string, Record<string, string>>>('../src/i18n/app/*.ts')
const keys = [
  'appDocsFormatOpenUnsupported',
  'appDocsFormatSaveUnsupported',
  'appDocsFormatWarning',
] as const

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{[^{}]+\}/g)].map(([placeholder]) => placeholder).sort()
}

describe('Docs format conversion diagnostics in supported locales', () => {
  it('keeps the three authoritative English messages and details placeholders', () => {
    expect(keys.map((key) => en[key])).toEqual([
      'This document format could not be opened. Details: {details}',
      'This document cannot be saved in its source format. Details: {details}',
      'Format conversion notes: {details}',
    ])
    expect(LANGS).toHaveLength(21)
  })

  it.each(LANGS.filter((language) => language !== 'en'))(
    'loads local %s diagnostics with every source key and exact placeholders',
    async (language) => {
      const module = await modules[`../src/i18n/app/${language}.ts`]()
      const dictionary = module[language === 'zh-TW' ? 'zhTW' : language]
      expect(Object.keys(dictionary).sort()).toEqual(Object.keys(en).sort())
      for (const key of keys) {
        const text = dictionary[key]
        expect(text, `${language}:${key}`).toBeTypeOf('string')
        expect(text.trim(), `${language}:${key}`).not.toBe('')
        expect(text, `${language}:${key}`).toBe(text.trim())
        expect(text, `${language}:${key}`).not.toBe(en[key])
        expect(placeholders(text), `${language}:${key}`).toEqual(placeholders(en[key]))
      }
    },
  )
})

it.each(LANGS)(
  'HTML export choices and font errors use the selected interface language (%s)',
  async (language) => {
    const module = await modules[`../src/i18n/app/${language}.ts`]()
    const dictionary = module[language === 'zh-TW' ? 'zhTW' : language]
    for (const key of [
      'appExport',
      'appExportHtmlSingle',
      'appExportHtmlFolder',
      'appExportHtmlFontUnavailable',
    ] as const) {
      const text = translate(language, key)
      expect(text, `${language}:${key}`).toBe(dictionary[key])
      expect(text.trim(), `${language}:${key}`).not.toBe('')
      if (language !== 'en' && key !== 'appExport')
        expect(text, `${language}:${key}`).not.toBe(en[key])
      expect(placeholders(text)).toEqual(placeholders(en[key]))
    }
    expect(translate(language, 'appExportHtmlSingle')).toContain('HTML')
    expect(translate(language, 'appExportHtmlFolder')).toContain('HTML')
    expect(translate(language, 'appExportHtmlFolder')).toContain('.zip')
  },
)
