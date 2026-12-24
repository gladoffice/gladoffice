// SPDX-License-Identifier: Apache-2.0
import { htmlPolicy, trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * HTML from a file made safe to show (docs/spec/viewers.md, Rules): DOMPurify takes out
 * scripts and handlers, a hook takes out every remote reference (pictures, styles, frames,
 * forms; `cid:` pictures become the message's own parts), links open only on a click in
 * a new tab, and the page is shown in a frame whose sandbox runs no script and whose policy
 * loads nothing from outside (`bodyDocument`). Shared with the Notebook viewer.
 */
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import type { Config } from 'dompurify'
import { cidOf, type Attachment } from './message'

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
 * resolved from `parts`. Needs a DOM (DOMPurify). `whole: false` gives
 * the body's content only (a fragment), without styles, to show in a page of our own.
 */
export async function sanitizeHtml(
  html: string,
  parts: Attachment[] = [],
  options: { whole?: boolean } = {},
): Promise<string> {
  const whole = options.whole ?? true
  const { default: createPurify } = await import('dompurify')
  const purify = createPurify(window)
  const cids = new Map(parts.map((part) => [part.contentId?.toLowerCase(), part]))
  purify.addHook('uponSanitizeElement', (node) => {
    if (node.nodeName === 'STYLE' && node.textContent) node.textContent = localCss(node.textContent)
  })
  purify.addHook('uponSanitizeAttribute', (_node, data) => {
    if (data.attrName !== 'src') return
    if (!/^\s*cid:/i.test(data.attrValue)) return
    const id = cidOf(data.attrValue)
    const part = id === undefined ? undefined : cids.get(id)
    data.attrValue = part ? bytesToDataUrl(part.bytes, part.mimeType) : ''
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
    // our one policy, not a new 'dompurify' policy for every instance
    TRUSTED_TYPES_POLICY: htmlPolicy() as Config['TRUSTED_TYPES_POLICY'],
    WHOLE_DOCUMENT: whole,
    FORCE_BODY: true,
    // a fragment shows in the page itself: it may not restyle it, nor take the app's own
    // classes or ids to pass for its controls
    ...(whole ? { ADD_TAGS: ['style'] } : { FORBID_ATTR: ['style', 'class', 'id'] }),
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
      ...(whole ? [] : ['style']),
    ],
  })
}

// The page is a Tab stop itself, with a ring: browsers stop on a frame that only scrolls but
// neither show it nor let the app's CSS see it (docs/spec/accessibility.md, Keyboard)
const FOCUS_CSS =
  'html:focus{outline:0}html:focus-visible::after{content:"";position:fixed;inset:0;' +
  'border:2px solid Highlight;pointer-events:none}'

/**
 * The page a sandboxed frame shows: its own policy loads nothing from outside, runs no
 * script and allows inline styles and data pictures only.
 */
export function bodyDocument(html: string, css = ''): string {
  const policy =
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'"
  return (
    '<!doctype html><html tabindex="0"><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    `<style>${FOCUS_CSS}${css}</style>` +
    html
  )
}

/** the text of an HTML body: blocks and line breaks become new lines */
export function htmlText(html: string): string {
  const marked = html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|table|pre)>/gi, '$&\n')
  const body = new DOMParser().parseFromString(trustedHtml(marked), 'text/html').body
  // after parsing: HTML may leave a cell's or a row's end tag out
  for (const cell of body.querySelectorAll('td, th')) cell.append('\t')
  for (const row of body.querySelectorAll('tr')) row.append('\n')
  const text = body.textContent ?? ''
  return text
    .replace(/[ \t\u00a0]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
