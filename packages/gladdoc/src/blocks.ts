// SPDX-License-Identifier: Apache-2.0
// Blocks of the .gdt text: paragraphs, tables and opaque (raw) blocks <-> OOXML. A block is
// written as text only when its text decodes back to the same canonical XML (verify or fall
// back to raw).
import { canon, sortChildren, trimXmlSpace } from './canon'
import { GladdocError } from './errors'
import { hexId } from './opc'
import {
  RawStore,
  linkEq,
  linesToItems,
  rprToState,
  stateEq,
  stateToRpr,
  itemsToLines,
  wrapSentences,
  type Item,
  type Link,
} from './inline'
import { blkToLines, parseBlocks, type AttrV, type Blk } from './gdt'
import { attr, el, kidsEl, onlyAttrs, serializeXml, tx, walk, type XEl, type XNode } from './xml'

export interface Stats {
  semantic: number
  raw: number
  atoms: number
  wrapFallback: number
}
export const newStats = (): Stats => ({ semantic: 0, raw: 0, atoms: 0, wrapFallback: 0 })

export interface Headings {
  idToLevel: Map<string, number>
  levelToId: Map<number, string>
}

export interface Cx {
  raw: RawStore
  wrap: boolean
  /** seed of derived ids */
  part: string
  used: Set<string>
  stats: Stats
  headings: Headings
  /** write `w14:paraId` when decoding (the part declares w14) */
  paraIds: boolean
  /** paragraphs of comments and notes take derived ids: their own may be a counter */
  derivedIds?: boolean
  /** ids handed out, in order, so a failed attempt is undone without copying the set */
  log: string[]
}

/** The context of one part, as the encoder and the decoder both make it. */
export const newCx = (
  raw: RawStore,
  part: string,
  root: { attrs: [string, string][] },
  headings: Headings,
  wrap: boolean,
  stats = newStats(),
): Cx => ({
  raw,
  wrap,
  part,
  used: new Set(),
  stats,
  headings,
  paraIds: root.attrs.some(([k]) => k === 'xmlns:w14'),
  log: [],
})

function take(cx: Cx, id: string) {
  cx.used.add(id)
  cx.log.push(id)
}
function rollback(cx: Cx, n: number) {
  while (cx.log.length > n) cx.used.delete(cx.log.pop()!)
}
function mkId(cx: Cx, seed: string): string {
  let id = hexId(cx.part + '|' + seed)
  while (cx.used.has(id)) id = hexId(id + '+')
  take(cx, id)
  return id
}

const putRaw = (cx: Cx, els: XEl[]) => cx.raw.put(els.map(serializeXml).join(''))

// ---------- paragraph properties ----------
const PPR_FLAGS = [
  ['w:keepNext', 'kn'],
  ['w:keepLines', 'kl'],
  ['w:pageBreakBefore', 'pb'],
] as const
const SPACING = [
  ['w:before', 'sb'],
  ['w:after', 'sa'],
  ['w:line', 'ls'],
  ['w:lineRule', 'lr'],
] as const
const IND = [
  ['w:left', 'il'],
  ['w:right', 'ir'],
  ['w:firstLine', 'fl'],
  ['w:hanging', 'hg'],
] as const

function pprToAttrs(ppr: XEl | undefined, cx: Cx): { attrs: [string, AttrV][]; style?: string } {
  const attrs: [string, AttrV][] = []
  if (!ppr) return { attrs }
  let style: string | undefined
  const kids = kidsEl(ppr)
  const used = new Set<XEl>()
  const find = (n: string) => kids.find((k) => k.name === n)
  const ps = find('w:pStyle')
  if (ps && onlyAttrs(ps, ['w:val']) && attr(ps, 'w:val')) {
    style = attr(ps, 'w:val')
    used.add(ps)
  }
  for (const [n, k] of PPR_FLAGS) {
    const e = find(n)
    if (e && !e.attrs.length && !e.kids.length) {
      attrs.push([k, true])
      used.add(e)
    }
  }
  const np = find('w:numPr')
  if (np) {
    const ks = kidsEl(np)
    const nid = ks.find((k) => k.name === 'w:numId')
    const il = ks.find((k) => k.name === 'w:ilvl')
    const simple =
      ks.every((k) => k.name === 'w:numId' || k.name === 'w:ilvl') &&
      ks.every((k) => onlyAttrs(k, ['w:val']) && attr(k, 'w:val') !== undefined)
    if (nid && simple && np.attrs.length === 0) {
      attrs.push(['num', attr(nid, 'w:val')!])
      if (il) attrs.push(['lvl', attr(il, 'w:val')!])
      used.add(np)
    }
  }
  const group = (n: string, map: readonly (readonly [string, string])[]) => {
    const e = find(n)
    if (
      !e ||
      !onlyAttrs(
        e,
        map.map(([a]) => a),
      ) ||
      !e.attrs.length
    )
      return
    for (const [a, k] of map) {
      const v = attr(e, a)
      if (v !== undefined) attrs.push([k, v])
    }
    used.add(e)
  }
  group('w:spacing', SPACING)
  group('w:ind', IND)
  const jc = find('w:jc')
  if (jc && onlyAttrs(jc, ['w:val']) && attr(jc, 'w:val')) {
    attrs.push(['jc', attr(jc, 'w:val')!])
    used.add(jc)
  }
  const rest = kids.filter((k) => !used.has(k))
  if (rest.length) attrs.push(['x', putRaw(cx, rest)])
  return style === undefined ? { attrs } : { attrs, style }
}

function attrsToPpr(a: Map<string, AttrV>, style: string | undefined, cx: Cx): XEl | null {
  const kids: XEl[] = []
  const g = (k: string) => {
    const v = a.get(k)
    return typeof v === 'string' ? v : undefined
  }
  if (style) kids.push(el('w:pStyle', [['w:val', style]]))
  for (const [n, k] of PPR_FLAGS) if (a.has(k)) kids.push(el(n))
  if (g('num') !== undefined)
    kids.push(
      el(
        'w:numPr',
        [],
        [
          ...(g('lvl') !== undefined ? [el('w:ilvl', [['w:val', g('lvl')!]])] : []),
          el('w:numId', [['w:val', g('num')!]]),
        ],
      ),
    )
  for (const [n, map] of [
    ['w:spacing', SPACING],
    ['w:ind', IND],
  ] as const) {
    const at: [string, string][] = []
    for (const [x, k] of map) if (g(k) !== undefined) at.push([x, g(k)!])
    if (at.length) kids.push(el(n, at))
  }
  if (g('jc') !== undefined) kids.push(el('w:jc', [['w:val', g('jc')!]]))
  if (g('x')) kids.push(...cx.raw.kids(g('x')!))
  if (!kids.length) return null
  const ppr = el('w:pPr', [], kids)
  sortChildren(ppr)
  return ppr
}

// ---------- inline extraction ----------
const TEXT_BAD = /[\t\n\r]/
function rawAtom(e: XEl, cx: Cx, link?: Link): Item {
  cx.stats.atoms++
  return { k: 'a', s: 'x:' + cx.raw.put(serializeXml(e)), st: new Map(), link }
}

function runItems(r: XEl, cx: Cx, link?: Link): Item[] {
  if (r.attrs.length) return [rawAtom(r, cx, link)]
  const kids = kidsEl(r)
  const rpr = kids.find((k) => k.name === 'w:rPr')
  const content = kids.filter((k) => k.name !== 'w:rPr')
  if (!content.length) return []
  const st = rprToState(rpr, cx.raw)
  if (content.length === 1) {
    const c = content[0]!
    const ref = (name: string, key: string): Item[] | null =>
      c.name === name && onlyAttrs(c, ['w:id']) && attr(c, 'w:id')
        ? [{ k: 'a', s: `${key}:${attr(c, 'w:id')}`, st, link }]
        : null
    const r1 =
      ref('w:footnoteReference', 'fn') ??
      ref('w:endnoteReference', 'en') ??
      ref('w:commentReference', 'cr')
    if (r1) return r1
    if (!c.attrs.length && !c.kids.length && c.name === 'w:footnoteRef')
      return [{ k: 'a', s: 'fnr', st, link }]
    if (!c.attrs.length && !c.kids.length && c.name === 'w:endnoteRef')
      return [{ k: 'a', s: 'enr', st, link }]
    if (c.name === 'w:br' && c.attrs.length === 1 && attr(c, 'w:type') === 'page')
      return [{ k: 'a', s: 'pg', st, link }]
  }
  let s = ''
  for (const c of content) {
    const textOnly = c.kids.every((k) => k.t === 'tx')
    const raw = textOnly ? c.kids.map((k) => (k.t === 'tx' ? k.s : '')).join('') : ''
    const t = attr(c, 'xml:space') === 'preserve' ? raw : trimXmlSpace(raw)
    if (c.name === 'w:t' && onlyAttrs(c, ['xml:space']) && textOnly && !TEXT_BAD.test(t)) s += t
    else if (c.name === 'w:tab' && !c.attrs.length && !c.kids.length) s += '\t'
    else if (c.name === 'w:br' && !c.attrs.length && !c.kids.length) s += '\n'
    else return [rawAtom(r, cx, link)]
  }
  return s ? [{ k: 't', s, st, link }] : []
}

const HYPERLINK_ATTRS = ['r:id', 'w:anchor', 'w:history', 'w:tooltip']

function extractItems(kids: XEl[], cx: Cx, link?: Link): Item[] {
  const out: Item[] = []
  const atom = (s: string) => out.push({ k: 'a', s, st: new Map(), link })
  const single = (c: XEl, name: string) =>
    c.attrs.length === 1 && c.attrs[0]![0] === name ? c.attrs[0]![1] : undefined
  for (const c of kids) {
    const rid = attr(c, 'r:id')
    const anchor = attr(c, 'w:anchor')
    if (c.name === 'w:r') out.push(...runItems(c, cx, link))
    else if (
      c.name === 'w:hyperlink' &&
      !link &&
      onlyAttrs(c, HYPERLINK_ATTRS) &&
      (rid === undefined) !== (anchor === undefined) &&
      (rid === undefined || rid.startsWith('@hyperlink!')) &&
      kidsEl(c).length > 0 &&
      kidsEl(c).every((k) => k.name === 'w:r')
    ) {
      const tip = attr(c, 'w:tooltip')
      const target = rid ? rid.slice('@hyperlink!'.length) : '#' + anchor
      out.push(...extractItems(kidsEl(c), cx, tip ? { target, tip } : { target }))
    } else if (c.name === 'w:bookmarkStart' && single(c, 'w:name') !== undefined && !c.kids.length)
      atom('bm:' + single(c, 'w:name'))
    else if (c.name === 'w:bookmarkEnd' && single(c, 'w:name') !== undefined && !c.kids.length)
      atom('/bm:' + single(c, 'w:name'))
    else if (c.name === 'w:commentRangeStart' && single(c, 'w:id') !== undefined && !c.kids.length)
      atom('cm:' + single(c, 'w:id'))
    else if (c.name === 'w:commentRangeEnd' && single(c, 'w:id') !== undefined && !c.kids.length)
      atom('/cm:' + single(c, 'w:id'))
    else out.push(rawAtom(c, cx, link))
  }
  const merged: Item[] = []
  for (const it of out) {
    const p = merged[merged.length - 1]
    if (p && p.k === 't' && it.k === 't' && stateEq(p.st, it.st) && linkEq(p.link, it.link))
      p.s += it.s
    else merged.push(it)
  }
  return merged
}

// ---------- decode inline ----------
function atomToXml(it: Item, cx: Cx): XEl[] {
  const i = it.s.indexOf(':')
  const kind = i < 0 ? it.s : it.s.slice(0, i)
  const arg = i < 0 ? '' : it.s.slice(i + 1)
  const run = (inner: XEl): XEl => {
    const rpr = stateToRpr(it.st, cx.raw)
    return el('w:r', [], [...(rpr ? [rpr] : []), inner])
  }
  switch (kind) {
    case 'x':
      return cx.raw.kids(arg)
    case 'bm':
      return [el('w:bookmarkStart', [['w:name', arg]])]
    case '/bm':
      return [el('w:bookmarkEnd', [['w:name', arg]])]
    case 'cm':
      return [el('w:commentRangeStart', [['w:id', arg]])]
    case '/cm':
      return [el('w:commentRangeEnd', [['w:id', arg]])]
    case 'cr':
      return [run(el('w:commentReference', [['w:id', arg]]))]
    case 'fn':
      return [run(el('w:footnoteReference', [['w:id', arg]]))]
    case 'en':
      return [run(el('w:endnoteReference', [['w:id', arg]]))]
    case 'fnr':
      return [run(el('w:footnoteRef'))]
    case 'enr':
      return [run(el('w:endnoteRef'))]
    default:
      return [run(el('w:br', [['w:type', 'page']]))]
  }
}

function itemsToXml(items: Item[], cx: Cx): XNode[] {
  const out: XNode[] = []
  let group: { link: Link; el: XEl } | null = null
  for (const it of items) {
    const nodes: XEl[] = []
    if (it.k === 'a') nodes.push(...atomToXml(it, cx))
    else {
      const rpr = stateToRpr(it.st, cx.raw)
      const kids: XEl[] = []
      for (const seg of it.s.split(/(\t|\n)/)) {
        if (seg === '\t') kids.push(el('w:tab'))
        else if (seg === '\n') kids.push(el('w:br'))
        else if (seg)
          kids.push(el('w:t', /^\s|\s$/.test(seg) ? [['xml:space', 'preserve']] : [], [tx(seg)]))
      }
      nodes.push(el('w:r', [], [...(rpr ? [rpr] : []), ...kids]))
    }
    if (!it.link) {
      group = null
      out.push(...nodes)
      continue
    }
    if (!group || !linkEq(group.link, it.link)) {
      const t = it.link.target
      const h = t.startsWith('#')
        ? el('w:hyperlink', [
            ['w:anchor', t.slice(1)],
            ['w:history', '1'],
          ])
        : el('w:hyperlink', [
            ['r:id', '@hyperlink!' + t],
            ['w:history', '1'],
          ])
      if (it.link.tip) h.attrs.push(['w:tooltip', it.link.tip])
      group = { link: it.link, el: h }
      out.push(h)
    }
    group.el.kids.push(...nodes)
  }
  return out
}

// ---------- paragraph ----------
/**
 * A comment reference whose range does not end in this paragraph: the engine anchors such a
 * comment on the run next to the reference, so the paragraph's run boundaries are content and
 * it stays raw (the text merges equal runs).
 */
function rangelessCommentReference(p: XEl): boolean {
  const refs = new Set<string>()
  const ends = new Set<string>()
  walk(p, (e) => {
    const id = attr(e, 'w:id')
    if (id === undefined) return
    if (e.name === 'w:commentReference') refs.add(id)
    else if (e.name === 'w:commentRangeEnd') ends.add(id)
  })
  return [...refs].some((id) => !ends.has(id))
}

function encodeParagraph(p: XEl, cx: Cx, path: string, wrap: boolean): Blk | null {
  if (p.attrs.some(([k]) => k !== 'w14:paraId')) return null
  const kids = kidsEl(p)
  const ppr = kids.find((k) => k.name === 'w:pPr')
  if (ppr && kids[0] !== ppr) return null
  if (rangelessCommentReference(p)) return null
  const { attrs, style } = pprToAttrs(ppr, cx)
  const items = extractItems(
    kids.filter((k) => k !== ppr),
    cx,
  )
  const lines = itemsToLines(wrap ? wrapSentences(items) : items)
  const level = style ? cx.headings.idToLevel.get(style) : undefined
  const a: [string, AttrV][] = level || !style ? attrs : [['s', style], ...attrs]
  const text = items
    .map((i) => (i.k === 't' ? i.s : ''))
    .join('')
    .slice(0, 40)
  const pid = attr(p, 'w14:paraId')?.toLowerCase()
  const explicit = !cx.derivedIds && !!pid && /^[0-7][0-9a-f]{7}$/.test(pid) && !cx.used.has(pid)
  if (explicit) take(cx, pid!)
  const id = explicit ? pid! : mkId(cx, path + '|p|' + text)
  const content = lines.length === 1 && lines[0] === '' ? [] : lines
  return { id, kind: level ? 'h' + level : 'p', attrs: a, content, kids: [], line: 0, explicit }
}

function decodeParagraph(b: Blk, cx: Cx, path: string): XEl {
  const a = new Map(b.attrs)
  const hm = /^h([1-9])$/.exec(b.kind)
  const s = a.get('s')
  const style = hm
    ? (cx.headings.levelToId.get(+hm[1]!) ?? 'Heading' + hm[1])
    : typeof s === 'string'
      ? s
      : undefined
  const ppr = attrsToPpr(a, style, cx)
  const items = linesToItems(b.content, { path, line: b.line })
  return el('w:p', cx.paraIds ? [['w14:paraId', b.id.toUpperCase()]] : [], [
    ...(ppr ? [ppr] : []),
    ...itemsToXml(items, cx),
  ])
}

// ---------- table ----------
function encodeTable(t: XEl, cx: Cx, path: string): Blk | null {
  if (t.attrs.length) return null
  const kids = kidsEl(t)
  const [tblPr, grid] = kids
  const rows = kids.slice(2)
  if (
    tblPr?.name !== 'w:tblPr' ||
    grid?.name !== 'w:tblGrid' ||
    rows.some((r) => r.name !== 'w:tr')
  )
    return null
  const cols = kidsEl(grid)
  if (
    grid.attrs.length ||
    !cols.every((c) => c.name === 'w:gridCol' && c.attrs.length === 1 && attr(c, 'w:w'))
  )
    return null
  if (tblPr.attrs.length) return null
  const attrs: [string, AttrV][] = []
  const pk = kidsEl(tblPr)
  const ts = pk.find((k) => k.name === 'w:tblStyle' && onlyAttrs(k, ['w:val']) && attr(k, 'w:val'))
  if (ts) attrs.push(['s', attr(ts, 'w:val')!])
  attrs.push(['grid', cols.map((c) => attr(c, 'w:w')!).join(',') || '-'])
  const rest = pk.filter((k) => k !== ts)
  if (rest.length) attrs.push(['x', putRaw(cx, rest)])
  const blk: Blk = {
    id: mkId(cx, path + '|tbl'),
    kind: 'tbl',
    attrs,
    content: [],
    kids: [],
    line: 0,
  }
  for (let ri = 0; ri < rows.length; ri++) {
    const r = rows[ri]!
    if (r.attrs.length) return null
    const rk = kidsEl(r)
    const lead = rk.filter((k) => k.name === 'w:tblPrEx' || k.name === 'w:trPr')
    const cells = rk.slice(lead.length)
    if (
      rk.slice(0, lead.length).some((k) => !lead.includes(k)) ||
      cells.some((c) => c.name !== 'w:tc')
    )
      return null
    const row: Blk = {
      id: mkId(cx, `${path}|r${ri}`),
      kind: 'row',
      attrs: lead.length ? [['x', putRaw(cx, lead)]] : [],
      content: [],
      kids: [],
      line: 0,
    }
    for (let ci = 0; ci < cells.length; ci++) {
      const c = cells[ci]!
      if (c.attrs.length) return null
      const ck = kidsEl(c)
      const tcPr = ck[0]?.name === 'w:tcPr' ? ck[0] : undefined
      if (ck.some((k, i) => k.name === 'w:tcPr' && i > 0) || (tcPr && tcPr.attrs.length))
        return null
      const ca: [string, AttrV][] = []
      if (tcPr) {
        const tk = kidsEl(tcPr)
        const used = new Set<XEl>()
        const w = tk.find((k) => k.name === 'w:tcW')
        if (w && w.attrs.length === 2 && attr(w, 'w:type') === 'dxa' && attr(w, 'w:w')) {
          ca.push(['w', attr(w, 'w:w')!])
          used.add(w)
        }
        const gs = tk.find((k) => k.name === 'w:gridSpan')
        if (gs && gs.attrs.length === 1 && attr(gs, 'w:val')) {
          ca.push(['span', attr(gs, 'w:val')!])
          used.add(gs)
        }
        const vm = tk.find((k) => k.name === 'w:vMerge')
        if (vm && onlyAttrs(vm, ['w:val']) && attr(vm, 'w:val') !== 'cont') {
          ca.push(['vm', attr(vm, 'w:val') ?? 'cont'])
          used.add(vm)
        }
        const rest2 = tk.filter((k) => !used.has(k))
        if (rest2.length) ca.push(['x', putRaw(cx, rest2)])
      }
      const cell: Blk = {
        id: mkId(cx, `${path}|r${ri}c${ci}`),
        kind: 'cell',
        attrs: ca,
        content: [],
        kids: [],
        line: 0,
      }
      ck.filter((k) => k !== tcPr).forEach((b, bi) =>
        cell.kids.push(encodeBlock(b, cx, `${path}/${ri}.${ci}.${bi}`)),
      )
      row.kids.push(cell)
    }
    blk.kids.push(row)
  }
  return blk
}

function decodeTable(b: Blk, cx: Cx, path: string): XEl {
  const a = new Map(b.attrs)
  const str = (m: Map<string, AttrV>, k: string) => {
    const v = m.get(k)
    return typeof v === 'string' ? v : undefined
  }
  const pk: XEl[] = []
  if (str(a, 's')) pk.push(el('w:tblStyle', [['w:val', str(a, 's')!]]))
  if (str(a, 'x')) pk.push(...cx.raw.kids(str(a, 'x')!))
  const tblPr = el('w:tblPr', [], pk)
  sortChildren(tblPr)
  const grid = str(a, 'grid') ?? '-'
  const cols = grid === '-' ? [] : grid.split(',')
  const tbl = el(
    'w:tbl',
    [],
    [
      tblPr,
      el(
        'w:tblGrid',
        [],
        cols.map((w) => el('w:gridCol', [['w:w', w]])),
      ),
    ],
  )
  for (const r of b.kids) {
    if (r.kind !== 'row')
      throw new GladdocError('syntax', `a ${r.kind} inside a table`, path, r.line)
    const ra = new Map(r.attrs)
    const tr = el('w:tr', [], str(ra, 'x') ? cx.raw.kids(str(ra, 'x')!) : [])
    for (const c of r.kids) {
      if (c.kind !== 'cell')
        throw new GladdocError('syntax', `a ${c.kind} inside a row`, path, c.line)
      const ca = new Map(c.attrs)
      const tk: XEl[] = []
      if (str(ca, 'w'))
        tk.push(
          el('w:tcW', [
            ['w:w', str(ca, 'w')!],
            ['w:type', 'dxa'],
          ]),
        )
      if (str(ca, 'span')) tk.push(el('w:gridSpan', [['w:val', str(ca, 'span')!]]))
      if (str(ca, 'vm'))
        tk.push(el('w:vMerge', str(ca, 'vm') === 'cont' ? [] : [['w:val', str(ca, 'vm')!]]))
      if (str(ca, 'x')) tk.push(...cx.raw.kids(str(ca, 'x')!))
      const tcPr = tk.length ? el('w:tcPr', [], tk) : null
      if (tcPr) sortChildren(tcPr)
      tr.kids.push(
        el('w:tc', [], [...(tcPr ? [tcPr] : []), ...c.kids.map((k) => decodeBlock(k, cx, path))]),
      )
    }
    tbl.kids.push(tr)
  }
  return tbl
}

// ---------- generic ----------
function rawBlk(e: XEl, cx: Cx, path: string): Blk {
  cx.stats.raw++
  return {
    id: mkId(cx, path + '|raw|' + e.name),
    kind: 'raw',
    attrs: [['x', cx.raw.put(serializeXml(e))]],
    content: [],
    kids: [],
    line: 0,
  }
}

/** decoded through the text form, as a reader of the file would see the block */
function viaText(b: Blk, cx: Cx): XEl {
  const lines: string[] = []
  blkToLines(b, 0, lines)
  const back = parseBlocks(lines, 'verify')[0]!
  return decodeBlock(back, cx, 'verify')
}

/** One body element as a block: text when it verifies, else raw. */
export function encodeBlock(e: XEl, cx: Cx, path: string): Blk {
  const mark = cx.log.length
  const attempt = (b: Blk | null) => {
    if (!b) return false
    try {
      return canon(viaText(b, cx)) === canon(e)
    } catch {
      return false
    }
  }
  if (e.name === 'w:p') {
    for (const wrap of cx.wrap ? [true, false] : [false]) {
      rollback(cx, mark)
      const b = encodeParagraph(e, cx, path, wrap)
      if (!b) break
      if (attempt(b)) {
        cx.stats.semantic++
        if (cx.wrap && !wrap) cx.stats.wrapFallback++
        return b
      }
    }
  } else if (e.name === 'w:tbl') {
    const b = encodeTable(e, cx, path)
    if (b && attempt(b)) {
      cx.stats.semantic++
      return b
    }
  }
  rollback(cx, mark)
  return rawBlk(e, cx, path)
}

/** A block back to OOXML; `path` names the file in errors. */
export function decodeBlock(b: Blk, cx: Cx, path: string): XEl {
  if (b.kind === 'p' || /^h[1-9]$/.test(b.kind)) return decodeParagraph(b, cx, path)
  if (b.kind === 'tbl') return decodeTable(b, cx, path)
  if (b.kind === 'raw') {
    const x = new Map(b.attrs).get('x')
    const els = typeof x === 'string' ? cx.raw.kids(x) : []
    if (els.length !== 1)
      throw new GladdocError('syntax', 'a raw block holds one element', path, b.line)
    return els[0]!
  }
  throw new GladdocError('syntax', `a ${b.kind} block here`, path, b.line)
}
