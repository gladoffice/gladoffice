// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * Sanitiser for the HTML `marked` produced from a plain-text Markdown paste.
 *
 * `marked` is a converter, not a sanitiser: it copies link targets and raw
 * inline HTML through untouched, so whatever the clipboard carried becomes
 * markup. A `script-src` policy without 'unsafe-inline' blocks inline event
 * handlers and `javascript:` navigations alike, but only where the page is
 * served with that policy (not every host or preview is), and the target is
 * also stored in the document model and written back out to .docx. The
 * converted HTML is therefore cleaned here, before it reaches the ProseMirror
 * node view, so every consumer of the paste path shares one gate.
 *
 * URL-bearing attributes go through `safeLinkHref`, the link allowlist every
 * other entry point applies (http, https, mailto, internal bookmarks): a
 * target this app would refuse to open is never stored in the first place.
 */
import { safeLinkHref } from './link-actions'

/**
 * Elements that execute, embed a foreign document, or take over URL
 * resolution. Dropped with their subtree: their content is not prose the
 * author pasted. Anything else (`h1`, `table`, `input[type=checkbox]`, ...)
 * stays, so the conversion still reproduces the Markdown structure.
 */
const DROPPED_TAGS = [
  'applet',
  'base',
  'embed',
  'form',
  'frame',
  'frameset',
  'iframe',
  'link',
  'math',
  'meta',
  'noscript',
  'object',
  'script',
  'style',
  'svg',
  'template',
]

/**
 * Attributes that carry a URL. Checking the element is not enough: the same
 * scheme hole opens through `src`, `action` and `poster` as through `href`.
 */
const URL_ATTRIBUTES = new Set([
  'action',
  'background',
  'cite',
  'data',
  'formaction',
  'href',
  'longdesc',
  'ping',
  'poster',
  'src',
  'xlink:href',
])

/// Attributes that execute or load a document inline whatever their value.
const DROPPED_ATTRIBUTES = new Set(['srcdoc'])

/** picture addresses pmDocToSavePlan can rebuild into the docx (see imageFromProtectedAttrs) */
export const PERSISTABLE_IMAGE_URL = /^data:image\/(?:png|jpeg|gif);base64,/

function cleanAttributes(el: Element): void {
  for (const { name, value } of Array.from(el.attributes)) {
    const attr = name.toLowerCase()
    // an inline handler is the one thing CSP would have covered; drop it here
    // so the markup is safe for any consumer, not just this editor
    if (DROPPED_ATTRIBUTES.has(attr) || attr.startsWith('on')) {
      el.removeAttribute(name)
      continue
    }
    if (!URL_ATTRIBUTES.has(attr)) continue
    if (safeLinkHref(value)) continue
    // a picture carried in the Markdown itself: the formats the document saves
    if (attr === 'src' && el.localName === 'img' && PERSISTABLE_IMAGE_URL.test(value.trim())) {
      el.setAttribute('data-inline-image', '1')
      continue
    }
    el.removeAttribute(name)
  }
  for (const child of Array.from(el.children)) cleanAttributes(child)
}

/**
 * The input with executable markup and unsafe link targets removed. A target
 * that is not allowed is dropped as an attribute rather than as the link, so
 * the pasted text stays in the document and only the destination is lost.
 */
export function sanitizeMarkdownHtml(html: string): string {
  const body = new DOMParser().parseFromString(trustedHtml(html), 'text/html').body
  for (const el of Array.from(body.querySelectorAll(DROPPED_TAGS.join(',')))) el.remove()
  for (const el of Array.from(body.querySelectorAll('*'))) cleanAttributes(el)
  // Markdown has no way to ask for lines, which every reader draws
  for (const table of Array.from(body.querySelectorAll('table'))) table.setAttribute('border', '1')
  return body.innerHTML
}
