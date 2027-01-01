// SPDX-License-Identifier: Apache-2.0
/**
 * The Hugo project export (docs/spec/editors/website-app.md, Export › Hugo project): the website
 * folder's own files (`htmlFolder`) re-packaged as the Astro project does it (site-project.ts).
 * Each page's markup is a layout, its texts are its content file's front matter, everything else
 * is in `static/` unchanged.
 */
import { hugoBlogFiles } from './hugo-blog'
import type { SiteBlog } from './site-blog'
import {
  bandPage,
  designedPage,
  HEADER_CSS,
  movedPages,
  placeFiles,
  rootScripts,
  siteIcon,
  VIEWPORT,
  type Files,
} from './site-project'

/** the oldest Hugo the project was built with: the one on Cloudflare's build image */
export const HUGO_MIN_VERSION = '0.147.7'

/** a string of YAML and of TOML: JSON's, without the characters they read as line ends or refuse */
const quoted = (text: string) =>
  JSON.stringify(text).replace(
    /[\x7f-\x9f\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )

/** stands for the site's root in parsed markup, whose braces are escaped */
const ROOT = '\uE002'

/**
 * Exported markup inside a Go template: a script or style is one value, so Go neither reads it as
 * a template nor drops its comments, and no other brace opens an action.
 */
function markup(el: Element, outer: boolean): string {
  const raw: string[] = []
  const mark = `glad-raw-${crypto.randomUUID()}-`
  const verbatim = (html: string) =>
    `{{ safeHTML ${/[`\r]/.test(html) ? JSON.stringify(html) : `\`${html}\``} }}`
  const written = (el: Element) => el.outerHTML.replaceAll(ROOT, '/')
  const inlined = (el: Element) => el.matches('script, style') && !!el.textContent
  if (outer && inlined(el)) return verbatim(written(el))
  for (const each of el.querySelectorAll('script, style')) {
    if (!inlined(each)) continue
    raw.push(written(each))
    each.replaceWith(el.ownerDocument.createComment(`${mark}${raw.length - 1}`))
  }
  return (outer ? el.outerHTML : el.innerHTML)
    .replace(/\{(?!\})/g, '&#123;')
    .replaceAll(ROOT, '{{ $root }}')
    .replace(new RegExp(`<!--${mark}(\\d+)-->`, 'g'), (_, i: string) => verbatim(raw[Number(i)]!))
}

/** a band page of the folder as a partial of the generated pages, its texts inline */
function bandPartial(source: string, name: 'header' | 'footer', moved: Map<string, string>) {
  const { head, body } = bandPage(source, name, name === 'header', moved, ROOT)
  const parts = [...head.map((el) => markup(el, true)), markup(body, false).trim()]
  const open = name === 'header' ? `\n<style>${HEADER_CSS}</style>` : ''
  return `{{- /* The home page's ${name} band as the website export writes it; the generated pages show it. */ -}}
{{- $root := "" | relURL -}}
<div class="site-${name}">${open}
${rootScripts(parts.join('\n'), '{{ $root }}')}
</div>
`
}

interface HugoPage {
  layout: string
  content: string
  lang: string
  rtl: boolean
  icon?: string
}

/** one page of the folder as a layout and its texts */
function hugoPage(
  source: string,
  slug: string,
  css: string | undefined,
  moved: Map<string, string>,
  site: { lang: string; rtl: boolean } | undefined,
): HugoPage {
  const lost = slug === '404'
  // Hugo reads front matter keys in lower case
  const page = designedPage(source, moved, (key) => key.toLowerCase(), lost ? ROOT : undefined)
  const { title: _, ...text } = page.text
  const { lang, rtl } = page
  const written = (html: string) => (lost ? rootScripts(html, '{{ $root }}') : html)
  const root = lost ? '\n{{- $root := "" | relURL -}}' : ''
  const head = page.head.map((el) => written(markup(el, true)))
  const body = page.withTexts(
    written(markup(page.body, false)),
    (key) => `{{ index $text "${key}" }}`,
  )
  const layout = `{{- /* ${slug}.html of the website. Its texts are in content/${contentFile(slug)}. */ -}}
{{ define "title" }}{{ .Title }}{{ end }}
{{ define "head" }}${root}
${head.join('\n')}
{{ end }}
{{ define "styles" }}${css ? `<link rel="stylesheet" href="{{ "css/${css}" | relURL }}">` : ''}{{ end }}
{{ define "page" }}
{{- $text := .Params.text -}}${root}
${body.trim()}
{{ end }}
`
  const texts = Object.entries(text).map(([key, value]) => `  ${key}: ${quoted(value)}`)
  const front = [
    `title: ${quoted(page.title)}`,
    ...(slug === 'index' ? [] : [`url: /${slug}.html`]),
    `layout: ${layoutName(slug)}`,
    ...(site && lang !== site.lang ? [`language: ${lang}`] : []),
    ...(site && rtl !== site.rtl ? [`direction: ${rtl ? 'rtl' : 'ltr'}`] : []),
    ...(page.viewport ? [`viewport: ${quoted(page.viewport)}`] : []),
    ...(texts.length ? ['text:', ...texts] : []),
  ]
  return {
    layout,
    content: `---\n${front.join('\n')}\n---\n`,
    lang,
    rtl,
    ...(page.icon ? { icon: page.icon } : {}),
  }
}

/** a layout named only `home`, `page` or `term` would serve every page of that kind */
const layoutName = (slug: string) => `page-${slug}`
const contentFile = (slug: string) => (slug === 'index' ? '_index.md' : `${slug}.md`)

/**
 * The layout every page shares. A designed page brings its own title, head, styles and page; a
 * generated one its `main`, inside the article layout here.
 */
function baseLayout(
  folder: Files,
  icon: string,
  blog: SiteBlog | undefined,
  /** the header's and the footer's own stylesheets */
  bands: string[],
): string {
  const css = (path: string) => `<link rel="stylesheet" href="{{ $root }}${path}">`
  const href = icon.startsWith('/')
    ? `{{ $root }}${icon.slice(1)}`
    : `{{ safeURL ${quoted(icon)} }}`
  const shared = ['fonts/fonts.css', 'tokens.css', 'css/site.css'].filter((path) =>
    folder.has(path),
  )
  const generated = blog
    ? {
        title: '{{ partial "heading.html" . }} · {{ $text.site }}',
        head: '{{ if $text.lists }}<link rel="alternate" type="application/rss+xml" title="{{ $text.site }}" href="{{ $root }}rss.xml">{{ end }}',
        styles: ['article.css', ...bands].map((name) => css(`css/${name}`)).join('\n'),
        page: `<div class="standard-page">
${
  blog.header
    ? '{{ partial "site-header.html" . }}'
    : `<header class="standard-header">
<a href="{{ $root }}">{{ $text.site }}</a>
{{ if $text.lists }}<a href="{{ $root }}blog/">{{ $text.blog }}</a>{{ end }}
</header>`
}
<main class="article" id="main">
{{ block "main" . }}{{ end }}
</main>
${blog.footer ? '{{ partial "site-footer.html" . }}' : ''}
</div>`,
      }
    : { title: '', head: '', styles: '', page: '' }
  const names = `{{ $root := "" | relURL }}${blog ? '{{ $text := partialCached "text.html" "" }}' : ''}`
  const block = (name: keyof typeof generated) =>
    `{{ block "${name}" . }}${generated[name] && names}${generated[name]}{{ end }}`
  return `{{- /* What every page shares. The blocks' own content here is that of the generated pages: the
blog, its lists and the page for a missing address. */ -}}
{{- $root := "" | relURL -}}
<!doctype html>
<html lang="{{ .Param "language" }}"{{ if eq (.Param "direction") "rtl" }} dir="rtl"{{ end }}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="{{ .Params.viewport | default "${VIEWPORT}" }}">
<meta name="generator" content="GladOffice">
<title>${block('title')}</title>
<link rel="icon" href="${href}">
${block('head')}
${shared.map(css).join('\n')}
${block('styles')}
</head>
<body>
${block('page')}
</body>
</html>
`
}

function config(title: string, lang: string, rtl: boolean, blog: SiteBlog | undefined): string {
  const off = ['taxonomy', 'sitemap']
  if (!blog?.lists) off.push('term', 'section', 'rss')
  if (!blog?.notFound) off.push('404')
  return `# Hugo's settings (https://gohugo.io/configuration/)

# the site's address with its folder, such as "https://name.github.io/site/": the feed needs it,
# and the links of the blog its folder
baseURL = ${quoted((blog?.site ?? '').replace(/\/*$/, '/'))}
title = ${quoted(title)}
# the dates of the posts are what they say, also when they are still to come
buildFuture = true
capitalizeListTitles = false
# its designed pages say they are made with GladOffice
disableHugoGeneratorInject = true
disableKinds = [${off.map((kind) => `'${kind}'`).join(', ')}]

[params]
language = ${quoted(lang)}
direction = '${rtl ? 'rtl' : 'ltr'}'

[module.hugoVersion]
min = '${HUGO_MIN_VERSION}'
${
  blog
    ? `
# the front matter's \`category\` and \`tags\`, at category/<name>/ and tag/<name>/
[taxonomies]
category = 'category'
tag = 'tags'

[permalinks.term]
category = '/category/:slug/'
tags = '/tag/:slug/'

# the blog's further pages at blog/2/, blog/3/ …
[pagination]
path = '.'
disableAliases = true

[outputs]
home = ['html'${blog.lists ? ", 'rss'" : ''}]
section = ['html']
term = ['html']

[outputFormats.rss]
baseName = 'rss'

# Hugo takes a post called index.md for the whole folder, so the one at /blog/index/ is index_.md
[[cascade]]
url = '/blog/index/'
[cascade.target]
path = '/blog/index_'

# no list or class is made of a colon or a brace in a post
[markup.goldmark.extensions]
definitionList = false

[markup.goldmark.parser.attribute]
title = false
`
    : ''
}`
}

const BLOG_README = `
## Posts and the blog

- **Posts:** \`content/blog/<post>.md\`, one Markdown file per post: its title, date, author,
  category, tags, excerpt, introduction (\`lead\`) and picture at the top, its text below. Add a file
  to add a post (\`hugo new content blog/my-post.md\` starts one); \`draft: true\` leaves one out. A
  post is at \`/blog/<post>/\`. Do not name one \`index.md\`: Hugo takes that for the whole folder.
- **Editing posts later:** \`.pages.yml\` describes the posts and their pictures for a content
  manager. With this project at the root of a GitHub repository, [Pages CMS](https://pagescms.org)
  edits them in the browser. When you publish to the repository from GladOffice again, posts
  changed, added or removed there stay as they are; the design's pages and texts are written again.
- **Generated pages:** the blog (\`/blog/\`, \`/blog/2/\` …), each category's and tag's posts
  (\`/category/<name>/\`, \`/tag/<name>/\`), the feed (\`/rss.xml\`) and the page for a missing
  address (\`404.html\`), as far as the site has them. Their texts are in \`assets/blog.json\`,
  their look in \`static/css/article.css\` and \`layouts/baseof.html\`.

`

const readme = (name: string, blog: boolean) => `# ${name}

A [Hugo](https://gohugo.io) project of the website "${name}", exported from [GladOffice](https://gladoffice.com/).
Its pages are the website export's own pages, so the built site looks and moves as the
exported website does. It uses no theme and no module, and needs nothing besides Hugo.

## Run it

[Install Hugo](https://gohugo.io/installation/) ${HUGO_MIN_VERSION} or later (the standard edition is enough), then in
this folder:

\`\`\`sh
hugo server
\`\`\`

It serves the site at http://localhost:1313 and reloads it as you edit. \`hugo\` writes the
finished site into \`public/\`.

## Where to edit

- **Texts:** \`content/<page>.md\`, one file per page (\`_index.md\` is the first page). \`title\` is
  the page's title; every key below \`text\` names the text's element (\`text-<id>\`), as the page's
  layout does. A text with inline formatting (a bold word, a link) is split into several values.
- **Pages:** \`layouts/page-<page>.html\`, each page's markup. \`layouts/baseof.html\` is what every
  page shares.
- **Styles:** \`static/tokens.css\` (the design's colours and fonts), \`static/css/site.css\`
  (shared by every page) and \`static/css/<page>.css\` (each page's own).
- **Pictures, videos, 3D models and sounds:** \`static/assets/\` and \`static/sounds/\`. Replace a
  file with one of the same name, or change its path in the page.
- **Fonts:** \`static/fonts/\`, each with its licence.
- **Scripts:** \`static/js/\` holds the pages' motion, fly-through and 3D runtime.

${blog ? BLOG_README : ''}\`DESIGN.md\` describes the design: its pages, colours and fonts.

## Deploy

\`public/\` is a static site: upload it to any static host or web server. The pages are files such
as \`about.html\` and link to each other by those names. ${
  blog
    ? `Set \`baseURL\` in \`hugo.toml\` to the
site's address first, with its folder if it is not at the root of a domain; or give it to one
build: \`hugo --baseURL https://name.github.io/site/\`.`
    : `They work in a folder of a domain too.`
}

- **Cloudflare:** build command \`hugo\`, output folder \`public\`.
- **GitHub Pages:** Hugo's own guide has the workflow: https://gohugo.io/host-and-deploy/host-on-github-pages/

The site makes no requests to other sites, except embeds you added yourself, which load from
their own sites as in the website export.

## Licence

The texts, pictures and design are yours; GladOffice adds no licence to them. The fonts in
\`static/fonts/\` keep their own licences (the files beside them). Hugo is Apache-2.0-licensed.
`

/**
 * The website folder (`htmlFolder`: path → text or bytes) as a Hugo project's files:
 * `layouts/page-<slug>.html` and `content/<slug>.md` per page file, `layouts/baseof.html`, every
 * other file under `static/`.
 */
export function hugoProject(
  folder: Files,
  name: string,
  blog?: SiteBlog,
  /** the site's title, whose initial the favicon shows when the site has none */
  title = name,
): Files {
  const out: Files = new Map()
  let first: HugoPage | undefined
  let linked: string | undefined
  // the designed pages are all at the root, so a relative address works in a folder too
  const moved = movedPages(blog, '')
  const bands: string[] = []
  placeFiles(folder, blog, {
    band(name, source, css) {
      out.set(`layouts/_partials/site-${name}.html`, bandPartial(source, name, moved))
      if (css) bands.push(css)
    },
    page(slug, source, css) {
      const page = hugoPage(source, slug, css, moved, first)
      first ??= page
      linked ??= page.icon
      out.set(`layouts/${layoutName(slug)}.html`, page.layout)
      out.set(`content/${contentFile(slug)}`, page.content)
    },
    style: (name, css) => out.set(`static/${name === 'tokens.css' ? '' : 'css/'}${name}`, css),
    notes: (text) => out.set('DESIGN.md', text),
    file: (path, data) => out.set(`static/${path}`, data),
  })
  const icon = siteIcon(folder, linked, title)
  if (icon.svg) out.set('static/favicon.svg', icon.svg)
  out.set('layouts/baseof.html', baseLayout(folder, icon.href, blog, bands))
  out.set('hugo.toml', config(title, first?.lang ?? 'en', !!first?.rtl, blog))
  if (blog) for (const [path, data] of hugoBlogFiles(blog)) out.set(path, data)
  out.set('.gitignore', '/public/\n/resources/\n.hugo_build.lock\n')
  out.set('README.md', readme(name, !!blog))
  return out
}
