// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An article's address is its own (docs/spec/editors/website-app.md, Posts), up to the repository
// the website is published to (docs/spec/publish-site.md, 7).
import { unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { publishToGithub } from '@gladoffice/cloud-storage/github-site'
import { fakeGithub, GITHUB_TOKEN } from '../../../cloud-storage/tests/fake-github'
import { projectExport } from '../export/dialog-exports'
import { copySlides, pastedPages } from '../store/slideClipboard'
import type { ArtboardDocument, Page } from '../types'
import { createDocument, createText } from '../utils/factory'
import { forEachElement } from '../utils/pages'
import { copyPages } from '../utils/resize'
import { postName, postNames, setPostNames } from './post-names'
import { cleanPost } from './posts'
import { makeArticle } from './standard-make'

const POSTS = 'src/content/posts/'

function website(): ArtboardDocument {
  const doc = createDocument({ name: 'Bakery', width: 1200, height: 800 })
  doc.kind = 'site'
  doc.pages[0]!.elements = [createText({ text: 'Welcome', role: 'title' })]
  return doc
}
const retitle = (page: Page, title: string) =>
  forEachElement(page, (el) => {
    if (el.type !== 'text' || el.role !== 'title') return
    el.text = title
    delete el.paragraphs
  })
async function add(doc: ArtboardDocument, at: number, title: string, id = title) {
  const page = await makeArticle(doc, id)
  retitle(page, title)
  doc.pages.splice(at, 0, page)
  return page
}
/** as the editor and the CLI do before a site goes out */
const name = (doc: ArtboardDocument) => setPostNames(doc, postNames(doc))
const slugs = (doc: ArtboardDocument) => doc.pages.slice(1).map((page) => page.post?.slug)
const old = (page: Page) => delete page.post!.slug

function repository(doc: ArtboardDocument) {
  const github = fakeGithub('ada/bakery', { 'README.md': '' })
  return {
    github,
    async publish() {
      name(doc)
      const { blob } = await projectExport('astro', doc, 'Bakery', 'site', { uiLang: 'en' })
      return publishToGithub({
        files: new Map(Object.entries(unzipSync(new Uint8Array(await blob.arrayBuffer())))),
        site: { repository: 'ada/bakery', astro: true },
        document: 'd',
        token: GITHUB_TOKEN,
        fetch: github.fetch,
        wait: async () => {},
      })
    },
    edit(file: string) {
      const path = POSTS + file
      github.push({ [path]: github.files()[path]!.replace(/^title: .*$/m, 'title: Edited') })
    },
    /** the articles there: file name and title */
    posts: () =>
      Object.fromEntries(
        Object.entries(github.files())
          .filter(([path]) => path.startsWith(POSTS))
          .map(([path, text]) => [path.slice(POSTS.length), /^title: "?(.*?)"?$/m.exec(text)![1]]),
      ),
  }
}

it('a new article before one edited in the repository is published beside it', async () => {
  const doc = website()
  old(await add(doc, 1, 'A'))
  const { publish, edit, posts } = repository(doc)
  await publish()
  expect(posts()).toEqual({ 'article.md': 'A' })
  edit('article.md')
  await add(doc, 1, 'B')
  expect((await publish()).kept).toBe(1)
  expect(posts()).toEqual({ 'article.md': 'Edited', 'b.md': 'B' })
})

it('an article deleted in the repository does not come back under a new one', async () => {
  const doc = website()
  await add(doc, 1, 'A')
  await add(doc, 1, 'B')
  const { github, publish, posts } = repository(doc)
  await publish()
  expect(posts()).toEqual({ 'a.md': 'A', 'b.md': 'B' })
  github.push({ [`${POSTS}b.md`]: null })
  await add(doc, 1, 'C')
  await publish()
  expect(posts()).toEqual({ 'a.md': 'A', 'c.md': 'C' })
})

it('deleting an article in the document leaves the ones after it', async () => {
  const doc = website()
  for (const title of ['面包', '蛋糕', '点心']) await add(doc, doc.pages.length, title)
  const { publish, edit, posts } = repository(doc)
  await publish()
  expect(posts()).toEqual({ '面包.md': '面包', '蛋糕.md': '蛋糕', '点心.md': '点心' })
  edit('蛋糕.md')
  doc.pages.splice(1, 1)
  await publish()
  expect(posts()).toEqual({ '蛋糕.md': 'Edited', '点心.md': '点心' })
})

it('an address is made of the letters of its title', () => {
  expect(
    [
      'Crème brûlée!',
      '面包 & 蛋糕',
      'Хлеб и чай',
      'नमस्ते',
      'パン',
      '2026',
      'con',
      '…',
      'x'.repeat(90),
    ].map(postName),
  ).toEqual([
    'creme-brulee',
    '面包-蛋糕',
    'хлеб-и-чай',
    'नमस्ते',
    'パン',
    'post-2026',
    'con-page',
    '',
    'x'.repeat(48),
  ])
})

it('the address stays when the title, the name or the order changes', async () => {
  const doc = website()
  await add(doc, 1, 'Bread')
  await add(doc, 2, 'Bread', 'K3X9-ab_cd')
  await add(doc, 3, '…', 'q7')
  name(doc)
  expect(slugs(doc)).toEqual(['bread', 'bread-k3x9ab', 'article-q7'])
  retitle(doc.pages[1]!, 'Brot')
  doc.pages[1]!.name = 'Brot'
  doc.pages.push(...doc.pages.splice(1, 1))
  expect(postNames(doc).size).toBe(0)
  expect(slugs(doc)).toEqual(['bread-k3x9ab', 'article-q7', 'bread'])
})

it('a document from before the field keeps the addresses its site has', async () => {
  const doc = website()
  for (const title of ['A', 'B', 'C']) old(await add(doc, doc.pages.length, title))
  doc.pages[2]!.name = 'Our Bread'
  doc.pages[2]!.post!.draft = true
  await add(doc, 1, 'New')
  name(doc)
  expect(slugs(doc)).toEqual(['new', 'article', undefined, 'article-2'])
  delete doc.pages[3]!.post!.draft
  name(doc)
  expect(slugs(doc)).toEqual(['new', 'article', 'our-bread', 'article-2'])
})

it('a copy of an article gets an address of its own, a cut and pasted one keeps its', async () => {
  const doc = website()
  const page = await add(doc, 1, 'Bread', 'one')
  name(doc)
  const [copy] = copyPages({ ...doc, pages: [page] })
  doc.pages.push(copy!)
  name(doc)
  expect(copy!.post!.slug).toMatch(/^bread-[a-z0-9]+$/)

  const slides = { id: 'c', text: '', pages: [page], width: 1200, height: 800, deck: doc.id }
  copySlides(slides)
  expect(pastedPages(slides, doc, 1, 'source')[0]!.post!.slug).toBe('')
  expect(pastedPages(slides, website(), 0, 'source')[0]!.post!.slug).toBe('')
  doc.pages.splice(1, 1)
  expect(pastedPages(slides, doc, 1, 'source')[0]!.post!.slug).toBe('bread')
  // unless another has it by now
  copy!.post!.slug = 'bread'
  expect(pastedPages(slides, doc, 1, 'source')[0]!.post!.slug).toBe('')
})

it('a cut and pasted page keeps its fly-through', async () => {
  const doc = website()
  const page = await add(doc, 1, 'Bread', 'one')
  page.flyThrough = { kind: 'strip', items: [{ stop: page.elements[0]!.id }] } as never
  const slides = { id: 'c', text: '', pages: [page], width: 1200, height: 800, deck: doc.id }
  doc.pages.splice(1, 1)
  expect(pastedPages(slides, doc, 1, 'source')[0]!.flyThrough).toEqual(page.flyThrough)
})

it('an address from outside is a plain name, and two of one name become two', async () => {
  const slug = (value: unknown) => cleanPost({ date: '2026-12-31', slug: value })!.slug
  expect(['../x', 'a/b', 'A', '2', '-', '面包', 'bread-2'].map(slug)).toEqual([
    ...['', '', '', '', ''],
    ...['面包', 'bread-2'],
  ])
  expect(slug(undefined)).toBeUndefined()
  const doc = website()
  for (const id of ['one', 'two']) (await add(doc, doc.pages.length, id)).post!.slug = 'same'
  name(doc)
  expect(slugs(doc)).toEqual(['same', 'two'])
})
