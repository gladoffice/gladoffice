// SPDX-License-Identifier: Apache-2.0
// The inline content of a paragraph: runs <-> items <-> one line of text (or several, one per
// sentence). Grammar: docs/format/gladdoc.md (Inline content).
import { sortChildren } from './canon'
import { GladdocError } from './errors'
import { dec, sha256 } from './opc'
import { attr, el, kidsEl, onlyAttrs, parseFragment, serializeXml, type XEl } from './xml'

/** Verbatim XML fragments by the first 16 hex digits of the SHA-256 of their text. */
export class RawStore {
  readonly map = new Map<string, string>()
  put(xml: string): string {
    const h = sha256(xml).slice(0, 16)
    this.map.set(h, xml)
    return h
  }
  get(h: string): string {
    const v = this.map.get(h)
    if (v === undefined) throw new GladdocError('missing', `no entry raw/${h}.xml`, `raw/${h}.xml`)
    return v
  }
  kids(h: string): XEl[] {
    return parseFragment(this.get(h), `raw/${h}.xml`)
  }
  /** the store of a package's `raw/` entries */
  static of(files: ReadonlyMap<string, Uint8Array>): RawStore {
    const raw = new RawStore()
    for (const [f, v] of files)
      if (/^raw\/[0-9a-f]{16}\.xml$/.test(f))
        raw.map.set(f.slice(4, -4), dec(v).replace(/\r?\n$/, ''))
    return raw
  }
}

// ---- run state ----
export type State = Map<string, string>
/** the run-state keys, in the order a writer emits them */
export const RUN_KEYS = [
  'rs',
  'font',
  'fea',
  'fcs',
  'b',
  'i',
  'u',
  's',
  'va',
  'color',
  'sz',
  'hl',
  'x',
] as const
const RUN_KEY_SET = new Set<string>(RUN_KEYS)
/** keys whose bare form (`{b}`) means this value */
const BARE: Record<string, string> = { b: '1', i: '1', u: 'single', s: '1' }
const BOOL = ['0', 'false', 'off', '1', 'true', 'on']
export const stateEq = (a: State, b: State): boolean =>
  a.size === b.size && [...a].every(([k, v]) => b.get(k) === v)

export function rprToState(rpr: XEl | undefined, raw: RawStore): State {
  const st: State = new Map()
  if (!rpr) return st
  const kids = kidsEl(rpr)
  const used = new Set<XEl>()
  const find = (n: string) => kids.find((k) => k.name === n)
  const use = (...es: (XEl | undefined)[]) => es.forEach((e) => e && used.add(e))
  const rs = find('w:rStyle')
  if (rs && onlyAttrs(rs, ['w:val']) && attr(rs, 'w:val')) {
    st.set('rs', attr(rs, 'w:val')!)
    use(rs)
  }
  const rf = find('w:rFonts')
  if (
    rf &&
    onlyAttrs(rf, ['w:ascii', 'w:hAnsi', 'w:eastAsia', 'w:cs']) &&
    attr(rf, 'w:ascii') === attr(rf, 'w:hAnsi')
  ) {
    for (const [a, k] of [
      ['w:ascii', 'font'],
      ['w:eastAsia', 'fea'],
      ['w:cs', 'fcs'],
    ] as const) {
      const v = attr(rf, a)
      if (v !== undefined) st.set(k, v)
    }
    use(rf)
  }
  const tog = (n: string, ncs: string | null, key: string) => {
    const a = find(n)
    const b = ncs ? find(ncs) : undefined
    if (!a || (ncs && !b)) return
    const val = (e: XEl) =>
      e.attrs.length === 0
        ? '1'
        : e.attrs.length === 1 && e.attrs[0]![0] === 'w:val' && BOOL.includes(e.attrs[0]![1])
          ? e.attrs[0]![1]
          : null
    const va = val(a)
    if (va === null || va !== (b ? val(b) : va)) return
    st.set(key, va)
    use(a, b)
  }
  tog('w:b', 'w:bCs', 'b')
  tog('w:i', 'w:iCs', 'i')
  tog('w:strike', null, 's')
  const one = (n: string, key: string) => {
    const e = find(n)
    if (e && e.attrs.length === 1 && e.attrs[0]![0] === 'w:val' && e.attrs[0]![1]) {
      st.set(key, e.attrs[0]![1])
      use(e)
    }
  }
  one('w:u', 'u')
  one('w:vertAlign', 'va')
  one('w:color', 'color')
  one('w:highlight', 'hl')
  const sz = find('w:sz')
  const szc = find('w:szCs')
  if (
    sz &&
    szc &&
    onlyAttrs(sz, ['w:val']) &&
    onlyAttrs(szc, ['w:val']) &&
    attr(sz, 'w:val') &&
    attr(sz, 'w:val') === attr(szc, 'w:val')
  ) {
    st.set('sz', attr(sz, 'w:val')!)
    use(sz, szc)
  }
  const rest = kids.filter((k) => !used.has(k))
  if (rest.length) st.set('x', raw.put(rest.map(serializeXml).join('')))
  return st
}

export function stateToRpr(st: State, raw: RawStore): XEl | null {
  const kids: XEl[] = []
  const v = (k: string) => st.get(k)
  if (v('rs')) kids.push(el('w:rStyle', [['w:val', v('rs')!]]))
  if (v('font') !== undefined || v('fea') !== undefined || v('fcs') !== undefined) {
    const a: [string, string][] = []
    if (v('font') !== undefined) a.push(['w:ascii', v('font')!], ['w:hAnsi', v('font')!])
    if (v('fea') !== undefined) a.push(['w:eastAsia', v('fea')!])
    if (v('fcs') !== undefined) a.push(['w:cs', v('fcs')!])
    kids.push(el('w:rFonts', a))
  }
  const tg = (key: string, n: string, ncs: string | null) => {
    const x = v(key)
    if (x === undefined) return
    const a = (): [string, string][] => (x === '1' ? [] : [['w:val', x]])
    kids.push(el(n, a()))
    if (ncs) kids.push(el(ncs, a()))
  }
  tg('b', 'w:b', 'w:bCs')
  tg('i', 'w:i', 'w:iCs')
  tg('s', 'w:strike', null)
  for (const [k, n] of [
    ['u', 'w:u'],
    ['va', 'w:vertAlign'],
    ['color', 'w:color'],
    ['hl', 'w:highlight'],
  ] as const)
    if (v(k) !== undefined) kids.push(el(n, [['w:val', v(k)!]]))
  if (v('sz') !== undefined)
    kids.push(el('w:sz', [['w:val', v('sz')!]]), el('w:szCs', [['w:val', v('sz')!]]))
  if (v('x')) kids.push(...raw.kids(v('x')!))
  if (!kids.length) return null
  const rpr = el('w:rPr', [], kids)
  sortChildren(rpr)
  return rpr
}

// ---- items ----
export interface Link {
  target: string
  tip?: string
}
/** a text item (`t`) or an atom (`a`, its body without the brackets) */
export interface Item {
  k: 't' | 'a'
  s: string
  st: State
  link?: Link | undefined
  /** this item starts a new line (a sentence) */
  brk?: boolean
}
/** the atoms of the grammar: `⟦kind⟧` or `⟦kind:arg⟧` */
export const ATOMS = ['x', 'bm', '/bm', 'cm', '/cm', 'cr', 'fn', 'en', 'fnr', 'enr', 'pg'] as const
const ATOM_SET = new Set<string>(ATOMS)
const ATOM_ARG = new Set(['x', 'bm', '/bm', 'cm', '/cm', 'cr', 'fn', 'en'])
const IMPLIED_BY_ATOM: Record<string, string> = {
  fn: 'FootnoteReference',
  fnr: 'FootnoteReference',
  en: 'EndnoteReference',
  enr: 'EndnoteReference',
}
const atomKind = (s: string) => (s.includes(':') ? s.slice(0, s.indexOf(':')) : s)
/** atoms that are not runs: they carry no run state */
const NOSTATE = /^(x:|bm:|\/bm:|cm:|\/cm:)/
const impliedOf = (it: Item): string | null =>
  (it.k === 'a' ? IMPLIED_BY_ATOM[atomKind(it.s)] : null) ?? (it.link ? 'Hyperlink' : null)

/** the state as written: an implied character style is left out, its absence is `rs=` */
function declared(it: Item): State {
  const imp = impliedOf(it)
  const st = new Map(it.st)
  if (!imp) return st
  if (st.get('rs') === imp) st.delete('rs')
  else if (!st.has('rs')) st.set('rs', '')
  return st
}
function effective(cur: State, imp: string | null): State {
  const st = new Map(cur)
  if (st.get('rs') === '') st.delete('rs')
  else if (!st.has('rs') && imp) st.set('rs', imp)
  return st
}
export const linkEq = (a?: Link, b?: Link): boolean =>
  (!a && !b) || (!!a && !!b && a.target === b.target && a.tip === b.tip)

// ---- writer ----
const SPECIAL = new Set(['\\', '*', '{', '[', ']', '⟦', '⟧'])
function escText(s: string): string {
  let o = ''
  for (const c of s) o += SPECIAL.has(c) ? '\\' + c : c === '\t' ? '\\t' : c === '\n' ? '\\n' : c
  return o
}
const escAtom = (s: string) => s.replace(/[\\⟧]/g, (c) => '\\' + c)
const escQuoted = (s: string) => s.replace(/[\\"]/g, (c) => '\\' + c)
/** a value: bare, or double-quoted with `\"` and `\\` */
export const quote = (v: string): string =>
  /^[^\s"{}|\\]+$/.test(v) ? v : '"' + escQuoted(v) + '"'
const token = (k: string, v: string) => (BARE[k] === v ? k : `${k}=${quote(v)}`)

function transition(cur: State, to: State): string {
  let out = ''
  const braces: string[] = []
  for (const k of RUN_KEYS) {
    const a = cur.get(k)
    const b = to.get(k)
    if (a === b) continue
    if (
      (k === 'b' || k === 'i') &&
      ((a === undefined && b === '1') || (a === '1' && b === undefined))
    ) {
      out += k === 'b' ? '**' : '*'
      continue
    }
    braces.push(b === undefined ? '-' + k : token(k, b))
  }
  return out + (braces.length ? '{' + braces.join(' ') + '}' : '')
}

/** Items to lines; every line starts and ends with no formatting and no open link. */
export function itemsToLines(items: Item[]): string[] {
  const lines: string[] = []
  let line = ''
  let cur: State = new Map()
  let link: Link | undefined
  const closeLink = () => {
    if (!link) return
    line += '](' + link.target.replace(/[\\) ]/g, (c) => '\\' + c)
    if (link.tip) line += ' "' + escQuoted(link.tip) + '"'
    line += ')'
    link = undefined
  }
  const endLine = () => {
    closeLink()
    line += transition(cur, new Map())
    cur = new Map()
    lines.push(line.replace(/ +$/, (m) => '\\ '.repeat(m.length)))
    line = ''
  }
  items.forEach((it, idx) => {
    if (it.brk && idx > 0) endLine()
    const to = it.k === 'a' && NOSTATE.test(it.s) ? cur : declared(it)
    if (!linkEq(link, it.link)) closeLink()
    line += transition(cur, to)
    cur = to
    if (it.link && !link) {
      link = it.link
      line += '['
    }
    line += it.k === 't' ? escText(it.s) : '⟦' + escAtom(it.s) + '⟧'
  })
  endLine()
  return lines
}

// ---- reader ----
/** Lines of one block to items: a line after one that ends a sentence gets one space. */
export function linesToItems(lines: string[], where: { path: string; line: number }): Item[] {
  const out: Item[] = []
  lines.forEach((ln, idx) => {
    const items = parseLine(ln, { path: where.path, line: where.line + idx })
    const prev = out[out.length - 1]
    if (idx > 0 && prev && prev.k === 't' && /[.!?…]["')\]”’»]*$/.test(prev.s)) prev.s += ' '
    for (const it of items) {
      const p = out[out.length - 1]
      if (p && p.k === 't' && it.k === 't' && stateEq(p.st, it.st) && linkEq(p.link, it.link))
        p.s += it.s
      else out.push(it)
    }
  })
  return out
}

function parseLine(src: string, where: { path: string; line: number }): Item[] {
  const fail = (msg: string): never => {
    throw new GladdocError('syntax', msg, where.path, where.line)
  }
  const items: Item[] = []
  const cur: State = new Map()
  let link: Link | undefined
  let linkStart = -1
  let buf = ''
  const flush = () => {
    if (!buf) return
    items.push({ k: 't', s: buf, st: effective(cur, link ? 'Hyperlink' : null), link })
    buf = ''
  }
  /** read up to `end` with backslash escapes; i is left on `end` */
  let i = 0
  const readEscaped = (stop: (c: string) => boolean) => {
    let v = ''
    while (i < src.length && !stop(src[i]!)) {
      if (src[i] === '\\') i++
      if (i >= src.length) fail('a backslash at the end of the line')
      v += src[i++]
    }
    if (i >= src.length) fail('unterminated construct')
    return v
  }
  while (i < src.length) {
    const c = src[i]!
    if (c === '\\') {
      const n = src[i + 1]
      if (n === undefined) fail('a backslash at the end of the line')
      buf += n === 't' ? '\t' : n === 'n' ? '\n' : n
      i += 2
    } else if (c === '*') {
      flush()
      const k = src[i + 1] === '*' ? 'b' : 'i'
      i += k === 'b' ? 2 : 1
      if (cur.get(k) === '1') cur.delete(k)
      else cur.set(k, '1')
    } else if (c === '{') {
      flush()
      i++
      for (;;) {
        while (src[i] === ' ') i++
        if (i >= src.length) fail('unterminated {')
        if (src[i] === '}') break
        const neg = src[i] === '-'
        if (neg) i++
        let k = ''
        while (i < src.length && /[a-z]/.test(src[i]!)) k += src[i++]
        if (!RUN_KEY_SET.has(k)) fail(`unknown run key "${k}"`)
        let v: string | undefined
        if (src[i] === '=') {
          i++
          if (src[i] === '"') {
            i++
            v = readEscaped((ch) => ch === '"')
            i++
          } else {
            v = ''
            while (i < src.length && src[i] !== ' ' && src[i] !== '}') v += src[i++]
          }
        }
        if (neg) cur.delete(k)
        else cur.set(k, v ?? BARE[k] ?? '1')
        if (src[i] !== ' ' && src[i] !== '}') fail('expected a space or } in {…}')
      }
      i++
    } else if (c === '⟦') {
      flush()
      i++
      const body = readEscaped((ch) => ch === '⟧')
      i++
      const kind = atomKind(body)
      if (!ATOM_SET.has(kind) || ATOM_ARG.has(kind) !== body.includes(':'))
        fail(`unknown atom ⟦${body}⟧`)
      const it: Item = { k: 'a', s: body, st: new Map(), link: link && { ...link } }
      it.st = NOSTATE.test(body) ? new Map() : effective(cur, impliedOf(it))
      items.push(it)
    } else if (c === '[') {
      if (link) fail('a link inside a link')
      flush()
      link = { target: '' }
      linkStart = items.length
      i++
    } else if (c === ']' && link) {
      if (src[i + 1] !== '(') fail('expected ( after ]')
      flush()
      i += 2
      const target = readEscaped((ch) => ch === ')' || (ch === ' ' && src[i + 1] === '"'))
      let tip: string | undefined
      if (src[i] === ' ') {
        i += 2
        tip = readEscaped((ch) => ch === '"')
        i++
        if (src[i] !== ')') fail('expected ) after the tooltip')
      }
      i++
      const done: Link = tip ? { target, tip } : { target }
      for (let j = linkStart; j < items.length; j++) items[j]!.link = done
      link = undefined
    } else {
      buf += c
      i++
    }
  }
  if (link) fail('unterminated link')
  flush()
  return items
}

/** A writer's choice: break the text into sentences (never inside a link). */
export function wrapSentences(items: Item[]): Item[] {
  const out: Item[] = []
  const re = /[.!?…]+["')\]”’»]*(?= \S)|[。！？]+[」』）”’)]*(?=\S)/g
  const ABBR =
    /^(\d+|[A-Za-z]|Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|No|Nos|Fig|Figs|e\.g|i\.e|cf|approx|Inc|Ltd|Co)$/i
  for (const it of items) {
    if (it.k !== 't' || it.link) {
      out.push(it)
      continue
    }
    const s = it.s
    let start = 0
    re.lastIndex = 0
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const word = /(\S*)$/.exec(s.slice(0, m.index))![1]! + m[0].replace(/[.!?…"')\]”’»]+$/, '')
      if (ABBR.test(word) && !/[。！？]/.test(m[0])) continue
      const end = m.index + m[0].length
      out.push({
        ...it,
        s: s.slice(start, end),
        st: new Map(it.st),
        brk: start > 0 ? true : it.brk,
      })
      start = s[end] === ' ' ? end + 1 : end
    }
    out.push({ ...it, s: s.slice(start), st: new Map(it.st), brk: start > 0 ? true : it.brk })
  }
  return out
}
