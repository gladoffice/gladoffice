// SPDX-License-Identifier: Apache-2.0
// Hide background graphics (docs/spec/editors/design-slides-more.md, Format Background).
import { describe, expect, it } from 'vitest'
import { hidesGraphics } from '../masters/masters'
import type { ArtboardDocument, MasterPage, Page } from '../types'
import { copyBackground, hideBackgroundGraphics, resetBackground } from './background'
import { createDocument, createPage, createShape, createText } from './factory'

/** a deck whose layout draws a band; its second slide came hiding it, so has no copy */
function deck(): ArtboardDocument {
  const doc = createDocument({ width: 960, height: 540 })
  const page = { ...createPage(), elements: [createShape({ id: 'band' })] }
  const layout: MasterPage = { id: 'l', name: 'L', kind: 'layout', layout: 'one', page }
  doc.masters = [{ id: 'm', name: 'M', kind: 'master', page: createPage() }, layout]
  const slide = () => ({ ...createPage(), layout: 'one' })
  doc.pages = [slide(), { ...slide(), hidesGraphics: true }]
  return doc
}

describe('Hide background graphics', () => {
  it('a slide that came hiding them gets its layout’s when it shows them', () => {
    const doc = deck()
    const page = doc.pages[1]!
    expect(hidesGraphics(page)).toBe(true)
    hideBackgroundGraphics(doc, page, false)
    expect(page.elements).toMatchObject([{ type: 'shape', master: true, locked: true }])
    expect(page).not.toHaveProperty('hidesGraphics')
    hideBackgroundGraphics(doc, page, true)
    expect(page).toMatchObject({ hidesGraphics: true, elements: [{ hidden: true }] })
    resetBackground(doc, page)
    expect(hidesGraphics(page)).toBe(false)
  })

  it('a slide that shows them again keeps its own footer and gets no copy of another slide’s', () => {
    const doc = deck()
    const [shown, page] = doc.pages as [Page, Page]
    const footer = (id: string) => createText({ id, footer: 'text' })
    shown.elements = [createShape({ id: 'logo' }), footer('theirs')].map((el) => ({
      ...el,
      master: true,
    }))
    page.elements = [footer('own')]
    hideBackgroundGraphics(doc, page, false)
    expect(page.elements).toMatchObject([{ type: 'shape', master: true }, { id: 'own' }])
  })

  it('Apply to all gives every slide the setting, also from a slide without graphics', () => {
    const doc = deck()
    for (const page of doc.pages) copyBackground(doc, doc.pages[1]!, page)
    expect(doc.pages.map(hidesGraphics)).toEqual([true, true])
  })

  it('hidden copies say it in a file made before the mark', () => {
    const page = { ...createPage(), elements: [{ ...createShape({}), master: true, hidden: true }] }
    expect(hidesGraphics(page)).toBe(true)
    page.elements[0]!.hidden = false
    expect(hidesGraphics({ ...page, hidesGraphics: true })).toBe(false)
  })
})
