// SPDX-License-Identifier: Apache-2.0
// Whether CSS text would make the browser fetch something: the Code & Text preview's inert
// HTML (apps/code/src/inert-html.ts) and Mermaid sources, which draw on the app's page
// (docs/spec/editors/code-text.md, Remote content).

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
export function cssLoads(text: string): boolean {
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
