// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { SHOW_STEPS, type ArtboardDocument, type ElementLink, type SlideStep } from '../types'

/** A safe link URL from what someone typed, or null (scripts, data URLs, junk) */
export const normalizeLinkUrl = (input: string): string | null => safeLinkUrl(typedUrl(input))

function typedUrl(input: string): string | null {
  // two addresses in one field
  if (/\S\s+[a-z]+:\/\//i.test(input)) return null
  // the characters no file keeps in an address, as a browser writes them; a space only after
  // the host, else a sentence would read as an address
  const v = input
    .trim()
    .replace(/[<>"]/g, encodeURIComponent)
    .replace(/(?<=^(?:https?:\/\/[^\s/?#]+[/?#]|[^\s/:]+\/).*)\s/gi, '%20')
  if (!v) return null
  if (/^(https?:\/\/)[^\s]+\.[^\s]+/i.test(v)) return v
  if (/^(mailto|tel):[^\s]+$/i.test(v)) return v
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `mailto:${v}`
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null // any other scheme
  if (/^[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(v)) return `https://${v}`
  return null
}

/** A link URL read from a document, or null when it is not a plain web, mail or phone link.
 * Documents come from files, so never trust what they carry (no javascript:, data:, …). */
export function safeLinkUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null
  return /^(https?:\/\/[^\s/]|mailto:|tel:)[^\s<>"]*$/i.test(url) ? url : null
}

type LinkTarget =
  | { kind: 'page'; index: number }
  | { kind: 'url'; url: string }
  | { kind: 'show'; step: SlideStep }
  | { kind: 'missing' }

/** where a link goes in this document (a deleted target page is `missing`) */
export function linkTarget(
  doc: Pick<ArtboardDocument, 'pages'>,
  link: ElementLink | undefined,
): LinkTarget | null {
  if (!link) return null
  if ('url' in link) return { kind: 'url', url: link.url }
  if ('show' in link) return { kind: 'show', step: link.show }
  const index = doc.pages.findIndex((p) => p.id === link.page)
  return index < 0 ? { kind: 'missing' } : { kind: 'page', index }
}

/** a slide step a file or a run names, or null (docs/spec/editors/design-editing.md, Slide links) */
export const slideStep = (value: unknown): SlideStep | null =>
  SHOW_STEPS.includes(value as SlideStep) ? (value as SlideStep) : null

/**
 * Whether a link read from a file is one: a page, a safe address or a slide step (a slide step
 * keeps its step and nothing else; design-editing.md, Slide links)
 */
export function readableLink(link: Record<string, unknown>): boolean {
  if (link.show === undefined)
    return typeof link.page === 'string' || safeLinkUrl(link.url) !== null
  for (const k of Object.keys(link)) if (k !== 'show') delete link[k]
  return slideStep(link.show) !== null
}

/** a text run's `href` as an element link: `page:<id>`, `show:<step>` or a web address */
export function hrefLink(href: string | undefined): ElementLink | undefined {
  if (!href) return undefined
  if (href.startsWith('page:')) return { page: href.slice(5) }
  if (href.startsWith('show:')) {
    const step = slideStep(href.slice(5))
    return step ? { show: step } : undefined
  }
  return { url: href }
}

/** an element link as a text run's `href` */
export const linkHref = (link: ElementLink): string =>
  'page' in link ? `page:${link.page}` : 'show' in link ? `show:${link.show}` : link.url

/**
 * The HTML id of a link's target element (docs/spec/motion.md, 9.11, In-page links): `s-`
 * and its id, characters other than letters, digits, `-` and `_` as `_`.
 */
export const anchorId = (elementId: string) => `s-${elementId.replace(/[^\w-]/g, '_')}`
