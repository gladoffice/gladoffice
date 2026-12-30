// SPDX-License-Identifier: Apache-2.0
// A website's standard pages (docs/spec/editors/website-app.md, Standard pages): which
// generated pages a document shows, and how to tell them apart. Light and pure: the pages
// themselves are made by `./generate`, loaded only when a switch is on.
import type { ArtboardDocument, Page } from '../types'
import { resolveKind } from '../export/html/kind'

declare module '../types' {
  interface Page {
    /**
     * in memory only, never stored: a generated standard page's path (`article`, `404`,
     * `blog`, `blog/2`, `category/<slug>`, `tag/<slug>`)
     */
    generated?: string
  }
}

/** today as an ISO 8601 day in the local time zone (a new post's date) */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** the generated pages the editor shows, in the order they follow the designed pages */
export type StandardKind = 'article' | '404' | 'blog'

/** the id of the generated page of a kind the editor shows */
export const standardId = (kind: StandardKind) => `standard-${kind}`

/** true for a generated page (in memory only; never in a .glad file) */
export const isGenerated = (page: Pick<Page, 'generated'>) => !!page.generated

/** the kind of a generated page shown in the editor; undefined for any other page */
export function generatedKind(page: Pick<Page, 'generated'>): StandardKind | undefined {
  const kind = page.generated
  return kind === 'article' || kind === '404' || kind === 'blog' ? kind : undefined
}

/**
 * The generated pages `doc` should show: none but for a website; Article and Page not found
 * with Article & text pages, Blog with List pages; a designed page of role `article` (or
 * `archive`) wins over its generated one.
 */
export function wantedStandardPages(doc: ArtboardDocument): StandardKind[] {
  const on = doc.site?.standardPages
  if (!on || resolveKind(doc) !== 'site') return []
  const designed = new Set(doc.pages.filter((p) => !isGenerated(p)).map((p) => p.role))
  const out: StandardKind[] = []
  if (on.article) {
    if (!designed.has('article')) out.push('article')
    if (!designed.has('not-found')) out.push('404')
  }
  if (on.lists && !designed.has('archive')) out.push('blog')
  return out
}

/**
 * An edit from `before` to `next` with the generated pages kept as they were: null when the
 * edit changed nothing but generated pages (refused); else `next` with any generated page it
 * changed or removed put back (a whole-document change leaves them; they are made again).
 */
export function keepGenerated(
  before: ArtboardDocument,
  next: ArtboardDocument,
): ArtboardDocument | null {
  const old = before.pages.filter(isGenerated)
  if (!old.length) return next
  const now = new Map(next.pages.map((p) => [p.id, p]))
  if (old.every((p) => now.get(p.id) === p)) return next
  const designed = (d: ArtboardDocument) => d.pages.filter((p) => !isGenerated(p))
  const [a, b] = [designed(before), designed(next)]
  const otherKeys = new Set([...Object.keys(before), ...Object.keys(next)])
  otherKeys.delete('pages')
  otherKeys.delete('updatedAt')
  const rec = (d: ArtboardDocument) => d as unknown as Record<string, unknown>
  const onlyGenerated =
    a.length === b.length &&
    a.every((p, i) => b[i] === p) &&
    [...otherKeys].every((k) => rec(before)[k] === rec(next)[k])
  if (onlyGenerated) return null
  return { ...next, pages: [...b, ...old] }
}

/**
 * `doc` with the generated pages it no longer wants removed and the rest after its designed
 * pages, in their order (the same object when nothing moves). Wanted pages it lacks are
 * made by the generator and added later (`missingStandardPages`).
 */
export function syncStandard(doc: ArtboardDocument): ArtboardDocument {
  if (!doc.pages.some(isGenerated) && !doc.site?.standardPages) return doc
  const byKind = new Map(doc.pages.map((p) => [p.generated, p]))
  const pages = [
    ...doc.pages.filter((p) => !isGenerated(p)),
    ...wantedStandardPages(doc).flatMap((kind) => byKind.get(kind) ?? []),
  ]
  return pages.length === doc.pages.length && pages.every((p, i) => doc.pages[i] === p)
    ? doc
    : { ...doc, pages }
}

/** the wanted generated pages `doc` does not hold yet */
export function missingStandardPages(doc: ArtboardDocument): StandardKind[] {
  const have = new Set(doc.pages.map((p) => p.generated))
  return wantedStandardPages(doc).filter((kind) => !have.has(kind))
}

/** the document without its generated pages (what `.glad` and every export but HTML hold) */
export function withoutGenerated<T extends Pick<ArtboardDocument, 'pages'>>(doc: T): T {
  return doc.pages.some(isGenerated)
    ? { ...doc, pages: doc.pages.filter((p) => !isGenerated(p)) }
    : doc
}

export function publishedSite(doc: ArtboardDocument): ArtboardDocument {
  const kept = doc.pages.filter((page) => !isGenerated(page) && !page.post?.draft)
  const shown = kept.filter((page) => !page.hidden)
  // as for a deck, a document hidden whole goes out whole
  const pages = shown.length ? shown : kept
  return pages.length === doc.pages.length ? doc : { ...doc, pages }
}
