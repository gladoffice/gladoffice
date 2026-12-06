// SPDX-License-Identifier: Apache-2.0
// A light XML tree over the part's own text: each element keeps its raw open tag and
// close tag, and serialises to its original slice of the text until a rule changes it.
// So a part no rule touches comes back as the same string, byte for byte.

/** canonical prefixes the rules name elements by (whatever prefix the part uses) */
const NS: Record<string, string> = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  x: 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  xdr: 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
}
const CANON = new Map(Object.entries(NS).map(([p, ns]) => [ns, p]))
// a Strict document's Word elements read as `w:` too (the hidden-data rules and the field
// checks see them; written back as they were)
CANON.set('http://purl.oclc.org/ooxml/wordprocessingml/main', 'w')

export interface El {
  /** canonical name, e.g. `w:pPr` (unknown namespaces keep the part's own prefix) */
  name: string
  open: string
  close: string
  kids: (El | string)[]
  parent: El | null
  /** in-scope prefix -> namespace */
  scope: Map<string, string>
  /** the element's original text is src[s, e) until something below it changes (dirty) */
  src: string
  s: number
  e: number
  dirty: boolean
}

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(?:[^>"']|"[^"]*"|'[^']*')*>/g

/**
 * Parse a part; null when it is not well-formed enough to repair safely. `strict`: null too
 * for what a reader may take otherwise than another (a `<` no tag takes, a close tag naming
 * another element, a second root, an attribute written twice, under two prefixes of one
 * namespace too): the save's field checks read with it (word-xml.ts)
 */
export function parse(xml: string, strict = false): { head: string; root: El } | null {
  const doc = mk('#doc', '', null, new Map(), xml, 0)
  let cur = doc
  let last = 0
  TOKEN.lastIndex = 0
  for (let m = TOKEN.exec(xml); m; m = TOKEN.exec(xml)) {
    const tag = m[0]
    const at = m.index
    if (at > last) {
      const text = xml.slice(last, at)
      if (strict && text.includes('<')) return null
      cur.kids.push(text)
    }
    last = at + tag.length
    if (tag[1] === '/') {
      if (cur === doc) return null
      if (strict && tagOf(tag.replace('</', '<')) !== tagOf(cur.open)) return null
      cur.close = tag
      cur.e = last
      cur = cur.parent!
    } else if (tag[1] === '!' || tag[1] === '?') {
      cur.kids.push(tag)
    } else {
      // a new scope only where the tag declares a namespace
      let scope = cur.scope
      if (tag.includes('xmlns')) {
        scope = new Map(scope)
        for (const a of tag.matchAll(/\sxmlns(?::([\w.-]+))?\s*=\s*["']([^"']*)["']/g))
          // the URI as XML reads it: `relati&#x6F;nships` is `relationships`
          scope.set(a[1] ?? '', decode(a[2] ?? ''))
      }
      if (strict && repeatsAttribute(tag, scope)) return null
      const el = mk(qname(tagOf(tag), scope), tag, cur, scope, xml, at)
      cur.kids.push(el)
      if (tag.endsWith('/>')) el.e = last
      else cur = el
    }
  }
  if (cur !== doc) return null
  if (last < xml.length) {
    if (strict && xml.slice(last).includes('<')) return null
    doc.kids.push(xml.slice(last))
  }
  const i = doc.kids.findIndex((k) => typeof k !== 'string')
  if (i < 0) return null
  if (strict) {
    // one root, nothing but white space, comments and processing instructions beside it
    const roots = doc.kids.filter((k) => typeof k !== 'string')
    const loose = doc.kids.some((k) => typeof k === 'string' && !/^(?:\s|<[!?][^]*)*$/.test(k))
    if (roots.length !== 1 || loose) return null
  }
  return { head: doc.kids.slice(0, i).join(''), root: doc.kids[i] as El }
}

/**
 * a tag's attributes in order, as written: name → raw value, read one after another (the
 * text of a value is never read as an attribute)
 */
export function attributes(tag: string): Map<string, string> {
  return new Map(attributeList(tag))
}

function attributeList(tag: string): [string, string][] {
  const out: [string, string][] = []
  const body = tag.slice(1 + tagOf(tag).length).replace(/\/?>$/, '')
  const one = /\s*([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y
  for (let at = 0; at < body.length;) {
    one.lastIndex = at
    const m = one.exec(body)
    if (!m) break
    out.push([m[1]!, m[2] ?? m[3]!])
    at = one.lastIndex
  }
  return out
}

/** an attribute written twice, under two prefixes of one namespace too */
function repeatsAttribute(tag: string, scope: Map<string, string>): boolean {
  if (tag.indexOf('=') === tag.lastIndexOf('=')) return false
  const names = attributeList(tag).map(([name]) => {
    const i = name.indexOf(':')
    return i < 0 || name.startsWith('xmlns:')
      ? name
      : `{${scope.get(name.slice(0, i)) ?? name.slice(0, i)}}${name.slice(i + 1)}`
  })
  return new Set(names).size !== names.length
}
const mk = (
  name: string,
  open: string,
  parent: El | null,
  scope: Map<string, string>,
  src: string,
  s: number,
): El => ({ name, open, close: '', kids: [], parent, scope, src, s, e: s, dirty: false })
/** the tag name of an open or close tag */
function tagOf(tag: string): string {
  let i = 1
  while (i < tag.length && !' \t\r\n/>'.includes(tag[i]!)) i++
  return tag.slice(1, i)
}
function qname(tag: string, scope: Map<string, string>): string {
  const i = tag.indexOf(':')
  const prefix = i < 0 ? '' : tag.slice(0, i)
  const ns = scope.get(prefix)
  const canon = ns && CANON.get(ns)
  return canon ? `${canon}:${tag.slice(i + 1)}` : tag
}

export function serialize(el: El | string): string {
  if (typeof el === 'string') return el
  if (!el.dirty) return el.src.slice(el.s, el.e)
  if (el.open.endsWith('/>') && el.kids.length === 0) return el.open
  const open = el.open.endsWith('/>') ? el.open.slice(0, -2).trimEnd() + '>' : el.open
  return open + el.kids.map(serialize).join('') + (el.close || `</${tagName(el)}>`)
}
const tagName = (el: El) => tagOf(el.open)

/** something below `el` changed: it and its ancestors serialise from their parts */
export function touch(el: El | null): void {
  for (; el && !el.dirty; el = el.parent) el.dirty = true
}

/** `el` and every element below it, in document order */
export function walk(el: El): El[] {
  const out: El[] = []
  const stack: El[] = [el]
  while (stack.length) {
    const e = stack.pop()!
    out.push(e)
    for (let i = e.kids.length - 1; i >= 0; i--) {
      const k = e.kids[i]!
      if (typeof k !== 'string') stack.push(k)
    }
  }
  return out
}
/** the name without its prefix */
export const localName = (el: El) => el.name.slice(el.name.indexOf(':') + 1)

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const decode = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#x[0-9a-f]+|#\d+);/gi, (m, e: string) =>
    e[0] === '#'
      ? String.fromCodePoint(
          e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)),
        )
      : (ENTITIES[e] ?? m),
  )

/** `text` as element content */
export const escapeText = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The text below `el` (character data only), decoded. */
export function textOf(el: El): string {
  let out = ''
  const visit = (e: El) => {
    for (const k of e.kids) {
      if (typeof k !== 'string') visit(k)
      else if (!k.startsWith('<')) out += k
    }
  }
  visit(el)
  return decode(out)
}

export const children = (el: El, name?: string) =>
  el.kids.filter((k): k is El => typeof k !== 'string' && (!name || k.name === name))
export const child = (el: El, name: string) => children(el, name)[0]

export function attr(el: El, name: string): string | undefined {
  const m = el.open.match(
    new RegExp(`\\s${name.replace(/[.:]/g, '\\$&')}\\s*=\\s*("([^"]*)"|'([^']*)')`),
  )
  return m ? (m[2] ?? m[3]) : undefined
}
export function setAttr(el: El, name: string, value: string): void {
  const re = new RegExp(`(\\s${name.replace(/[.:]/g, '\\$&')}\\s*=\\s*)("[^"]*"|'[^']*')`)
  el.open = re.test(el.open)
    ? el.open.replace(re, `$1"${value}"`)
    : el.open.replace(/\s*(\/?>)$/, ` ${name}="${value}"$1`)
  touch(el)
}
/** Take attribute `name` off `el`'s open tag, in either quote style. */
export function removeAttr(el: El, name: string): void {
  const re = new RegExp(`\\s+${name.replace(/[.:]/g, '\\$&')}\\s*=\\s*(?:"[^"]*"|'[^']*')`)
  if (!re.test(el.open)) return
  el.open = el.open.replace(re, '')
  touch(el)
}

/** The prefix bound to canonical prefix `p`'s namespace where `el` is (a declaration when none). */
function prefixed(el: El, p: string, local: string): { tag: string; decl: string } {
  for (const [pre, ns] of el.scope)
    if (ns === NS[p]) return { tag: pre ? `${pre}:${local}` : local, decl: '' }
  return { tag: `${p}:${local}`, decl: ` xmlns:${p}="${NS[p]}"` }
}

/** Build a new element in `parent` from canonical-prefixed markup like `<a:xfrm>...</a:xfrm>`. */
export function make(parent: El, markup: string): El {
  // rewrite each canonical prefix to the one in scope; declare it on the new root when unbound
  const decls = new Set<string>()
  const xml = markup.replace(/<(\/?)(\w+):/g, (m, slash: string, p: string) => {
    if (!NS[p]) return m
    const { tag, decl } = prefixed(parent, p, '')
    if (decl) decls.add(decl)
    return `<${slash}${tag}`
  })
  const withDecls = xml.replace(/^<([^\s/>]+)/, `<$1${[...decls].join('')}`)
  const tree = parse(withDecls)!.root
  // the new subtree inherits the parent's scope
  for (const e of walk(tree)) e.scope = new Map([...parent.scope, ...e.scope])
  tree.parent = parent
  return tree
}

/** Insert `el` among `parent`'s children (at the end; ordering rules put it in place). */
export function append(parent: El, el: El): void {
  insertChild(parent, el, parent.kids.length)
}

/** Insert `el` among `parent`'s children at `at` (an index into `parent.kids`). */
export function insertChild(parent: El, el: El, at: number): void {
  el.parent = parent
  if (parent.open.endsWith('/>')) {
    parent.open = parent.open.slice(0, -2).trimEnd() + '>'
    parent.close = `</${tagName(parent)}>`
  }
  parent.kids.splice(at, 0, el)
  touch(parent)
}

/** An element `scanElements` reports: its open tag, and the text it holds when it holds no element */
export interface ScannedElement {
  /** the name without its prefix */
  readonly local: string
  /** the open tag as written, `[start, tagEnd)` */
  readonly tag: string
  readonly start: number
  readonly tagEnd: number
  /** content span (both `tagEnd` for an empty element) */
  readonly contentStart: number
  readonly contentEnd: number
  /** character data decoded (named and numeric references) and CDATA as text; undefined
   *  when the element holds another element or closes itself */
  readonly text: string | undefined
}

interface ScanFrame {
  local: string
  tag: string
  start: number
  tagEnd: number
  text: string
  nested: boolean
  wanted: boolean
}

/**
 * The elements whose local name `wanted` accepts, in document order, read with the same
 * tokens as `parse` but without building a tree (a worksheet may hold millions of
 * cells); null when the part is not well-formed. A `fragment` (a slice of a part, such
 * as the text before or after its sheetData) may close elements it did not open and leave
 * open the ones it did; a close that does not match its open is still refused.
 */
export function scanElements(
  xml: string,
  wanted: (local: string) => boolean,
  fragment = false,
): ScannedElement[] | null {
  const found: ScannedElement[] = []
  const stack: ScanFrame[] = []
  const scanner = new RegExp(TOKEN.source, 'g')
  let last = 0
  for (let m = scanner.exec(xml); m; m = scanner.exec(xml)) {
    const tag = m[0]
    const top = stack[stack.length - 1]
    if (top?.wanted && m.index > last) top.text += decode(xml.slice(last, m.index))
    last = m.index + tag.length
    if (tag.startsWith('<![CDATA[')) {
      if (top?.wanted) top.text += tag.slice(9, -3)
    } else if (tag[1] === '/') {
      const frame = stack.pop()
      if (!frame && fragment) continue
      if (!frame || tagOf(`<${tag.slice(2)}`) !== tagOf(frame.tag)) return null
      if (frame.wanted) {
        found.push({
          local: frame.local,
          tag: frame.tag,
          start: frame.start,
          tagEnd: frame.tagEnd,
          contentStart: frame.tagEnd,
          contentEnd: m.index,
          text: frame.nested ? undefined : frame.text,
        })
      }
    } else if (tag[1] !== '!' && tag[1] !== '?') {
      if (top) top.nested = true
      const name = tagOf(tag)
      const local = name.slice(name.indexOf(':') + 1)
      const frame: ScanFrame = {
        local,
        tag,
        start: m.index,
        tagEnd: last,
        text: '',
        nested: false,
        wanted: wanted(local),
      }
      if (!tag.endsWith('/>')) stack.push(frame)
      else if (frame.wanted) {
        found.push({ ...frame, contentStart: last, contentEnd: last, text: undefined })
      }
    }
  }
  if (stack.length && !fragment) return null
  return found.sort((a, b) => a.start - b.start)
}
