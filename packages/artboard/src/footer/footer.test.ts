// SPDX-License-Identifier: Apache-2.0
// Header and Footer (docs/spec/editors.md, Header and Footer).
import { describe, expect, it } from 'vitest'
import { layoutElements, builtinLayouts } from '../layouts/layouts'
import { createDocument, createPage } from '../utils/factory'
import { withPageNumber } from '../text/field'
import type { TextElement } from '../types'
import { applyFooter, footerOf } from './footer'

describe('header and footer', () => {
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
