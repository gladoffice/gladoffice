// SPDX-License-Identifier: Apache-2.0

/**
 * `text` as CSS `text-transform: mode` shows it, by UTF-16 offset, for exports that draw text
 * themselves; null when nothing changes. Its first word may begin in `before`.
 */
export function caseText(text: string, mode = '', lang?: string | null, before = '') {
  if (!['uppercase', 'lowercase', 'capitalize'].includes(mode)) return null
  // without a language the letters follow none, not the computer's
  let locale = 'und'
  try {
    if (lang) locale = Intl.getCanonicalLocales(lang)[0]!
  } catch {
    // a lang attribute that is not a valid language tag
  }
  // in one piece: a Greek sigma that ends its word has a form of its own
  const lower = text.toLocaleLowerCase(locale)
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })
  const words = mode === 'capitalize' ? segmenter.segment(before + text) : []
  const starts = new Set(Array.from(words, (word) => word.index - before.length))
  const out: string[] = []
  for (const char of text) {
    const at = out.length
    const upper = char.toLocaleUpperCase(locale)
    if (mode === 'uppercase') out.push(upper)
    else if (mode === 'lowercase')
      out.push(
        lower.length === text.length
          ? lower.slice(at, at + char.length)
          : char.toLocaleLowerCase(locale),
      )
    // Georgian has capitals but no title case
    else if (!starts.has(at) || /\p{Script=Georgian}/u.test(char)) out.push(char)
    else out.push(upper.replace(/(?<=^.).+/su, (rest) => rest.toLocaleLowerCase(locale)))
    if (char.length === 2) out.push('')
  }
  return out
}

/** `caseText` of a laid-out text node, by its own style, language and place in its line. */
export function shownCase(node: Text) {
  const parent = node.parentElement!
  const view = node.ownerDocument.defaultView!
  const mode = view.getComputedStyle(parent).textTransform
  let before = ''
  for (let at: Node = node; mode === 'capitalize' && !before;) {
    const next: Node | null = at.previousSibling ?? at.parentNode
    if (!next || next.nodeName === 'BR') break
    if (next.nodeType === 1 && view.getComputedStyle(next as Element).display !== 'inline') break
    if (at.previousSibling && next.nodeType !== 8) before = next.textContent ?? ''
    at = next
  }
  return caseText(node.data, mode, parent.closest('[lang]')?.getAttribute('lang'), before)
}
