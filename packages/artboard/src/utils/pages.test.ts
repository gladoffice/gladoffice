// SPDX-License-Identifier: Apache-2.0
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import { categoryOfKind, docKindFor, pageHeight, remapPageLinks, showOrder, stepShown } from './pages'
import { createDocument, createPage, createText, docFromTemplate } from './factory'
import type { Page } from '../types'

const linkOf = (el: unknown) => (el as { link?: { page?: string } }).link?.page

describe('pages', () => {
  it('uses the page height override, else the document height', () => {
    expect(pageHeight({ height: 900 }, { id: 'p', background: '#fff', elements: [] })).toBe(900)
    expect(
      pageHeight({ height: 900 }, { id: 'p', background: '#fff', elements: [], height: 3200 }),
    ).toBe(3200)
  })
  it('derives the document kind from the template category', () => {
    expect(docKindFor('presentation')).toBe('deck')
    expect(docKindFor('website')).toBe('site')
    expect(docKindFor('mobile-app')).toBe('app')
    expect(docKindFor('poster')).toBe('design')
  })
  // owner decision, 2026-11-14 (docs/spec/video.md, 1)
  it('the video categories belong to kind video alone', () => {
    const video = ['video', 'mobile-video', 'social-story']
    for (const category of video) {
      expect(categoryOfKind(category, 'video')).toBe(true)
      expect(categoryOfKind(category, 'design')).toBe(false)
    }
    expect(categoryOfKind('poster', 'design')).toBe(true)
    expect(categoryOfKind('poster', 'video')).toBe(false)
  })
  it('rewrites page links when page ids change, including inside groups', () => {
    const pages = [
      { id: 'a', background: '#fff', elements: [createText({ link: { page: 'b' } })] },
      {
        id: 'b',
        background: '#fff',
        elements: [
          {
            id: 'g',
            type: 'group',
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            rotation: 0,
            opacity: 1,
            children: [createText({ link: { page: 'a' } })],
          },
        ],
      },
    ] as Page[]
    remapPageLinks(
      pages,
      new Map([
        ['a', 'A'],
        ['b', 'B'],
      ]),
    )
    expect(linkOf(pages[0].elements[0])).toBe('B')
    expect(linkOf((pages[1].elements[0] as unknown as { children: unknown[] }).children[0])).toBe(
      'A',
    )
  })
  it('docFromTemplate keeps page fields, sets kind and remaps links', () => {
    const doc = docFromTemplate({
      id: 't',
      name: 'T',
      category: 'website',
      tags: [],
      width: 1440,
      height: 900,
      palette: [],
      pages: [
        {
          id: 'home',
          name: 'Home',
          role: 'home',
          height: 3000,
          background: '#fff',
          elements: [
            createText({ link: { page: 'about' }, role: 'nav' }),
            createText({ link: { url: 'https://x.y' } }),
          ],
        },
        { id: 'about', name: 'About', background: '#fff', elements: [] },
      ],
    })
    expect(doc.kind).toBe('site')
    expect(doc.pages[0].height).toBe(3000)
    expect(doc.pages[0].name).toBe('Home')
    // roles say what the template's pages and elements are for (template-semantics.md)
    expect(doc.pages[0].role).toBe('home')
    expect(doc.pages[0].elements[0].role).toBe('nav')
    expect(linkOf(doc.pages[0].elements[0])).toBe(doc.pages[1].id)
    expect((doc.pages[0].elements[1] as { link?: { url?: string } }).link?.url).toBe('https://x.y')
  })
})

describe('custom slide shows', () => {
  it('a custom show plays its slides in its order', () => {
    const doc = createDocument({ width: 100, height: 100 })
    doc.pages = [createPage(), createPage(), { ...createPage(), hidden: true }, createPage()]
    const ids = doc.pages.map((p) => p.id)
    doc.customShows = [{ id: 's', name: 'S', pages: [ids[3]!, ids[2]!, ids[0]!, ids[3]!, 'gone'] }]
    // a slide listed twice plays at its first place; a slide that is gone drops out
    const order = showOrder(doc, 's')!
    expect(order).toEqual([3, 2, 0])
    expect(showOrder(doc, 'other')).toBeUndefined()
    const { pages } = doc
    // from outside the show: its first or last slide; hidden slides stay hidden
    expect(stepShown(pages, -1, 1, order)).toBe(3)
    expect(stepShown(pages, 3, 1, order)).toBe(0)
    expect(stepShown(pages, 0, 1, order)).toBe(0)
    expect(stepShown(pages, 0, -1, order)).toBe(3)
    expect(stepShown(pages, pages.length, -1, order)).toBe(0)
  })
})
