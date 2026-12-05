// SPDX-License-Identifier: Apache-2.0
// One page of a template (docs/spec/template-semantics.md, Keeping content, One template page).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, Page, TextElement } from '../types'
import { createShape, createText } from '../utils/factory'
import { isEmptyDeck, isEmptyPage } from '../utils/empty-page'
import {
  addTemplatePage,
  fittedTemplatePageStep,
  layoutPage,
  templatePageError,
} from './template-page'

const page = (id: string, elements: CanvasElement[]): Page => ({
  id,
  background: '#ffffff',
  elements,
})
const doc = (pages: Page[], kind?: ArtboardDocument['kind']): ArtboardDocument =>
  ({
    id: 'd',
    name: 'Doc',
    width: 1920,
    height: 1080,
    pages,
    ...(kind ? { kind } : {}),
  }) as ArtboardDocument
const placeholder = (role: 'title' | 'subtitle', text = '') =>
  createText({ text, placeholder: role, x: 100, y: role === 'title' ? 100 : 500 })
const texts = (p: Page) =>
  p.elements.filter((el): el is TextElement => el.type === 'text').map((el) => el.text)

/** a two-page template at half the size: a cover and a content page */
const template = {
  width: 960,
  height: 540,
  pages: [
    page('cover', [
      createText({ text: 'Cover title', role: 'title', x: 80, y: 60, width: 800, height: 120 }),
    ]),
    page('content', [
      createText({ text: 'Heading', role: 'title', x: 40, y: 20, width: 880, height: 80 }),
      createText({ text: 'Sample body', role: 'body', x: 40, y: 140, width: 880, height: 300 }),
      createShape({ x: 0, y: 500, width: 960, height: 40 }),
    ]),
  ],
}

describe('one template page', () => {
  it('Add this page inserts after the current page or replaces an empty one', () => {
    const full = doc(
      [page('a', [placeholder('title', 'Mine')]), page('b', [placeholder('title', 'Two')])],
      'deck',
    )
    const added = addTemplatePage(full, template, 1, 0)
    expect(added).toEqual({ index: 1, replaced: false })
    expect(full.pages.map((p) => p.id).slice(0, 1)).toEqual(['a'])
    expect(full.pages).toHaveLength(3)
    expect(texts(full.pages[1]!)).toEqual(['Heading', 'Sample body'])
    // laid out for the deck's size, with fresh ids
    expect(full.pages[1]!.id).not.toBe('content')
    expect(full.pages[1]!.elements[0]!.width).toBe(1760)

    const empty = doc([page('a', [placeholder('title'), placeholder('subtitle')])], 'deck')
    expect(addTemplatePage(empty, template, 0, 0)).toEqual({ index: 0, replaced: true })
    expect(empty.pages).toHaveLength(1)
    expect(texts(empty.pages[0]!)).toEqual(['Cover title'])

    // a design page is empty only with no elements at all
    const design = doc([page('a', [createShape({})])], 'design')
    expect(addTemplatePage(design, template, 0, 0).replaced).toBe(false)
    const blank = doc([page('a', [])], 'design')
    expect(addTemplatePage(blank, template, 0, 0).replaced).toBe(true)
  })

  it('an empty deck is one slide of empty placeholders', () => {
    expect(
      isEmptyDeck(doc([page('a', [placeholder('title'), placeholder('subtitle')])], 'deck')),
    ).toBe(true)
    expect(isEmptyDeck(doc([page('a', [placeholder('title', 'Hi')])], 'deck'))).toBe(false)
    expect(isEmptyDeck(doc([page('a', [placeholder('title'), createShape({})])], 'deck'))).toBe(
      false,
    )
    expect(isEmptyDeck(doc([page('a', []), page('b', [])], 'deck'))).toBe(false)
    expect(isEmptyDeck(doc([page('a', [])], 'design'))).toBe(false)
    // an empty text box the user added is not a placeholder
    const added = doc([page('a', [createText({ text: '' })])], 'deck')
    expect(isEmptyPage(added, added.pages[0]!)).toBe(false)
  })

  it('Use this layout on the current page keeps its content in the chosen template page', () => {
    const d = doc(
      [
        page('a', [placeholder('title', 'First')]),
        page('b', [
          createText({
            text: 'My heading',
            role: 'title',
            x: 100,
            y: 100,
            width: 800,
            height: 100,
          }),
          createText({ text: 'My body', role: 'body', x: 100, y: 300, width: 800, height: 300 }),
        ]),
      ],
      'deck',
    )
    // the cover page would not be the best fit for a title and a body: it is the one asked for
    const result = layoutPage(d, template, 0, 1)!
    expect(result.chosen).toEqual([0])
    expect(result.pages[0]!.id).toBe('b')
    expect(texts(result.pages[0]!)).toEqual(['My heading'])
    expect(result.moved).toBe(1)
    expect(layoutPage(d, template, 1, 1)!.chosen).toEqual([1])
    expect(layoutPage(doc([page('a', [])], 'video'), template, 0, 0)).toBeNull()
  })

  it('a slide with speaker notes or comments is not empty: the page goes after it', () => {
    const noted = doc([{ ...page('a', [placeholder('title')]), notes: 'Say hello' }], 'deck')
    expect(isEmptyPage(noted, noted.pages[0]!)).toBe(false)
    expect(addTemplatePage(noted, template, 0, 0)).toEqual({ index: 1, replaced: false })
    expect(noted.pages[0]!.notes).toBe('Say hello')
    const commented = doc(
      [
        {
          ...page('a', [placeholder('title')]),
          comments: [{ id: 'c', author: 'A', text: 'Fix', createdAt: 1 } as never],
        },
      ],
      'deck',
    )
    expect(addTemplatePage(commented, template, 0, 0).replaced).toBe(false)
    expect(commented.pages[0]!.comments).toHaveLength(1)
    // blank notes are nothing to keep
    const blank = doc([{ ...page('a', [placeholder('title')]), notes: '  ' }], 'deck')
    expect(isEmptyPage(blank, blank.pages[0]!)).toBe(true)
  })

  it('Use this layout keeps a website article as a post, so a draft stays out of the export', () => {
    const article: Page = {
      ...page('a', [
        createText({ text: 'My post', role: 'title', x: 100, y: 100, width: 800, height: 100 }),
      ]),
      role: 'article',
      post: { draft: true } as Page['post'],
    }
    const site = doc([page('home', [createShape({})]), article], 'site')
    const result = layoutPage(site, template, 1, 1)!
    expect(result.pages[0]!.post).toEqual({ draft: true })
    expect(result.pages[0]!.role).toBe('article')
  })

  it("a link to another template page goes to the document's page of that name, else it is dropped", () => {
    const linked = {
      width: 960,
      height: 540,
      pages: [
        { ...page('day', [createText({ text: 'Day' })]), name: 'The day' },
        {
          ...page('evening', [
            createText({ id: 'to-day', text: 'The day', link: { page: 'day' } }),
            createText({ id: 'to-night', text: 'Night', link: { page: 'night' } }),
            createText({ id: 'to-self', text: 'Top', link: { page: 'evening' } }),
          ]),
          name: 'The evening',
        },
        { ...page('night', [createText({ text: 'Night' })]), name: 'Night' },
      ],
    }
    const site = doc(
      [
        { ...page('d1', [createShape({})]), name: 'The day' },
        { ...page('d2', [createShape({})]), name: 'The evening' },
      ],
      'site',
    )
    addTemplatePage(site, linked, 1, 1)
    const added = site.pages[2]!
    const link = (id: string) => {
      const el = added.elements.find((e) => e.type === 'text' && e.text === id)
      return el?.link
    }
    expect(link('The day')).toEqual({ page: 'd1' })
    expect(link('Night')).toBeUndefined()
    expect(link('Top')).toEqual({ page: added.id })
  })

  it('page or layout without templatePage is refused, never a whole-template apply', async () => {
    const d = doc([page('a', [placeholder('title', 'Mine')])], 'deck')
    for (const input of [{ page: 0 }, { layout: true }, { page: 0, layout: true }])
      expect(
        await fittedTemplatePageStep(
          () => d,
          template,
          input,
          0,
          async (run) => run(),
        ),
      ).toEqual({ error: 'page and layout need templatePage' })
    expect(
      await fittedTemplatePageStep(
        () => d,
        template,
        {},
        0,
        async (run) => run(),
      ),
    ).toBe(undefined)
  })

  it('names the template page range', () => {
    expect(templatePageError(template, 1)).toBeNull()
    expect(templatePageError(template, 2)).toBe('the template has pages 1 to 2')
    expect(templatePageError(template, -1)).toBe('the template has pages 1 to 2')
  })
})
