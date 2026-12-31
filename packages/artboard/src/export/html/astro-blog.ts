// SPDX-License-Identifier: Apache-2.0
/**
 * The Astro project's standard pages (docs/spec/editors/website-app.md, Export › Astro
 * project › Standard pages): the posts as a Markdown collection, the article layout, the
 * paginated post list, category and tag pages, a 404 and an RSS feed, all written by hand for
 * `astro` alone. The article's CSS comes from `articleLayout(roleStyles(doc))`, the one
 * description the editor's generated pages read too.
 */
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type { ArtboardDocument, CanvasElement, Page, TextElement, TextRun } from '../../types'
import type { PagePost } from '../../site/settings'
import { postsOf, taxonomiesOf } from '../../site/posts'
import { taxonomySlugs } from '../../site/standard-export'
import { roleStyles } from '../../site/role-styles'
import { articleLayout, type ArticleLayout } from '../../site/article-layout'
import type { RoleTextStyle } from '../../site/role-styles'
import type { StandardStrings } from '../../site/standard-strings'
import { BREAKPOINTS } from '../../layout/breakpoints'
import { isRtlDocument } from '../../layout/direction'
import { isPlainColor } from '../../text/runs'
import { BAND_PAGES, otherSchemeCss } from './astro-bands'
import { PAGES_CMS, pagesCms } from './pages-cms'

type Files = Map<string, string | Uint8Array>

/** posts per list page (the HTML export's too) */
const PER_PAGE = 10

export interface AstroPost {
  /** the post's page file in the website folder (left out of the designed pages) */
  file: string
  slug: string
  title: string
  post: PagePost
  lead?: string
  /** the lead picture, from the site's root (`/assets/…`) */
  image?: string
  imageAlt?: string
  markdown: string
}

export interface AstroBlog {
  posts: AstroPost[]
  /** the list, category and tag pages and the feed (List pages on, or posts) */
  lists: boolean
  /** a 404 page (Article & text pages on) */
  notFound: boolean
  /** the texts of the generated pages: `src/content/blog.json` */
  text: Record<string, unknown>
  /** `src/styles/article.css` */
  css: string
  /** `.pages.yml` */
  cms: string
  /** the site's address (Website settings), for the feed's links */
  site?: string
  /** the folder's page files of the home page's header and footer bands (`withBands`) */
  header?: string
  footer?: string
}

/** markdown's special characters as text */
const md = (s: string) => s.replace(/([\\`*_[\]<>#|])/g, '\\$1')

/** a paragraph's runs as Markdown: bold, italic and links */
function inline(runs: TextRun[], base: TextElement, url: (href: string) => string | null) {
  return runs
    .map((run) => {
      let out = md(run.text)
      if (!out.trim()) return out
      if (run.italic && !base.italic) out = `*${out}*`
      if ((run.fontWeight ?? base.fontWeight) >= 600 && base.fontWeight < 600) out = `**${out}**`
      const href = run.href && url(run.href)
      return href ? `[${out}](${href})` : out
    })
    .join('')
}

/** a text's paragraphs as Markdown inline text, one per paragraph */
function paragraphs(el: TextElement, url: (href: string) => string | null): string[] {
  const paras = el.paragraphs?.length
    ? el.paragraphs.map((p) => inline(p.runs, el, url))
    : el.text.split('\n').map(md)
  const link = el.link && 'page' in el.link ? url(`page:${el.link.page}`) : null
  return paras
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (link ? `[${p}](${link})` : p))
}

/** roles the article layout draws from the front matter, or that are not the body */
const META = new Set(['eyebrow', 'title', 'date', 'author', 'tag', 'nav', 'lead'])

/**
 * a post page's body as Markdown, by role: heading `##`, subtitle `###`, list items, quote and
 * attribution `>`, a picture with its caption, everything else a paragraph; the header and
 * footer bands, the metadata and hidden elements left out
 */
function postMarkdown(
  page: Page,
  pictures: Map<string, string>,
  url: (href: string) => string | null,
  lead: string | undefined,
): string {
  const blocks: string[] = []
  const article = page.elements.some((el) => el.section === 'article')
  const visit = (els: CanvasElement[], inArticle: boolean) => {
    for (const el of els) {
      if (el.hidden || el.deco || el.section === 'nav' || el.section === 'footer') continue
      const inside = inArticle || el.section === 'article'
      if (el.type === 'group') visit(el.children, inside)
      if (!inside) continue
      if (el.type === 'image') {
        const src = pictures.get(el.id)
        if (src && src !== lead) blocks.push(`![${md(el.alt ?? '')}](${src})`)
      }
      if (el.type !== 'text' || META.has(el.role ?? '') || el.id.endsWith(':meta-dot')) continue
      const paras = paragraphs(el, url)
      if (!paras.length) continue
      if (el.role === 'heading') blocks.push(`## ${paras.join(' ')}`)
      else if (el.role === 'subtitle') blocks.push(`### ${paras.join(' ')}`)
      else if (el.role === 'list') blocks.push(paras.map((p) => `- ${p}`).join('\n'))
      else if (el.role === 'quote') blocks.push(paras.map((p) => `> ${p}`).join('\n>\n'))
      else if (el.role === 'attribution') blocks.push(`> — ${paras.join(' ')}`)
      else if (el.role === 'caption') blocks.push(`*${paras.join(' ')}*`)
      else blocks.push(...paras)
    }
  }
  visit(page.elements, !article)
  // a quote and its attribution are one block quote
  return `${blocks.join('\n\n').replace(/\n\n> — /g, '\n>\n> — ')}\n`
}

/** the first text of a role on the page (`title`, `lead`) */
function textOf(page: Page, role: string): string | undefined {
  let out: string | undefined
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (out || el.hidden || el.section === 'nav' || el.section === 'footer') continue
      if (el.type === 'group') visit(el.children)
      else if (el.type === 'text' && el.role === role) out = el.text.trim() || undefined
    }
  }
  visit(page.elements)
  return out
}

/** the website's posts and standard pages for the Astro project; none without them */
export function astroBlog(
  doc: ArtboardDocument,
  folder: Files,
  pageFiles: string[],
  strings: StandardStrings,
  lang: string,
): AstroBlog | undefined {
  // the band pages (`withBands`) are no pages of the site
  const bands = new Map<string, string>()
  doc.pages.forEach((p, i) => {
    if (p.id === BAND_PAGES.header || p.id === BAND_PAGES.footer) bands.set(p.id, pageFiles[i]!)
  })
  if (bands.size) {
    pageFiles = pageFiles.filter((_, i) => !bands.has(doc.pages[i]!.id))
    doc = { ...doc, pages: doc.pages.filter((p) => !bands.has(p.id)) }
  }
  const switches = doc.site?.standardPages
  const posts = postsOf(doc)
  if (!switches?.article && !switches?.lists && !posts.length) return undefined
  const files = new Map(doc.pages.map((p, i) => [p.id, pageFiles[i]!]))
  // each post's address is the HTML export's (pageSlugs): blog/<slug>/
  const slugs = new Map(
    posts.map((page) => [page.id, /^blog\/([^/]+)\/index\.html$/.exec(files.get(page.id)!)![1]!]),
  )
  const url = (href: string) => {
    if (!href.startsWith('page:')) return /^(https?:|mailto:|tel:|#)/i.test(href) ? href : null
    const id = href.slice('page:'.length)
    const slug = slugs.get(id)
    return slug ? `/blog/${slug}/` : files.has(id) ? `/${files.get(id)}` : null
  }
  const out: AstroPost[] = posts.map((page) => {
    const file = files.get(page.id)!
    // the pictures as the folder wrote them, by element id
    const pictures = new Map<string, string>()
    const html = folder.get(file)
    if (typeof html === 'string') {
      const parsed = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
      for (const img of parsed.querySelectorAll('[data-el-id] img[src^="assets/"]')) {
        const id = img.closest('[data-el-id]')!.getAttribute('data-el-id')!
        if (!pictures.has(id)) pictures.set(id, `/${img.getAttribute('src')}`)
      }
    }
    let leadPicture: { src: string; alt?: string } | undefined
    const findLead = (els: CanvasElement[]) => {
      for (const el of els) {
        if (leadPicture || el.hidden || el.section === 'nav' || el.section === 'footer') continue
        if (el.type === 'group') findLead(el.children)
        else if (el.type === 'image' && el.role === 'picture' && pictures.has(el.id))
          leadPicture = { src: pictures.get(el.id)!, ...(el.alt ? { alt: el.alt } : {}) }
      }
    }
    findLead(page.elements)
    const lead = textOf(page, 'lead')
    return {
      file,
      slug: slugs.get(page.id)!,
      title: textOf(page, 'title') ?? page.name ?? '',
      post: page.post,
      ...(lead ? { lead } : {}),
      ...(leadPicture ? { image: leadPicture.src } : {}),
      ...(leadPicture?.alt ? { imageAlt: leadPicture.alt } : {}),
      markdown: postMarkdown(page, pictures, url, leadPicture?.src),
    }
  })
  const lists = !!switches?.lists || posts.length > 0
  const taxonomies = taxonomiesOf(posts)
  const styles = roleStyles(doc)
  return {
    posts: out,
    lists,
    // a designed page not found (role not-found) is the site's 404.html already
    notFound: !!switches?.article && !doc.pages.some((p) => p.role === 'not-found'),
    text: {
      site: doc.site?.title ?? doc.name,
      lang,
      dir: isRtlDocument(doc) ? 'rtl' : 'ltr',
      lists,
      blog: strings.Blog,
      category: strings['Category: {name}'],
      tag: strings['Tag: {name}'],
      previous: strings['Previous|website post navigation'],
      next: strings['Next|website post navigation'],
      older: strings['Older posts'],
      newer: strings['Newer posts'],
      allPosts: strings['All posts'],
      notFound: strings['Page not found'],
      notFoundText: strings['The page you are looking for is not here.'],
      home: strings['Back to the home page'],
      // the HTML export's category and tag addresses (taxonomySlugs)
      slugs: {
        category: Object.fromEntries(taxonomySlugs(taxonomies.categories)),
        tag: Object.fromEntries(taxonomySlugs(taxonomies.tags)),
      },
    },
    css:
      articleCss(
        articleLayout(styles, doc.width),
        isPlainColor(styles.background) ? styles.background : undefined,
      ) + otherSchemeCss(doc, articleCss),
    cms: pagesCms(strings),
    ...(doc.site?.url ? { site: doc.site.url } : {}),
    ...(bands.has(BAND_PAGES.header) ? { header: bands.get(BAND_PAGES.header)! } : {}),
    ...(bands.has(BAND_PAGES.footer) ? { footer: bands.get(BAND_PAGES.footer)! } : {}),
  }
}

/** a role's text style as CSS declarations */
const textCss = (s: RoleTextStyle) =>
  [
    `font-family:${JSON.stringify(s.fontFamily)},sans-serif`,
    `font-size:${s.fontSize}px`,
    `font-weight:${s.fontWeight}`,
    `line-height:${s.lineHeight}`,
    `letter-spacing:${s.letterSpacing}px`,
    `color:${s.color}`,
    ...(s.italic ? ['font-style:italic'] : []),
    ...(s.textTransform && s.textTransform !== 'none' ? [`text-transform:${s.textTransform}`] : []),
  ].join(';')

/** the article layout as the generated pages' CSS */
export function articleCss(layout: ArticleLayout, background?: string): string {
  const { parts, measure, side, bandPadding, gap, headingGap, picture, button } = layout
  const rules: [string, string][] = [
    ['.standard-page', `min-height:100vh;${background ? `background:${background};` : ''}`],
    [
      '.standard-header',
      `box-sizing:content-box;display:flex;flex-wrap:wrap;gap:${gap}px;justify-content:space-between;max-width:${measure}px;margin:0 auto;padding:${gap}px ${side}px 0;${textCss(parts.nav)}`,
    ],
    ['.standard-header a, .article a', 'color:inherit'],
    [
      '.article',
      `box-sizing:content-box;max-width:${measure}px;margin:0 auto;padding:${bandPadding.t}px ${side}px ${bandPadding.b}px`,
    ],
    ['.article__category', `margin:0 0 ${gap / 2}px;${textCss(parts.category)}`],
    ['.article__title', `margin:0 0 ${gap / 2}px;${textCss(parts.title)}`],
    ['.article__meta', `margin:0 0 ${gap}px;${textCss(parts.meta)}`],
    ['.article__lead', `margin:0 0 ${gap}px;${textCss(parts.lead)}`],
    ['.article__body', textCss(parts.body)],
    [
      '.article__body h2, .post-list h2',
      `margin:${headingGap}px 0 ${gap / 2}px;${textCss(parts.heading)}`,
    ],
    [
      '.article__body h3',
      `margin:${gap}px 0 ${gap / 2}px;${textCss(parts.heading)};font-size:0.8em`,
    ],
    ['.article__body p', `margin:0 0 ${gap}px`],
    [
      '.article__body ul, .article__body ol',
      `margin:0 0 ${gap}px;padding-inline-start:1.4em;${textCss(parts.list)}`,
    ],
    [
      '.article__body blockquote',
      `margin:0 0 ${gap}px;padding-inline-start:${gap}px;border-inline-start:3px solid currentColor;${textCss(parts.quote)}`,
    ],
    ['.article__body blockquote p', 'margin:0'],
    ['.article__body em:only-child', textCss(parts.caption)],
    [
      '.article__body img, .article__picture img, .post-card img',
      `display:block;max-width:100%;height:auto;${picture ? `border-radius:${Math.min(picture.radius, 48)}px;` : ''}${picture?.borderWidth ? `border:${picture.borderWidth}px solid ${picture.borderColor ?? 'currentColor'};` : ''}`,
    ],
    ['.article__picture', `margin:0 0 ${gap}px`],
    [
      '.article__tags',
      `display:flex;flex-wrap:wrap;gap:${gap / 2}px;margin:${gap}px 0;${textCss(parts.tag)}`,
    ],
    [
      '.article__tags a, .article__tags span, .article__button',
      button
        ? `display:inline-block;padding:0.25em 0.75em;border-radius:${Math.min(button.radius, 999)}px;border:${button.borderWidth ?? 1}px solid ${button.borderColor ?? 'currentColor'};text-decoration:none`
        : 'display:inline-block;padding:0.25em 0.75em;border:1px solid currentColor;border-radius:4px;text-decoration:none',
    ],
    [
      '.article__nav',
      `display:flex;flex-wrap:wrap;justify-content:space-between;gap:${gap}px;margin-top:${headingGap}px;${textCss(parts.nav)}`,
    ],
    [
      '.post-list',
      `list-style:none;margin:${gap}px 0 0;padding:0;display:grid;gap:${headingGap}px`,
    ],
    ['.post-card h2', `margin:${gap / 2}px 0`],
    ['.post-card h2 a', 'text-decoration:none'],
    ['.post-card p', `margin:0;${textCss(parts.body)}`],
    ['.post-card .article__meta', `margin:${gap / 2}px 0 0;${textCss(parts.meta)}`],
  ]
  const at = (bp: 'tablet' | 'phone') => {
    const sized: [string, number][] = []
    for (const [part, sel] of [
      ['title', '.article__title'],
      ['heading', '.article__body h2, .post-list h2'],
      ['lead', '.article__lead'],
      ['body', '.article__body, .post-card p'],
    ] as const) {
      const size = parts[part][bp]
      if (size !== undefined) sized.push([sel, size])
    }
    return sized.length
      ? `@media (max-width:${BREAKPOINTS[bp].below - 1}px){${sized.map(([s, v]) => `${s}{font-size:${v}px}`).join('')}}\n`
      : ''
  }
  return `${rules.map(([s, d]) => `${s}{${d}}`).join('\n')}\n${at('tablet')}${at('phone')}`
}

/** a front matter value: JSON's strings are YAML's double-quoted strings */
const yaml = (v: string) => JSON.stringify(v)

const CONTENT_CONFIG = `// The posts: one Markdown file per post in src/content/posts.
import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    author: z.string().optional(),
    category: z.string().optional(),
    tags: z.array(z.string()).default([]),
    excerpt: z.string().optional(),
    lead: z.string().optional(),
    image: z.string().optional(),
    imageAlt: z.string().optional(),
    draft: z.boolean().default(false),
  }),
})

export const collections = { posts }
`

const LIB = `// The posts and the generated pages' texts (src/content/blog.json).
import { getCollection, type CollectionEntry } from 'astro:content'
import text from '../content/blog.json'

export { text }
export type Post = CollectionEntry<'posts'>

/** posts per list page */
export const PER_PAGE = ${PER_PAGE}

/** the published posts, newest first */
export async function posts(): Promise<Post[]> {
  const all = await getCollection('posts', (post) => !post.data.draft)
  return all.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf())
}

/** a category's or tag's address part: the export's (blog.json), else from its name */
export function slug(kind: 'category' | 'tag', name: string): string {
  const own = (text.slugs[kind] as Record<string, string>)[name]
  return (
    own ??
    (name
      .normalize('NFKD')
      .replace(/[\\u0300-\\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) ||
      'item')
  )
}

/** the categories and the tags the posts name, each once, in the order the posts name them */
export function taxonomies(list: Post[]) {
  const categories = [...new Set(list.flatMap((p) => (p.data.category ? [p.data.category] : [])))]
  const tags = [...new Set(list.flatMap((p) => p.data.tags))]
  return { categories, tags }
}

/** a date as ISO day and as the site's language writes it */
export const day = (date: Date) => date.toISOString().slice(0, 10)
export const shown = (date: Date) =>
  new Intl.DateTimeFormat(text.lang, { dateStyle: 'long', timeZone: 'UTC' }).format(date)

/** "Category: {name}" with the name */
export const named = (template: string, name: string) => template.replace('{name}', name)
`

const ARTICLE_LAYOUT = `---
// The generated pages' layout: the site's head and styles, a small header, the article.
import Base from './Base.astro'
import '../styles/article.css'
import { text } from '../lib/blog'
__BAND_IMPORTS__
interface Props {
  title: string
}

const { title } = Astro.props
---

<Base title={\`\${title} · \${text.site}\`} lang={text.lang} dir={text.dir === 'rtl' ? 'rtl' : undefined}>
<Fragment slot="head">
{text.lists && <link rel="alternate" type="application/rss+xml" title={text.site} href="/rss.xml">}
</Fragment>
<div class="standard-page">
__HEADER__
<main class="article" id="main">
<slot />
</main>
__FOOTER__
</div>
</Base>
`

const POST_LIST = `---
// A list of posts: the blog's pages, a category's and a tag's.
import { day, shown, slug, text, type Post } from '../lib/blog'

interface Props {
  title: string
  posts: Post[]
  categories: string[]
  newer?: string
  older?: string
}

const { title, posts, categories, newer, older } = Astro.props
---

<h1 class="article__title">{title}</h1>
{categories.length > 0 && (
<nav class="article__tags" aria-label={text.blog}>
<a href="/blog/">{text.allPosts}</a>
{categories.map((c) => <a href={\`/category/\${slug('category', c)}/\`}>{c}</a>)}
</nav>
)}
<ul class="post-list">
{posts.map((post) => (
<li class="post-card">
{post.data.image && <img src={post.data.image} alt="" loading="lazy">}
<p class="article__meta"><time datetime={day(post.data.date)}>{shown(post.data.date)}</time>{post.data.category && <> · {post.data.category}</>}</p>
<h2><a href={\`/blog/\${post.id}/\`}>{post.data.title}</a></h2>
{(post.data.excerpt ?? post.data.lead) && <p>{post.data.excerpt ?? post.data.lead}</p>}
</li>
))}
</ul>
{(newer || older) && (
<nav class="article__nav">
{newer ? <a rel="prev" href={newer}>{text.newer}</a> : <span />}
{older && <a rel="next" href={older}>{text.older}</a>}
</nav>
)}
`

const POST_PAGE = `---
// A post: its front matter and its Markdown (src/content/posts/<slug>.md).
import { render } from 'astro:content'
import Article from '../../../layouts/Article.astro'
import { day, posts, shown, slug, text } from '../../../lib/blog'

export async function getStaticPaths() {
  const all = await posts()
  return all.map((post, i) => ({
    params: { slug: post.id },
    props: { post, newer: all[i - 1], older: all[i + 1] },
  }))
}

const { post, newer, older } = Astro.props
const { Content } = await render(post)
const { title, date, author, category, tags, lead, image, imageAlt } = post.data
---

<Article title={title}>
<article>
{category && <p class="article__category">{text.lists ? <a href={\`/category/\${slug('category', category)}/\`}>{category}</a> : category}</p>}
<h1 class="article__title">{title}</h1>
<p class="article__meta"><time datetime={day(date)}>{shown(date)}</time>{author && <> · {author}</>}</p>
{lead && <p class="article__lead">{lead}</p>}
{image && <figure class="article__picture"><img src={image} alt={imageAlt ?? ''}></figure>}
<div class="article__body"><Content /></div>
{tags.length > 0 && <p class="article__tags">{tags.map((tag) => (text.lists ? <a href={\`/tag/\${slug('tag', tag)}/\`}>{tag}</a> : <span>{tag}</span>))}</p>}
<nav class="article__nav">
{older ? <a rel="prev" href={\`/blog/\${older.id}/\`}>{text.previous}: {older.data.title}</a> : <span />}
{newer && <a rel="next" href={\`/blog/\${newer.id}/\`}>{text.next}: {newer.data.title}</a>}
</nav>
</article>
</Article>
`

const BLOG_INDEX = `---
// The blog's first page: the newest posts.
import Article from '../../layouts/Article.astro'
import PostList from '../../components/PostList.astro'
import { PER_PAGE, posts, taxonomies, text } from '../../lib/blog'

const all = await posts()
---

<Article title={text.blog}>
<PostList title={text.blog} posts={all.slice(0, PER_PAGE)} categories={taxonomies(all).categories} older={all.length > PER_PAGE ? '/blog/2/' : undefined} />
</Article>
`

const BLOG_PAGE = `---
// The blog's further pages: blog/2/, blog/3/ …
import Article from '../../../layouts/Article.astro'
import PostList from '../../../components/PostList.astro'
import { PER_PAGE, posts, taxonomies, text } from '../../../lib/blog'

export async function getStaticPaths() {
  const all = await posts()
  const count = Math.ceil(all.length / PER_PAGE)
  return Array.from({ length: Math.max(0, count - 1) }, (_, i) => ({ params: { page: String(i + 2) } }))
}

const all = await posts()
const page = Number(Astro.params.page)
const count = Math.ceil(all.length / PER_PAGE)
---

<Article title={text.blog}>
<PostList
  title={text.blog}
  posts={all.slice((page - 1) * PER_PAGE, page * PER_PAGE)}
  categories={taxonomies(all).categories}
  newer={page === 2 ? '/blog/' : \`/blog/\${page - 1}/\`}
  older={page < count ? \`/blog/\${page + 1}/\` : undefined}
/>
</Article>
`

/** a category's or a tag's page */
const taxonomyPage = (kind: 'category' | 'tag') => `---
// A ${kind}'s posts: ${kind}/<${kind}>/.
import Article from '../../../layouts/Article.astro'
import PostList from '../../../components/PostList.astro'
import { named, posts, slug, taxonomies, text } from '../../../lib/blog'

export async function getStaticPaths() {
  const all = await posts()
  return taxonomies(all).${kind === 'category' ? 'categories' : 'tags'}.map((name) => ({
    params: { slug: slug('${kind}', name) },
    props: {
      name,
      list: all.filter((p) => ${kind === 'category' ? 'p.data.category === name' : 'p.data.tags.includes(name)'}),
      categories: taxonomies(all).categories,
    },
  }))
}

const { name, list, categories } = Astro.props
const title = named(text.${kind}, name)
---

<Article title={title}>
<PostList title={title} posts={list} categories={categories} />
</Article>
`

const NOT_FOUND = `---
// The page a static host shows for an address the site does not have.
import Article from '../layouts/Article.astro'
import { text } from '../lib/blog'
---

<Article title={text.notFound}>
<h1 class="article__title">{text.notFound}</h1>
<p class="article__lead">{text.notFoundText}</p>
<p><a class="article__button" href="/">{text.home}</a></p>
</Article>
`

const RSS = `// The posts as an RSS feed (/rss.xml). Set \`site\` in astro.config.mjs for full addresses.
import type { APIContext } from 'astro'
import { posts, text } from '../lib/blog'

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export async function GET(context: APIContext) {
  const base = context.site ?? new URL('http://localhost:4321/')
  const items = (await posts()).map((post) => {
    const link = escape(new URL(\`blog/\${post.id}/\`, base).href)
    const about = post.data.excerpt ?? post.data.lead
    return \`<item><title>\${escape(post.data.title)}</title><link>\${link}</link><guid>\${link}</guid><pubDate>\${post.data.date.toUTCString()}</pubDate>\${about ? \`<description>\${escape(about)}</description>\` : ''}</item>\`
  })
  const xml = \`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>\${escape(text.site)}</title><link>\${escape(base.href)}</link><description>\${escape(text.site)}</description><language>\${text.lang}</language>\${items.join('')}</channel></rss>
\`
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } })
}
`

/** the project's files for `blog`: collection, posts, layout, routes, styles and texts */
export function blogFiles(blog: AstroBlog): Files {
  const out: Files = new Map()
  out.set('src/content.config.ts', CONTENT_CONFIG)
  out.set('src/lib/blog.ts', LIB)
  out.set('src/content/blog.json', `${JSON.stringify(blog.text, null, 2)}\n`)
  out.set('src/styles/article.css', blog.css)
  out.set(PAGES_CMS, blog.cms)
  // the site's own header and footer where the home page has them, else a small header
  out.set(
    'src/layouts/Article.astro',
    ARTICLE_LAYOUT.replace(
      '__BAND_IMPORTS__',
      (blog.header ? "import SiteHeader from '../components/SiteHeader.astro'\n" : '') +
        (blog.footer ? "import SiteFooter from '../components/SiteFooter.astro'\n" : ''),
    )
      .replace(
        '__HEADER__',
        blog.header
          ? '<SiteHeader />'
          : '<header class="standard-header">\n<a href="/">{text.site}</a>\n{text.lists && <a href="/blog/">{text.blog}</a>}\n</header>',
      )
      .replace('__FOOTER__', blog.footer ? '<SiteFooter />' : ''),
  )
  // a rest parameter: someone may put an article into a folder in the repository
  out.set('src/pages/blog/[...slug]/index.astro', POST_PAGE)
  for (const p of blog.posts) {
    const { date, author, category, tags, excerpt } = p.post
    const front = [
      `title: ${yaml(p.title)}`,
      `date: ${date}`,
      ...(author ? [`author: ${yaml(author)}`] : []),
      ...(category ? [`category: ${yaml(category)}`] : []),
      ...(tags?.length ? [`tags: [${tags.map(yaml).join(', ')}]`] : []),
      ...(excerpt ? [`excerpt: ${yaml(excerpt)}`] : []),
      ...(p.lead ? [`lead: ${yaml(p.lead)}`] : []),
      ...(p.image ? [`image: ${yaml(p.image)}`] : []),
      ...(p.imageAlt ? [`imageAlt: ${yaml(p.imageAlt)}`] : []),
    ]
    out.set(`src/content/posts/${p.slug}.md`, `---\n${front.join('\n')}\n---\n\n${p.markdown}`)
  }
  if (blog.lists) {
    out.set('src/components/PostList.astro', POST_LIST)
    out.set('src/pages/blog/index.astro', BLOG_INDEX)
    out.set('src/pages/blog/[page]/index.astro', BLOG_PAGE)
    out.set('src/pages/category/[slug]/index.astro', taxonomyPage('category'))
    out.set('src/pages/tag/[slug]/index.astro', taxonomyPage('tag'))
    out.set('src/pages/rss.xml.ts', RSS)
  }
  if (blog.notFound) out.set('src/pages/404.astro', NOT_FOUND)
  return out
}
