// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createPage, createText } from '../utils/factory'
import { documentLang, isRtlDocument } from './direction'

const german = 'Das ist ein Text für die Schule, und wir lesen ihn mit den Kindern.'
const french = 'Nous avons des livres pour les enfants, et vous pouvez les lire avec nous.'
const arabic = 'هذا نص باللغة العربية لاختبار اتجاه الكتابة من اليمين إلى اليسار.'

const pagesWithText = (text: string) => [{ ...createPage(), elements: [createText({ text })] }]

describe('document language', () => {
  it("uses the site's language over the language detected in its text", () => {
    expect(documentLang({ site: { lang: 'fr-CA' }, pages: pagesWithText(german) }, 'en')).toBe(
      'fr-CA',
    )
  })

  it.each([
    [german, 'de'],
    [french, 'fr'],
  ])('detects the language of %s', (text, lang) => {
    expect(documentLang({ pages: pagesWithText(text) }, 'en')).toBe(lang)
  })

  it('uses the current fallback for empty text', () => {
    const doc = { pages: [createPage()] }
    expect(documentLang(doc, 'fr-CA')).toBe('fr-CA')
    expect(documentLang(doc, 'ar')).toBe('ar')
    expect(isRtlDocument(doc)).toBe(false)
  })

  it('keeps detecting right-to-left text for layout', () => {
    expect(isRtlDocument({ pages: pagesWithText(arabic) })).toBe(true)
    expect(isRtlDocument({ pages: pagesWithText(german) })).toBe(false)
  })
})
