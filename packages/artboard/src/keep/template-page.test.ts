// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// One page of a template (docs/spec/template-semantics.md, Keeping content, One template page).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, Page, TextElement } from '../types'
import { createShape, createText } from '../utils/factory'
import { isEmptyDeck, isEmptyPage } from '../utils/empty-page'
import { rankLayouts } from './apply'
import {
  addTemplatePage,
  fittedTemplatePageStep,
  layoutPage,
  templatePageError,
  templatePageStep,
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
    expect(texts(result.pages[0]!)).toEqual(['My heading', 'My body'])
    expect(result.moved).toBe(0)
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

  it('a background the user set is content: that slide is kept and the page goes after it', () => {
    const photo = {
      ...page('a', [placeholder('title')]),
      backgroundImage: { src: 'data:image/png;base64,AA', mode: 'fill' as const },
    }
    const withPhoto = doc([photo], 'deck')
    expect(isEmptyPage(withPhoto, withPhoto.pages[0]!)).toBe(false)
    expect(addTemplatePage(withPhoto, template, 0, 0).replaced).toBe(false)
    expect(withPhoto.pages[0]!.backgroundImage?.src).toBe('data:image/png;base64,AA')
    const filled = doc(
      [{ ...page('a', []), background: '#ff0000', custom: ['background'] }],
      'design',
    )
    expect(isEmptyPage(filled, filled.pages[0]!)).toBe(false)
    // a print texture set in Format background, too
    const grainy = doc(
      [{ ...page('a', [placeholder('title')]), grain: { kind: 'film', amount: 0.3, size: 2 } }],
      'deck',
    )
    expect(isEmptyPage(grainy, grainy.pages[0]!)).toBe(false)
  })

  it('sample notes that came in place of an empty slide are still samples, and go with the next template', () => {
    const noted = {
      ...template,
      pages: [{ ...template.pages[0]!, notes: 'Say this' }, template.pages[1]!],
    }
    const d = doc([page('a', [placeholder('title')])], 'deck')
    addTemplatePage(d, noted, 0, 0)
    expect(d.pages[0]!.notes).toBe('Say this')
    expect(layoutPage(d, template, 1, 0)!.pages[0]!.notes).toBeUndefined()
  })

  it('links, sections and custom shows follow a replaced empty page to the new one', () => {
    const site = doc(
      [
        page('a', [createText({ id: 'go', text: 'Go', link: { page: 'b' } })]),
        { ...page('b', []), name: 'B' },
      ],
      'site',
    )
    site.sections = [{ id: 's', name: 'S', start: 'b' }]
    site.customShows = [{ id: 'c', name: 'C', pages: ['b', 'a'] }]
    expect(addTemplatePage(site, template, 1, 1)).toEqual({ index: 1, replaced: true })
    const { id } = site.pages[1]!
    expect(site.pages[0]!.elements[0]!.link).toEqual({ page: id })
    expect(site.sections[0]!.start).toBe(id)
    expect(site.customShows[0]!.pages).toEqual([id, 'a'])
    expect(texts(site.pages[1]!)).toEqual(['Heading', 'Sample body'])
    // a link inside the template page to itself stays on it
    const self = {
      width: 960,
      height: 540,
      pages: [page('t', [createText({ id: 'top', text: 'Top', link: { page: 't' } })])],
    }
    const blank = doc([page('x', [])], 'site')
    addTemplatePage(blank, self, 0, 0)
    expect(blank.pages[0]!.elements[0]!.link).toEqual({ page: blank.pages[0]!.id })
  })

  it('a generated page is never replaced nor redesigned', () => {
    const generated = { ...page('std:404', []), generated: '404' } as Page
    const site = doc([page('home', [createShape({})]), generated], 'site')
    expect(isEmptyPage(site, generated)).toBe(false)
    expect(layoutPage(site, template, 0, 1)).toBeNull()
    expect(templatePageStep(site, template, { templatePage: 1, page: 1, layout: true }, 0)).toEqual(
      {
        error: 'page 1 is a generated page: convert it to an ordinary page first',
      },
    )
  })

  it('an empty draft article is not replaced: the page goes after it and the export still skips the draft', async () => {
    const { standardExportDoc } = await import('../site/standard-export')
    const draft: Page = {
      ...page('draft', []),
      role: 'article',
      post: { date: '2026-12-06', draft: true },
    }
    const site = doc([{ ...page('home', [createShape({})]), role: 'home' }, draft], 'site')
    expect(isEmptyPage(site, draft)).toBe(false)
    expect(addTemplatePage(site, template, 1, 1)).toEqual({ index: 2, replaced: false })
    expect(site.pages[1]).toBe(draft)
    const exported = await standardExportDoc(site, 'en')
    expect(exported.pages.map((p) => p.id)).not.toContain('draft')
    expect(exported.pages.some((p) => p.post?.draft)).toBe(false)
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

  it('every page Use this layout makes of a draft stays a draft, so the HTML export holds none of its text', async () => {
    const { exportHtml } = await import('../export/html/bundle')
    const { strFromU8, unzipSync } = await import('fflate')
    const bodies = Array.from({ length: 40 }, (_, i) =>
      createText({
        text: `Secret line ${i + 1}${' of it'.repeat(40)}`,
        role: 'body',
        x: 100,
        y: 100 + i * 20,
      }),
    )
    const article: Page = {
      ...page('a', [
        createText({ text: 'My post', role: 'title', x: 100, y: 20, width: 800, height: 60 }),
        ...bodies,
      ]),
      role: 'article',
      post: { date: '2026-12-05', draft: true },
    }
    const site = doc([{ ...page('home', [createShape({})]), role: 'home' }, article], 'site')
    // the cover has a title slot only: the bodies spill onto a page of their own
    const result = layoutPage(site, template, 0, 1)!
    expect(result.pages.length).toBeGreaterThan(1)
    for (const p of result.pages) {
      expect(p.post?.draft).toBe(true)
      expect(p.role).toBe('article')
    }
    const laidOut = { ...site, pages: [site.pages[0]!, ...result.pages] }
    const blob = await exportHtml(laidOut, 'site', { format: 'folder' })
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const html = Object.entries(files)
      .filter(([name]) => name.endsWith('.html'))
      .map(([, data]) => strFromU8(data))
      .join('\n')
    expect(html).not.toContain('Secret line')
    expect(html).not.toContain('My post')
  })

  it("a published post's spill page is a plain page, so blog lists never show the post twice", () => {
    const bodies = Array.from({ length: 40 }, (_, i) =>
      createText({
        text: `Line ${i + 1}${' of it'.repeat(40)}`,
        role: 'body',
        x: 100,
        y: 100 + i * 20,
      }),
    )
    const article: Page = {
      ...page('a', [
        createText({ text: 'My post', role: 'title', x: 100, y: 20, width: 800, height: 60 }),
        ...bodies,
      ]),
      role: 'article',
      post: { date: '2026-12-05' },
    }
    const site = doc([{ ...page('home', [createShape({})]), role: 'home' }, article], 'site')
    const result = layoutPage(site, template, 0, 1)!
    expect(result.pages.length).toBeGreaterThan(1)
    expect(result.pages[0]!.post).toEqual({ date: '2026-12-05' })
    for (const spill of result.pages.slice(1)) {
      expect(spill.post).toBeUndefined()
      expect(spill.role).not.toBe('article')
    }
  })

  it("a hidden page's spill page stays out of the HTML export, as a draft's does", async () => {
    const { exportHtml } = await import('../export/html/bundle')
    const { strFromU8, unzipSync } = await import('fflate')
    const bodies = Array.from({ length: 40 }, (_, i) =>
      createText({
        text: `Hidden line ${i + 1}${' of it'.repeat(40)}`,
        role: 'body',
        x: 100,
        y: 100 + i * 20,
      }),
    )
    const hidden: Page = {
      ...page('a', [
        createText({ text: 'Kept away', role: 'title', x: 100, y: 20, width: 800, height: 60 }),
        ...bodies,
      ]),
      hidden: true,
    }
    const site = doc([{ ...page('home', [createShape({})]), role: 'home' }, hidden], 'site')
    const result = layoutPage(site, template, 0, 1)!
    expect(result.pages.length).toBeGreaterThan(1)
    for (const p of result.pages) expect(p.hidden).toBe(true)
    for (const spill of result.pages.slice(1)) expect(spill.post?.draft).toBe(true)
    const blob = await exportHtml({ ...site, pages: [site.pages[0]!, ...result.pages] }, 'site', {
      format: 'folder',
    })
    const html = Object.entries(unzipSync(new Uint8Array(await blob.arrayBuffer())))
      .filter(([name]) => name.endsWith('.html'))
      .map(([, data]) => strFromU8(data))
      .join('\n')
    expect(html).not.toContain('Hidden line')
  })

  it("Use this layout keeps the template page's responsive layout", () => {
    const autoLayout: Page['autoLayout'] = {
      direction: 'column',
      gap: 0,
      padding: { t: 0, r: 0, b: 0, l: 0 },
      align: 'start',
      justify: 'start',
    }
    const responsive = {
      width: 960,
      height: 540,
      pages: [
        {
          ...page('r', [
            createText({ text: 'Head', role: 'title', x: 40, y: 20, width: 880, height: 80 }),
          ]),
          autoLayout,
          responsive: { phone: {} } as unknown as Page['responsive'],
        },
      ],
    }
    const site = doc([page('a', [createText({ text: 'Mine', role: 'title' })])], 'site')
    const result = layoutPage(site, responsive, 0, 0)!
    expect(result.pages[0]!.autoLayout).toEqual(autoLayout)
    expect(result.pages[0]!.responsive).toEqual({ phone: {} })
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

  it('layout without templatePage takes the page that holds the content best', () => {
    const body = createText({ text: 'First point\nSecond point', role: 'body', x: 100, y: 400 })
    const d = doc(
      [page('a', [placeholder('title', 'Intro')]), page('b', [placeholder('title', 'Mine'), body])],
      'deck',
    )
    // the cover has no place for the points
    expect(rankLayouts(d, template, 1)).toEqual([
      { n: 1, holds: true },
      { n: 0, holds: false },
    ])
    const step = templatePageStep(d, template, { page: 1, layout: true }, 0)
    expect(step).toMatchObject({ report: { layout: true, templatePage: 2, page: 1, added: 0 } })
  })

  it('page without templatePage is refused, never a whole-template apply', async () => {
    const d = doc([page('a', [placeholder('title', 'Mine')])], 'deck')
    expect(
      await fittedTemplatePageStep(
        () => d,
        template,
        { page: 0 },
        0,
        async (run) => run(),
      ),
    ).toEqual({ error: 'page needs templatePage or layout' })
    expect(
      await fittedTemplatePageStep(
        () => d,
        template,
        { page: 7, layout: true },
        0,
        async (run) => run(),
      ),
    ).toEqual({ error: 'page out of range (0-0)' })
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
