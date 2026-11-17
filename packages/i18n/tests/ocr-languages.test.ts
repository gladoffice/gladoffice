// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { LANGS } from '../src/index'
import { OCR_LANGUAGE_CODES, ocrLanguagesFor } from '../src/ocr-languages'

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
})
