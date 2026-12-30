// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { exportHtml, htmlPageFiles } from '../export/html/bundle'
import { buildPresentedExport } from '../export/html/present'
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import type { PagePost } from './settings'
import { createDocument, createImage, createPage, createText } from '../utils/factory'
import { forEachElement } from '../utils/pages'
import { articlePage } from './generate'
import { standardExportDoc } from './standard-export'
import { standardStrings } from './standard-strings'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
/** a page's own links, not the semantic export's skip link */
const LINK = 'a:not(.gl-skip)'

function website(...pages: Page[]): ArtboardDocument {
  const doc = createDocument({ name: 'Journal', width: 1440, height: 900 })
  return {
    ...doc,
    kind: 'site',
    site: { shareImage: PNG },
    pages: [{ ...doc.pages[0]!, id: 'home', name: 'Home', role: 'home' }, ...pages],
  }
}

async function websiteZip(doc: ArtboardDocument) {
  const blob = await exportHtml(doc, 'site', { format: 'folder' })
  return unzipSync(new Uint8Array(await blob.arrayBuffer()))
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
  expect(generated.map((page) => [page.id, page.generated, page.name])).toEqual([
    ['standard-blog', 'blog', 'Blog'],
    ['standard-blog-2', 'blog/2', 'Blog'],
    ['standard-blog-3', 'blog/3', 'Blog'],
    ['standard-category-cafe', 'category/cafe', 'Category: Café'],
    ['standard-category-cafe-2', 'category/cafe-2', 'Category: Cafe'],
    ['standard-category-cafe-3', 'category/cafe-3', 'Category: CAFÉ'],
    ['standard-tag-cafe', 'tag/cafe', 'Tag: Café'],
    ['standard-tag-cafe-2', 'tag/cafe-2', 'Tag: Cafe'],
    ['standard-tag-cafe-3', 'tag/cafe-3', 'Tag: CAFÉ'],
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
  expect(
    links.slice(0, 3).map((ids) => ids.filter((id) => id.startsWith('standard-blog'))),
  ).toEqual([['standard-blog-2'], ['standard-blog', 'standard-blog-3'], ['standard-blog-2']])
  for (const ids of links)
    expect(ids.filter((id) => id.startsWith('standard-category-'))).toEqual([
      'standard-category-cafe',
      'standard-category-cafe-2',
      'standard-category-cafe-3',
    ])

  doc.site = {}
  const listsOff = await standardExportDoc(doc, 'en')
  expect(listsOff.pages.map((page) => page.id)).toEqual(doc.pages.map((page) => page.id))
})

it('the sample article is never exported', async () => {
  const sample = {
    ...createPage(),
    id: 'editor-sample',
    name: 'Article',
    role: 'article',
    generated: 'article',
  } as const
  const doc = website(sample)
  doc.site = { standardPages: { article: true } }
  const result = await standardExportDoc(doc, 'en')
  expect(result.pages.map((page) => page.id)).toEqual(['home', 'standard-404'])
  expect(doc.pages).toContain(sample)
})

it('a 404 page is exported with Article & text pages', async () => {
  const doc = website()
  expect(await standardExportDoc(doc, 'en')).toBe(doc)
  doc.site = { standardPages: { article: true } }
  const result = await standardExportDoc(doc, 'en')
  expect(result.pages.map((page) => [page.id, page.generated, page.name])).toEqual([
    ['home', undefined, 'Home'],
    ['standard-404', '404', 'Page not found'],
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
  expect(result.pages.map((page) => page.id)).toEqual(['home', 'middle', 'oldest', 'newest'])
  const navigation = (page: Page) => {
    const links: CanvasElement['link'][] = []
    forEachElement(page, (el) => {
      if (el.type === 'text' && el.role === 'nav') links.push(el.hidden ? undefined : el.link)
    })
    return links
  }
  expect(result.pages.slice(1).map(navigation)).toEqual([
    [{ page: 'oldest' }, { page: 'newest' }],
    [undefined, { page: 'middle' }],
    [{ page: 'middle' }, undefined],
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

it('a designed page named Blog is exported as blog-page.html', async () => {
  const doc = website(
    ...['Blog', 'Category', 'Tag', '404'].map((name) => ({ ...createPage(), name })),
    postPage('post', { date: '2026-11-27' }),
  )
  expect(htmlPageFiles(doc, 'site')).toEqual([
    'index.html',
    'blog-page.html',
    'category-page.html',
    'tag-page.html',
    '404-page.html',
    'blog/post/index.html',
  ])
})

it('a website export uses one URL scheme: blog/, blog/2/, blog/<post>/, category/<slug>/, tag/<slug>/ and 404.html', async () => {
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
  doc.site = {
    ...doc.site,
    standardPages: { article: true, lists: true },
    url: 'https://example.com/journal/',
  }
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
  for (let n = 1; n <= 10; n++) doc.pages.push(postPage(`post-${n}`, { date: '2026-11-01' }))
  doc.pages[4]!.name = 'Café'
  doc.pages[5]!.name = 'Cafe'
  doc.pages[6]!.name = '2'
  const otherPosts = doc.pages.slice(7).map((page) => `blog/${page.name}/index.html`)
  const files = await websiteZip(doc)
  expect(Object.keys(files).filter((path) => path.endsWith('.html'))).toEqual([
    'index.html',
    'blog-page.html',
    'blog/weekend/index.html',
    'blog/cafe/index.html',
    'blog/cafe-2/index.html',
    'blog/post-2/index.html',
    ...otherPosts,
    '404.html',
    'blog/index.html',
    'blog/2/index.html',
    'category/workshops/index.html',
    'tag/meetups/index.html',
  ])
  const html = (path: string) => strFromU8(files[path]!)
  expect(html('404.html')).toContain('href="index.html"')
  expect(html('blog/index.html')).toContain('href="../category/workshops/index.html"')
  expect(html('blog/index.html')).toContain('href="../blog/weekend/index.html"')
  expect(html('blog/index.html')).toContain('href="../blog/2/index.html"')
  expect(html('blog/2/index.html')).toContain('href="../../blog/index.html"')
  const article = html('blog/weekend/index.html')
  expect(article).toContain('href="../../tag/meetups/index.html"')
  expect(article).toContain('Studio team')
  expect(article).toContain('2026-11-27')
  expect(article).toContain('Workshops')
  expect(article).not.toContain('Former byline')
  for (const [fileName, path] of [
    ['index.html', ''],
    ['404.html', '404.html'],
    ['blog/index.html', 'blog/'],
    ['blog/2/index.html', 'blog/2/'],
    ['blog/weekend/index.html', 'blog/weekend/'],
    ['category/workshops/index.html', 'category/workshops/'],
    ['tag/meetups/index.html', 'tag/meetups/'],
  ]) {
    const head = parse(html(fileName)).head
    const url = `https://example.com/journal/${path}`
    expect(head.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(url)
    expect(head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(url)
  }
})

it("a nested page's links and pictures resolve from its folder", async () => {
  const post = postPage('my-post', { date: '2026-11-27' })
  post.elements.push(
    createImage({ src: PNG }),
    createText({ text: 'Home', link: { page: 'home' } }),
  )
  const doc = website(post, { ...createPage(), name: 'Blog My Post Index' })
  doc.site = { ...doc.site, standardPages: { lists: true } }
  const files = await websiteZip(doc)
  const fileName = 'blog/my-post/index.html'
  const page = parse(strFromU8(files[fileName]!))
  expect(page.querySelector('a[href="../../index.html"]')).not.toBeNull()
  expect(page.querySelector('img[src="../../assets/1.png"]')).not.toBeNull()
  expect(page.querySelector('link[href="../../css/blog-my-post-index.css"]')).not.toBeNull()
  const designed = parse(strFromU8(files['blog-my-post-index.html']!))
  expect(designed.querySelector('link[href="css/blog-my-post-index-2.css"]')).not.toBeNull()
  expect(files['css/blog-my-post-index-2.css']).toBeDefined()
  for (const el of page.querySelectorAll('[href], [src]'))
    for (const attr of ['href', 'src']) {
      const ref = el.getAttribute(attr)
      if (!ref || /^(#|\/|[a-z][a-z\d+.-]*:)/i.test(ref)) continue
      const path = new URL(ref, `https://example.com/${fileName}`).pathname.slice(1)
      expect(files[path], ref).toBeDefined()
    }
})

it('Present and a single HTML file follow links to and from nested website pages', async () => {
  const post = postPage('my-post', { date: '2026-11-27' })
  post.elements.push(
    createImage({ src: PNG }),
    createText({ text: 'Home', link: { page: 'home' } }),
  )
  const doc = website(post)
  doc.pages[0]!.elements.push(createText({ text: 'Read the post', link: { page: post.id } }))
  doc.site = { ...doc.site, standardPages: { lists: true } }

  const present = await buildPresentedExport(doc, 'site')
  expect(present.pages).toEqual(['index.html', 'blog/my-post/index.html', 'blog/index.html'])
  const shown = parse(present.page('blog/my-post/index.html')!)
  expect(shown.querySelector('img')?.getAttribute('src')).toBe(PNG)
  expect(shown.body.querySelector(LINK)?.getAttribute('href')).toBe('index.html')
  const home = parse(present.page('index.html')!)
  expect(home.body.querySelector(LINK)?.getAttribute('href')).toBe('blog/my-post/index.html')

  const single = parse(await (await exportHtml(doc, 'site', { format: 'single' })).text())
  expect(single.querySelector(`#html-page-1 ${LINK}`)?.getAttribute('href')).toBe('#html-page-2')
  expect(single.querySelector(`#html-page-2 ${LINK}`)?.getAttribute('href')).toBe('#html-page-1')
  expect(single.querySelector('#html-page-2 img')?.getAttribute('src')).toBe(PNG)
})

it("a tag links to its tag page when List pages is on, from the page's folder", async () => {
  const about = { ...createPage(), id: 'about', name: 'About', role: 'about' as const }
  about.elements = [createText({ id: 'chip', text: 'Clay', role: 'tag' })]
  const post = postPage('first', { date: '2026-11-20', tags: ['Clay'] })
  post.elements = [createText({ id: 'post-chip', text: 'Clay', role: 'tag' })]
  const doc = website(about, post)
  doc.site = { standardPages: { lists: true } }
  const on = await websiteZip(doc)
  expect(on['tag/clay/index.html']).toBeTruthy()
  const href = (file: string, id: string) =>
    parse(strFromU8(on[file]!))
      .querySelector(`[data-el-id="${id}"] a, a[data-el-id="${id}"]`)
      ?.getAttribute('href')
  expect(href('about.html', 'chip')).toBe('tag/clay/index.html')
  expect(href('blog/first/index.html', 'post-chip')).toBe('../../tag/clay/index.html')
  // List pages off: no tag pages and no tag links
  doc.site = {}
  const off = await websiteZip(doc)
  expect(off['tag/clay/index.html']).toBeUndefined()
  expect(strFromU8(off['about.html']!)).not.toContain('tag/clay')
})

it('a post named with digits only does not take a list page address', async () => {
  const posts = Array.from({ length: 11 }, (_, i) =>
    postPage(`p${i}`, { date: `2026-11-${10 + i}` }),
  )
  posts[0]!.name = '2'
  const doc = website(...posts)
  doc.site = { standardPages: { lists: true } }
  const files = Object.keys(await websiteZip(doc))
  // blog/2/ is the list's second page, the post is post-2
  expect(files).toEqual(expect.arrayContaining(['blog/2/index.html', 'blog/post-2/index.html']))
  expect(htmlPageFiles(doc, 'site')).toContain('blog/post-2/index.html')
})

it('a website whose pages are all hidden goes out whole', async () => {
  const doc = website()
  doc.pages = doc.pages.map((page) => ({ ...page, hidden: true }))
  expect((await websiteZip(doc))['index.html']).toBeDefined()
})

it('hidden pages and posts stay out of the website zip', async () => {
  const doc = website(
    {
      ...createPage(),
      name: 'Private notes',
      hidden: true,
      elements: [createText({ text: 'Unreleased copy' })],
    },
    { ...postPage('embargo', { date: '2026-01-02', tags: ['Confidential'] }), hidden: true },
    postPage('public', { date: '2026-01-01' }),
  )
  doc.site!.standardPages = { lists: true }
  const files = await websiteZip(doc)
  expect(files['blog/public/index.html']).toBeDefined()
  expect(Object.keys(files).join(' ')).not.toMatch(/private-notes|embargo|confidential/)
  for (const file of Object.values(files))
    expect(strFromU8(file)).not.toMatch(/Unreleased copy|Confidential/)
})
