// SPDX-License-Identifier: Apache-2.0
/**
 * The Astro project export (docs/spec/editors/website-app.md, Export › Astro project): the
 * website folder's own files (`htmlFolder`) re-packaged as an Astro project. No second
 * renderer: each page's markup, scripts and styles are the folder's; its texts move to a JSON
 * file the page reads, its CSS to `src/styles/`, everything else to `public/` unchanged.
 */
import { escapeMarkup } from '@gladoffice/platform/escape'
import { blogFiles } from './astro-blog'
import type { SiteBlog } from './site-blog'
import {
  bandPage,
  designedPage,
  HEADER_CSS,
  movedPages,
  placeFiles,
  rootScripts,
  rootUrls,
  siteIcon,
  VIEWPORT,
  type Files,
} from './site-project'

/** the Astro astro-build.test.ts builds the project with; package.json takes its major as a caret range */
export const ASTRO_VERSION = '7.4.7'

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

/** a band page of the folder as a component: its texts inline (braces as entities), its CSS imported */
function bandComponent(
  source: string,
  name: 'header' | 'footer',
  css: string | undefined,
  moved: Map<string, string>,
): string {
  const { head, body } = bandPage(source, name, name === 'header', moved)
  inline(body)
  for (const el of head) inline(el)
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const t = node as Text
    if (!t.parentElement?.closest('script, style'))
      t.data = t.data.replace(/\{/g, '\uE000').replace(/\}/g, '\uE001')
  }
  const markup = rootScripts(
    [...head.map((el) => html(el, true)), html(body, false).trim()]
      .join('\n')
      .replace(/\uE000/g, '&#123;')
      .replace(/\uE001/g, '&#125;'),
  )
  const open = name === 'header' ? `\n<style is:inline>${HEADER_CSS}</style>` : ''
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
  css: string | undefined,
  moved: Map<string, string>,
): { astro: string; json: string; icon?: string } {
  const lost = slug === '404'
  const page = designedPage(source, moved, undefined, lost ? '/' : undefined)
  for (const el of [...page.head, page.body]) inline(el)
  const written = (markup: string) => (lost ? rootScripts(markup) : markup)
  const head = page.head.map((el) => written(html(el, true)))
  const markup = page.withTexts(
    written(html(page.body, false)),
    (key) => `{text[${JSON.stringify(key)}]}`,
  )
  const dir = page.rtl ? ' dir="rtl"' : ''
  const view = page.viewport ? ` viewport="${page.viewport}"` : ''
  const astro = `---
// ${slug}.html of the website. Its texts are in src/content/${slug}.json.
import Base from '../layouts/Base.astro'
${css ? `import '../styles/${css}'\n` : ''}import text from '../content/${slug}.json'
---

<Base title={text.title} lang="${page.lang}"${dir}${view}>
${head.length ? `<Fragment slot="head">\n${head.join('\n')}\n</Fragment>\n` : ''}${markup.trim()}
</Base>
`
  return {
    astro,
    json: `${JSON.stringify(page.text, null, 2)}\n`,
    ...(page.icon ? { icon: page.icon } : {}),
  }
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
            if (!/^(https?:|\\/\\/)/i.test(String(link.properties?.href ?? ''))) return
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
 * The website folder (`htmlFolder`: path → text or bytes) as an Astro project's files, named
 * after `name`: `src/pages/<slug>.astro` and `src/content/<slug>.json` per page file,
 * `src/layouts/Base.astro`, the CSS in `src/styles/`, every other file under `public/`.
 */
export function astroProject(
  folder: Files,
  name: string,
  blog?: SiteBlog,
  /** the site's title, whose initial the favicon shows when the site has none */
  title = name,
): Files {
  const out: Files = new Map()
  const styles: string[] = []
  let linked: string | undefined
  const moved = movedPages(blog)
  placeFiles(folder, blog, {
    band(name, source, css) {
      const file = name === 'header' ? 'SiteHeader' : 'SiteFooter'
      out.set(`src/components/${file}.astro`, bandComponent(source, name, css, moved))
    },
    page(slug, source, css) {
      const page = astroPage(source, slug, css, moved)
      out.set(`src/pages/${slug}.astro`, page.astro)
      out.set(`src/content/${slug}.json`, page.json)
      linked ??= page.icon
    },
    style(name, css, shared) {
      out.set(`src/styles/${name}`, rootUrls(css, name === 'tokens.css' ? '' : 'css/'))
      if (shared) styles.push(name)
    },
    notes: (text) => out.set('DESIGN.md', text),
    file: (path, data) => out.set(`public/${path}`, data),
  })
  // tokens before the shared CSS, as the folder's pages link them
  styles.sort((a, b) => (a === 'tokens.css' ? -1 : b === 'tokens.css' ? 1 : 0))
  const icon = siteIcon(folder, linked, title)
  if (icon.svg) out.set('public/favicon.svg', icon.svg)
  out.set('src/layouts/Base.astro', baseLayout(folder.has('fonts/fonts.css'), styles, icon.href))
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
