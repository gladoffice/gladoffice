// SPDX-License-Identifier: Apache-2.0
/**
 * The SVG of a page picture (docs/spec/docs-pdf-export.md, Pages; Sheets' Export PDF): the
 * page's own markup in a foreignObject, styled by its document's stylesheets, which go in
 * once per export. Copying each element's computed style instead (modern-screenshot)
 * read hundreds of properties per element of every page: most of the export's time.
 */

import { blobToDataUrl } from '@gladoffice/platform/base64'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { hiddenStyle } from './words'

const SVG_NS = 'http://www.w3.org/2000/svg'
const XHTML_NS = 'http://www.w3.org/1999/xhtml'

/** What every page picture of one export shares. */
interface PagePictures {
  /**
   * The SVG markup of `copy`, laid out in the holder the context was made for, with the
   * text nodes in `hidden` (read as PDF text) hidden.
   */
  svg(copy: HTMLElement, hidden?: readonly Text[]): Promise<string>
}

/**
 * The page-picture context of an export whose sheet copies hang from `holder`.
 * `fontCss` holds the pictures' @font-face rules (the document's own are left out: an
 * SVG image loads nothing); `fetchUrl` gives a picture's bytes as a data URL, or `''`
 * for one that stays out (no third-party requests).
 */
export function pagePictures(
  holder: HTMLElement,
  fontCss: string,
  fetchUrl: (url: string) => Promise<string>,
): PagePictures {
  const doc = holder.ownerDocument
  const view = doc.defaultView!
  // the copy's inherited values and the app's tokens, as the holder hands them down
  const wrapper = doc.createElementNS(XHTML_NS, 'div')
  wrapper.className = holder.className
  wrapper.setAttribute('style', inheritedStyle(view.getComputedStyle(holder)))
  const lang = doc.documentElement.getAttribute('lang')
  if (lang) wrapper.setAttribute('lang', lang)
  const dir = doc.documentElement.getAttribute('dir')
  if (dir) wrapper.setAttribute('dir', dir)
  const shell = new XMLSerializer().serializeToString(wrapper)
  const open = shell.slice(0, shell.lastIndexOf('</'))
  const fonts = escapeMarkup(fontCss)
  const rules = documentRules(doc)
  const cache = new Map<string, Promise<string>>()
  const inline = (url: string) => {
    let data = cache.get(url)
    if (!data) cache.set(url, (data = fetchUrl(url).catch(() => '')))
    return data
  }
  // pictures are not loaded in this document: only their markup is read
  const inert = doc.implementation.createHTMLDocument('')
  return {
    async svg(copy, hidden = []) {
      const { width, height } = copy.getBoundingClientRect()
      const clone = inert.importNode(copy, true) as HTMLElement
      hideTextIn(copy, clone, hidden)
      copyFormValues(copy, clone)
      await embedResources(clone, doc.baseURI, inline)
      const page = new XMLSerializer().serializeToString(clone)
      const css = escapeMarkup(await embedUrls(pageCss(rules, tokensOf(clone, wrapper)), inline))
      return (
        `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
        `<foreignObject x="0" y="0" width="100%" height="100%">${open}` +
        `<style>${fonts}\n${css}</style>${page}</div></foreignObject></svg>`
      )
    },
  }
}

/**
 * Properties of the holder's box itself, not handed down: the holder is fixed, invisible
 * and as wide as the window, while the picture's wrapper is a plain block at its origin.
 */
const HOLDER_BOX =
  /^(?:position|inset(?:-.+)?|top|right|bottom|left|opacity|z-index|contain(?:-.+)?|display|width|height|inline-size|block-size|pointer-events)$/

/** `computed` as inline style text, without the holder's own box. */
function inheritedStyle(computed: CSSStyleDeclaration): string {
  const out: string[] = []
  for (let i = 0; i < computed.length; i++) {
    const name = computed.item(i)
    if (HOLDER_BOX.test(name)) continue
    const value = computed.getPropertyValue(name)
    if (value !== '') out.push(`${name}:${value}`)
  }
  return out.join(';')
}

/**
 * A rule of the picture's stylesheet: always kept (`keys` null), or kept on a page that
 * has every class, id and element name of one of its `keys`.
 */
interface PictureRule {
  text: string
  keys: Key[] | null
}

/** What the last compound of a selector needs on the page: its element name, classes and ids. */
interface Key {
  tag: string | null
  names: string[]
}

/**
 * The rules of `doc`'s stylesheets for the pictures: @media blocks decided by the
 * editor's window (the picture's own viewport is the page), @import flattened,
 * @font-face left out (the picture carries its own faces).
 */
export function documentRules(doc: Document): PictureRule[] {
  const view = doc.defaultView!
  const matches = (media: MediaList) => !media.mediaText || view.matchMedia(media.mediaText).matches
  const out: PictureRule[] = []
  const always = (text: string) => out.push({ text, keys: null })
  const visit = (rules: CSSRuleList, base: string) => {
    for (const rule of rules) {
      const kind = rule.constructor.name
      if (kind === 'CSSFontFaceRule') continue
      if (kind === 'CSSImportRule') {
        const imported = rule as CSSImportRule
        if (imported.styleSheet && matches(imported.media))
          visit(imported.styleSheet.cssRules, imported.styleSheet.href ?? base)
        continue
      }
      if (kind === 'CSSMediaRule') {
        if (matches((rule as CSSMediaRule).media)) visit((rule as CSSMediaRule).cssRules, base)
        continue
      }
      if (kind === 'CSSStyleRule') {
        const style = rule as CSSStyleRule
        // nested rules may match on their own: kept whole
        const nested = (style as { cssRules?: CSSRuleList }).cssRules?.length
        out.push({
          text: absoluteUrls(rule.cssText, base),
          keys: nested ? null : selectorKeys(style.selectorText),
        })
        continue
      }
      if (!('cssRules' in rule)) {
        always(absoluteUrls(rule.cssText, base))
        continue
      }
      // @layer, @supports, @container: the prelude, then the rules inside it
      const text = rule.cssText
      always(text.slice(0, text.indexOf('{') + 1))
      visit((rule as CSSGroupingRule).cssRules, base)
      always('}')
    }
  }
  const sheets = [...doc.styleSheets, ...(doc.adoptedStyleSheets ?? [])]
  for (const sheet of sheets) {
    if (sheet.disabled || !matches(sheet.media)) continue
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue // another origin's stylesheet: not ours to read
    }
    visit(rules, sheet.href ?? doc.baseURI)
  }
  return out
}

/**
 * What each selector of a list needs on the page: the classes, ids and element name of
 * its last compound, outside any :is(), :not() or attribute test. Null when one of them
 * needs nothing such (it may match anywhere).
 */
export function selectorKeys(selectorText: string): Key[] | null {
  // strings, attribute tests and functional pseudo-classes say nothing certain
  let plain = selectorText.replace(/"[^"]*"|'[^']*'/g, '').replace(/\[[^\]]*\]/g, '')
  for (let before = ''; before !== plain;) {
    before = plain
    plain = plain.replace(/\([^()]*\)/g, '')
  }
  if (/[\\|&]/.test(plain)) return null
  const keys: Key[] = []
  for (const selector of plain.split(',')) {
    const last =
      selector
        .trim()
        .split(/[\s>+~]+/)
        .at(-1) ?? ''
    const tag = /^[a-zA-Z][\w-]*/.exec(last)?.[0]?.toLowerCase() ?? null
    const names = [...last.matchAll(/([.#])(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]! + m[2]!)
    if (!tag && names.length === 0) return null
    keys.push({ tag, names })
  }
  return keys
}

/** The element names, classes (`.name`) and ids (`#name`) of `root`, `extra` and their descendants. */
function tokensOf(root: Element, extra: Element): Set<string> {
  const tokens = new Set<string>()
  for (const element of [extra, root, ...root.querySelectorAll('*')]) {
    tokens.add(element.localName.toLowerCase())
    for (const name of element.classList) tokens.add(`.${name}`)
    if (element.id) tokens.add(`#${element.id}`)
  }
  return tokens
}

/** The stylesheet text of the rules that may match an element with one of `tokens`. */
export function pageCss(rules: readonly PictureRule[], tokens: ReadonlySet<string>): string {
  return rules
    .filter(
      ({ keys }) =>
        !keys ||
        keys.some(
          (key) => (!key.tag || tokens.has(key.tag)) && key.names.every((name) => tokens.has(name)),
        ),
    )
    .map((rule) => rule.text)
    .join('\n')
}

/** CSS text with its relative `url()`s resolved against `base` (a stylesheet's own address). */
function absoluteUrls(css: string, base: string): string {
  if (!css.includes('url(')) return css
  return css.replace(CSS_URL, (whole, _quote: string, quoted?: string, plain?: string) => {
    const url = quoted ?? plain ?? ''
    // `#id` points into the picture itself (a clip path, a mask, a gradient)
    if (url.startsWith('data:') || url.startsWith('#')) return whole
    try {
      return `url("${new URL(url, base).href}")`
    } catch {
      return whole
    }
  })
}

/** CSS text with each `url()` (already absolute) as a data URL, or empty when left out. */
async function embedUrls(css: string, inline: (url: string) => Promise<string>): Promise<string> {
  if (!css.includes('url(')) return css
  const urls = [...css.matchAll(CSS_URL)].map((match) => match[2] ?? match[3] ?? '')
  const data = await Promise.all(
    urls.map((url) => (url.startsWith('data:') || url.startsWith('#') ? url : inline(url))),
  )
  let i = 0
  return css.replace(CSS_URL, () => `url("${data[i++] ?? ''}")`)
}

/**
 * The text nodes of `clone` that copy the nodes `hidden` of `page`, each wrapped in a
 * span that hides it: done in the markup's copy, the laid-out page never changes.
 */
function hideTextIn(page: HTMLElement, clone: HTMLElement, hidden: readonly Text[]): void {
  if (!hidden.length) return
  const wanted = new Set<Node>(hidden)
  const from = page.ownerDocument.createTreeWalker(page, NodeFilter.SHOW_TEXT)
  const to = clone.ownerDocument.createTreeWalker(clone, NodeFilter.SHOW_TEXT)
  const found: [Text, string][] = []
  for (let node = from.nextNode(); node; node = from.nextNode()) {
    const copy = to.nextNode()
    if (copy && wanted.has(node)) found.push([copy as Text, hiddenStyle(node as Text)])
  }
  for (const [node, style] of found) {
    const span = clone.ownerDocument.createElement('span')
    span.setAttribute('style', style)
    node.replaceWith(span)
    span.append(node)
  }
}

/** Form controls keep the values they show (a property, which markup does not carry). */
function copyFormValues(copy: HTMLElement, clone: HTMLElement): void {
  const selector = 'input, textarea, select'
  const from = copy.querySelectorAll<HTMLInputElement>(selector)
  if (!from.length) return
  const to = clone.querySelectorAll(selector)
  from.forEach((control, i) => to[i]?.setAttribute('value', control.value))
}

/** An attribute name XML can carry. */
const PLAIN_ATTRIBUTE = /^[\w:-]+$/
// a quoted one ends at its quote: the drawing in a data URL may hold a url(#id) of its own
const CSS_URL = /url\((?:(['"])(.*?)\1|([^'")]+))\)/g

/**
 * Pictures and CSS urls in `clone` as data URLs (an SVG image loads nothing itself),
 * attributes XML cannot carry dropped.
 */
async function embedResources(
  clone: HTMLElement,
  base: string,
  inline: (url: string) => Promise<string>,
): Promise<void> {
  const absolute = (url: string) => {
    try {
      return new URL(url, base).href
    } catch {
      return url
    }
  }
  const tasks: Promise<void>[] = []
  for (const element of [clone, ...clone.querySelectorAll('*')]) {
    for (const name of element.getAttributeNames())
      if (!PLAIN_ATTRIBUTE.test(name)) element.removeAttribute(name)
    const tag = element.localName
    if (tag === 'img' || tag === 'image') {
      const attribute = tag === 'img' ? 'src' : element.hasAttribute('href') ? 'href' : 'xlink:href'
      const src = element.getAttribute(attribute)
      element.removeAttribute('srcset')
      if (src && !src.startsWith('data:'))
        tasks.push(inline(absolute(src)).then((data) => element.setAttribute(attribute, data)))
    }
    const css = element.getAttribute('style')
    if (css?.includes('url('))
      tasks.push(
        embedUrls(absoluteUrls(css, base), inline).then((embedded) =>
          element.setAttribute('style', embedded),
        ),
      )
  }
  await Promise.all(tasks)
}

/**
 * A picture of our own origin (or a blob: or data: URL) as a data URL; anything else
 * stays out of the page picture: no third-party requests.
 */
export async function ownOriginDataUrl(url: string): Promise<string> {
  const target = new URL(url, document.baseURI)
  if (target.protocol === 'data:') return url
  if (target.protocol !== 'blob:' && target.origin !== location.origin) return ''
  const response = await fetch(target)
  if (!response.ok) return ''
  return await blobToDataUrl(await response.blob())
}
