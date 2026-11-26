// SPDX-License-Identifier: Apache-2.0
// A small XML reader and writer for the well-formed XML of Office packages: elements, attributes
// (in source order) and text. Comments, processing instructions and the DOCTYPE are dropped; the
// XML declaration is rewritten. Malformed input throws the caller's error, never loops.

export interface XEl {
  t: 'el'
  name: string
  attrs: [string, string][]
  kids: XNode[]
}
export interface XText {
  t: 'tx'
  s: string
}
export type XNode = XEl | XText

export const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
/** XML 1.0 2.11: a literal CR LF or lone CR is a line feed (a character reference keeps its CR) */
const eol = (s: string): string => (s.includes('\r') ? s.replace(/\r\n?/g, '\n') : s)
/** XML 1.0 3.3.3: a literal white-space character in an attribute value is a space */
const attrValue = (s: string): string => decode(eol(s).replace(/[\t\n]/g, ' '))
function decode(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, e: string) => {
    if (e[0] !== '#') return ENT[e] ?? m
    const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return cp <= 0x10ffff ? String.fromCodePoint(cp) : m
  })
}
const escText = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;')
const escAttr = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '&#xA;')
    .replace(/\r/g, '&#xD;')
    .replace(/\t/g, '&#x9;')

const WS = /^[ \t\r\n]*$/
const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n' || c === '\r'

/** How a format reports malformed XML: `where` is the entry; it throws the format's own error. */
export type XmlFail = (message: string, where: string) => never

const plainFail: XmlFail = (message, where) => {
  throw new Error(`${where}: ${message}`)
}

/** Parse a whole part (or a fragment wrapped in one element); `where` names it in errors. */
export function parseXml(src: string, where = 'xml', onError: XmlFail = plainFail): XEl {
  const fail = (msg: string): never => onError(msg, where)
  const until = (from: number, end: string) => {
    const at = src.indexOf(end, from)
    if (at < 0) fail(`unterminated ${end === '>' ? 'tag' : end}`)
    return at
  }
  let i = 0
  const n = src.length
  const stack: XEl[] = []
  let root: XEl | null = null
  while (i < n) {
    const lt = src.indexOf('<', i)
    if (lt < 0) break
    if (lt > i && stack.length)
      stack[stack.length - 1]!.kids.push({ t: 'tx', s: decode(eol(src.slice(i, lt))) })
    i = lt
    if (src.startsWith('<?', i)) i = until(i, '?>') + 2
    else if (src.startsWith('<!--', i)) i = until(i, '-->') + 3
    else if (src.startsWith('<![CDATA[', i)) {
      const e = until(i, ']]>')
      if (!stack.length) fail('text outside the root element')
      stack[stack.length - 1]!.kids.push({ t: 'tx', s: eol(src.slice(i + 9, e)) })
      i = e + 3
    } else if (src.startsWith('<!', i)) i = until(i, '>') + 1
    else if (src[i + 1] === '/') {
      const e = until(i, '>')
      const name = src.slice(i + 2, e).trim()
      const el = stack.pop()
      if (!el || el.name !== name) fail(`unexpected </${name}>`)
      // whitespace between element children is layout, not content
      if (el!.kids.some((k) => k.t === 'el'))
        el!.kids = el!.kids.filter((k) => k.t === 'el' || !WS.test(k.s))
      i = e + 1
    } else {
      let j = i + 1
      while (j < n && !isSpace(src[j]) && src[j] !== '/' && src[j] !== '>') j++
      const name = src.slice(i + 1, j)
      if (!name) fail('empty tag name')
      const attrs: [string, string][] = []
      for (;;) {
        while (isSpace(src[j])) j++
        if (j >= n) fail(`unterminated <${name}>`)
        if (src[j] === '/' || src[j] === '>') break
        let k = j
        while (k < n && src[k] !== '=' && !isSpace(src[k]) && src[k] !== '>') k++
        const an = src.slice(j, k)
        while (isSpace(src[k])) k++
        if (src[k] !== '=') fail(`attribute ${an} without a value`)
        k++
        while (isSpace(src[k])) k++
        const q = src[k]
        if (q !== '"' && q !== "'") fail(`attribute ${an} is not quoted`)
        const e = until(k + 1, q!)
        attrs.push([an, attrValue(src.slice(k + 1, e))])
        j = e + 1
      }
      const el: XEl = { t: 'el', name, attrs, kids: [] }
      if (stack.length) stack[stack.length - 1]!.kids.push(el)
      else if (root) fail('a second root element')
      else root = el
      if (src[j] === '/') {
        if (src[j + 1] !== '>') fail(`malformed <${name}/>`)
        i = j + 2
      } else {
        stack.push(el)
        i = j + 1
      }
    }
  }
  if (stack.length) fail(`unclosed <${stack[stack.length - 1]!.name}>`)
  if (!root) fail('no root element')
  return root!
}

/** The children of `<x>fragment</x>`. */
export const parseFragment = (xml: string, where?: string, onError?: XmlFail): XEl[] =>
  kidsEl(parseXml('<x>' + xml + '</x>', where, onError))

export function serializeXml(e: XNode): string {
  if (e.t === 'tx') return escText(e.s)
  let out = '<' + e.name
  for (const [k, v] of e.attrs) out += ` ${k}="${escAttr(v)}"`
  if (!e.kids.length) return out + '/>'
  out += '>'
  for (const k of e.kids) out += serializeXml(k)
  return out + '</' + e.name + '>'
}

const openTag = (e: XEl, close: string) =>
  '<' + e.name + e.attrs.map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('') + close

/**
 * One element per line, two-space indent; an element with only text stays on one line, and
 * one with text beside elements (mixed content) is written compact on one line. The root's
 * attributes go one per line.
 */
export function prettyXml(root: XEl, decl = true): string {
  const lines: string[] = []
  const w = (e: XEl, ind: string, isRoot: boolean) => {
    const els = e.kids.filter((k) => k.t === 'el')
    const mixed = els.length > 0 && els.length < e.kids.length
    const oneLine = e.kids.length ? !els.length || mixed : !isRoot || e.attrs.length < 2
    if (oneLine) return void lines.push(ind + serializeXml(e))
    const close = e.kids.length ? '>' : '/>'
    if (!isRoot || e.attrs.length < 2) lines.push(ind + openTag(e, close))
    else {
      lines.push(ind + '<' + e.name)
      e.attrs.forEach(([k, v], i) =>
        lines.push(`${ind}  ${k}="${escAttr(v)}"` + (i === e.attrs.length - 1 ? close : '')),
      )
    }
    if (!e.kids.length) return
    for (const k of els) w(k as XEl, ind + '  ', false)
    lines.push(ind + '</' + e.name + '>')
  }
  w(root, '', true)
  return (decl ? XML_DECL + '\n' : '') + lines.join('\n') + '\n'
}

export const el = (name: string, attrs: [string, string][] = [], kids: XNode[] = []): XEl => ({
  t: 'el',
  name,
  attrs,
  kids,
})
export const tx = (s: string): XText => ({ t: 'tx', s })
export const attr = (e: XEl, name: string): string | undefined =>
  e.attrs.find(([k]) => k === name)?.[1]
export function setAttr(e: XEl, name: string, v: string): void {
  const a = e.attrs.find(([k]) => k === name)
  if (a) a[1] = v
  else e.attrs.push([name, v])
}
export const delAttr = (e: XEl, name: string): void => {
  e.attrs = e.attrs.filter(([k]) => k !== name)
}
export const kidsEl = (e: XEl): XEl[] => e.kids.filter((k): k is XEl => k.t === 'el')
export const textOf = (e: XEl): string =>
  e.kids.map((k) => (k.t === 'tx' ? k.s : textOf(k))).join('')
export const onlyAttrs = (e: XEl, names: readonly string[]): boolean =>
  e.attrs.every(([k]) => names.includes(k))
/** Every element, depth first, parents before children. */
export function walk(e: XEl, f: (e: XEl) => void): void {
  f(e)
  for (const k of e.kids) if (k.t === 'el') walk(k, f)
}
