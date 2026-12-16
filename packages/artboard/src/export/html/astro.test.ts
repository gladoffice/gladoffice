// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Astro project export (docs/spec/editors/website-app.md, Export › Astro project): the
// website folder's own files re-packaged as an Astro project.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument } from '../../types'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import { buildHtmlFiles, folderHtmlFiles } from './bundle'
import { ASTRO_VERSION, astroProject } from './astro'

const PNG = `data:image/png;base64,${btoa('png-bytes')}`

/** a two-page website: Home with a heading and a picture, About with a text with braces */
function site(): ArtboardDocument {
  const d = createDocument({ name: 'Chair Studio', width: 1200, height: 800 })
  d.kind = 'site'
  d.pages.push(createPage())
  d.pages[0]!.name = 'Home'
  d.pages[1]!.name = 'About'
  d.pages[0]!.elements = [createText({ text: 'Chairs in the round' }), createImage({ src: PNG })]
  d.pages[1]!.elements = [createText({ text: 'Fair & {square} <deals>' })]
  return d
}

/** the folder as the HTML zip holds it, with a fly-through's runtime, still and data on Home */
function folder(): Map<string, string | Uint8Array> {
  const files = folderHtmlFiles(buildHtmlFiles(site(), 'site'))
  const home = files.get('index.html') as string
  files.set(
    'index.html',
    home.replace(
      '</body>',
      '<style>.gladoffice-fly-through{inset:0}</style><script type="application/json" id="gladoffice-fly-through">{"stops":[{"t":0}]}</script><script type="module" src="js/fly-through-room.js"></script></body>',
    ),
  )
  files.set('js/fly-through-room.js', 'export const room = {}')
  files.set('assets/fly-through-1-1.webp', new Uint8Array([1, 2, 3]))
  files.set('fonts/fonts.css', '@font-face{font-family:Inter;src:url(Inter-400.woff2)}')
  files.set('fonts/Inter-400.woff2', new Uint8Array([4, 5]))
  files.set('css/site.css', `${files.get('css/site.css')}\n.x{background:url(../assets/1.png)}`)
  return files
}

const text = (files: Map<string, string | Uint8Array>, path: string) => {
  const value = files.get(path)
  expect(typeof value, path).toBe('string')
  return value as string
}

describe('the Astro project (website-app.md, Export › Astro project)', () => {
  it('an Astro project has package.json with a caret range of astro, a static config, a layout and a page per page file', () => {
    const files = astroProject(folder(), 'Chair Studio')
    const pkg = JSON.parse(text(files, 'package.json'))
    expect(pkg.name).toBe('chair-studio')
    expect(pkg.dependencies).toEqual({ astro: `^${ASTRO_VERSION}` })
    expect(ASTRO_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    expect(pkg.scripts).toMatchObject({
      dev: 'astro dev',
      build: 'astro build',
      preview: 'astro preview',
    })
    expect(pkg.devDependencies).toBeUndefined()
    const config = text(files, 'astro.config.mjs')
    expect(config).toContain("output: 'static'")
    expect(config).toContain("format: 'preserve'")
    expect(config).toContain('compressHTML: false')
    expect(text(files, '.gitignore')).toContain('node_modules')
    expect(files.has('src/pages/index.astro')).toBe(true)
    expect(files.has('src/pages/about.astro')).toBe(true)
    expect([...files.keys()].filter((p) => p.endsWith('.html'))).toEqual([])
    const base = text(files, 'src/layouts/Base.astro')
    expect(base).toContain("import '../styles/tokens.css'")
    expect(base).toContain("import '../styles/site.css'")
    expect(base).toContain('<slot name="head" />')
    // from the root: the generated pages are in folders (blog/)
    expect(base).toContain('<link rel="stylesheet" href="/fonts/fonts.css">')
    expect(base).toContain('<title>{title}</title>')
    const home = text(files, 'src/pages/index.astro')
    expect(home).toContain("import Base from '../layouts/Base.astro'")
    expect(home).toContain("import '../styles/index.css'")
    expect(home).toMatch(/<Base title=\{text\.title\} lang="en"/)
    expect(home).toContain('class="artboard-frame"')
    // the link to the other page keeps its file name, which `build.format: 'file'` writes
    const readme = text(files, 'README.md')
    for (const words of ['npm install', 'npm run dev', 'npm run build', 'src/content/', 'dist/'])
      expect(readme).toContain(words)
    expect(readme).toContain('exported from [GladOffice](https://gladoffice.com/).')
    expect(text(files, 'DESIGN.md')).toContain('Chair Studio')
    expect(text(files, 'DESIGN.md')).toContain('[GladOffice](https://gladoffice.com/)')
  })

  it("the Astro config opens the posts' outside links in a new tab and leaves relative links", () => {
    const config = text(astroProject(folder(), 'Chair Studio'), 'astro.config.mjs')
    expect(config).toMatch(/markdown: \{ rehypePlugins: \[externalLinks\] \}/)
    // the plugin as the config holds it, run on the tree Astro's Markdown makes (hast)
    const source = /\nfunction externalLinks\(\) \{[\s\S]*?\n\}\n/.exec(config)![0]
    const externalLinks = new Function(`${source}; return externalLinks`)() as () => (
      tree: unknown,
    ) => void
    const a = (href: string) => ({
      type: 'element',
      tagName: 'a',
      properties: { href },
      children: [],
    })
    const links = [
      a('https://x.test/'),
      a('HTTP://y.test'),
      a('/blog/'),
      a('about.html'),
      a('#top'),
      a('mailto:a@x.test'),
    ]
    const tree = {
      type: 'root',
      children: [{ type: 'element', tagName: 'p', properties: {}, children: links }],
    }
    externalLinks()(tree)
    expect(
      links.map((l) => [l.properties.href, (l.properties as Record<string, unknown>).target]),
    ).toEqual([
      ['https://x.test/', '_blank'],
      ['HTTP://y.test', '_blank'],
      ['/blog/', undefined],
      ['about.html', undefined],
      ['#top', undefined],
      ['mailto:a@x.test', undefined],
    ])
    expect((links[0]!.properties as Record<string, unknown>).rel).toEqual([
      'noopener',
      'noreferrer',
    ])
  })

  it("a page's texts move to its content JSON and the page reads them", () => {
    const files = astroProject(folder(), 'Chair Studio')
    const home = JSON.parse(text(files, 'src/content/index.json'))
    expect(home.title).toContain('Chair Studio')
    expect(Object.values(home)).toContain('Chairs in the round')
    const page = text(files, 'src/pages/index.astro')
    expect(page).toContain("import text from '../content/index.json'")
    expect(page).not.toContain('>Chairs in the round<')
    const key = Object.entries(home).find(([, v]) => v === 'Chairs in the round')![0]
    // keyed by the element's type and id, not by position
    expect(key).toMatch(/^text-[\w-]+$/)
    expect(page).toContain(`{text[${JSON.stringify(key)}]}`)
    // a text with braces and markup characters is data, never an expression
    const about = JSON.parse(text(files, 'src/content/about.json'))
    expect(Object.values(about)).toContain('Fair & {square} <deals>')
    const aboutPage = text(files, 'src/pages/about.astro')
    expect(aboutPage).not.toMatch(/>[^<]*\{square\}/)
    // outside the frontmatter, every brace opens a text expression
    const markup = aboutPage.slice(aboutPage.indexOf('<Base'))
    const bare = markup
      .replace(/\{text\["[\w-]+"\]\}/g, '{T}')
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<style[\s\S]*?<\/style>/g, '')
      .replace(/"[^"]*"/g, '""')
    expect(bare.match(/\{[^}]*\}/g)!.every((e) => /^\{(T|text\.title)\}$/.test(e))).toBe(true)
  })

  it('scripts and styles stay inline files in public and CSS urls point at public', () => {
    const files = astroProject(folder(), 'Chair Studio')
    const page = text(files, 'src/pages/index.astro')
    // every script and style is is:inline: Astro neither bundles nor scopes it
    const tags = page.match(/<(script|style)\b[^>]*>/g)!
    expect(tags.length).toBeGreaterThan(2)
    for (const tag of tags) expect(tag).toContain('is:inline')
    expect(page).toMatch(/<script [^>]*src="js\/site\.js"[^>]*>/)
    expect(page).toContain('src="js/fly-through-room.js"')
    expect(page).toContain('{"stops":[{"t":0}]}')
    expect(text(files, 'public/js/site.js')).toContain('document.currentScript')
    // the page's own CSS is a module of src/styles; the site's shared CSS reaches public from the root
    expect(files.has('src/styles/index.css')).toBe(true)
    expect(files.has('src/styles/about.css')).toBe(true)
    expect(text(files, 'src/styles/site.css')).toContain('url(/assets/1.png)')
    expect(text(files, 'src/styles/site.css')).not.toContain('../assets')
    expect(files.has('src/styles/tokens.css')).toBe(true)
    expect(page).not.toMatch(/href="css\//)
    expect(page).not.toContain('tokens.css')
  })

  it('assets, fonts and the fly-through runtime move to public unchanged', () => {
    const source = folder()
    const files = astroProject(source, 'Chair Studio')
    expect(files.get('public/assets/1.png')).toBe(source.get('assets/1.png'))
    expect(files.get('public/assets/fly-through-1-1.webp')).toBe(
      source.get('assets/fly-through-1-1.webp'),
    )
    expect(files.get('public/js/fly-through-room.js')).toBe('export const room = {}')
    expect(files.get('public/fonts/Inter-400.woff2')).toBe(source.get('fonts/Inter-400.woff2'))
    expect(files.get('public/fonts/fonts.css')).toBe(source.get('fonts/fonts.css'))
    expect(files.has('public/README.md')).toBe(false)
    expect(files.has('public/css/site.css')).toBe(false)
    expect(files.has('public/tokens.css')).toBe(false)
    expect(text(files, 'src/pages/index.astro')).toContain('src="assets/1.png"')
  })

  it("every page links the site's favicon, else a favicon.svg of its initial and accent colour", () => {
    const d = site()
    d.pages[0]!.elements.push(createShape({ fill: '#d9a03f' }), createShape({ fill: '#d9a03f' }))
    const files = astroProject(
      folderHtmlFiles(buildHtmlFiles(d, 'site')),
      'site',
      undefined,
      'chair Studio',
    )
    const icon = text(files, 'public/favicon.svg')
    expect(icon).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
    expect(icon).toContain('fill="#d9a03f"')
    expect(icon).toContain('>C</text>')
    expect(text(files, 'src/layouts/Base.astro')).toContain('<link rel="icon" href="/favicon.svg">')
    // the website's own favicon (Website settings) is the one, linked from the root
    d.site = { favicon: PNG }
    const own = astroProject(folderHtmlFiles(buildHtmlFiles(d, 'site')), 'Chair Studio')
    expect(own.has('public/favicon.svg')).toBe(false)
    expect(own.get('public/favicon.png')).toBeInstanceOf(Uint8Array)
    expect(text(own, 'src/layouts/Base.astro')).toContain('<link rel="icon" href="/favicon.png">')
    for (const page of ['index', 'about'])
      expect(text(own, `src/pages/${page}.astro`)).not.toContain('rel="icon"')
  })
})
