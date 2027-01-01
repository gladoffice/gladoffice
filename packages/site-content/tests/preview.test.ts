// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
import * as safe from '@gladoffice/viewer-email/sanitize'
import { expect, it, vi } from 'vitest'
import type { Media } from '../src/config'
import { openPreview } from '../src/preview'

const MEDIA: Media[] = [
  { name: 'm', label: 'm', input: 'web/public/assets', output: '/assets', rename: false },
]
const POSTS = 'web/src/content/posts'
const FILES: Record<string, string> = {
  'web/src/styles/article.css':
    '@import url(https://evil.example/a.css); .article{color:red;background:url(https://evil.example/b.png)} /* </style><script>window.ran=1</script> */',
  'web/src/styles/site.css': 'body{color:blue}',
  'web/src/content/blog.json': '{ "lang": "fr", "dir": "ltr" }',
  'web/public/assets/a.png': 'PNG',
}
function site(files = FILES) {
  const bytes = vi.fn(async (path: string) =>
    path in files ? new TextEncoder().encode(files[path]) : undefined,
  )
  return {
    bytes,
    shaOf: (path: string) => files[path],
    paths: () => Object.keys(files),
    read: async (path: string) => (path in files ? { text: files[path]!, sha: path } : undefined),
  }
}
const parsed = (html: string) => new DOMParser().parseFromString(html, 'text/html')

it('the preview shows an entry in the article design of the site', async () => {
  const content = site()
  const page = (await openPreview(content, POSTS, MEDIA, safe))!
  const values = {
    title: 'Pain & <b>beurre</b>',
    date: '2026-12-31',
    author: 'Ada',
    tags: ['pain'],
    image: '/assets/a.png',
    imageAlt: 'A "loaf"',
    body: 'Warm **bread**.\n\n![x](/assets/new.png) ![y](/assets/a.png) ![z](https://evil.example/c.png)\n',
  }
  const made = await page(values, [
    { path: 'web/public/assets/new.png', content: new Uint8Array([1, 2, 3]) },
  ])
  const doc = parsed(made)
  expect(doc.querySelector('.article h1.article__title')!.textContent).toBe('Pain & <b>beurre</b>')
  expect(doc.querySelector('.article__meta')!.textContent).toBe('31 décembre 2026 · Ada')
  expect(doc.querySelector('.article__body strong')!.textContent).toBe('bread')
  expect(doc.querySelector('.article__tags span')!.textContent).toBe('pain')
  expect(doc.querySelector('.article__picture img')!.getAttribute('alt')).toBe('A "loaf"')
  expect([...doc.querySelectorAll('img')].map((img) => img.getAttribute('src') || '')).toEqual([
    'data:image/png;base64,UE5H',
    'data:image/png;base64,AQID',
    'data:image/png;base64,UE5H',
    '',
  ])
  expect(doc.querySelector('style')!.textContent).toContain('color:blue')
  // typing does not ask for the pictures again
  await page(values)
  expect(content.bytes.mock.calls.filter(([path]) => path.endsWith('a.png'))).toHaveLength(1)
})

it('the preview shows an article of a Hugo project in its design', async () => {
  const names: Record<string, string> = {
    'web/src/styles/article.css': 'web/static/css/article.css',
    'web/src/styles/site.css': 'web/static/css/site.css',
    'web/src/content/blog.json': 'web/assets/blog.json',
  }
  const files = Object.entries(FILES).map(([path, text]) => [names[path] ?? path, text])
  // the project is that of the articles, not the first one of the repository
  const both = {
    'old/astro.config.mjs': '',
    'old/src/styles/article.css': '.old{}',
    'src/styles/article.css': '.old{}',
    ...Object.fromEntries(files),
  }
  const made = await (await openPreview(site(both), 'web/content/blog', MEDIA, safe))!({})
  expect(made).toContain('color:blue')
  expect(made).toContain('color:red')
  expect(made).not.toContain('.old')
  expect(made).toContain('lang="fr"')
})

it('the preview runs no script of the repository', async () => {
  const page = (await openPreview(site(), POSTS, MEDIA, safe))!
  const made = await page({
    title: '<script>1</script>',
    lead: '<img src=x onerror=alert(1)>',
    tags: ['<script>2</script>', { a: 1 }],
    category: '"><script>3</script>',
    body: '<script>alert(1)</script><img src="/assets/a.png" onerror="alert(1)"><iframe src="https://evil.example"></iframe>\n\n[x](javascript:alert(1)) <a style="background:url(https://evil.example/d.png)" onclick="x()">y</a>',
  })
  const doc = parsed(made)
  expect(doc.querySelector('script, iframe, link, object')).toBeNull()
  expect(made).not.toContain('evil.example')
  for (const element of doc.querySelectorAll('*'))
    for (const { name, value } of element.attributes) {
      expect(name).not.toMatch(/^on/)
      expect(value).not.toMatch(/^javascript:/)
    }
  const policy = doc.querySelector('meta[http-equiv="Content-Security-Policy"]')!
  expect(policy.getAttribute('content')).toMatch(/^default-src 'none'; img-src data:;/)
})

it('a site without an article design has no preview', async () => {
  const other = site({ 'web/astro.config.mjs': '' })
  expect(await openPreview(other, POSTS, MEDIA, safe)).toBeUndefined()
})
