// SPDX-License-Identifier: Apache-2.0
// A text field → safe HTML (docs/spec/knowledge-site.md, Text): `**bold**`, `` `code` `` and
// `[label](target)`, nothing else; every other character is text. A target is a page id
// (resolved by the caller), a path of the main site (`/privacy`, `/#/install`) or an `https://` address,
// which opens in a new tab.

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

interface TextOptions {
  /** a page id's address, or undefined to show the label as plain text (a missing page) */
  page: (id: string) => string | undefined
}

export class TextError extends Error {}

/** the kind of a link target */
export function targetKind(target: string): 'external' | 'site' | 'page' | undefined {
  if (/^https:\/\/[^\s"<>]+$/.test(target)) return 'external'
  // a main-site path, or an app route of the main site (`/#/install`)
  if (/^\/[a-z0-9/_.-]*(?:#[a-z0-9/_-]*)?$/i.test(target)) return 'site'
  if (/^[a-z]+(?:\/[a-z0-9-]+)?$/.test(target)) return 'page'
  return undefined
}

/** every link target in a text field */
export const linkTargets = (text: string) =>
  [...text.matchAll(/\[(?:[^\]]*)\]\(([^)\s]*)\)/g)].map((m) => m[1]!)

export function renderText(text: string, options: TextOptions): string {
  let i = 0
  const parse = (until: string | undefined, inLink: boolean): string => {
    let out = ''
    while (i < text.length) {
      if (until && text.startsWith(until, i)) {
        i += until.length
        return out
      }
      const ch = text[i]!
      if (ch === '`') {
        const end = text.indexOf('`', i + 1)
        if (end < 0) throw new TextError(`an unclosed \` in "${text}"`)
        out += `<code>${escapeHtml(text.slice(i + 1, end))}</code>`
        i = end + 1
      } else if (text.startsWith('**', i)) {
        i += 2
        out += `<b>${parse('**', inLink)}</b>`
      } else if (ch === '[' && !inLink) {
        const close = text.indexOf('](', i)
        const end = close < 0 ? -1 : text.indexOf(')', close)
        if (close < 0 || end < 0) {
          out += escapeHtml(ch)
          i++
          continue
        }
        const target = text.slice(close + 2, end)
        i++
        const label = parse('](', true)
        i = end + 1
        const kind = targetKind(target)
        if (!kind) throw new TextError(`"${target}" is not a page id, a site path or an https address`)
        if (kind === 'external')
          out += `<a href="${escapeHtml(target)}" target="_blank" rel="noopener noreferrer">${label}</a>`
        else if (kind === 'site') out += `<a href="${escapeHtml(target)}">${label}</a>`
        else {
          const href = options.page(target)
          out += href === undefined ? label : `<a href="${escapeHtml(href)}">${label}</a>`
        }
      } else {
        out += escapeHtml(ch)
        i++
      }
    }
    if (until) throw new TextError(`an unclosed ${until === '**' ? '**' : '['} in "${text}"`)
    return out
  }
  return parse(undefined, false)
}

/** the text with its marks removed: for titles, JSON-LD and the template's short lines */
export const plainText = (text: string) =>
  text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/`([^`]*)`/g, '$1')

/** the first sentence of a text (an index tile's line) */
export function firstSentence(text: string): string {
  const plain = plainText(text).trim()
  const m = /^(.+?[.!?])(?:\s|$)/.exec(plain)
  return m ? m[1]! : plain
}
