import type { ArtboardDocument, ElementLink } from '../types'

/** A safe link URL from what someone typed, or null (scripts, data URLs, junk) */
export function normalizeLinkUrl(input: string): string | null {
  const v = input.trim()
  if (!v) return null
  if (/^(https?:\/\/)[^\s]+\.[^\s]+/i.test(v)) return v
  if (/^(mailto|tel):[^\s]+$/i.test(v)) return v
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `mailto:${v}`
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null // any other scheme
  if (/^[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(v)) return `https://${v}`
  return null
}

export type LinkTarget =
  | { kind: 'page'; index: number }
  | { kind: 'url'; url: string }
  | { kind: 'missing' }

/** where a link goes in this document (a deleted target page is `missing`) */
export function linkTarget(
  doc: Pick<ArtboardDocument, 'pages'>,
  link: ElementLink | undefined,
): LinkTarget | null {
  if (!link) return null
  if ('url' in link) return { kind: 'url', url: link.url }
  const index = doc.pages.findIndex((p) => p.id === link.page)
  return index < 0 ? { kind: 'missing' } : { kind: 'page', index }
}
