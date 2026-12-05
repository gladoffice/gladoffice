// SPDX-License-Identifier: Apache-2.0
// One page of a template (docs/spec/template-semantics.md, Keeping content, One template page).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, Page, TextElement } from '../types'
import { createShape, createText } from '../utils/factory'
import { isEmptyDeck, isEmptyPage } from '../utils/empty-page'
import { addTemplatePage, layoutPage, templatePageError } from './template-page'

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

  it('names the template page range', () => {
    expect(templatePageError(template, 1)).toBeNull()
    expect(templatePageError(template, 2)).toBe('the template has pages 1 to 2')
    expect(templatePageError(template, -1)).toBe('the template has pages 1 to 2')
  })
})
