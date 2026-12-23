// SPDX-License-Identifier: Apache-2.0
/** The parts of a foliate-js book object this package uses (the reader is untyped JS). */

export interface FoliateTocItem {
  label?: unknown
  href?: string
  subitems?: FoliateTocItem[]
}

export interface FoliateSection {
  id?: unknown
  load?(): Promise<string> | string
  createDocument?(): Promise<Document>
  resolveHref?(href: string): string
  linear?: string
}

export interface FoliateBook {
  metadata?: Record<string, unknown>
  sections?: FoliateSection[]
  toc?: FoliateTocItem[]
  rendition?: { layout?: string }
  dir?: string
  getCover?(): Promise<Blob | null | undefined> | Blob | null | undefined
  resolveHref?(
    href: string,
  ):
    | { index: number; anchor?(doc: Document): Element | number | null }
    | null
    | undefined
    | Promise<{ index: number; anchor?(doc: Document): Element | number | null } | null | undefined>
  isExternal?(href: string): boolean
  destroy?(): void
  /** where foliate-js offers each resource for rewriting before it becomes a blob URL */
  transformTarget?: EventTarget
}

/** the types foliate-js tells a CBZ and an FB2 by (it reads names case-sensitively) */
const TYPES: Record<string, string> = {
  cbz: 'application/vnd.comicbook+zip',
  fb2: 'application/x-fictionbook+xml',
}

/**
 * a page's frames, objects and embeds, namespace-prefixed (`<h:iframe>`) or not: renamed, so
 * they load nothing and stay well formed
 */
const FRAME_TAG = /<(\/?)([\w.-]+:)?(iframe|frame|frameset|object|embed|portal)\b/gi
/** and a policy of its own that refuses them, on top of the one the page inherits */
const framePolicy = (prefix: string) =>
  `<${prefix}meta http-equiv="Content-Security-Policy" content="frame-src 'none'; child-src 'none'; object-src 'none'"/>`
const PAGE_TYPES = new Set(['application/xhtml+xml', 'text/html', 'image/svg+xml'])

/**
 * A book page that loads no frame (docs/spec/viewers.md, E-book; architecture.md, Outside
 * content): a chapter's `<iframe src="https://…">` would otherwise load when it opens.
 */
export function withoutFrames(page: string, type: string): string {
  const renamed = page.replace(FRAME_TAG, '<$1$2gladoffice-blocked-$3')
  if (type === 'image/svg+xml') return renamed
  // the policy takes the head's prefix: unprefixed in a prefixed page it would be no XHTML meta
  const head = /<([\w.-]+:)?head\b[^>]*>/i.exec(renamed)
  if (head) return renamed.replace(head[0], `${head[0]}${framePolicy(head[1] ?? '')}`)
  const html = /<([\w.-]+:)?html\b[^>]*>/i.exec(renamed)
  if (!html) return renamed
  const p = html[1] ?? ''
  return renamed.replace(html[0], `${html[0]}<${p}head>${framePolicy(p)}</${p}head>`)
}

const STYLESHEET_REL = /^["']?\s*(alternate\s+)?stylesheet\s*["']?$/i

/**
 * A book page whose `<link>`s are stylesheets only: `dns-prefetch` looks a host up and
 * `preconnect` connects to it, which no policy and no request guard stops (docs/spec/viewers.md,
 * E-book).
 */
export const withoutHints = (page: string): string =>
  // a quoted value may hold a `>`; the second form is for a tag with a stray quote
  page.replace(/<([^\s<>/:]+:)?link\b(?:(?:[^>"']|"[^"]*"|'[^']*')*|[^>]*)>/gi, (tag) => {
    const rels = [...tag.matchAll(/\brel\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi)]
    return rels.every(([, rel]) => STYLESHEET_REL.test(rel!))
      ? tag
      : tag.replace(/\brel(?=\s*=)/gi, 'data-rel')
  })

/** foliate-js's `makeBook`, loaded on use; `BOOK.CBZ` is a comic as `book.cbz` is */
export async function makeBook(file: File): Promise<FoliateBook> {
  const { makeBook } = (await import('./vendor/foliate-js/view.js')) as unknown as {
    makeBook(file: File): Promise<FoliateBook>
  }
  const type = TYPES[/\.(\w+)$/.exec(file.name)?.[1]?.toLowerCase() ?? '']
  const book = await makeBook(
    type && type !== file.type ? new File([file], file.name, { type }) : file,
  )
  book.transformTarget?.addEventListener('data', (event) => {
    const detail = (event as CustomEvent<{ data: unknown; type: unknown }>).detail
    const data = detail.data
    detail.data = Promise.all([data, detail.type]).then(([text, kind]) =>
      typeof text === 'string' && PAGE_TYPES.has(String(kind))
        ? withoutHints(withoutFrames(text, String(kind)))
        : text,
    )
  })
  return book
}
