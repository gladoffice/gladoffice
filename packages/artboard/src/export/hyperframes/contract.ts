// SPDX-License-Identifier: Apache-2.0
// HyperFrames' composition contract on markup (docs/spec/video.md, 5, Contract; checked
// against HyperFrames v0.9.88): nothing that runs, frames or loads on its own, no address
// outside the zip, every data URL a file of the zip. The import (./import.ts) cleans an
// outside composition with the same lists before it lays the page out.

/** elements that run, frame or load something of their own (`<link>` is handled apart) */
const ACTIVE_ELEMENTS =
  'script,noscript,template,iframe,frame,frameset,object,embed,portal,fencedframe,base,meta[http-equiv]'

/** attributes that run script or send something when the page is used */
const isActiveAttribute = (name: string): boolean =>
  name.startsWith('on') || ['srcset', 'action', 'formaction', 'ping'].includes(name)

/** the attributes that hold an address the page loads or follows */
export const ADDRESS_ATTRIBUTES = ['src', 'poster', 'href', 'xlink:href', 'data', 'background']

/** an address with a scheme or a protocol-relative one (`https:`, `//`, `javascript:`, `data:`) */
export const hasScheme = (url: string): boolean => /^\s*(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)

/** a `url()` in CSS: its quoted or bare address in group 1, 2 or 3 */
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]*))\s*\)/gi

/** each `url()` of `css` as `map` gives it (null: `none`) */
export function cssAddresses(css: string, map: (url: string) => string | null): string {
  return css.replace(CSS_URL, (_, a?: string, b?: string, c?: string) => {
    const url = map((a ?? b ?? c ?? '').trim())
    return url === null ? 'none' : `url(${JSON.stringify(url)})`
  })
}

/** `@import` rules taken out of a style sheet, with how many there were */
export function withoutImports(css: string): { css: string; count: number } {
  let count = 0
  const out = css.replace(/@import\b[^;]*;?/gi, () => (count++, ''))
  return { css: out, count }
}

/**
 * Takes out everything active: the elements of `ACTIVE_ELEMENTS`, an SVG `set` or `animate`
 * that changes an address, and every attribute `isActiveAttribute` names
 */
export function stripActive(root: ParentNode): void {
  for (const n of Array.from(root.querySelectorAll(ACTIVE_ELEMENTS))) n.remove()
  for (const n of Array.from(root.querySelectorAll('set,animate')))
    if (/href/i.test(n.getAttribute('attributeName') ?? n.getAttribute('attributename') ?? ''))
      n.remove()
  for (const el of Array.from(root.querySelectorAll('*')))
    for (const attr of Array.from(el.attributes))
      if (isActiveAttribute(attr.name.toLowerCase())) el.removeAttribute(attr.name)
}

/** a file of the zip: relative, inside it (no `..`, no leading `/`) */
const insideZip = (url: string) =>
  !hasScheme(url) && !url.startsWith('/') && !url.split(/[?#]/)[0]!.split('/').includes('..')

/**
 * Our own export's markup kept to the contract, in place: nothing active, no `<link>`, a
 * link's address dropped, every `data:` URL in an address or a CSS `url()` stored as a file
 * (`file` gives its path, null drops it), any other address outside the zip removed
 */
export function keepToContract(root: ParentNode, file: (dataUrl: string) => string | null): void {
  stripActive(root)
  for (const n of Array.from(root.querySelectorAll('link'))) n.remove()
  const address = (url: string): string | null => {
    if (url.startsWith('#')) return url
    if (/^data:/i.test(url)) return file(url)
    return insideZip(url) ? url : null
  }
  const css = (text: string) => cssAddresses(withoutImports(text).css, address)
  for (const style of Array.from(root.querySelectorAll('style')))
    style.textContent = css(style.textContent ?? '')
  for (const el of Array.from(root.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      if (name.startsWith('xmlns')) continue
      if (name === 'style') {
        el.setAttribute(attr.name, css(attr.value))
        continue
      }
      const link = el.localName === 'a' && (name === 'href' || name === 'xlink:href')
      if (ADDRESS_ATTRIBUTES.includes(name)) {
        const url = link ? null : attr.value ? address(attr.value.trim()) : attr.value
        if (url === null) el.removeAttribute(attr.name)
        else if (url !== attr.value) el.setAttribute(attr.name, url)
      } else if (
        /^\s*(?:(?:https?|javascript|vbscript|data|blob|file|ftp):|\/\/)/i.test(attr.value)
      )
        // an address kept for a script (a link's `data-link-url`, an embed's `data-embed-url`)
        el.removeAttribute(attr.name)
    }
  }
}
