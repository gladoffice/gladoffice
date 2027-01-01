// SPDX-License-Identifier: Apache-2.0
// An article's address, kept in its page's `post.slug` from the first export on (docs/spec/
// editors/website-app.md, Posts): never made from the page order again, as the repository the
// site is published to keeps the article under that name.
import { pageSlugs, postSlug, reservedName, uniqueSlug } from '../export/html/assets'
import type { ArtboardDocument, Page } from '../types'
import { forEachElement } from '../utils/pages'
import { publishedSite } from './standard'

/** a title as a file name and address of its own letters: Latin accents dropped, in small letters */
export function postName(title: string): string {
  const words = title
    .normalize('NFKD')
    .replace(/([a-z])[\u0300-\u036f]+/gi, '$1')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
  const name = [...words]
    .slice(0, 48)
    .join('')
    .replace(/^-+|-+$/g, '')
  return postSlug(reservedName(name))
}

function titleOf(page: Page): string {
  let title = ''
  forEachElement(page, (el) => {
    if (el.type === 'text' && el.role === 'title') title ||= el.text.trim()
  })
  return title || page.name || ''
}

/** the addresses of the articles that go out and have none yet, by page id */
export function postNames(doc: ArtboardDocument): Map<string, string> {
  const names = new Map<string, string>()
  const taken = new Set<string>()
  const fresh = new Set<string>()
  for (const { id, role, post } of doc.pages) {
    if (role !== 'article' || !post || post.slug === undefined) continue
    // two of one name come from outside, such as a merge: the first has it
    if (!post.slug || taken.has(post.slug)) fresh.add(id)
    else taken.add(post.slug)
  }
  const { pages } = publishedSite(doc)
  // a document from before the field: the addresses its site has now
  const before = pageSlugs(
    { pages: pages.map((page) => (fresh.has(page.id) ? { ...page, role: undefined } : page)) },
    { site: true },
  )
  pages.forEach(({ id, post, role }, i) => {
    const name = /^blog\/([^/]+)\/index$/.exec(before[i]!)?.[1]
    if (name && role === 'article' && post && !post.slug) names.set(id, uniqueSlug(name, taken))
  })
  pages.forEach((page, i) => {
    if (i === 0 || !fresh.has(page.id)) return
    const name = postName(titleOf(page))
    const part = page.id
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 6)
    names.set(
      page.id,
      uniqueSlug(name && !taken.has(name) ? name : `${name || 'article'}-${part || 'new'}`, taken),
    )
  })
  return names
}

/** `doc` with `names` in its articles */
export function setPostNames(doc: Pick<ArtboardDocument, 'pages'>, names: Map<string, string>) {
  for (const { id, post } of doc.pages) {
    const name = names.get(id)
    if (post && name) post.slug = name
  }
}

/** `doc` as it goes out: every article has its address */
export function namedPosts(doc: ArtboardDocument): ArtboardDocument {
  const names = postNames(doc)
  if (!names.size) return doc
  const pages = doc.pages.map((page) =>
    page.post && names.has(page.id) ? { ...page, post: { ...page.post } } : page,
  )
  setPostNames({ pages }, names)
  return { ...doc, pages }
}
