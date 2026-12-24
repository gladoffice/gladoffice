// SPDX-License-Identifier: Apache-2.0
// Header and Footer (docs/spec/editors.md, Header and Footer).
import { describe, expect, it, vi } from 'vitest'
import { layoutElements, builtinLayouts } from '../layouts/layouts'
import { createDocument, createPage, createText } from '../utils/factory'
import { withPageNumber } from '../text/field'
import type { TextElement } from '../types'
import { applyFooter, footerOf } from './footer'

describe('header and footer', () => {
  it("a date field shows its own format in the Region's language", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 9, 34, 5), toFake: ['Date'] })
    let region = 'DE'
    vi.stubGlobal('localStorage', { getItem: () => region })
    try {
      const shown = (fieldType?: string) =>
        withPageNumber({ ...createText({ text: '' }), field: 'date', fieldType }, 1).text
      expect(shown()).toBe('24.12.2026')
      expect(shown('datetime2')).toBe('Donnerstag, 24. Dezember 2026')
      expect(shown('datetime4')).toBe('24. Dezember 2026')
      expect(shown('datetime11')).toBe('09:34:05')
      region = 'TH'
      expect(shown('datetime1')).toBe('24/12/2026')
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })

  it('header and footer boxes go on every slide but the title', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.kind = 'deck'
    const layouts = builtinLayouts(1920, 1080)
    const title = createPage()
    title.layout = 'title-slide'
    title.elements = layoutElements(layouts.find((l) => l.id === 'title-slide')!)
    const body = createPage()
    body.layout = 'title-content'
    doc.pages = [title, body]
    applyFooter(doc, doc.pages, {
      date: { auto: true },
      number: true,
      footer: 'Confidential',
      notOnTitle: true,
    })
    const footers = (p: (typeof doc.pages)[number]) =>
      p.elements.filter((e) => (e as TextElement).footer) as TextElement[]
    expect(footers(title)).toHaveLength(0)
    expect(footers(body).map((e) => [e.footer, e.field ?? null, e.text])).toEqual([
      ['date', 'date', ''],
      ['text', null, 'Confidential'],
      ['number', 'slide-number', '#'],
    ])
    // an updating date shows today
    expect(withPageNumber(footers(body)[0]!, 2).text).toBe(new Date().toLocaleDateString())
    expect(footerOf(body)).toMatchObject({
      date: { auto: true },
      number: true,
      footer: 'Confidential',
    })
    // switched off: the boxes go
    applyFooter(doc, [body], { date: false, number: false, footer: false, notOnTitle: false })
    expect(footers(body)).toHaveLength(0)
  })
})
