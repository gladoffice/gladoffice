// SPDX-License-Identifier: Apache-2.0
/**
 * The Astro project export (docs/spec/editors/website-app.md, Export › Astro project): the
 * website folder's own files (`htmlFolder`) re-packaged as an Astro project. No second
 * renderer: each page's markup, scripts and styles are the folder's; its texts move to a JSON
 * file the page reads, its CSS to `src/styles/`, everything else to `public/` unchanged.
 */
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { contentDigest } from '@gladoffice/platform/content-digest'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { chroma, contrastRatio } from '../../utils/color'
import { blogFiles, type AstroBlog } from './astro-blog'

type Files = Map<string, string | Uint8Array>

/** the Astro the project was tested with; package.json takes its major as a caret range */
export const ASTRO_VERSION = '7.4.13'

const VIEWPORT = 'width=device-width,initial-scale=1'

/** a URL with a scheme, from the root or a fragment: the same on every page */
const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i

/** the folder's CSS `url()`s from the site's root (`/assets/…`), as `src/styles/` is bundled */
const rootUrls = (css: string, dir: string) =>
  css.replace(
    /url\((["']?)(?![a-z][a-z0-9+.-]*:|\/|#)([^)"']+)\1\)/gi,
    (_, q: string, path: string) =>
      `url(${q}/${dir && path.startsWith('../') ? path.slice(3) : dir + path}${q})`,
  )

/** an npm package name from the document's name */
const packageName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'website'

/** every script and style as Astro must leave it: not bundled, not scoped */
function inline(root: Element) {
  const els = root.matches('script, style') ? [root] : root.querySelectorAll('script, style')
  for (const el of els) el.setAttribute('is:inline', '')
}

const html = (el: Element | ParentNode, outer: boolean) =>
  (outer ? (el as Element).outerHTML : (el as Element).innerHTML).replace(
    /\bis:inline=""/g,
    'is:inline',
  )

/** a page of the folder, parsed, its links to moved pages pointed at their new place */
function parsed(source: string, moved: Map<string, string>): Document {
  const doc = new DOMParser().parseFromString(trustedHtml(source), 'text/html')
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href')!
    const at = href.search(/[?#]/)
    const to = moved.get(at < 0 ? href : href.slice(0, at))
    if (to) a.setAttribute('href', at < 0 ? to : to + href.slice(at))
  }
  return doc
}

/**
 * A band page of the folder (`withBands`) as a component: its markup with its texts inline
 * (braces as entities), its CSS imported; with `scripts` its runtime too (the header's menu),
 * else none, so a page runs one runtime
 */
function bandComponent(
  source: string,
  name: string,
  css: string | undefined,
  scripts: boolean,
  moved: Map<string, string>,
): string {
  const doc = parsed(source, moved)
  const head = [...doc.head.querySelectorAll('script')]
  if (!scripts) for (const el of doc.querySelectorAll('script')) el.remove()
  // one colour scheme toggle: the footer's (it sits after the page); one main landmark and
  // one skip link: the article layout's main and the header's link to it
  if (name === 'header') doc.querySelector('.gc-scheme-row')?.remove()
  else for (const el of doc.querySelectorAll('.gl-skip')) el.remove()
  for (const el of doc.querySelectorAll('main.gl-main')) el.replaceWith(...el.childNodes)
  // the generated pages are in folders (blog/, tag/<name>/): the band's paths start at the
  // root; a script's src is rooted as text below (a Trusted Types sink)
  const attrs = ['src', 'href', 'poster', 'data-src', 'data-href', 'data-model3d-src']
  for (const el of doc.querySelectorAll('body *:not(script)'))
    for (const attr of attrs) {
      const value = el.getAttribute(attr)
      if (value && !ABSOLUTE.test(value)) el.setAttribute(attr, `/${value}`)
    }
  for (const el of doc.querySelectorAll('[style*="url("]'))
    el.setAttribute('style', rootUrls(el.getAttribute('style')!, ''))
  inline(doc.body)
  for (const el of head) inline(el)
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const t = node as Text
    if (!t.parentElement?.closest('script, style'))
      t.data = t.data.replace(/\{/g, '\uE000').replace(/\}/g, '\uE001')
  }
  const markup = [
    ...(scripts ? head.map((el) => html(el, true)) : []),
    html(doc.body, false).trim(),
  ]
    .join('\n')
    .replace(/\uE000/g, '&#123;')
    .replace(/\uE001/g, '&#125;')
    .replace(/(<script\b[^>]*\ssrc=")(?![a-z][a-z0-9+.-]*:|\/|#)/gi, '$1/')
  // the header's menu opens over the article: its band does not clip it
  const open =
    name === 'header'
      ? `\n<style is:inline>.site-header{position:relative;z-index:10}.site-header :is(.artboard-frame,.artboard-scale,[data-artboard-page]){overflow-y:visible!important}</style>`
      : ''
  return `---
// The home page's ${name} band as the website export writes it; the generated pages show it.
${css ? `import '../styles/${css}'\n` : ''}---

<div class="site-${name}">${open}
${markup}
</div>
`
}

/** one page of the folder as an `.astro` page and its texts */
function astroPage(
  source: string,
  slug: string,
  css: boolean,
  /** page files that moved: a post to blog/<slug>/, a page whose name a route took */
  moved: Map<string, string>,
): { astro: string; json: string; icon?: string } {
  const doc = parsed(source, moved)
  const text: Record<string, string> = { title: doc.title }
  let viewport: string | null = null
  let icon: string | undefined
  const head: string[] = []
  for (const el of doc.head.children) {
    const tag = el.localName
    const name = el.getAttribute('name')
    const href = el.getAttribute('href') ?? ''
    if (tag === 'title') continue
    if (tag === 'meta' && (el.hasAttribute('charset') || name === 'generator')) continue
    if (tag === 'meta' && name === 'viewport') {
      const content = el.getAttribute('content')
      if (content !== VIEWPORT) viewport = content
      continue
    }
    // the layout's fonts and shared CSS, the page's CSS as an import
    if (tag === 'link' && /^(fonts\/fonts\.css|tokens\.css|css\/[^/]+\.css)$/.test(href)) continue
    // the layout links the site's one icon, for the generated pages too
    if (tag === 'link' && /(^|\s)icon(\s|$)/i.test(el.getAttribute('rel') ?? '')) {
      icon = href
      continue
    }
    inline(el)
    head.push(html(el, true))
  }
  // each text that is not blank, outside scripts and styles, becomes a value of the JSON
  const body = doc.body
  inline(body)
  const mark = `glad-astro-text-${crypto.randomUUID()}-`
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const t = node as Text
    if (t.data.trim() && !t.parentElement?.closest('script, style, textarea')) nodes.push(t)
  }
  // keyed by the element's role (else its type) and id, so editing one text moves no other
  // key; a second text of one element gets `-2` and so on
  const keys: string[] = []
  nodes.forEach((node, i) => {
    const value = node.data
    const lead = /^\s*/.exec(value)![0]
    const trail = /\s*$/.exec(value)![0]
    const el = node.parentElement?.closest('[data-el-id]')
    const base = el
      ? `${el.getAttribute('data-role') || el.getAttribute('data-el-type') || 'text'}-${el.getAttribute('data-el-id')}`
      : 'text'
    let key = el ? base : `${base}-1`
    for (let n = 2; key in text; n++) key = `${base}-${n}`
    keys.push(key)
    text[key] = value.slice(lead.length, value.length - trail.length)
    node.replaceWith(lead, doc.createComment(`${mark}${i}`), trail)
  })
  const markup = html(body, false).replace(
    new RegExp(`<!--${mark}(\\d+)-->`, 'g'),
    (_, n: string) => `{text[${JSON.stringify(keys[Number(n)])}]}`,
  )
  const dir = doc.documentElement.dir === 'rtl' ? ' dir="rtl"' : ''
  const lang = (doc.documentElement.lang || 'en').replace(/[^a-zA-Z0-9-]/g, '')
  const view = viewport ? ` viewport="${viewport.replace(/[^\w=,.:-]/g, '')}"` : ''
  const astro = `---
// ${slug}.html of the website. Its texts are in src/content/${slug}.json.
import Base from '../layouts/Base.astro'
${css ? `import '../styles/${slug}.css'\n` : ''}import text from '../content/${slug}.json'
---

<Base title={text.title} lang="${lang}"${dir}${view}>
${head.length ? `<Fragment slot="head">\n${head.join('\n')}\n</Fragment>\n` : ''}${markup.trim()}
</Base>
`
  return { astro, json: `${JSON.stringify(text, null, 2)}\n`, ...(icon ? { icon } : {}) }
}

/**
 * the site's initial on the design's most colourful colour of its five most used
 * (`tokens.css` lists them most used first), in white or near-black, whichever reads better
 */
function siteIcon(title: string, tokens: string): string {
  const colors = [...tokens.matchAll(/--color-\d+:\s*(#[0-9a-f]{6})\b/gi)]
    .slice(0, 5)
    .map((m) => m[1]!.toLowerCase())
  const fill = colors.reduce((a, c) => (chroma(c) > chroma(a) ? c : a), colors[0] ?? '#333333')
  const ink =
    contrastRatio(fill, '#ffffff') >= contrastRatio(fill, '#111111') ? '#ffffff' : '#111111'
  const letter = /[\p{L}\p{N}]/u.exec(title)?.[0]?.toUpperCase() ?? 'G'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${fill}"/><text x="32" y="45" font-family="system-ui,sans-serif" font-size="38" font-weight="700" text-anchor="middle" fill="${ink}">${letter}</text></svg>\n`
}

/** the layout every page shares: the head, the fonts and the shared CSS */
const baseLayout = (fonts: boolean, styles: string[], icon: string) => `---
// The head and styles every page shares. A page passes its title (from its texts), its
// language and its own head tags (the "head" slot).
${styles.map((s) => `import '../styles/${s}'`).join('\n')}

interface Props {
  title: string
  lang: string
  dir?: 'rtl'
  viewport?: string
}

const { title, lang, dir, viewport = '${VIEWPORT}' } = Astro.props
---

<!doctype html>
<html lang={lang} dir={dir}>
<head>
<meta charset="utf-8">
<meta name="viewport" content={viewport}>
<meta name="generator" content="GladOffice">
<title>{title}</title>
<link rel="icon" href="${escapeMarkup(icon)}">
<slot name="head" />
${fonts ? '<link rel="stylesheet" href="/fonts/fonts.css">\n' : ''}</head>
<body>
<slot />
</body>
</html>
`

const config = (site?: string) => `// @ts-check
import { defineConfig } from 'astro/config'

/** A post's link to another site opens in a new tab, as the designed pages' links do. It joins
 * Astro's own Markdown processor, so the project needs no package besides Astro. */
const externalLinks = {
  name: 'external-links',
  hooks: {
    /** @param {any} options */
    'astro:config:setup': ({ config }) => {
      config.markdown?.processor?.options?.hastPlugins?.push({
        name: 'external-links',
        element: {
          filter: ['a'],
          /** @param {any} link @param {any} page */
          visit(link, page) {
            if (!/^https?:/i.test(String(link.properties?.href ?? ''))) return
            page.setProperty(link, 'target', '_blank')
            page.setProperty(link, 'rel', ['noopener', 'noreferrer'])
          },
        },
      })
    },
  },
}

export default defineConfig({
  // a static site whose designed pages keep the export's file names (about.html), so their
  // relative links and paths work the same in \`astro dev\`, in the build and on any static
  // host; the blog's pages are folders (blog/, blog/2/, blog/<post>/)
  output: 'static',
  build: { format: 'preserve' },${site ? `\n  // the site's address: the feed's and the pages' full links\n  site: ${JSON.stringify(site)},` : ''}
  // the pages and their CSS stay exactly as exported
  compressHTML: false,
  integrations: [externalLinks],
  vite: { build: { cssMinify: false } },
  devToolbar: { enabled: false },
})
`

const BLOG_README = `
## Posts and the blog

- **Posts:** \`src/content/posts/<post>.md\`, one Markdown file per post: its title, date,
  author, category, tags, excerpt and picture at the top (\`src/content.config.ts\` lists the
  fields), its text below. Add a file to add a post; \`draft: true\` leaves one out. A post is at
  \`/blog/<post>/\`.
- **Editing posts later:** \`.pages.yml\` describes the posts and their pictures for a content
  manager. With this project at the root of a GitHub repository, [Pages CMS](https://pagescms.org)
  edits them in the browser. When you publish to the repository from GladOffice again, posts
  changed, added or removed there stay as they are; the design's pages and texts are written again.
- **Generated pages:** the blog (\`/blog/\`, \`/blog/2/\` …), each category's and tag's posts
  (\`/category/<name>/\`, \`/tag/<name>/\`), the feed (\`/rss.xml\`) and the page for a missing
  address (\`404.html\`), as far as the site has them. Their texts are in
  \`src/content/blog.json\`, their look in \`src/styles/article.css\` and
  \`src/layouts/Article.astro\`.

`

const readme = (name: string, blog: boolean) => `# ${name}

An [Astro](https://astro.build) project of the website "${name}", exported from [GladOffice](https://gladoffice.com/).
Its pages are the website export's own pages, so the built site looks and moves as the
exported website does.

## Run it

Install Node.js 22 or later, then in this folder:

\`\`\`sh
npm install
npm run dev
\`\`\`

\`npm run dev\` serves the site at http://localhost:4321 and reloads it as you edit.
\`npm run build\` writes the finished site into \`dist/\`; \`npm run preview\` serves that build.

## Where to edit

- **Texts:** \`src/content/<page>.json\`, one file per page (\`index.json\` is the first page).
  \`title\` is the page's title; every other key names the text's element (\`text-<id>\`), as the
  page's markup does (\`{text["text-<id>"]}\`). A text with
  inline formatting (a bold word, a link) is split into several values.
- **Pages:** \`src/pages/<page>.astro\`, each page's markup. \`src/layouts/Base.astro\` is the
  head every page shares.
- **Styles:** \`src/styles/\`: \`tokens.css\` (the design's colours and fonts), \`site.css\`
  (shared by every page) and \`<page>.css\` (each page's own).
- **Pictures, videos, 3D models and sounds:** \`public/assets/\` and \`public/sounds/\`. Replace a
  file with one of the same name, or change its path in the page.
- **Fonts:** \`public/fonts/\`, each with its licence.
- **Scripts:** \`public/js/\` holds the pages' motion, fly-through and 3D runtime. They load as they
  are; Astro does not bundle them.

${blog ? BLOG_README : ''}\`DESIGN.md\` describes the design: its pages, colours and fonts.

## Deploy

\`dist/\` is a static site: upload it to any static host or web server. The CSS reaches its
pictures from the site's root (\`/assets/…\`), so serve the site at the root of a domain or
subdomain. The pages are files such as \`about.html\` and link to each other by those names.

The site makes no requests to other sites, except embeds you added yourself, which load from
their own sites as in the website export. Astro collects anonymous usage data while its
commands run; \`npx astro telemetry disable\` turns that off.

## Licence

The texts, pictures and design are yours; GladOffice adds no licence to them. The fonts in
\`public/fonts/\` keep their own licences (the files beside them). Astro is MIT-licensed.
`

/**
 * The folder with its `assets/` named after their content and not numbered: an article edited in
 * a repository keeps its pictures when the design has other ones (docs/spec/publish-site.md, 7).
 * `site` is the website's own address, below which the pages name them too.
 */
export async function stableAssets(folder: Files, site?: string): Promise<Files> {
  const names = new Map<string, string>()
  for (const [path, data] of folder) {
    if (!path.startsWith('assets/')) continue
    const digest = await contentDigest(
      typeof data === 'string' ? new TextEncoder().encode(data) : data,
    )
    names.set(path, `assets/${digest.slice(0, 16)}${path.slice(path.lastIndexOf('.'))}`)
  }
  const renamed = (text: string) =>
    text.replace(/https?:\/\/[^\s"'<>()]*|\bassets\/[\w-]+\.\w+/gi, (found) => {
      const base = site && found.startsWith(site) ? site : ''
      return base + (names.get(found.slice(base.length)) ?? found.slice(base.length))
    })
  return new Map(
    [...folder].map(([path, data]) => [
      names.get(path) ?? path,
      typeof data === 'string' ? renamed(data) : data,
    ]),
  )
}

/**
 * The website folder (`htmlFolder`: path → text or bytes) as an Astro project's files, named
 * after `name`: `src/pages/<slug>.astro` and `src/content/<slug>.json` per page file,
 * `src/layouts/Base.astro`, the CSS in `src/styles/`, every other file under `public/`.
 */
export function astroProject(
  folder: Files,
  name: string,
  blog?: AstroBlog,
  /** the site's title, whose initial the favicon shows when the site has none */
  title = name,
): Files {
  const out: Files = new Map()
  const styles: string[] = []
  let icon: string | undefined
  // the posts are Markdown at blog/<slug>/ (the HTML export's own paths; pageSlugs already
  // gave a designed page named like a route "-page")
  const moved = new Map<string, string>(blog?.posts.map((p) => [p.file, `/blog/${p.slug}/`]))
  // the home page's header and footer bands (`withBands`) are components, not pages
  const bands = new Map<string, [string, string, boolean]>()
  if (blog?.header) bands.set(blog.header, ['SiteHeader', 'header', true])
  if (blog?.footer) bands.set(blog.footer, ['SiteFooter', 'footer', false])
  for (const [path, data] of folder) {
    const css = /^css\/(.+)\.css$/.exec(path)
    const band = bands.get(path)
    if (band && typeof data === 'string') {
      const own = `${path.slice(0, -'.html'.length)}.css`
      out.set(
        `src/components/${band[0]}.astro`,
        bandComponent(data, band[1], folder.has(`css/${own}`) ? own : undefined, band[2], moved),
      )
    } else if (path.endsWith('.html') && typeof data === 'string') {
      if (moved.has(path)) continue
      const slug = path.slice(0, -'.html'.length)
      const page = astroPage(data, slug, folder.has(`css/${slug}.css`), moved)
      out.set(`src/pages/${slug}.astro`, page.astro)
      out.set(`src/content/${slug}.json`, page.json)
      icon ??= page.icon
    } else if (path === 'README.md') out.set('DESIGN.md', data)
    else if ((css || path === 'tokens.css') && typeof data === 'string') {
      // a post's page CSS goes with its page
      if (css && moved.has(`${css[1]}.html`)) continue
      const name = css ? `${css[1]}.css` : path
      out.set(`src/styles/${name}`, rootUrls(data, css ? 'css/' : ''))
      if (path === 'tokens.css' || path === 'css/site.css') styles.push(name)
    } else out.set(`public/${path}`, data)
  }
  // tokens before the shared CSS, as the folder's pages link them
  styles.sort((a, b) => (a === 'tokens.css' ? -1 : b === 'tokens.css' ? 1 : 0))
  // the site's own favicon from the root (an SVG one is never a file: its data URL), else
  // one of its initial; without a link the browser asks for a missing /favicon.ico
  const own = [...folder.keys()].find((path) => /^favicon\.(png|jpg|webp|gif|ico)$/.test(path))
  const href = own ? `/${own}` : icon?.startsWith('data:') ? icon : '/favicon.svg'
  if (href === '/favicon.svg')
    out.set('public/favicon.svg', siteIcon(title, String(folder.get('tokens.css') ?? '')))
  out.set('src/layouts/Base.astro', baseLayout(folder.has('fonts/fonts.css'), styles, href))
  out.set(
    'package.json',
    `${JSON.stringify(
      {
        name: packageName(name),
        private: true,
        type: 'module',
        scripts: { dev: 'astro dev', build: 'astro build', preview: 'astro preview' },
        dependencies: { astro: `^${ASTRO_VERSION}` },
      },
      null,
      2,
    )}\n`,
  )
  out.set('astro.config.mjs', config(blog?.site))
  if (blog) for (const [path, data] of blogFiles(blog)) out.set(path, data)
  out.set('.gitignore', 'node_modules/\ndist/\n.astro/\n')
  out.set('README.md', readme(name, !!blog))
  return out
}
