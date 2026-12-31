// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Hugo project as its reader uses it (docs/spec/editors/website-app.md, Hugo project), built by
// the real `hugo`: the program GLADOFFICE_HUGO names, else the one on the PATH; skipped without.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPage, createText } from '../../utils/factory'
import { projectExport } from '../dialog-exports'
import { bakery, theBakeryIsBuilt, writeProject, TITLES } from './build-testing'

const hugo = process.env.GLADOFFICE_HUGO || 'hugo'
const here = spawnSync(hugo, ['version']).status === 0
const dir = mkdtempSync(join(tmpdir(), 'gladoffice-hugo-'))
const BRACES = 'Use {{ .Title }}, {{< x >}} and {{% y %}} `{{ end }}`'
/** what a template or a shortcode must not touch, in every place a text goes to */
const written = [
  '---',
  `title: "${BRACES.replace(/`/g, "'")}"`,
  'date: 2099-01-01',
  'category: "C# & <b>"',
  'tags: [bread, Bread, "50% off?", "a.b"]',
  '---',
  '',
  '## Heading {.x}',
  '',
  '![A picture](/assets/x.png) <b>raw</b>',
  '',
].join('\n')
let said = ''

describe.skipIf(!here)('with Hugo', () => {
  beforeAll(async () => {
    const doc = await bakery()
    doc.pages[0]!.elements.push(createText({ text: BRACES }))
    doc.pages[3]!.post!.slug = 'index'
    doc.pages.push(
      { ...createPage(), name: 'Article' },
      {
        ...createPage(),
        name: 'Lost',
        role: 'not-found',
        elements: [createText({ text: 'Lost' })],
      },
    )
    doc.site!.standardPages = { article: true, lists: true }
    const { blob } = await projectExport('hugo', doc, 'Bakery', 'site', { uiLang: 'en' })
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    writeProject(dir, files, 'content/blog')
    const build = (...args: string[]) => {
      const all = ['--logLevel', 'info', ...args]
      const run = spawnSync(hugo, all, { cwd: dir, encoding: 'utf8' })
      if (run.status) throw new Error(run.stderr)
      return run.stdout + run.stderr
    }
    said = build()
    writeFileSync(join(dir, 'content/blog/braces.md'), written)
    build('--destination', 'more')
    build('--baseURL', 'https://ada.github.io/shop/', '--destination', 'folder')
  }, 60_000)
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  theBakeryIsBuilt('Hugo', join(dir, 'public'))

  const page = (path: string, to = 'more') => {
    const text = readFileSync(join(dir, to, path), 'utf8')
    return new DOMParser().parseFromString(text, 'text/html')
  }

  it('Hugo has nothing to warn of', () => {
    expect(said).not.toMatch(/WARN|ERROR|deprecated/i)
  })

  it('a text with braces is shown as it was written', () => {
    expect(page('index.html').body.textContent).toContain(BRACES)
    expect(page('blog/braces/index.html').querySelector('h1')!.textContent).toContain('{{% y %}}')
  })

  it('a post dated in the future is there, its Markdown makes no HTML and no attributes', () => {
    const body = page('blog/braces/index.html').querySelector('.article__body')!
    expect(body.querySelector('h2')!.textContent).toBe('Heading {.x}')
    expect(body.querySelector('b')).toBeNull()
    expect(body.querySelector('img')!.getAttribute('src')).toBe('/assets/x.png')
  })

  it('each category and tag has its page, and the page for a missing address is there', () => {
    const post = page('blog/braces/index.html')
    const terms = [...post.querySelectorAll('.article__category a, .article__tags a')]
    expect(terms.length).toBeGreaterThanOrEqual(4)
    for (const link of terms) {
      const path = decodeURIComponent(link.getAttribute('href')!)
      expect(existsSync(join(dir, 'more', path, 'index.html')), path).toBe(true)
    }
    for (const path of [
      'category/cafe/index.html',
      'tag/bread/index.html',
      '404.html',
      'blog/2/index.html',
    ])
      expect(existsSync(join(dir, 'more', path)), path).toBe(true)
  })

  it('an article with the address index is one of the blog, beside the others', () => {
    expect(page('blog/index/index.html').querySelector('h1')!.textContent).toBe(TITLES[1])
    expect(page('blog/index.html').querySelectorAll('.post-card').length).toBeGreaterThan(5)
  })

  it('the website works in a folder of a domain', () => {
    const lost = page('404.html', 'folder')
    expect(lost.body.textContent).toContain('Lost')
    expect(lost.querySelector('script[src$="js/site.js"]')!.getAttribute('src')).toBe(
      '/shop/js/site.js',
    )
    for (const path of ['index.html', 'blog/index.html', 'blog/braces/index.html', '404.html'])
      for (const el of page(path, 'folder').querySelectorAll('[href^="/"], [src^="/"]'))
        expect(el.getAttribute('href') ?? el.getAttribute('src'), path).toMatch(/^\/shop\//)
  })
})
