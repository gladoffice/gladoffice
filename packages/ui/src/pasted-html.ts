// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * Pasted HTML that asks no other site for anything (docs/spec/docs-native-clipboard.md,
 * Remote pictures and Text fields), whatever CSP the host serves. Shared by Docs and
 * Sheets; the Code & Text preview has its own, stricter pass (apps/code/src/inert-html.ts)
 * because it shows the HTML itself rather than converting it.
 */

export interface PastedHtml {
  html: string
  /** pictures that became links */
  linked: number
}

/** An `@import` statement, its address quoted or in `url()`. */
const IMPORT = /@import\s*(?:url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)|"[^"]*"|'[^']*')[^;]*;?/gi
/** What is left that could still import: an `@import` the pattern missed, or an at-rule
 *  name spelled with escapes (`@\69mport`). */
const STILL_IMPORTS = /@import|@[\w-]*\\/i

/** The address of a picture on another site, or null for inline, ours or relative ones. */
function remoteAddress(value: string | null | undefined, origin: string): string | null {
  const text = value?.trim()
  if (!text) return null
  let url: URL
  try {
    url = new URL(text, origin)
  } catch {
    return null
  }
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin
    ? url.href
    : null
}

/** The first address of a `srcset`. */
const firstCandidate = (srcset: string | null) => srcset?.trim().split(/\s+/)[0]?.replace(/,$/, '')

/** A picture's file name, or its site when the address names none. */
function fileName(address: string): string {
  const url = new URL(address)
  const last = url.pathname.split('/').filter(Boolean).pop() ?? ''
  try {
    return decodeURIComponent(last) || url.host
  } catch {
    return last || url.host
  }
}

/**
 * Pictures from other sites become links to them, named by their alternative text or
 * file name; a decorative one (`alt=""`) goes, and one inside a link becomes its text.
 * `@import`s leave style elements. Anything else, and HTML with nothing to change, comes
 * back as it was.
 */
export function linkRemotePictures(
  html: string,
  origin: string = globalThis.location?.origin ?? '',
): PastedHtml {
  if (!/<img\b|@import|@[\w-]*\\/i.test(html)) return { html, linked: 0 }
  const doc = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  let changed = false
  let linked = 0
  for (const style of Array.from(doc.querySelectorAll('style'))) {
    const css = style.textContent ?? ''
    const kept = css.replace(IMPORT, '')
    const next = STILL_IMPORTS.test(kept) ? '' : kept
    if (next === css) continue
    style.textContent = next
    changed = true
  }
  for (const img of Array.from(doc.querySelectorAll('img'))) {
    const src = img.getAttribute('src')
    const address = src?.trim()
      ? remoteAddress(src, origin)
      : remoteAddress(firstCandidate(img.getAttribute('srcset')), origin)
    if (!address) continue
    changed = true
    const alt = img.getAttribute('alt')
    if (alt !== null && !alt.trim()) {
      img.remove()
      continue
    }
    const name = alt?.trim() || fileName(address)
    linked++
    if (img.closest('a[href]')) {
      img.replaceWith(name)
      continue
    }
    const link = doc.createElement('a')
    link.setAttribute('href', address)
    link.textContent = name
    img.replaceWith(link)
  }
  return changed ? { html: doc.documentElement.outerHTML, linked } : { html, linked: 0 }
}

/**
 * A paste handler for a `contenteditable` field that holds text: it takes the clipboard's
 * plain text only, so the browser's own paste never puts HTML (pictures, styles) into the
 * live page.
 */
export function pastePlainText(event: ClipboardEvent): void {
  if (event.defaultPrevented) return
  event.preventDefault()
  const text = (event.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n')
  if (!text) return
  const target = event.target as Node | null
  const doc = target?.ownerDocument ?? document
  // execCommand keeps the field's own undo and fires `input`
  if (typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, text)) return
  const selection = doc.getSelection()
  if (!selection?.rangeCount) return
  const range = selection.getRangeAt(0)
  range.deleteContents()
  const node = doc.createTextNode(text)
  range.insertNode(node)
  range.setStartAfter(node)
  range.collapse(true)
  selection.removeAllRanges()
  selection.addRange(range)
  target?.dispatchEvent(new Event('input', { bubbles: true }))
}
