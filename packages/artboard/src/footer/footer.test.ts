// SPDX-License-Identifier: Apache-2.0
// Header and Footer (docs/spec/editors.md, Header and Footer).
import { describe, expect, it, vi } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { layoutElements, builtinLayouts } from '../layouts/layouts'
import { withMasters } from '../masters/derive'
import { contrastRatio, mixColors } from '../utils/color'
import { createDocument, createPage, createShape, createText } from '../utils/factory'
import { OFFICE_THEME } from '../utils/theme'
import { withPageNumber } from '../text/field'
import type { TextElement } from '../types'
import { applyFooter, footerOf } from './footer'

describe('header and footer', () => {
  const size = { width: 1920, height: 1080 }
  function selectFooter() {
    const doc = createDocument(size)
    doc.pages.push(createPage())
    applyFooter(doc, [doc.pages[0]!], {
      date: false,
      number: false,
      footer: 'Draft',
      notOnTitle: false,
    })
    editor.loadDoc(doc)
    editor.select([editor.page.elements[0]!.id])
  }

  function changeFooter() {
    const options = { ...footerOf(editor.page), footer: 'Final' }
    editor.mapDocument((d) => applyFooter(d, [d.pages[editor.pageIndex]!], options))
    return editor.page.elements.map((e) => e.type === 'text' && e.text)
  }

  it.each(['a duplicate', 'a pasted copy'])('changing the footer leaves %s alone', (action) => {
    selectFooter()
    if (action === 'a duplicate') editor.duplicateSelection()
    else {
      editor.copySelection()
      editor.paste()
    }
    editor.updateElements(editor.selection, { name: 'Speaker', text: 'Notes' })
    expect(changeFooter()).toEqual(['Notes', 'Final'])
  })

  it.each(['the same page', 'another page'])(
    'changing the footer updates a cut box pasted on %s',
    (target) => {
      selectFooter()
      editor.cutSelection()
      if (target === 'another page') editor.setPageIndex(1)
      editor.paste()
      expect(footerOf(editor.page).footer).toBe('Draft')
      expect(changeFooter()).toEqual(['Final'])
    },
  )

  it('changing the footer updates a duplicated page', () => {
    selectFooter()
    editor.duplicatePage(0)
    expect(footerOf(editor.page).footer).toBe('Draft')
    expect(changeFooter()).toEqual(['Final'])
  })

  it('changing the footer updates a page pasted into another document', () => {
    selectFooter()
    editor.copyPage(0)
    editor.loadDoc(createDocument(size))
    editor.paste()
    expect(footerOf(editor.page).footer).toBe('Draft')
    expect(changeFooter()).toEqual(['Final'])
  })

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

  it('header and footer boxes are readable on a dark slide, grey on a light one', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.kind = 'deck'
    const gradient = {
      type: 'linear' as const,
      angle: 90,
      stops: [
        { offset: 0, color: '#000000' },
        { offset: 1, color: '#b3b3b3' },
      ],
    }
    const grounds = ['#ffffff', '#f4ecd8', '#146244', '#000000', gradient, 'transparent']
    doc.pages = grounds.map((background) => ({ ...createPage(), background }))
    const apply = () => {
      applyFooter(doc, doc.pages, { date: false, number: true, footer: 'A', notOnTitle: false })
      return doc.pages.map((p) => p.elements.map((e) => (e as TextElement).color))
    }
    const colors = apply()
    // a gradient may be light where the boxes stand
    for (const i of [0, 1, 4, 5]) expect(colors[i]).toEqual(['#7f7f7f', '#7f7f7f'])
    for (const i of [2, 3]) {
      const ground = grounds[i] as string
      const [text, number] = colors[i]!
      expect(number).toBe(text)
      expect(contrastRatio(text!, ground)).toBeGreaterThan(4)
      // softened: not the theme's full white
      expect(text).not.toBe('#ffffff')
    }
    // the theme's own light colour, here under its dark name
    doc.theme = structuredClone(OFFICE_THEME)
    doc.theme.colors.dk1 = '#ffd700'
    doc.theme.colors.lt1 = '#101010'
    doc.pages = [{ ...createPage(), background: '#000000' }]
    expect(apply()[0]![0]).toBe(mixColors('#ffd700', '#000000', 0.3))
    // what covers the page counts, not the page's own colour under it
    const cover = (fill: string) =>
      createShape({ shapeId: 'rect', width: 1920, height: 1080, fill })
    doc.pages = [
      { ...createPage(), background: '#ffffff', elements: [cover('#000000')] },
      { ...createPage(), background: '#000000', elements: [cover('#ffffff')] },
    ]
    expect(apply().map((c) => c.slice(1))).toEqual([
      Array(2).fill(mixColors('#ffd700', '#000000', 0.3)),
      Array(2).fill('#7f7f7f'),
    ])
  })

  it("a template's section slide with a subtitle keeps its footer once the deck has masters", () => {
    const made = createDocument({ width: 1920, height: 1080 })
    made.kind = 'deck'
    made.pages = (['title', 'section', 'content'] as const).map((role) => ({
      ...createPage(),
      role,
      elements: [
        createText({ text: role, role: 'title', x: 80, y: 80, width: 900 }),
        createText({ text: 'More', role: 'subtitle', x: 80, y: 300, width: 900 }),
      ],
    }))
    const doc = withMasters(made)
    applyFooter(doc, doc.pages, { date: false, number: true, footer: false, notOnTitle: true })
    expect(doc.pages.slice(0, 2).map((p) => footerOf(p).number)).toEqual([false, true])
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
