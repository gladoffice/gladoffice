// SPDX-License-Identifier: Apache-2.0
// A website's posts (docs/spec/template-semantics.md, Semantic websites, Standard pages): an
// `article` page with `post` metadata is a post; the post collection is every such page that
// is not a draft, newest first. Pure: no browser global.
import type { ArtboardDocument, Page } from '../types'
import type { PagePost } from './settings'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const text = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ') : undefined

/** an address of an article: small letters of any script, digits (not alone: `blog/2/` is the
 * list's second page) and hyphens */
export const isPostSlug = (v: string) =>
  /^(?!\d+$)(?!-+$)[\p{L}\p{N}\p{M}-]{1,80}$/u.test(v) && v === v.normalize('NFC').toLowerCase()

/** `raw` as post metadata: each field well-formed or gone; undefined without a valid date */
export function cleanPost(raw: unknown): PagePost | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  if (typeof r.date !== 'string' || !DAY.test(r.date) || Number.isNaN(Date.parse(r.date)))
    return undefined
  const out: PagePost = { date: r.date }
  for (const key of ['author', 'category', 'excerpt'] as const) {
    const v = text(r[key])
    if (v) out[key] = v
  }
  if (Array.isArray(r.tags)) {
    const tags = [...new Set(r.tags.map(text).filter((t): t is string => !!t))]
    if (tags.length) out.tags = tags
  }
  if (r.draft === true) out.draft = true
  if (typeof r.slug === 'string') out.slug = isPostSlug(r.slug) ? r.slug : ''
  return out
}

/** the document's posts: its `article` pages with post metadata, drafts left out, newest first */
export function postsOf(doc: Pick<ArtboardDocument, 'pages'>): (Page & { post: PagePost })[] {
  return doc.pages
    .filter(
      (p): p is Page & { post: PagePost } => p.role === 'article' && !!p.post && !p.post.draft,
    )
    .sort((a, b) => b.post.date.localeCompare(a.post.date, 'en'))
}

/** the categories and the tags the posts name, each in first-seen order */
export function taxonomiesOf(posts: { post: PagePost }[]): {
  categories: string[]
  tags: string[]
} {
  const categories = new Set<string>()
  const tags = new Set<string>()
  for (const { post } of posts) {
    if (post.category) categories.add(post.category)
    for (const t of post.tags ?? []) tags.add(t)
  }
  return { categories: [...categories], tags: [...tags] }
}
