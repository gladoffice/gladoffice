// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { beforeAll, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, GroupElement, Page, Template } from '../types'
import {
  createDocument,
  createImage,
  createLine,
  createShape,
  createText,
  docFromTemplate,
} from '../utils/factory'
import { findElement, forEachElement } from '../utils/pages'
import { articleLayout } from './article-layout'
import { applyPost, articlePage, generateStandard, listPage, postSummary } from './generate'
import { roleStyles } from './role-styles'
import { standardStrings, type StandardStrings } from './standard-strings'

const today = '2026-03-01'
let strings: StandardStrings
beforeAll(async () => {
  strings = await standardStrings('en')
})

function group(
  id: string,
  children: CanvasElement[],
  partial: Partial<GroupElement> = {},
): GroupElement {
  return {
    type: 'group',
    id,
    children,
    x: 0,
    y: 0,
    width: 270,
    height: 100,
    rotation: 0,
    opacity: 1,
    ...partial,
  }
}

function site(): ArtboardDocument {
  const theme = { fontFamily: 'Georgia', color: '#27392d' }
  const nav = group(
    'nav',
    [
      createText({ id: 'nav-brand', text: 'The workshop', role: 'brand' }),
      createText({
        id: 'nav-link',
        text: 'Home',
        role: 'nav',
        navState: { style: 'bar', active: true },
        link: { page: 'home', element: 'nav-brand' },
      }),
      createLine({
        id: 'nav-line',
        connector: { kind: 'straight', start: { id: 'nav-brand', site: 1 } },
      }),
    ],
    { role: 'section', section: 'nav' },
  )
  const hero = group(
    'hero',
    [
      createText({ id: 'home-title', text: 'Welcome', role: 'title', fontSize: 42 }),
      createImage({
        id: 'lead-picture',
        role: 'picture',
        src: 'lead.png',
        assetId: 'studio',
        radius: 14,
      }),
    ],
    { role: 'section', section: 'hero' },
  )
  const footer = group(
    'footer',
    [createText({ id: 'footer-copy', role: 'legal', text: 'The workshop' })],
    { role: 'section', section: 'footer' },
  )
  const card = (n: number) =>
    group(
      `card-${n}`,
      [
        createShape({ id: 'card-ground', width: 270, height: 220, fill: '#f1e6cb' }),
        createImage({
          id: 'card-pic',
          role: 'picture',
          src: `card-${n}.png`,
          assetId: 'card-asset',
          radius: 14,
        }),
        createText({ id: 'card-title', role: 'heading', text: 'Source card', ...theme }),
        createText({ id: 'card-date', role: 'date', text: '2026-01-01' }),
        createText({ id: 'card-body', role: 'body', text: 'Source excerpt' }),
      ],
      { role: 'item', height: 220 },
    )
  return {
    ...createDocument({ width: 1200, height: 900 }),
    kind: 'site',
    pages: [
      {
        id: 'about',
        role: 'about',
        background: '#fbf9f4',
        elements: [
          createText({ id: 'about-title', role: 'title', fontSize: 60, ...theme }),
          createText({ id: 'about-body', role: 'body', fontSize: 21, lineHeight: 1.5, ...theme }),
          group('donor', [card(0), card(1)], { role: 'collection' }),
        ],
      },
      {
        id: 'home',
        role: 'home',
        background: '#ffffff',
        elements: [nav, hero, footer],
        autoLayout: {
          direction: 'column',
          gap: 7,
          padding: { t: 0, l: 0, b: 0, r: 0 },
          align: 'stretch',
          justify: 'start',
        },
      },
    ],
  }
}

function visible(page: Page): CanvasElement[] {
  const visit = (els: CanvasElement[]): CanvasElement[] =>
    els.flatMap((el) => (el.hidden ? [] : el.type === 'group' ? [el, ...visit(el.children)] : [el]))
  return visit(page.elements)
}

it('the article page copies the home header and footer and takes the role styles', () => {
  const doc = site()
  const home = doc.pages[1]!
  const article = generateStandard(doc, 'article', strings, today)
  expect(article).toMatchObject({
    id: 'standard-article',
    name: 'Article',
    role: 'article',
    autoLayout: home.autoLayout,
    // the colour the role styles read on, as the Astro export takes it
    background: roleStyles(doc).background,
  })
  expect(article.elements.map((el) => el.section)).toEqual(['nav', 'article', 'footer'])
  expect(findElement(article, 'standard-article-h-nav-link')).toMatchObject({
    text: 'Home',
    navState: { style: 'bar' },
    link: { page: 'standard-article', element: 'standard-article-h-nav-brand' },
  })
  expect(findElement(article, 'standard-article-h-nav-link')).not.toHaveProperty('navState.active')
  expect(findElement(article, 'standard-article-h-nav-line')).toMatchObject({
    connector: { start: { id: 'standard-article-h-nav-brand' } },
  })
  expect(findElement(home, 'nav-link')).toHaveProperty('navState.active', true)
  expect(findElement(article, 'standard-article-title')).toMatchObject(roleStyles(doc).text.title!)
  expect(visible(article)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        role: 'picture',
        src: 'card-0.png',
        assetId: 'card-asset',
        radius: 14,
      }),
      expect.objectContaining({ role: 'date', text: today }),
      expect.objectContaining({ role: 'list', listStyle: 'bullet' }),
      expect.objectContaining({ role: 'caption' }),
    ]),
  )
  expect(article.height).toBeGreaterThan(article.elements[2]!.y)
})

it('the article body column follows articleLayout', () => {
  const doc = site()
  const layout = articleLayout(roleStyles(doc), doc.width)
  const page = generateStandard(doc, 'article', strings, today)
  const band = page.elements.find(
    (el): el is GroupElement => el.type === 'group' && el.section === 'article',
  )!
  const column = band.children[0]!
  expect(band.autoLayout).toMatchObject({
    align: 'center',
    padding: { l: layout.side, r: layout.side, t: layout.bandPadding.t, b: layout.bandPadding.b },
  })
  expect(column).toMatchObject({
    type: 'group',
    x: (doc.width - layout.measure) / 2,
    width: layout.measure,
    layout: { width: 'fixed' },
    autoLayout: { direction: 'column', gap: layout.gap },
  })
  const picture = findElement(page, 'standard-article-lead-picture')!
  const heading = findElement(page, 'standard-article-heading')!
  expect(heading.y - picture.y - picture.height).toBeCloseTo(layout.headingGap)
})

it("the list page shows three sample posts in the template's card design", () => {
  const page = generateStandard(site(), 'blog', strings, today)
  expect(page).toMatchObject({ id: 'standard-blog', name: 'Blog', role: 'archive' })
  expect(page.elements.map((el) => el.section)).toEqual(['nav', 'hero', 'posts', 'footer'])
  const shown = visible(page)
  const texts = shown.filter((el) => el.type === 'text')
  expect(shown.filter((el) => el.role === 'item')).toHaveLength(3)
  expect(texts.filter((el) => el.role === 'tag').map((el) => el.text)).toEqual([
    'All posts',
    'Workshops',
  ])
  expect(texts.filter((el) => el.role === 'date').map((el) => el.text)).toEqual([
    '2026-02-28',
    '2026-02-27',
    '2026-02-26',
  ])
  expect(findElement(page, 'standard-blog-post-0-card-ground')).toMatchObject({ fill: '#f1e6cb' })
  expect(findElement(page, 'standard-blog-post-2-card-title')).toMatchObject({
    fontFamily: 'Georgia',
  })
  expect(texts.filter((el) => el.role === 'heading').map((el) => el.text)).not.toContain(
    'Source card',
  )
})

it('a header inside the hero is copied when it has a ground of its own', () => {
  const doc = site()
  const home = doc.pages[1]!
  const [nav, hero] = home.elements as [GroupElement, GroupElement]
  home.elements.shift()
  hero.children.unshift(nav)
  nav.autoLayout = { ...home.autoLayout!, direction: 'row' }
  nav.layout = { width: 'fixed', height: 'hug', minHeight: 88, absolute: true }
  const sections = () => generateStandard(doc, '404', strings, today).elements.map((e) => e.section)
  // its links were chosen to read on the hero's picture
  expect(sections()).toEqual(['article', 'footer'])
  const { width, height } = nav
  nav.children.unshift(
    createShape({
      x: 0,
      y: 0,
      width,
      height,
      fill: 'rgba(14, 10, 6, 0.9)',
      layout: { absolute: true },
    }),
  )
  expect(sections()).toEqual(['nav', 'article', 'footer'])
  const copy = generateStandard(doc, '404', strings, today).elements[0]!
  expect(copy).toMatchObject({ x: 0, y: 0, width: doc.width, layout: { minHeight: 88 } })
})

it('a text page has no meta, tags or previous and next', () => {
  const page = articlePage(site(), { id: 'privacy', name: 'Privacy', variant: 'text', strings })
  expect(
    visible(page)
      .filter(
        (el) =>
          el.type === 'text' && el.id.startsWith('privacy-') && !el.id.startsWith('privacy-h-'),
      )
      .map((el) => el.role),
  ).toEqual(['title', 'body'])
  expect(findElement(page, 'privacy-title')).toMatchObject({ text: 'Privacy' })
})

it('generated pages are deterministic', () => {
  const doc = site()
  for (const kind of ['article', '404', 'blog'] as const) {
    const page = generateStandard(doc, kind, strings, today)
    expect(JSON.stringify(page)).toBe(JSON.stringify(generateStandard(doc, kind, strings, today)))
    expect(generateStandard({ ...doc, pages: [page, ...doc.pages] }, kind, strings, today)).toEqual(
      page,
    )
    const ids: string[] = []
    forEachElement(page, (el) => ids.push(el.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every((id) => id.startsWith(`${page.id}-`))).toBe(true)
  }
  const missing = generateStandard(doc, '404', strings, today)
  expect(findElement(missing, 'standard-404-title')).toMatchObject({ text: 'Page not found' })
  expect(visible(missing)).toContainEqual(
    expect.objectContaining({
      role: 'cta',
      text: 'Back to the home page',
      link: { page: 'home' },
    }),
  )
})

it('applyPost rewrites the meta and one chip per tag', () => {
  const article = generateStandard(site(), 'article', strings, today)
  const post = {
    date: '2026-01-23',
    author: 'Studio team',
    category: 'News',
    tags: ['Clay', 'Tools', 'Notes'],
  }
  const updated = applyPost(article, post, {
    prev: { page: 'older', title: 'Last week in the studio' },
    tagPage: (tag) => (tag === 'Clay' ? 'tag-clay' : undefined),
  })
  const texts = visible(updated).filter((el) => el.type === 'text')
  expect(texts.find((el) => el.role === 'eyebrow')).toMatchObject({ text: 'News' })
  expect(texts.find((el) => el.role === 'date')).toMatchObject({ text: '2026-01-23' })
  expect(texts.find((el) => el.role === 'author')).toMatchObject({ text: 'Studio team' })
  const tags = texts.filter((el) => el.role === 'tag')
  expect(tags.map((el) => el.text)).toEqual(post.tags)
  expect(tags[0]!.link).toEqual({ page: 'tag-clay' })
  expect(tags[2]!.fontFamily).toBe(tags[0]!.fontFamily)
  const chips = visible(updated).filter((el) => el.type === 'shape' && el.shapeId === 'pill')
  expect(chips).toHaveLength(3)
  expect(chips.every((chip) => chip.type === 'shape' && chip.stroke === tags[0]!.color)).toBe(true)
  expect(texts.find((el) => el.id.endsWith('-prev'))).toMatchObject({
    text: 'Last week in the studio',
    link: { page: 'older' },
  })
  expect(texts.some((el) => el.id.endsWith('-next'))).toBe(false)
  const cleared = applyPost(updated, { date: post.date })
  expect(visible(cleared).some((el) => el.role === 'tag' || el.id.endsWith('-tags'))).toBe(false)
  expect(visible(applyPost(cleared, post)).filter((el) => el.role === 'tag')).toHaveLength(3)
  expect(findElement(article, 'standard-article-date')).toMatchObject({ text: today })
})

it('postSummary takes the title, the first picture and an excerpt', () => {
  const page = generateStandard(site(), 'article', strings, today)
  const body = visible(page).find((el) => el.type === 'text' && el.role === 'body')
  if (body?.type !== 'text') throw new Error('The article needs body text')
  body.text = 'A small clay bowl dries on the studio shelf. '.repeat(6).trim()
  const post = { date: today, category: 'News' }
  const summary = postSummary({ ...page, post })
  expect(summary).toMatchObject({
    page: page.id,
    title: (findElement(page, 'standard-article-title') as { text: string }).text,
    picture: 'card-0.png',
    date: today,
    category: 'News',
  })
  expect(summary.excerpt?.length).toBeGreaterThan(130)
  expect(summary.excerpt?.length).toBeLessThanOrEqual(161)
  expect(body.text.startsWith(summary.excerpt!.replace(/…$/, '') + ' ')).toBe(true)
  expect(postSummary({ ...page, post: { ...post, excerpt: 'A custom excerpt.' } }).excerpt).toBe(
    'A custom excerpt.',
  )
})

it('uses a real website template for the article and its linked post cards', () => {
  const file = new URL(
    '../../../templates/templates/website-bilum-stretch-room-g30710.json',
    import.meta.url,
  )
  const doc = docFromTemplate(JSON.parse(readFileSync(file, 'utf8')) as Template)
  const article = generateStandard(doc, 'article', strings, today)
  const post = postSummary({ ...article, post: { date: today } })
  const blog = listPage(doc, {
    id: 'blog',
    name: 'Blog',
    title: 'Workshop notes',
    strings,
    posts: [post],
    categories: [{ name: 'Workshops', page: 'workshops' }],
    prev: 'older',
  })
  expect(visible(blog)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ role: 'title', text: 'Workshop notes' }),
      expect.objectContaining({ role: 'tag', text: 'Workshops', link: { page: 'workshops' } }),
      expect.objectContaining({
        role: 'item',
        link: { page: article.id },
        height: expect.any(Number),
      }),
      expect.objectContaining({ role: 'heading', text: post.title }),
      expect.objectContaining({ role: 'picture', src: post.picture }),
    ]),
  )
  // the template's own header (drawn inside its hero) and footer frame the generated bands
  expect(blog.elements.map((el) => el.section)).toEqual(['nav', 'hero', 'posts', 'footer'])
  expect(findElement(blog, 'blog-prev')).toMatchObject({ link: { page: 'older' } })
  expect(visible(blog).some((el) => el.id === 'blog-next')).toBe(false)
})

it('a generated button is as wide as its words, their letter spacing with them', () => {
  const doc = site()
  const label = { role: 'cta' as const, text: 'BOOK A TABLE', fontSize: 14, letterSpacing: 0.2 }
  const frame = group(
    'book',
    [
      createShape({
        id: 'book-ground',
        x: 0,
        y: 0,
        width: 188,
        height: 40,
        layout: { absolute: true },
      }),
      createText({ id: 'book-label', ...label, width: 188, height: 17, align: 'center' }),
    ],
    {
      width: 188,
      height: 40,
      autoLayout: {
        direction: 'column',
        gap: 0,
        padding: { t: 11, r: 0, b: 0, l: 0 },
        align: 'start',
        justify: 'start',
      },
    },
  )
  doc.pages[1]!.elements.push(frame)
  // 12 letters of 0.6 em and 0.2 em between them, in the middle of 188 px
  expect(roleStyles(doc).button!.paddingX).toBe(27)
  const page = generateStandard(doc, '404', strings, today)
  const cta = findElement(page, 'standard-404-cta')!
  const drawn = 21 * 14 * 0.8
  expect(cta.width).toBeGreaterThanOrEqual(drawn)
  expect(findElement(page, 'standard-404-cta-frame')!.width).toBeGreaterThanOrEqual(drawn + 54)
})

it("the footer's link to the list page reads on the footer", () => {
  const doc = site()
  doc.site = { standardPages: { article: true, lists: true } }
  const footer = doc.pages[1]!.elements[2] as GroupElement
  const blog = () => {
    const page = generateStandard(doc, '404', strings, today)
    const list = (page.elements.at(-1) as GroupElement).children
    return { link: findElement(page, 'standard-404-blog-link')!, list }
  }
  // no link to follow: the colour of the footer's own text
  footer.children = [
    createText({ id: 'copy', role: 'legal', text: 'The workshop', color: '#cbbba0' }),
  ]
  expect(blog().link).toMatchObject({ role: 'nav', color: '#cbbba0' })
  // a linked text without the role `nav`: like it and beside it
  footer.children.unshift(
    createText({
      id: 'story',
      role: 'footer',
      text: 'Our story',
      color: '#eeddcc',
      link: { page: 'about' },
    }),
  )
  const { link, list } = blog()
  expect(link).toMatchObject({ text: 'Blog', color: '#eeddcc', link: { page: 'standard-blog' } })
  expect(list.map((el) => el.id.split('-').at(-1))).toEqual(['story', 'link', 'copy'])
})

it('the footer of a generated page links to the list page when List pages is on', () => {
  const doc = site()
  const off = generateStandard(doc, '404', strings, today)
  expect(findElement(off, 'standard-404-blog-link')).toBeFalsy()
  doc.site = { standardPages: { article: true, lists: true } }
  const on = generateStandard(doc, '404', strings, today)
  expect(on.generated).toBe('404')
  expect(findElement(on, 'standard-404-blog-link')).toMatchObject({
    role: 'nav',
    text: 'Blog',
    link: { page: 'standard-blog' },
  })
  // the designed header is not changed
  expect(JSON.stringify(on.elements[0])).not.toContain('blog-link')
})
