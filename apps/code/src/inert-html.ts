// SPDX-License-Identifier: Apache-2.0
// User HTML made inert before a frame shows it (docs/spec/editors.md, Code & Text ›
// Preview; HTML to Word uses it too): nothing in it can make the browser ask another
// origin for anything, whatever CSP the host serves. The frames keep their own CSP as
// a second wall.
import { htmlPolicy } from '@gladoffice/platform/trusted-types'
import DOMPurify, { type Config } from 'dompurify'

export interface InertHtml {
  html: string
  /** whether anything that would have loaded from elsewhere was taken out */
  removed: boolean
}

interface InertOptions {
  /** a whole page (html, head, body) rather than a fragment */
  wholeDocument?: boolean
  addTags?: string[]
  addAttr?: string[]
  /**
   * Links to anywhere but the page itself lose their address (kept in `data-href` and,
   * when the link has none, its tooltip). Even a navigation the sandbox refuses makes
   * WebKit open a connection to the link's host on click. Off for HTML to Word, where
   * links become hyperlinks and nothing is clicked.
   */
  inertLinks?: boolean
}

/** Elements that load or navigate by being there; forms go but keep their fields. */
const LOADERS = ['base', 'link', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet']
const REMOVED = [...LOADERS, 'meta', 'script', 'form', 'portal']

/** Attributes whose value the browser fetches or navigates to. */
const URL_ATTRIBUTES = new Set([
  'action',
  'archive',
  'background',
  'cite',
  'codebase',
  'data',
  'dynsrc',
  'formaction',
  'href',
  'icon',
  'imagesrcset',
  'longdesc',
  'lowsrc',
  'manifest',
  'ping',
  'poster',
  'profile',
  'src',
  'srcset',
  'xlink:href',
])
const INLINE = /^\s*data:/i
const HREF = new Set(['href', 'xlink:href'])

// CSS functions that load, by their unescaped name, and the url() addresses that do not:
// inline data and in-page #ids.
const LOADS = /(?:url|src|image|image-set)$/i
const HARMLESS = /^(?:data:|#)/i
const isName = (c: string | undefined) => c !== undefined && (/[\w-]/.test(c) || c >= '\x80')

/**
 * Whether CSS text calls a function that loads or has an `@import`, read by the CSS tokenizer's rules
 * (css-syntax-3 § 4): the parser hands back custom properties and values with `var()`
 * as written, so `u\72l(`, `\75 rl(` and `u\rl(` are all `url(`. Comments split
 * tokens, strings only mention functions, and anything unexpected inside a `url()` counts
 * as a load.
 */
function loads(text: string): boolean {
  const css = text.replace(/\r\n?|\f/g, '\n').replace(/\0/g, '\uFFFD')
  let i = 0
  const escapes = () => css[i] === '\\' && css[i + 1] !== '\n'
  const escaped = (): string => {
    const hex = /^[\da-f]{1,6}/i.exec(css.slice(++i, i + 6))?.[0]
    if (!hex) {
      const char = String.fromCodePoint(css.codePointAt(i) ?? 0xfffd)
      i += char.length
      return char
    }
    i += hex.length
    if (/[ \t\n]/.test(css[i] ?? '')) i++
    const code = parseInt(hex, 16)
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)
      ? '\uFFFD'
      : String.fromCodePoint(code)
  }
  /** A string's value, or null when a newline ends it early. */
  const string = (quote: string): string | null => {
    let value = ''
    for (i++; i < css.length;) {
      if (css[i] === quote) {
        i++
        return value
      }
      if (css[i] === '\n') return null
      if (css[i] === '\\' && css[i + 1] === '\n') i += 2
      else if (css[i] === '\\') value += escaped()
      else value += css[i++]
    }
    return value
  }
  const name = () => {
    let value = ''
    while (escapes() || isName(css[i])) value += escapes() ? escaped() : css[i++]
    return value
  }
  const space = () => {
    while (/[ \t\n]/.test(css[i] ?? '')) i++
  }
  while (i < css.length) {
    const c = css[i]!
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      i = end < 0 ? css.length : end + 2
    } else if (c === '"' || c === "'") string(c)
    else if (c === '#' || c === '@') {
      // a hash or an at-keyword, never a function; an @import (however escaped) loads
      i++
      if (name().toLowerCase() === 'import' && c === '@') return true
    } else if (isName(c) || escapes()) {
      const word = name()
      if (css[i] !== '(' || !LOADS.test(word)) continue
      i++
      if (word.toLowerCase() !== 'url') return true
      space()
      let address: string | null = ''
      if (css[i] === '"' || css[i] === "'") {
        address = string(css[i]!)
        space()
        if (css[i] !== ')') return true
      } else while (i < css.length && css[i] !== ')') address += escapes() ? escaped() : css[i++]
      i++
      if (address === null || !HARMLESS.test(address)) return true
    } else i++
  }
  return false
}

const parsable = () =>
  typeof CSSStyleSheet !== 'undefined' && typeof CSSStyleSheet.prototype.replaceSync === 'function'

/** Drops the declarations that load; true if any did. */
function cleanDeclarations(style: CSSStyleDeclaration): boolean {
  let removed = false
  for (let i = style.length - 1; i >= 0; i--) {
    const name = style.item(i)
    if (loads(style.getPropertyValue(name))) {
      style.removeProperty(name)
      removed = true
    }
  }
  return removed
}

type RuleParent = { cssRules: CSSRuleList; deleteRule(index: number): void }

/** Cleans every rule, nested ones too; a rule that still names a load goes. */
function cleanRules(parent: RuleParent | CSSKeyframesRule): boolean {
  let removed = false
  for (let i = parent.cssRules.length - 1; i >= 0; i--) {
    const rule = parent.cssRules[i]!
    if ('style' in rule && rule.style instanceof CSSStyleDeclaration)
      removed = cleanDeclarations(rule.style) || removed
    if ('cssRules' in rule) removed = cleanRules(rule as unknown as RuleParent) || removed
    if (!loads(rule.cssText)) continue
    if (parent instanceof CSSKeyframesRule) parent.deleteRule((rule as CSSKeyframeRule).keyText)
    else parent.deleteRule(i)
    removed = true
  }
  return removed
}

/**
 * CSS read by the browser's own parser and written back as it understood it; what it keeps
 * as written, `loads` reads with the tokenizer's rules, so escapes (`u\72l(`) cannot hide
 * a URL either way. `@import`s never make it into a constructed sheet; the text as written
 * is read for them (and for loads in rules the parser dropped) with the same tokenizer.
 * `<` is escaped, so nothing in the text can close its style element.
 */
function inertCss(css: string): { css: string; removed: boolean } {
  if (!parsable()) return { css: '', removed: css.trim() !== '' }
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  const removed = cleanRules(sheet) || loads(css)
  const text = Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n')
  return { css: text.replace(/</g, '\\3c '), removed }
}

/** A style attribute, read the same way. */
function inertDeclarations(declarations: string): { css: string; removed: boolean } {
  if (!parsable()) return { css: '', removed: declarations.trim() !== '' }
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(`*{${declarations}}`)
  const rule = sheet.cssRules[0]
  if (!(rule instanceof CSSStyleRule)) return { css: '', removed: loads(declarations) }
  const removed = cleanDeclarations(rule.style)
  return { css: rule.style.cssText.replace(/</g, '\\3c '), removed }
}

export function inertHtml(html: string, options: InertOptions = {}): InertHtml {
  let removed = false
  const purify = DOMPurify(window)
  purify.addHook('uponSanitizeElement', (node, data) => {
    const tag = data.tagName
    if (
      LOADERS.includes(tag) ||
      (tag === 'meta' && (node as Element).hasAttribute('http-equiv')) ||
      (tag === 'script' && (node as Element).hasAttribute('src'))
    )
      removed = true
    if (tag === 'style' && node.textContent) {
      const css = inertCss(node.textContent)
      node.textContent = css.css
      removed ||= css.removed
    }
  })
  purify.addHook('uponSanitizeAttribute', (node, data) => {
    const name = data.attrName
    const value = data.attrValue
    if (name === 'style') {
      const css = inertDeclarations(value)
      data.attrValue = css.css
      removed ||= css.removed
      return
    }
    let keep: boolean
    if (HREF.has(name) && (node.localName === 'a' || node.localName === 'area')) keep = true
    else if (URL_ATTRIBUTES.has(name))
      // a srcset lists several URLs; the src next to it is enough
      keep =
        !name.endsWith('srcset') &&
        (INLINE.test(value) || (HREF.has(name) && value.trim().startsWith('#')))
    else keep = !loads(value)
    if (keep) return
    data.keepAttr = false
    removed = true
  })
  // An in-page link stays in the frame; others go nowhere, or keep their address unused.
  purify.addHook('afterSanitizeAttributes', (node) => {
    if (node.localName !== 'a' && node.localName !== 'area') return
    const name = node.hasAttribute('href') ? 'href' : 'xlink:href'
    const href = node.getAttribute(name)
    if (href === null) return
    node.removeAttribute('target')
    if (href.trim().startsWith('#') || !options.inertLinks) return
    node.removeAttribute(name)
    node.setAttribute('data-href', href)
    if (!node.hasAttribute('title')) node.setAttribute('title', href)
  })
  const clean = purify.sanitize(html, {
    // our one policy, not a new 'dompurify' policy for every instance
    TRUSTED_TYPES_POLICY: htmlPolicy() as Config['TRUSTED_TYPES_POLICY'],
    WHOLE_DOCUMENT: options.wholeDocument ?? false,
    FORBID_TAGS: REMOVED,
    ADD_TAGS: options.addTags ?? [],
    ADD_ATTR: options.addAttr ?? [],
  })
  return { html: clean, removed }
}
