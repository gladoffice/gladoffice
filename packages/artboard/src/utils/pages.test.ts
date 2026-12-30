// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import {
  categoryOfKind,
  docKindFor,
  forEachDocumentElement,
  nextShown,
  pageHeight,
  remapPageLinks,
  showOrder,
  showEnd,
  showStart,
  stepShown,
} from './pages'
import {
  cloneElement,
  createDocument,
  createGroup,
  createPage,
  createText,
  docFromTemplate,
} from './factory'
import { clonePageWithNewIds } from './resize'
import { createTable } from './table'
import type { CanvasElement, GroupElement, Page, Template } from '../types'
import routeSync from './fixtures/route-sync-template.json'

const linkOf = (el: unknown) => (el as { link?: { page?: string } }).link?.page

describe('pages', () => {
  it('visits groups before their children across pages and then masters', () => {
    const doc = createDocument({ width: 100, height: 100 })
    doc.pages[0]!.elements = [
      createGroup({ id: 'group', children: [createText({ id: 'child' })] }),
      createText({ id: 'sibling' }),
    ]
    doc.pages.push({ ...createPage(), elements: [createText({ id: 'next' })] })
    const page = { ...createPage(), elements: [createText({ id: 'title' })] }
    doc.masters = [{ id: 'm', name: 'Master', kind: 'master', page }]
    const ids: string[] = []
    forEachDocumentElement(doc, (el) => ids.push(el.id))
    expect(ids).toEqual(['group', 'child', 'sibling', 'next', 'title'])
  })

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
  it('a page link keeps its transition when its page gets a new id', () => {
    const transition = { effect: 'push' as const, duration: 300 }
    const el = createText({ link: { page: 'a', element: 'e', transition } })
    const pages = [{ ...createPage(), id: 'a', elements: [el] }] as Page[]
    remapPageLinks(pages, new Map([['a', 'A']]), new Map([['a', new Map([['e', 'E']])]]))
    expect(el.link).toEqual({ page: 'A', element: 'E', transition })
  })
  it('a custom show starts on its first shown slide', () => {
    const pages = [createPage(), { ...createPage(), hidden: true }, createPage()] as Page[]
    expect(showStart(pages, [1, 2, 0])).toBe(2)
    expect(showStart(pages, [1])).toBe(1)
    expect(showStart(pages, [])).toBeUndefined()
    expect(showStart(pages, undefined)).toBeUndefined()
  })
  it('remapPageLinks follows links on words to the new page ids', () => {
    const text = createText({ text: 'see next' })
    text.paragraphs = [{ runs: [{ text: 'see ' }, { text: 'next', href: 'page:b' }] }]
    const table = createTable({ rows: 1, cols: 1 })
    table.rows[0]!.cells[0]!.paragraphs = [{ runs: [{ text: 'back', href: 'page:a' }] }]
    const pages = [
      { ...createPage(), id: 'a', elements: [text, table] },
      { ...createPage(), id: 'b', elements: [] },
    ] as Page[]
    remapPageLinks(
      pages,
      new Map([
        ['a', 'A'],
        ['b', 'B'],
      ]),
    )
    expect(text.paragraphs[0]!.runs.map((r) => r.href)).toEqual([undefined, 'page:B'])
    expect(table.rows[0]!.cells[0]!.paragraphs![0]!.runs[0]!.href).toBe('page:A')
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
  // docs/spec/motion.md, 9.7 Sync
  it("synced effects follow their elements' new ids in a document made from a template, a copied group and a duplicated page", () => {
    const tpl = routeSync as unknown as Template
    const chart = tpl.pages[0]!.elements[0] as GroupElement
    const syncs = (g: CanvasElement) =>
      (g as GroupElement).children.map((c) => c.animation?.sync).filter(Boolean)
    expect(syncs(chart)).toEqual(['line', 'line', 'line', 'line'])
    // made from the template: the line has a new id and the points name it
    const made = doc0(tpl)
    const line = made.children.find((c) => c.animation?.effect === 'route-draw')!
    expect(line.id).not.toBe('line')
    expect(syncs(made)).toEqual([line.id, line.id, line.id, line.id])
    // the template itself is untouched
    expect(syncs(chart)).toEqual(['line', 'line', 'line', 'line'])
    // a copied group syncs to its own copy of the line
    const copy = cloneElement(made) as GroupElement
    const copyLine = copy.children.find((c) => c.animation?.effect === 'route-draw')!
    expect(syncs(copy)).toEqual([copyLine.id, copyLine.id, copyLine.id, copyLine.id])
    // a duplicated page too
    const page = clonePageWithNewIds(docFromTemplate(tpl).pages[0]!)
    const dup = page.elements[0] as GroupElement
    const dupLine = dup.children.find((c) => c.animation?.effect === 'route-draw')!
    expect(syncs(dup)).toEqual([dupLine.id, dupLine.id, dupLine.id, dupLine.id])
    // a copied point alone keeps following the line it was synced to
    expect(cloneElement(made.children[1]!).animation?.sync).toBe(line.id)
  })
})

const doc0 = (t: Template) => docFromTemplate(t).pages[0]!.elements[0] as GroupElement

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

  // docs/spec/editors/design-slide-tools.md, Custom shows (review presenter-swap r2)
  it('Home and End stay put in a custom show whose slides are all hidden', () => {
    const pages = [createPage(), { ...createPage(), hidden: true }, createPage(), createPage()]
    expect(showEnd(pages, 1, 1, [1])).toBe(1)
    expect(showEnd(pages, -1, 1, [1])).toBe(1)
    // otherwise its first and last shown slide, and the deck's without a show
    expect(showEnd(pages, 1, 1, [3, 1, 2])).toBe(3)
    expect(showEnd(pages, -1, 3, [3, 1, 2])).toBe(2)
    expect(showEnd(pages, -1, 0)).toBe(3)
  })

  // docs/spec/editors/design-slide-tools.md, Present button and its menu
  it('a looping show goes round its shown slides, and stays when no other is shown', () => {
    const pages = [{ ...createPage(), hidden: true }, createPage(), createPage()]
    expect(nextShown(pages, 2, true)).toBe(1)
    expect(nextShown(pages, 2, false)).toBe(2)
    expect(nextShown(pages, 1, true)).toBe(2)
    // one slide shown: it stays
    expect(nextShown([createPage()], 0, true)).toBe(0)
    // a custom show of one shown slide, and one of hidden slides only
    expect(nextShown(pages, 2, true, [2])).toBe(2)
    expect(nextShown(pages, 0, true, [0])).toBe(0)
  })
})
