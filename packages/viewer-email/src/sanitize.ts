// SPDX-License-Identifier: Apache-2.0
/**
 * HTML from a file made safe to show (docs/spec/viewers.md, Rules): DOMPurify takes out
 * scripts and handlers, a hook takes out every remote reference (pictures, styles, frames,
 * forms; `cid:` pictures become the message's own parts), links open only on a click in
 * a new tab, and the page is shown in a frame whose sandbox runs no script and whose policy
 * loads nothing from outside (`bodyDocument`). Shared with the Notebook viewer.
 */
import type { Attachment } from './message'
import { binaryString } from './message'

/** a part's bytes as a data URL */
export function dataUrl(mimeType: string, bytes: Uint8Array): string {
  return `data:${mimeType};base64,${btoa(binaryString(bytes))}`
}

const LOCAL = /^\s*(data:|#)/i
const SAFE_LINK = /^\s*(https?:|mailto:|#)/i
const DROP = [
  'srcset',
  'background',
  'poster',
  'lowsrc',
  'dynsrc',
  'longdesc',
  'action',
  'formaction',
  'ping',
  'xlink:href',
  'data',
  'codebase',
  'cite',
]

/** `url(...)` in CSS pointing anywhere but a data URL, and `@import`, taken out */
export function localCss(css: string): string {
  return css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*(['"]?)(?!data:)[^)]*\1\s*\)/gi, 'none')
    .replace(/image-set\([^)]*\)/gi, 'none')
}

/**
 * Sanitized HTML for a sandboxed frame: no scripts, no remote references; `cid:` pictures
 * resolved from `parts`. Needs a DOM (DOMPurify).
 */
export async function sanitizeHtml(html: string, parts: Attachment[] = []): Promise<string> {
  const { default: createPurify } = await import('dompurify')
  const purify = createPurify(window)
  const cids = new Map(parts.map((part) => [part.contentId?.toLowerCase(), part]))
  purify.addHook('uponSanitizeElement', (node) => {
    if (node.nodeName === 'STYLE' && node.textContent) node.textContent = localCss(node.textContent)
  })
  purify.addHook('uponSanitizeAttribute', (_node, data) => {
    if (data.attrName !== 'src') return
    const cid = /^\s*cid:(.*)$/i.exec(data.attrValue)
    if (cid) {
      const part = cids.get(decodeURIComponent(cid[1]!.trim()).replace(/^<|>$/g, '').toLowerCase())
      data.attrValue = part ? dataUrl(part.mimeType, part.bytes) : ''
    }
  })
  purify.addHook('afterSanitizeAttributes', (node) => {
    const element = node as Element
    if (!element.getAttribute) return
    for (const name of DROP) element.removeAttribute(name)
    const src = element.getAttribute('src')
    if (src !== null && !LOCAL.test(src)) element.removeAttribute('src')
    const href = element.getAttribute('href')
    if (href !== null) {
      if (element.nodeName === 'A' || element.nodeName === 'AREA') {
        if (SAFE_LINK.test(href)) {
          element.setAttribute('target', '_blank')
          element.setAttribute('rel', 'noopener noreferrer')
        } else element.removeAttribute('href')
      } else if (!LOCAL.test(href)) element.removeAttribute('href')
    }
    const style = element.getAttribute('style')
    if (style !== null) element.setAttribute('style', localCss(style))
  })
  return purify.sanitize(html, {
    WHOLE_DOCUMENT: true,
    FORCE_BODY: true,
    ADD_TAGS: ['style'],
    ADD_ATTR: ['target'],
    FORBID_TAGS: [
      'base',
      'link',
      'meta',
      'iframe',
      'frame',
      'frameset',
      'object',
      'embed',
      'form',
      'input',
      'button',
      'select',
      'textarea',
      'audio',
      'video',
      'source',
      'track',
    ],
  })
}

/**
 * The page a sandboxed frame shows: its own policy loads nothing from outside, runs no
 * script and allows inline styles and data pictures only.
 */
export function bodyDocument(html: string, css = ''): string {
  const policy =
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'"
  return (
    '<!doctype html><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    (css ? `<style>${css}</style>` : '') +
    html
  )
}
