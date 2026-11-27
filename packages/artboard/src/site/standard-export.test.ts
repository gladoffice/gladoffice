// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { pageSlugs } from '../export/html/assets'
import { exportedSite, exportHtmlFiles } from '../export/html/bundle'
import type { ArtboardDocument, CanvasElement, Page, PagePost } from '../types'
import { createDocument, createPage } from '../utils/factory'
import { forEachElement } from '../utils/pages'
import { articlePage } from './generate'
import { standardExportDoc } from './standard-export'
import { standardStrings } from './standard-strings'

function website(...pages: Page[]): ArtboardDocument {
  const doc = createDocument({ name: 'Journal', width: 1440, height: 900 })
  return {
    ...doc,
    kind: 'site',
    pages: [{ ...doc.pages[0]!, id: 'home', name: 'Home', role: 'home' }, ...pages],
  }
}

function postPage(id: string, post: PagePost): Page {
  return { ...createPage(), id, name: id, role: 'article', post }
}

function linksOn(page: Page): string[] {
  const links = new Set<string>()
  forEachElement(page, (el) => {
    if (!el.hidden && el.link && 'page' in el.link) links.add(el.link.page)
  })
  return [...links]
}

it('list and taxonomy pages are exported only with posts', async () => {
  const doc = website()
  doc.site = { standardPages: { lists: true } }
  expect(await standardExportDoc(doc, 'en')).toBe(doc)

  for (let n = 1; n <= 21; n++) {
    const category = n === 21 ? 'Café' : n === 20 ? 'Cafe' : 'CAFÉ'
    doc.pages.push(
      postPage(`post-${n}`, {
        date: `2026-11-${String(n).padStart(2, '0')}`,
        category,
        tags: [category],
      }),
    )
  }
  const result = await standardExportDoc(doc, 'en')
  const generated = result.pages.slice(doc.pages.length)
  expect(generated.map((page) => [page.id, page.name])).toEqual([
    ['std:blog', 'Blog'],
    ['std:blog-2', 'Blog'],
    ['std:blog-3', 'Blog'],
    ['std:category-cafe', 'Category: Café'],
    ['std:category-cafe-2', 'Category: Cafe'],
    ['std:category-cafe-3', 'Category: CAFÉ'],
    ['std:tag-cafe', 'Tag: Café'],
    ['std:tag-cafe-2', 'Tag: Cafe'],
    ['std:tag-cafe-3', 'Tag: CAFÉ'],
  ])
  const links = generated.map(linksOn)
  const postLinks = links.map((ids) => ids.filter((id) => id.startsWith('post-')))
  const newestFirst = doc.pages
    .slice(1)
    .map((page) => page.id)
    .reverse()
  expect(postLinks.slice(0, 3)).toEqual([
    newestFirst.slice(0, 10),
    newestFirst.slice(10, 20),
    newestFirst.slice(20),
  ])
  expect(postLinks.slice(3)).toEqual([
    ['post-21'],
    ['post-20'],
    newestFirst.slice(2),
    ['post-21'],
    ['post-20'],
    newestFirst.slice(2),
  ])
  expect(links.slice(0, 3).map((ids) => ids.filter((id) => id.startsWith('std:blog')))).toEqual([
    ['std:blog-2'],
    ['std:blog', 'std:blog-3'],
    ['std:blog-2'],
  ])
  for (const ids of links)
    expect(ids.filter((id) => id.startsWith('std:category-'))).toEqual([
      'std:category-cafe',
      'std:category-cafe-2',
      'std:category-cafe-3',
    ])

  doc.site = {}
  const listsOff = await standardExportDoc(doc, 'en')
  expect(listsOff.pages.map((page) => page.id)).toEqual(doc.pages.map((page) => page.id))
})

it('the sample article is never exported', async () => {
  const sample = { ...createPage(), id: 'std:article', name: 'Article', role: 'article' } as const
  const doc = website(sample)
  doc.site = { standardPages: { article: true } }
  const result = await standardExportDoc(doc, 'en')
  expect(result.pages.map((page) => page.id)).toEqual(['home', 'std:404'])
  expect(doc.pages).toContain(sample)
})

it('a 404 page is exported with Article & text pages', async () => {
  const doc = website()
  expect(await standardExportDoc(doc, 'en')).toBe(doc)
  doc.site = { standardPages: { article: true } }
  const result = await standardExportDoc(doc, 'en')
  expect(result.pages.map((page) => [page.id, page.name])).toEqual([
    ['home', 'Home'],
    ['std:404', 'Page not found'],
  ])
  expect(linksOn(result.pages[1]!)).toContain('home')
})

it("an exported post's previous and next follow the collection", async () => {
  const doc = website()
  const strings = await standardStrings('en')
  for (const [id, date] of [
    ['middle', '2026-11-15'],
    ['oldest', '2026-11-01'],
    ['newest', '2026-11-27'],
  ] as const) {
    const page = articlePage(doc, { id, name: id, strings, variant: 'post', post: { date } })
    doc.pages.push({ ...page, post: { date } })
  }
  const result = await standardExportDoc(doc, 'en')
  const destination = (page: Page, position: 'prev' | 'next') => {
    let link: CanvasElement['link']
    forEachElement(page, (el) => {
      if (!el.hidden && el.type === 'text' && el.id.endsWith(`:${position}`)) link = el.link
    })
    return link
  }
  expect(result.pages.map((page) => page.id)).toEqual(['home', 'middle', 'oldest', 'newest'])
  expect(result.pages.slice(1).map((page) => destination(page, 'prev'))).toEqual([
    { page: 'oldest' },
    undefined,
    { page: 'middle' },
  ])
  expect(result.pages.slice(1).map((page) => destination(page, 'next'))).toEqual([
    { page: 'newest' },
    { page: 'middle' },
    undefined,
  ])
})

it('drafts are left out', async () => {
  const draft = postPage('draft', { date: '2026-11-27', draft: true, category: 'Private' })
  const doc = website(draft)
  for (const site of [{}, { standardPages: { lists: true } }] as const) {
    doc.site = site
    const result = await standardExportDoc(doc, 'en')
    expect(result.pages.map((page) => page.id)).toEqual(['home'])
    expect(doc.pages).toContain(draft)
  }
})

it('a designed page named Blog does not take blog.html', async () => {
  const doc = website(
    { ...createPage(), id: 'my-blog', name: 'Blog' },
    postPage('post', { date: '2026-11-27' }),
  )
  doc.site = { standardPages: { lists: true } }
  expect(pageSlugs(await standardExportDoc(doc, 'en'))).toEqual(['index', 'blog-2', 'post', 'blog'])
})

it('exports the standard HTML files and links between them', async () => {
  const doc = website(
    { ...createPage(), id: 'my-blog', name: 'Blog' },
    postPage('weekend', {
      date: '2026-11-27',
      author: 'Studio team',
      category: 'Workshops',
      tags: ['Meetups'],
    }),
    postPage('draft', { date: '2026-11-28', draft: true, category: 'Private' }),
  )
  doc.site = { standardPages: { article: true, lists: true } }
  const strings = await standardStrings('en')
  const post = doc.pages[2]!
  doc.pages[2] = {
    ...articlePage(doc, {
      id: post.id,
      name: post.name!,
      strings,
      variant: 'post',
      post: {
        date: '2026-10-01',
        author: 'Former byline',
        category: 'Old topics',
        tags: ['Old tag'],
      },
    }),
    post: post.post,
  }
  const files = await exportHtmlFiles(await exportedSite(doc), 'site')
  expect([...files.keys()].filter((path) => path.endsWith('.html'))).toEqual([
    'index.html',
    'blog-2.html',
    'weekend.html',
    '404.html',
    'blog.html',
    'category-workshops.html',
    'tag-meetups.html',
  ])
  expect(files.get('404.html')).toContain('href="index.html"')
  expect(files.get('blog.html')).toContain('href="category-workshops.html"')
  expect(files.get('blog.html')).toContain('href="weekend.html"')
  expect(files.get('weekend.html')).toContain('href="tag-meetups.html"')
  expect(files.get('weekend.html')).toContain('Studio team')
  expect(files.get('weekend.html')).toContain('2026-11-27')
  expect(files.get('weekend.html')).toContain('Workshops')
  expect(files.get('weekend.html')).not.toContain('Former byline')
})
