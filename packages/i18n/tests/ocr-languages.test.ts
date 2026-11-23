// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { LANGS } from '../src/index'
import {
  OCR_LANGUAGE_CODES,
  OCR_LANGUAGE_KEY,
  OCR_LANGUAGES,
  ocrLanguagesFor,
  ocrLanguagesWith,
  rememberedOcrLanguage,
  rememberOcrLanguage,
} from '../src/ocr-languages'

describe('ocrLanguagesFor', () => {
  it("puts the UI language's tessdata code before English", () => {
    expect(ocrLanguagesFor('en')).toEqual(['eng'])
    expect(ocrLanguagesFor('en-US')).toEqual(['eng'])
    expect(ocrLanguagesFor('fr-FR')).toEqual(['fra', 'eng'])
    expect(ocrLanguagesFor('zh-CN')).toEqual(['chi_sim', 'eng'])
    expect(ocrLanguagesFor('zh-TW')).toEqual(['chi_tra', 'eng'])
    // Hong Kong Chinese reads Traditional script (the PDF copy chose Simplified).
    expect(ocrLanguagesFor('zh-HK')).toEqual(['chi_tra', 'eng'])
    expect(ocrLanguagesFor('ja')).toEqual(['jpn', 'eng'])
    expect(ocrLanguagesFor('he')).toEqual(['heb', 'eng'])
    expect(ocrLanguagesFor('ms')).toEqual(['msa', 'eng'])
    expect(ocrLanguagesFor('xx')).toEqual(['eng'])
  })

  it('has a bundled code for every UI language, each listed once', () => {
    for (const lang of LANGS) expect(OCR_LANGUAGE_CODES).toContain(ocrLanguagesFor(lang)[0])
    expect(new Set(OCR_LANGUAGE_CODES).size).toBe(LANGS.length)
    expect(OCR_LANGUAGE_CODES[0]).toBe('eng')
  })

  it('names every bundled language in the same order, and a chosen language goes with English', () => {
    expect(OCR_LANGUAGES.map((l) => l.code)).toEqual(OCR_LANGUAGE_CODES)
    expect(OCR_LANGUAGES[0]).toEqual({ code: 'eng', name: 'English' })
    expect(OCR_LANGUAGES.find((l) => l.code === 'msa')?.name).toBe('Bahasa Melayu')
    expect(ocrLanguagesWith('deu')).toEqual(['deu', 'eng'])
    expect(ocrLanguagesWith('eng')).toEqual(['eng'])
  })

  it('the OCR language is remembered across dialogs, the UI language on first use', () => {
    const map = new Map<string, string>()
    const store = () => ({ getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) })
    // first use: the UI language's tessdata, English for a language without one
    expect(rememberedOcrLanguage('de-DE', store)).toBe('deu')
    expect(rememberedOcrLanguage('xx', store)).toBe('eng')
    // a choice in one dialog is the other's default, whatever the UI language
    rememberOcrLanguage('jpn', store)
    expect(map.get(OCR_LANGUAGE_KEY)).toBe('jpn')
    expect(rememberedOcrLanguage('fr', store)).toBe('jpn')
    // a stored value that is not a served language is ignored
    map.set(OCR_LANGUAGE_KEY, 'klingon')
    expect(rememberedOcrLanguage('fr', store)).toBe('fra')
  })

  it('the OCR language falls back when storage throws', () => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    const throwing = () => ({ getItem: blocked, setItem: blocked })
    expect(rememberedOcrLanguage('ko', blocked)).toBe('kor')
    expect(rememberedOcrLanguage('ko', throwing)).toBe('kor')
    expect(() => rememberOcrLanguage('jpn', blocked)).not.toThrow()
    expect(() => rememberOcrLanguage('jpn', throwing)).not.toThrow()
  })
})
