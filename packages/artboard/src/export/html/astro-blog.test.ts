// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Astro project's standard pages (docs/spec/editors/website-app.md, Export › Astro
// project › Standard pages): posts as a Markdown collection, the article layout from
// articleLayout(roleStyles(doc)), list, category and tag pages, a 404 and a feed.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, Page, PagePost } from '../../types'
import { createDocument, createText } from '../../utils/factory'
import { articlePage } from '../../site/generate'
import { withPost } from '../../site/standard-make'
import { standardStrings } from '../../site/standard-strings'
import { roleStyles } from '../../site/role-styles'
import { articleLayout } from '../../site/article-layout'
import { buildHtmlFiles, folderHtmlFiles, htmlPageFiles } from './bundle'
import { articleCss, astroBlog } from './astro-blog'
import { astroProject } from './astro'

const strings = await standardStrings('en')

function post(doc: ArtboardDocument, id: string, name: string, data: PagePost): Page {
  return withPost(articlePage(doc, { id, name, strings, variant: 'post', post: data }), data)
}

/** a website: Home linking to its first post, a designed page named Blog, two posts */
function site(standardPages?: { article?: true; lists?: true }): ArtboardDocument {
  const doc = createDocument({ name: 'Workbench', width: 1200, height: 800 })
  doc.kind = 'site'
  const home = doc.pages[0]!
  home.id = 'home'
  home.name = 'Home'
  home.elements = [createText({ text: 'Welcome', role: 'title' })]
  const first = post(doc, 'p1', 'First steps', {
    date: '2026-11-20',
    author: 'Ana',
    category: 'Workshops',
    tags: ['Getting started'],
  })
  const second = post(doc, 'p2', 'Second', { date: '2026-11-25', category: 'Café' })
  home.elements.push(createText({ text: 'Read the first post', link: { page: 'p1' } }))
  doc.pages.push({ ...doc.pages[0]!, id: 'blogpage', name: 'Blog', elements: [] }, first, second)
  doc.pages[1]!.elements = [createText({ text: 'Our own blog page' })]
  if (standardPages) doc.site = { standardPages }
  return doc
}

function project(doc: ArtboardDocument) {
  const folder = folderHtmlFiles(buildHtmlFiles(doc, 'site'))
  const blog = astroBlog(doc, folder, htmlPageFiles(doc, 'site'), strings, 'en')
  return { blog, files: astroProject(folder, 'Workbench', blog) }
}

const text = (files: Map<string, string | Uint8Array>, path: string) => {
  expect(typeof files.get(path), path).toBe('string')
  return files.get(path) as string
}

describe('the Astro project’s standard pages (website-app.md, Export › Astro project)', () => {
  it("a website's posts are Markdown in the posts collection, with their metadata as front matter", () => {
    const { files } = project(site({ lists: true }))
    const config = text(files, 'src/content.config.ts')
    expect(config).toContain("base: './src/content/posts'")
    for (const field of [
      'title',
      'date',
      'author',
      'category',
      'tags',
      'excerpt',
      'image',
      'draft',
    ])
      expect(config).toContain(`${field}:`)
    const first = text(files, 'src/content/posts/first-steps.md')
    expect(first).toMatch(/^---\n/)
    expect(first).toContain('title: "Make something with your hands"')
    expect(first).toContain('date: 2026-11-20')
    expect(first).toContain('author: "Ana"')
    expect(first).toContain('category: "Workshops"')
    expect(first).toContain('tags: ["Getting started"]')
    // the body by role: a heading, paragraphs, a list, a quote with its attribution
    const body = first.slice(first.indexOf('---', 4) + 3)
    expect(body).toContain('## ')
    expect(body).toContain('- Bring clothes you can work in.')
    expect(body).toMatch(
      /^> The best part is seeing how differently everyone uses the same tools\.$/m,
    )
    expect(body).toMatch(/^> — A first-time workshop participant$/m)
    // the header, the footer and the post's metadata stay out of the body
    expect(body).not.toContain('Make something with your hands')
    expect(body).not.toContain('Workshops')
    expect(files.has('src/content/posts/second.md')).toBe(true)
    // the posts are not designed pages any more
    expect(files.has('src/pages/first-steps.astro')).toBe(false)
    expect(files.has('src/content/first-steps.json')).toBe(false)
    expect(files.has('src/styles/first-steps.css')).toBe(false)
    expect(text(files, 'src/pages/blog/[slug]/index.astro')).toContain('render(post)')
  })

  it('the list, category and tag pages and the feed come with List pages or posts, the 404 with Article & text pages', () => {
    const none = site()
    none.pages = none.pages.slice(0, 2)
    const plain = project(none)
    expect(plain.blog).toBeUndefined()
    expect([...plain.files.keys()].some((p) => p.startsWith('src/pages/blog/'))).toBe(false)
    expect(plain.files.has('src/content.config.ts')).toBe(false)
    expect(text(plain.files, 'astro.config.mjs')).toContain("format: 'preserve'")

    const lists = project(site()).files
    for (const path of [
      'src/pages/blog/index.astro',
      'src/pages/blog/[page]/index.astro',
      'src/pages/category/[slug]/index.astro',
      'src/pages/tag/[slug]/index.astro',
      'src/pages/rss.xml.ts',
      'src/components/PostList.astro',
    ])
      expect(lists.has(path), path).toBe(true)
    expect(lists.has('src/pages/404.astro')).toBe(false)
    const rss = text(lists, 'src/pages/rss.xml.ts')
    expect(rss).toContain('<rss version="2.0">')
    expect(rss).not.toMatch(/from '@astrojs/)

    const article = site({ article: true })
    article.pages = article.pages.slice(0, 2)
    const four = project(article).files
    expect(four.has('src/pages/404.astro')).toBe(true)
    expect(four.has('src/pages/blog/index.astro')).toBe(false)
    const texts = JSON.parse(text(four, 'src/content/blog.json'))
    expect(texts).toMatchObject({ notFound: 'Page not found', site: 'Workbench', lists: false })
  })

  it("the article's CSS is articleLayout(roleStyles(doc)) and nothing of its own", () => {
    const doc = site({ lists: true })
    const { files } = project(doc)
    const layout = articleLayout(roleStyles(doc), doc.width)
    expect(text(files, 'src/styles/article.css')).toBe(articleCss(layout, '#ffffff'))
    const css = articleCss(layout)
    expect(css).toContain(`max-width:${layout.measure}px`)
    expect(css).toContain(`font-size:${layout.parts.title.fontSize}px`)
    expect(css).toContain(`font-size:${layout.parts.body.fontSize}px`)
    expect(text(files, 'src/layouts/Article.astro')).toContain("import '../styles/article.css'")
  })

  it('a designed page named like a route gets "-page" and links to a post point at blog/<slug>/', () => {
    const { files } = project(site({ lists: true }))
    expect(files.has('src/pages/blog.astro')).toBe(false)
    expect(text(files, 'src/pages/blog-page.astro')).toContain("import '../styles/blog-page.css'")
    expect(files.has('src/styles/blog-page.css')).toBe(true)
    expect(JSON.parse(text(files, 'src/content/blog-page.json')).title).toBeDefined()
    const home = text(files, 'src/pages/index.astro')
    expect(home).toContain('href="/blog/first-steps/"')
    expect(home).not.toContain('href="first-steps.html"')
    const pkg = JSON.parse(text(files, 'package.json'))
    expect(pkg.dependencies).toEqual({ astro: expect.any(String) })
    expect(text(files, 'README.md')).toContain('src/content/posts/')
  })
})
