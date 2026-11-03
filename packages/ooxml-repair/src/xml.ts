// SPDX-License-Identifier: Apache-2.0
// A light XML tree over the part's own text: each element keeps its raw open tag and
// close tag, and serialises to its original slice of the text until a rule changes it.
// So a part no rule touches comes back as the same string, byte for byte.

/** canonical prefixes the rules name elements by (whatever prefix the part uses) */
export const NS: Record<string, string> = {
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

export interface El {
  /** canonical name, e.g. `w:pPr` (unknown namespaces keep the part's own prefix) */
  name: string
  open: string
  close: string
  kids: (El | string)[]
  parent: El | null
  /** in-scope prefix -> namespace */
  scope: Map<string, string>
  /** the original text of the element, or null once something below it changed */
  raw: string | null
}

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(?:[^>"']|"[^"]*"|'[^']*')*>/g

/** Parse a part; null when it is not well-formed enough to repair safely. */
export function parse(xml: string): { head: string; root: El } | null {
  const doc: El = mk('#doc', '', null, new Map())
  let cur = doc
  let last = 0
  for (const m of xml.matchAll(TOKEN)) {
    const tag = m[0]
    const at = m.index!
    if (at > last) cur.kids.push(xml.slice(last, at))
    last = at + tag.length
    if (tag[1] === '/') {
      if (cur === doc) return null
      cur.close = tag
      cur.raw = xml.slice(starts.get(cur)!, last)
      cur = cur.parent!
    } else if (tag[1] === '!' || tag[1] === '?') {
      cur.kids.push(tag)
    } else {
      const scope = new Map(cur.scope)
      for (const a of tag.matchAll(/\sxmlns(?::([\w.-]+))?\s*=\s*["']([^"']*)["']/g))
        scope.set(a[1] ?? '', a[2] ?? '')
      const el = mk(qname(tag.match(/^<([^\s/>]+)/)![1]!, scope), tag, cur, scope)
      cur.kids.push(el)
      if (tag.endsWith('/>')) el.raw = tag
      else {
        starts.set(el, at)
        cur = el
      }
    }
  }
  if (cur !== doc) return null
  if (last < xml.length) doc.kids.push(xml.slice(last))
  const i = doc.kids.findIndex((k) => typeof k !== 'string')
  if (i < 0) return null
  return { head: doc.kids.slice(0, i).join(''), root: doc.kids[i] as El }
}
const starts = new WeakMap<El, number>()
const mk = (name: string, open: string, parent: El | null, scope: Map<string, string>): El => ({
  name,
  open,
  close: '',
  kids: [],
  parent,
  scope,
  raw: null,
})
function qname(tag: string, scope: Map<string, string>): string {
  const i = tag.indexOf(':')
  const prefix = i < 0 ? '' : tag.slice(0, i)
  const ns = scope.get(prefix)
  const canon = ns && CANON.get(ns)
  return canon ? `${canon}:${tag.slice(i + 1)}` : tag
}

export function serialize(el: El | string): string {
  if (typeof el === 'string') return el
  if (el.raw !== null) return el.raw
  if (el.open.endsWith('/>') && el.kids.length === 0) return el.open
  const open = el.open.endsWith('/>') ? el.open.slice(0, -2).trimEnd() + '>' : el.open
  return open + el.kids.map(serialize).join('') + (el.close || `</${tagName(el)}>`)
}
export const tagName = (el: El) => el.open.match(/^<([^\s/>]+)/)![1]!

/** something below `el` changed: it and its ancestors serialise from their parts */
export function touch(el: El | null): void {
  for (; el; el = el.parent) el.raw = null
}

export function* walk(el: El): Generator<El> {
  yield el
  for (const k of el.kids) if (typeof k !== 'string') yield* walk(k)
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

/** The prefix bound to canonical prefix `p`'s namespace where `el` is (a declaration when none). */
export function prefixed(el: El, p: string, local: string): { tag: string; decl: string } {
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
  el.parent = parent
  if (parent.open.endsWith('/>')) {
    parent.open = parent.open.slice(0, -2).trimEnd() + '>'
    parent.close = `</${tagName(parent)}>`
  }
  parent.kids.push(el)
  touch(parent)
}
