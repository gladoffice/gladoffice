// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Astro project's standard pages (docs/spec/editors/website-app.md, Export › Astro
// project › Standard pages): posts as a Markdown collection, the article layout from
// articleLayout(roleStyles(doc)), list, category and tag pages, a 404 and a feed.
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, Page, PagePost } from '../../types'
import { createDocument, createImage, createPage, createText } from '../../utils/factory'
import { projectExport } from '../dialog-exports'
import { articlePage } from '../../site/generate'
import { withPost } from '../../site/standard-make'
import { standardStrings } from '../../site/standard-strings'
import { roleStyles } from '../../site/role-styles'
import { articleLayout } from '../../site/article-layout'
import { buildHtmlFiles, folderHtmlFiles, htmlPageFiles } from './bundle'
import { articleCss, siteBlog } from './site-blog'
import { pagesCms } from './pages-cms'
import { astroProject } from './astro'
import { withBands } from './site-bands'
import type { GroupElement } from '../../types'

const strings = await standardStrings('en')
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const PNG2 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2NgYPj/HwADAgH/eL9GtQAAAABJRU5ErkJggg=='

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

/** a band of the home page: a column group of texts with a section kind */
function band(id: string, section: 'nav' | 'footer', texts: string[]): GroupElement {
  return {
    ...createText(),
    id,
    type: 'group',
    width: 1200,
    height: 80,
    section,
    role: 'section',
    layout: { width: 'fill', height: 'hug' },
    autoLayout: {
      direction: 'row',
      gap: 16,
      padding: { t: 16, r: 32, b: 16, l: 32 },
      align: 'center',
      justify: 'start',
    },
    children: texts.map((text, i) => createText({ id: `${id}-${i}`, text })),
  } as unknown as GroupElement
}

function project(doc: ArtboardDocument) {
  const folder = folderHtmlFiles(buildHtmlFiles(doc, 'site'))
  const blog = siteBlog(doc, folder, htmlPageFiles(doc, 'site'), strings, 'en')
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
    // the posts are not designed pages
    expect(files.has('src/pages/first-steps.astro')).toBe(false)
    expect(files.has('src/content/first-steps.json')).toBe(false)
    expect(files.has('src/styles/first-steps.css')).toBe(false)
    expect(text(files, 'src/pages/blog/[...slug]/index.astro')).toContain('render(post)')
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

  it("the generated pages show the home page's header and footer bands as SiteHeader and SiteFooter", () => {
    const doc = site({ lists: true })
    const home = doc.pages[0]!
    home.autoLayout = {
      direction: 'column',
      gap: 0,
      padding: { t: 0, r: 0, b: 0, l: 0 },
      align: 'start',
      justify: 'start',
    }
    home.elements = [
      band('nav', 'nav', ['Workbench', 'Blog']),
      ...home.elements,
      band('foot', 'footer', ['Made with {care}']),
    ]
    ;(home.elements[0] as GroupElement).children[0]!.link = { page: home.id }
    const { files } = project(withBands(doc))
    const header = text(files, 'src/components/SiteHeader.astro')
    const footer = text(files, 'src/components/SiteFooter.astro')
    // the band as the website export writes it, its CSS from that export
    expect(header).toContain("import '../styles/site-header.css'")
    expect(header).toContain('data-el-id="nav-0"')
    expect(header).toContain('class="artboard-frame"')
    expect(files.has('src/styles/site-header.css')).toBe(true)
    // the header keeps its runtime (the menu); the footer runs none and has braces as text
    // from the site's root, as the generated pages are in folders (blog/, tag/<name>/)
    expect(header).toMatch(/<script [^>]*src="\/js\/site\.js"[^>]*is:inline/)
    expect(header).toContain('href="/index.html"')
    expect(header + footer).not.toMatch(
      /\s(?:data-)?(?:src|href|poster|model3d-src)="(?![a-z][a-z0-9+.-]*:|\/|#)/,
    )
    expect(footer).not.toContain('<script')
    expect(footer).toContain('Made with &#123;care&#125;')
    // one main landmark and one skip link on a generated page: the layout's
    expect(header + footer).not.toContain('<main')
    expect(footer).not.toContain('gl-skip')
    expect(text(files, 'src/layouts/Article.astro')).toContain('<main class="article" id="main">')
    // no page of the site
    expect(files.has('src/pages/site-header.astro')).toBe(false)
    expect(files.has('src/content/site-footer.json')).toBe(false)
    const layout = text(files, 'src/layouts/Article.astro')
    expect(layout).toContain("import SiteHeader from '../components/SiteHeader.astro'")
    expect(layout).toContain('<SiteHeader />')
    expect(layout).toContain('<SiteFooter />')
    expect(layout).not.toContain('standard-header')
    // a home page without auto layout keeps the small header
    const plain = project(withBands(site({ lists: true }))).files
    expect(plain.has('src/components/SiteHeader.astro')).toBe(false)
    expect(text(plain, 'src/layouts/Article.astro')).toContain('standard-header')
  })

  it("the article follows the site's other colour scheme only when the site has two", () => {
    const one = text(project(site({ lists: true })).files, 'src/styles/article.css')
    expect(one).not.toContain('data-theme')
    const doc = site({ lists: true })
    const set = (ground: string, text: string, muted: string) => ({
      ground,
      text,
      primary: '#2255cc',
      surface: ground,
      muted,
      accent: '#2255cc',
      accent2: '#cc5522',
      line: muted,
    })
    doc.colorScheme = {
      light: set('#ffffff', '#111111', '#555555'),
      dark: set('#101418', '#eeeeee', '#aaaaaa'),
    }
    const two = text(project(doc).files, 'src/styles/article.css')
    expect(two).toContain('@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) ')
    expect(two).toContain(':root:not([data-theme="light"]) .article__title{color:')
    expect(two).toContain(':root[data-theme="dark"] .article__title{color:')
  })

  it("a post's address in the Astro project is the HTML export's", () => {
    const doc = site({ lists: true })
    const paths = htmlPageFiles(doc, 'site').filter((f) => f.startsWith('blog/'))
    expect(paths).toEqual(['blog/first-steps/index.html', 'blog/second/index.html'])
    const { files } = project(doc)
    for (const path of paths) {
      const slug = path.split('/')[1]
      expect(files.has(`src/content/posts/${slug}.md`), slug).toBe(true)
    }
    expect(text(files, 'src/pages/index.astro')).toContain('href="/blog/first-steps/"')
    // categories and tags take the HTML export's addresses (taxonomySlugs)
    const { slugs } = JSON.parse(text(files, 'src/content/blog.json'))
    expect(slugs).toEqual({
      category: { Café: 'cafe', Workshops: 'workshops' },
      tag: { 'Getting started': 'getting-started' },
    })
    expect(text(files, 'src/lib/blog.ts')).toContain('text.slugs[kind]')
  })

  it("a designed page not found is the Astro project's 404", () => {
    const doc = site({ article: true })
    doc.pages[1] = { ...doc.pages[1]!, name: 'Lost', role: 'not-found' }
    const { blog, files } = project(doc)
    expect(blog!.notFound).toBe(false)
    expect(text(files, 'src/pages/404.astro')).toContain("import text from '../content/404.json'")
  })

  it('a post named "2" is at blog/post-2/, never the list\'s second page blog/2/', () => {
    const doc = site({ lists: true })
    // eleven posts: the list has a second page (blog/2/)
    for (let n = 1; n <= 10; n++)
      doc.pages.push(post(doc, `n${n}`, n === 1 ? '2' : `Note ${n}`, { date: `2026-10-${10 + n}` }))
    expect(htmlPageFiles(doc, 'site')).toContain('blog/post-2/index.html')
    const { blog, files } = project(doc)
    const slugs = blog!.posts.map((p) => p.slug)
    expect(slugs).toContain('post-2')
    expect(files.has('src/content/posts/post-2.md')).toBe(true)
    // the routes under blog/: the posts and the list pages 2 … never share an address
    const pages = Array.from({ length: Math.ceil(slugs.length / 10) - 1 }, (_, i) => String(i + 2))
    expect(pages).toEqual(['2'])
    expect(slugs.filter((s) => pages.includes(s))).toEqual([])
    expect(new Set(slugs).size).toBe(slugs.length)
  })

  it("a post's Markdown keeps bold, italic, links, its pictures from public/assets/ and their captions", () => {
    const doc = site({ lists: true })
    const page = doc.pages.find((p) => p.id === 'p1')!
    const findArticle = (els: CanvasElement[]): GroupElement | undefined => {
      for (const el of els) {
        if (el.type !== 'group') continue
        if (el.section === 'article') return el
        const inner = findArticle(el.children)
        if (inner) return inner
      }
    }
    const into = findArticle(page.elements)?.children ?? page.elements
    const runs = [
      { text: 'Clay is ' },
      { text: 'patient', fontWeight: 700 },
      { text: ', and ' },
      { text: 'so are we', italic: true },
      { text: '. Read ' },
      { text: 'the guide', href: 'https://example.org/clay' },
      { text: ' or ' },
      { text: 'the next post', href: 'page:p2' },
      { text: '.' },
    ]
    into.push(
      createImage({ id: 'lead-pic', src: PNG, role: 'picture', alt: 'The studio' }),
      createText({
        id: 'para',
        role: 'body',
        text: runs.map((r) => r.text).join(''),
        fontWeight: 400,
        paragraphs: [{ runs }],
      }),
      createImage({ id: 'kiln-pic', src: PNG2, role: 'picture', alt: 'The kiln at night' }),
      createText({ id: 'cap', role: 'caption', text: 'Firing day' }),
    )
    const { blog, files } = project(doc)
    const md = text(files, 'src/content/posts/first-steps.md')
    const body = md.slice(md.indexOf('---', 4) + 3)
    expect(body).toContain(
      'Clay is **patient**, and *so are we*. Read [the guide](https://example.org/clay) or [the next post](/blog/second/).',
    )
    const lead = blog!.posts.find((p) => p.slug === 'first-steps')!
    const pics = [...body.matchAll(/^!\[([^\]]*)\]\((\/assets\/[^)]+)\)$/gm)]
    // the first picture is the post's image in the front matter, the others stay in the body
    expect(lead.image).toMatch(/^\/assets\//)
    expect(md).toContain(`image: "${lead.image}"`)
    expect(pics.map((m) => m[1])).toEqual(['The kiln at night'])
    expect(files.has(`public${pics[0]![2]}`), pics[0]![2]).toBe(true)
    expect(body).toMatch(/^\*Firing day\*$/m)
  })

  it('only the introduction that became metadata leaves the text', () => {
    const doc = site({ lists: true })
    const page = doc.pages.find((p) => p.id === 'p1')!
    page.elements = [
      createText({ role: 'title', text: 'Clay' }),
      createText({ role: 'lead', text: 'Hidden', hidden: true }),
      createText({ role: 'lead', text: 'The first words.' }),
      createText({ role: 'body', text: 'Some text.' }),
      createText({ role: 'lead', text: 'The second part begins.' }),
    ]
    const { blog } = project(doc)
    const { lead, markdown } = blog!.posts.find((p) => p.slug === 'first-steps')!
    expect(lead).toBe('The first words.')
    expect(markdown).toBe('Some text.\n\nThe second part begins.\n')
  })

  it("the Astro export leaves out drafts and the editor's generated pages", async () => {
    const doc = site({ article: true, lists: true })
    doc.pages.push(post(doc, 'p3', 'Secret plans', { date: '2026-11-26', draft: true }), {
      ...createPage(),
      id: 'standard-404',
      name: 'Page not found',
      generated: '404',
      elements: [createText({ text: 'Generated preview only' })],
    })
    const { blob, file } = await projectExport('astro', doc, 'Workbench', 'site', { uiLang: 'en' })
    expect(file).toBe('Workbench-astro.zip')
    const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const paths = Object.keys(zip)
    expect(paths).toContain('src/content/posts/first-steps.md')
    expect(paths.filter((p) => /secret|standard/.test(p))).toEqual([])
    const all = paths.map((p) => strFromU8(zip[p]!)).join('\n')
    expect(all).not.toContain('Secret plans')
    expect(all).not.toContain('Generated preview only')
  })
})

it('a picture keeps its name in the Astro project when others come before it', async () => {
  const doc = site()
  doc.pages[2]!.elements.push(createImage({ src: PNG, role: 'picture' }))
  const written = async () => {
    const { blob } = await projectExport('astro', doc, 'Workbench', 'site', { uiLang: 'en' })
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const post = strFromU8(files['src/content/posts/first-steps.md']!)
    const picture = /^image: "(.+)"$/m.exec(post)![1]!
    expect(files[`public${picture}`]).toBeDefined()
    return { picture, home: strFromU8(files['src/pages/index.astro']!) }
  }
  const before = await written()
  expect(before.picture).toMatch(/^\/assets\/[0-9a-f]{16}\.png$/)
  doc.pages[0]!.elements.push(createImage({ src: PNG2 }))
  const after = await written()
  expect(after.picture).toBe(before.picture)
  expect(after.home).toMatch(/src="assets\/[0-9a-f]{16}\.png"/)
})

it('an address on another website keeps its picture name, the site’s own follows', async () => {
  const doc = site()
  const other = 'https://other.example/assets/1.png'
  doc.site = { url: 'https://bench.example/shop/' }
  doc.pages[0]!.elements.push(
    createImage({ src: PNG }),
    createText({ text: 'Theirs', link: { url: other } }),
    createText({ text: 'Ours', link: { url: 'https://bench.example/shop/assets/1.png' } }),
  )
  const { blob } = await projectExport('astro', doc, 'Workbench', 'site', { uiLang: 'en' })
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  const home = strFromU8(files['src/pages/index.astro']!)
  const name = /src="(assets\/[0-9a-f]{16}\.png)"/.exec(home)![1]!
  expect(home).toContain(`href="${other}"`)
  expect(home).toContain(`href="https://bench.example/shop/${name}"`)
})

it('a site with a blog describes its articles for a content manager, and nothing of the design', () => {
  const { files } = project(site({ lists: true }))
  const cms = text(files, '.pages.yml')
  expect(cms).toContain('media:\n  input: public/assets\n  output: /assets\n')
  expect(cms.match(/^ +path: .+$/gm)).toEqual(['    path: src/content/posts'])
  expect(cms).toContain('\n    subfolders: false\n')
  expect(cms).toContain('fields: [title, date, category]')
  expect(cms).toContain('default: { sort: date, order: desc }')
  expect(cms).toContain('settings:\n  content:\n    merge: true\n')
  // the same fields as the collection's schema, and the Markdown itself
  const schema = text(files, 'src/content.config.ts').matchAll(/^ {4}(\w+): z\./gm)
  const fields = cms.matchAll(/- \{ name: (\w+)/g)
  expect([...fields].map(([, name]) => name)).toEqual([
    ...[...schema].map(([, name]) => name),
    'body',
  ])
  expect(text(files, 'README.md')).toContain('[Pages CMS](https://pagescms.org)')
  // without a blog no file of the project outlasts the next publish
  const plain = createDocument({ name: 'Plain', width: 1200, height: 800 })
  plain.kind = 'site'
  expect(project(plain).files.has('.pages.yml')).toBe(false)
})

it('the labels for the content manager are in the language of the site', async () => {
  const cms = pagesCms(await standardStrings('de'), 'astro', 'assets')
  expect(cms).toContain('{ name: title, type: string, label: "Titel", required: true }')
})

it('hidden posts stay out of the Astro project', async () => {
  const doc = site({ lists: true })
  doc.pages[2]!.hidden = true
  const { blob } = await projectExport('astro', doc, 'Workbench', 'site', { uiLang: 'en' })
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  expect(files['src/content/posts/second.md']).toBeDefined()
  expect(Object.keys(files).join(' ')).not.toContain('first-steps')
})

it('the feed keeps the site folder in channel and post addresses', async () => {
  const doc = site({ lists: true })
  const base = 'https://example.org/arts&crafts/'
  doc.site!.url = base
  const { files, blog } = project(doc)
  const source = text(files, 'src/pages/rss.xml.ts')
    .replace(/^import .*$/gm, '')
    .replace('export ', '')
    .replace(': APIContext', '')
    .replace(': string', '')
  const get = new Function('posts', 'text', source + ';return GET')(
    () => [{ id: 'second', data: { date: new Date('2026-11-25'), title: 'Second' } }],
    { site: 'Workbench', lang: 'en' },
  )
  const response = await get({ site: new URL(blog!.site!) })
  const feed = new DOMParser().parseFromString(await response.text(), 'application/xml')
  expect(feed.querySelector('channel > link')?.textContent).toBe(base)
  for (const field of ['link', 'guid'])
    expect(feed.querySelector('item > ' + field)?.textContent).toBe(base + 'blog/second/')
})
