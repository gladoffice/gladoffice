// SPDX-License-Identifier: Apache-2.0
/**
 * The Astro project's standard pages (docs/spec/editors/website-app.md, Export › Astro
 * project › Standard pages): the posts as a Markdown collection, the article layout, the
 * paginated post list, category and tag pages, a 404 and an RSS feed, all written by hand for
 * `astro` alone.
 */
import { articlePath } from '@gladoffice/platform/github-place'
import { PAGES_CMS } from './pages-cms'
import { PER_PAGE, postFiles, type SiteBlog } from './site-blog'
import type { Files } from './site-project'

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
export function blogFiles(blog: SiteBlog): Files {
  const out: Files = new Map()
  out.set('src/content.config.ts', CONTENT_CONFIG)
  out.set('src/lib/blog.ts', LIB)
  out.set('src/content/blog.json', `${JSON.stringify(blog.text, null, 2)}\n`)
  out.set('src/styles/article.css', blog.css)
  out.set(PAGES_CMS, blog.cms('astro', 'public/assets'))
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
  for (const [slug, front, markdown] of postFiles(blog))
    out.set(articlePath('astro', `${slug}.md`), `---\n${front}\n---\n\n${markdown}`)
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
