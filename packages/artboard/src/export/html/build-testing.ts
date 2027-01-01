// SPDX-License-Identifier: Apache-2.0
// The website the tests build with Astro and with Hugo (astro-build.test.ts, hugo-build.test.ts).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { articlePage } from '../../site/generate'
import { makeArticle, withPost } from '../../site/standard-make'
import { standardStrings } from '../../site/standard-strings'
import { createDocument, createText } from '../../utils/factory'
import { forEachElement } from '../../utils/pages'

/** one of each way letters are put together: marks, joined syllables, capitals, a ligature */
export const TITLES = [
  '面包与蛋糕',
  'नमस्ते दुनिया',
  'สวัสดี',
  'Straße',
  'İstanbul ışık',
  'Đường',
  '한국어',
  'שָׁלוֹם',
]

export async function bakery() {
  const doc = createDocument({ name: 'Bakery', width: 1200, height: 800 })
  doc.kind = 'site'
  doc.pages[0]!.elements = [createText({ text: 'Welcome', role: 'title' })]
  const strings = await standardStrings('en')
  const post = { date: '2026-11-20', category: 'Café', tags: ['Bread'] }
  const page = articlePage(doc, { id: 'p1', name: 'First steps', strings, variant: 'post', post })
  doc.pages.push(withPost(page, post))
  for (const title of TITLES) {
    const page = await makeArticle(doc, `page-${title}`)
    forEachElement(page, (el) => {
      if (el.type === 'text' && el.role === 'title') el.text = title
    })
    doc.pages.push(page)
  }
  doc.site = { url: 'https://bakery.example' }
  return doc
}

/** the project in `dir`, with posts written in the repository, as its README describes */
export function writeProject(dir: string, files: Record<string, Uint8Array>, posts: string) {
  files[`${posts}/written.md`] = strToU8(
    '---\ntitle: Written there\ndate: 2026-11-21\n---\n\n' +
      'https://x.test/ HTTP://y.test //z.test/a /blog/ about.html #top mailto:a@x.test'
        .split(' ')
        .map((href) => `[link](${href})\n`)
        .join('\n'),
  )
  files[`${posts}/2026/deep.md`] = strToU8('---\ntitle: Deep\ndate: 2026-11-22\n---\n\nDeep\n')
  for (const [path, bytes] of Object.entries(files)) {
    if (path.endsWith('/')) continue
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), bytes)
  }
}

/** what holds for the website built from either project, in `dist` */
export function theBakeryIsBuilt(framework: string, dist: string) {
  const built = (path: string) => readFileSync(join(dist, path), 'utf8')
  describe(`the exported ${framework} project, built`, () => {
    it(`the ${framework} project builds, with its pages, its blog and its posts`, () => {
      for (const path of ['index.html', 'blog/index.html', 'blog/first-steps/index.html'])
        expect(existsSync(join(dist, path)), path).toBe(true)
      expect(built('blog/index.html')).toContain('Written there')
    })

    it('an article is found at the address of its title in any script', () => {
      const list = built('blog/index.html')
      const links = [...list.matchAll(/href="(\/blog\/[^"]+\/)"/g)].map(([, href]) => href!)
      const feed = [
        ...built('rss.xml').matchAll(/<link>https:\/\/bakery\.example(\/blog\/.+?)<\/link>/g),
      ]
      expect(feed).toHaveLength(TITLES.length + 3)
      expect(new Set(links).size).toBeGreaterThanOrEqual(TITLES.length)
      // a server looks a file up by the decoded address (Cloudflare too)
      for (const href of [...links, ...feed.map(([, href]) => href!)])
        expect(existsSync(join(dist, decodeURIComponent(href), 'index.html')), href).toBe(true)
      for (const [, href] of feed) expect(href).toMatch(/^[\x21-\x7e]+$/)
      expect(links.map(decodeURIComponent)).toContain('/blog/面包与蛋糕/')
    })

    it('an article put into a folder in the repository is built too', () => {
      expect(built('blog/2026/deep/index.html')).toContain('Deep')
      expect(built('blog/index.html')).toContain('href="/blog/2026/deep/"')
    })

    it(`the ${framework} config opens the posts' outside links in a new tab and leaves relative links`, () => {
      const links = built('blog/written/index.html').match(/<a [^>]*>(?=link<)/g)
      const away = ' target="_blank" rel="noopener noreferrer"'
      expect(links).toEqual([
        `<a href="https://x.test/"${away}>`,
        `<a href="HTTP://y.test"${away}>`,
        `<a href="//z.test/a"${away}>`,
        '<a href="/blog/">',
        '<a href="about.html">',
        '<a href="#top">',
        '<a href="mailto:a@x.test">',
      ])
    })
  })
}
