// SPDX-License-Identifier: Apache-2.0
// The template preview's language list (docs/spec/shell.md, Home › Templates › Preview
// language).
import { describe, expect, it } from 'vitest'
import type { Template, TemplateMeta } from '../types'
import {
  defaultTemplateLanguage,
  previewTexts,
  templateLanguageName,
  templateLanguages,
} from './templateLangs'

const meta = (lang: string | undefined, tr?: string[]) => ({ lang, tr })

describe('template languages', () => {
  it("lists the template's own language first, then its translations in the language menu's order", () => {
    // a French poster translated into English, Chinese, Spanish, Japanese and Korean
    expect(templateLanguages(meta('fr', ['ko', 'en', 'zh-TW', 'zh', 'es', 'ja']))).toEqual([
      { code: 'fr', original: true },
      { code: 'en', original: false },
      { code: 'zh', original: false },
      { code: 'zh-TW', original: false },
      { code: 'es', original: false },
      { code: 'ja', original: false },
      { code: 'ko', original: false },
    ])
    // a template in a language the interface does not have keeps it first
    expect(templateLanguages(meta('el', ['en', 'fr'])).map((l) => l.code)).toEqual([
      'el',
      'en',
      'fr',
    ])
    // never twice, and an untranslated template has its own language only
    expect(templateLanguages(meta('en', ['en', 'fr'])).map((l) => l.code)).toEqual(['en', 'fr'])
    expect(templateLanguages(meta('de'))).toEqual([{ code: 'de', original: true }])
    // a template whose language is unknown still has its own text
    expect(templateLanguages(meta(undefined, ['fr']))[0]).toEqual({ code: 'und', original: true })
  })

  it('takes Traditional Chinese from the catalogue only', () => {
    // a Simplified Chinese original: the catalogue lists its generated zh-TW
    expect(templateLanguages(meta('zh', ['zh-TW', 'en'])).map((l) => l.code)).toEqual([
      'zh',
      'zh-TW',
      'en',
    ])
    // a Traditional Chinese original has no zh-TW to generate: never offered twice
    expect(templateLanguages(meta('zh', ['en', 'fr'])).map((l) => l.code)).toEqual([
      'zh',
      'en',
      'fr',
    ])
  })

  it('a Chinese template marks both Simplified and Traditional Chinese as original', () => {
    // Traditional Chinese is the same text converted, not a translation: both scripts
    // are the original, side by side, before the translations
    expect(templateLanguages(meta('zh', ['en', 'zh-TW', 'fr']))).toEqual([
      { code: 'zh', original: true },
      { code: 'zh-TW', original: true },
      { code: 'en', original: false },
      { code: 'fr', original: false },
    ])
    // a template in another language translated into Chinese has neither as its original
    expect(templateLanguages(meta('ja', ['zh', 'zh-TW'])).filter((l) => l.original)).toEqual([
      { code: 'ja', original: true },
    ])
  })

  it('names Simplified and Traditional Chinese when both are offered', () => {
    const both = templateLanguages(meta('en', ['zh', 'zh-TW']))
    expect(templateLanguageName('zh', both, 'en')).toBe('Simplified Chinese')
    expect(templateLanguageName('zh-TW', both, 'en')).toBe('Traditional Chinese')
    expect(templateLanguageName('fr', both, 'en')).toBe('French')
    expect(templateLanguageName('fr', both, 'fr')).toBe('français')
    // one Chinese only: its script is not known, so it is just Chinese
    expect(templateLanguageName('zh', templateLanguages(meta('zh', ['en'])), 'en')).toBe('Chinese')
  })

  it('starts on the interface language when the template has it, else its own', () => {
    const poster = meta('fr', ['en', 'zh', 'zh-TW'])
    expect(defaultTemplateLanguage(poster, 'zh-TW')).toBe('zh-TW')
    expect(defaultTemplateLanguage(poster, 'en')).toBe('en')
    expect(defaultTemplateLanguage(poster, 'fr')).toBe('fr')
    expect(defaultTemplateLanguage(poster, 'de')).toBe('fr')
    expect(defaultTemplateLanguage(meta(undefined, ['fr']), 'de')).toBe('und')
  })
})

describe('preview texts', () => {
  const base: TemplateMeta = {
    id: 'poster-kites',
    name: 'Kite Festival Poster',
    category: 'poster',
    tags: ['kites'],
    width: 10,
    height: 10,
    palette: [],
    lang: 'fr',
    tr: ['en', 'zh', 'ja'],
    i18n: { fr: { name: 'Affiche des cerfs-volants' }, zh: { name: '风筝节海报' } },
  }
  const loaded = (lang: string, name: string): Template => ({ ...base, lang, name, pages: [] })

  it('names the template from the catalogue, else from the translation it loaded', () => {
    expect(previewTexts(base, null, 'fr').name).toBe('Affiche des cerfs-volants')
    expect(previewTexts(base, null, 'zh').name).toBe('风筝节海报')
    expect(previewTexts(base, null, 'en').name).toBe('Kite Festival Poster')
    // Japanese names live in the translation (or the names file once loaded)
    expect(previewTexts(base, loaded('ja', '凧祭りのポスター'), 'ja').name).toBe('凧祭りのポスター')
    // a template still in another language does not name this one
    expect(previewTexts(base, loaded('zh', '风筝节海报'), 'ja').name).toBe('Kite Festival Poster')
    expect(previewTexts(base, null, 'ja').tags).toEqual(['kites'])
  })
})
