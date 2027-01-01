// SPDX-License-Identifier: Apache-2.0
/**
 * A website's posts and standard pages as the Astro and the Hugo project hold them
 * (docs/spec/editors/website-app.md, Export › Astro project › Standard pages): the posts as
 * Markdown with front matter, the generated pages' texts and the article's CSS, which comes from
 * `articleLayout(roleStyles(doc))`, the one description the editor's generated pages read too.
 */
import type { Framework } from '@gladoffice/platform/github-place'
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
import { BAND_PAGES, otherSchemeCss } from './site-bands'
import { pagesCms } from './pages-cms'
import type { Files } from './site-project'

/** posts per list page (the HTML export's too) */
export const PER_PAGE = 10

/** each category's and tag's address part, by its name (the HTML export's, `taxonomySlugs`) */
type TermSlugs = Record<'category' | 'tag', Record<string, string>>

interface SitePost {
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

export interface SiteBlog {
  posts: SitePost[]
  /** the list, category and tag pages and the feed (List pages on, or posts) */
  lists: boolean
  /** a 404 page (Article & text pages on) */
  notFound: boolean
  /** the texts of the generated pages */
  text: Record<string, unknown> & { lang: string; dir: string; slugs: TermSlugs }
  /** the article layout's */
  css: string
  /** `.pages.yml` for where a project keeps its articles and pictures */
  cms: (framework: Framework, pictures: string) => string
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
const META = new Set(['eyebrow', 'title', 'date', 'author', 'tag', 'nav'])

/**
 * a post page's body as Markdown, by role: heading `##`, subtitle `###`, list items, quote and
 * attribution `>`, a picture with its caption, everything else a paragraph; the header and
 * footer bands, the metadata and hidden elements left out
 */
function postMarkdown(
  page: Page,
  pictures: Map<string, string>,
  url: (href: string) => string | null,
  picture: string | undefined,
  /** the introduction that is in the front matter: a further one is text */
  lead: TextElement | undefined,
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
        if (src && src !== picture) blocks.push(`![${md(el.alt ?? '')}](${src})`)
      }
      if (el.type !== 'text' || el === lead) continue
      if (META.has(el.role ?? '') || el.id.endsWith(':meta-dot')) continue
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

/** the first element with text of a role on the page (`title`, `lead`) */
function firstOf(page: Page, role: string): TextElement | undefined {
  let out: TextElement | undefined
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (out || el.hidden || el.section === 'nav' || el.section === 'footer') continue
      if (el.type === 'group') visit(el.children)
      else if (el.type === 'text' && el.role === role && el.text.trim()) out = el
    }
  }
  visit(page.elements)
  return out
}

/** the website's posts and standard pages for a project; none without them */
export function siteBlog(
  doc: ArtboardDocument,
  folder: Files,
  pageFiles: string[],
  strings: StandardStrings,
  lang: string,
): SiteBlog | undefined {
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
  const files = new Map(doc.pages.map((p, i) => [p.id, pageFiles[i]!]))
  // each post's address is the HTML export's (pageSlugs): blog/<slug>/, but the site's first page,
  // which a post is when the pages before it are hidden, is the home page and no post
  const slugs = new Map<string, string>()
  for (const [id, file] of files) {
    const slug = /^blog\/([^/]+)\/index\.html$/.exec(file)?.[1]
    if (slug) slugs.set(id, slug)
  }
  const posts = postsOf(doc).filter((page) => slugs.has(page.id))
  if (!switches?.article && !switches?.lists && !posts.length) return undefined
  const url = (href: string) => {
    if (!href.startsWith('page:')) return /^(https?:|mailto:|tel:|#)/i.test(href) ? href : null
    const id = href.slice('page:'.length)
    const slug = slugs.get(id)
    return slug ? `/blog/${slug}/` : files.has(id) ? `/${files.get(id)}` : null
  }
  const out: SitePost[] = posts.map((page) => {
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
    const lead = firstOf(page, 'lead')
    return {
      file,
      slug: slugs.get(page.id)!,
      title: firstOf(page, 'title')?.text.trim() ?? page.name ?? '',
      post: page.post,
      ...(lead ? { lead: lead.text.trim() } : {}),
      ...(leadPicture ? { image: leadPicture.src } : {}),
      ...(leadPicture?.alt ? { imageAlt: leadPicture.alt } : {}),
      markdown: postMarkdown(page, pictures, url, leadPicture?.src, lead),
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
    cms: (framework, pictures) => pagesCms(strings, framework, pictures),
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

/** the posts by address part, each as Markdown with its metadata as YAML front matter */
export const postFiles = (blog: SiteBlog): [slug: string, front: string, markdown: string][] =>
  blog.posts.map((p) => {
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
    return [p.slug, front.join('\n'), p.markdown]
  })
