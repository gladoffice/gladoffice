// SPDX-License-Identifier: Apache-2.0
// The element rules: each fixes one thing that makes Word, Excel or PowerPoint refuse a
// file or offer to repair it (docs/spec/architecture.md, Office compatibility on save).
import orderJson from './order.json'
import {
  append,
  attr,
  child,
  children,
  escapeText,
  make,
  setAttr,
  textOf,
  touch,
  walk,
  type El,
} from './xml'

/** container -> child -> rank (the schema's sequence order) */
const ORDER = new Map(
  Object.entries(orderJson as Record<string, string>).map(([container, ranks]) => {
    const own = container.split(':')[0] + ':'
    const map = new Map<string, number>()
    ranks.split(' ').forEach((names, rank) => {
      for (const n of names.split('|')) map.set(n.includes(':') ? n : own + n, rank)
    })
    return [container, map]
  }),
)
/** containers that share a table with another name (cached: every element asks) */
const tables = new Map<string, Map<string, number> | undefined>()
function table(name: string) {
  if (tables.has(name)) return tables.get(name)
  const local = name.slice(name.indexOf(':') + 1)
  let t = ORDER.get(name)
  if (local === 'spPr' && name !== 'w:spPr') t = ORDER.get('a:spPr')
  else if (/^a:(lvl\dpPr|defPPr)$/.test(name)) t = ORDER.get('a:pPr')
  else if (name === 'a:defRPr' || name === 'a:endParaRPr') t = ORDER.get('a:rPr')
  tables.set(name, t)
  return t
}

/** The place of a child `name` in `container`: alternatives of one another, of which there is one
 * at most (a solid and a gradient fill), have the same. */
export const slotOf = (container: string, name: string): number | string =>
  table(container)?.get(name) ?? name

/** Put `el`'s children in schema order; a child the table does not know stays after its
 * preceding sibling. Returns true when it moved something. */
export function order(el: El): boolean {
  const ranks = table(el.name)
  if (!ranks) return false
  const els = children(el)
  if (els.length < 2) return false
  if (el.kids.some((k) => typeof k === 'string' && k.trim())) return false
  let prev = -1
  const keyed = els.map((e, i) => {
    prev = ranks.get(e.name) ?? prev
    return { e, rank: prev, i }
  })
  if (keyed.every((k, i) => i === 0 || keyed[i - 1]!.rank <= k.rank)) return false
  keyed.sort((a, b) => a.rank - b.rank || a.i - b.i)
  let n = 0
  el.kids = el.kids.map((k) => (typeof k === 'string' ? k : keyed[n++]!.e))
  touch(el)
  return true
}

/** Hands out drawing ids: the first use of an id keeps it, a repeat or a missing one gets a new one. */
export function idAllocator(existing: Iterable<number>) {
  let next = Math.max(0, ...existing) + 1
  const seen = new Set<number>()
  return (el: El, nameIfMissing: string) => {
    const raw = attr(el, 'id')
    const id = raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : NaN
    if (Number.isFinite(id) && !seen.has(id)) seen.add(id)
    else {
      seen.add(next)
      setAttr(el, 'id', String(next++))
    }
    if (attr(el, 'name') === undefined) setAttr(el, 'name', `${nameIfMissing} ${attr(el, 'id')}`)
  }
}
export const ids = (root: El, name: string) =>
  walk(root)
    .filter((e) => e.name === name)
    .map((e) => Number(attr(e, 'id')))
    .filter(Number.isFinite)

const EMU = (v: string | undefined) => (v && /^\d+$/.test(v) ? v : '0')

/** `parent`'s child `name`, added from `markup` when missing (first, or at the end for ordering to place) */
function ensure(parent: El, name: string, markup: string, first = false): El {
  const found = child(parent, name)
  if (found) return found
  const el = make(parent, markup)
  append(parent, el)
  if (first) parent.kids.unshift(parent.kids.pop()!)
  return el
}

/** Word: every inline or floating drawing has a wp:docPr; a picture has its nvPicPr and spPr. */
export function wordDrawings(root: El, nextId: ReturnType<typeof idAllocator>): void {
  for (const el of walk(root)) {
    if (el.name === 'wp:inline' || el.name === 'wp:anchor') {
      nextId(ensure(el, 'wp:docPr', '<wp:docPr/>'), 'Picture')
    } else if (el.name === 'pic:pic') {
      let up: El | null = el
      while (up && up.name !== 'wp:inline' && up.name !== 'wp:anchor') up = up.parent
      // the picture's own id and name follow its drawing's (what Word writes)
      const docPr = up && child(up, 'wp:docPr')
      const nv = ensure(el, 'pic:nvPicPr', '<pic:nvPicPr/>')
      const c = ensure(nv, 'pic:cNvPr', '<pic:cNvPr/>')
      if (attr(c, 'id') === undefined) setAttr(c, 'id', (docPr && attr(docPr, 'id')) ?? '0')
      if (attr(c, 'name') === undefined)
        setAttr(c, 'name', (docPr && attr(docPr, 'name')) ?? 'Picture')
      ensure(nv, 'pic:cNvPicPr', '<pic:cNvPicPr/>')
      if (!child(el, 'pic:spPr')) {
        const ext = up && child(up, 'wp:extent')
        const size = `cx="${EMU(ext ? attr(ext, 'cx') : undefined)}" cy="${EMU(ext ? attr(ext, 'cy') : undefined)}"`
        append(
          el,
          make(
            el,
            `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`,
          ),
        )
      }
    }
  }
}

/** Word: a table has w:tblPr and w:tblGrid; a cell ends with a paragraph. */
export function wordTables(root: El): void {
  for (const el of walk(root)) {
    if (el.name === 'w:tc') {
      const last = children(el)
        .filter((k) => k.name !== 'w:tcPr')
        .pop()
      if (!last || last.name === 'w:tbl') append(el, make(el, '<w:p/>'))
    }
    if (el.name !== 'w:tbl' || child(el, 'w:tblGrid')) continue
    let pr = child(el, 'w:tblPr')
    if (!pr) {
      pr = make(el, '<w:tblPr/>')
      insertBefore(
        el,
        pr,
        children(el).find((k) => k.name === 'w:tr'),
      )
    }
    insertBefore(el, make(el, gridXml(el)), children(el)[children(el).indexOf(pr) + 1])
  }
}
function insertBefore(parent: El, el: El, ref: El | undefined) {
  append(parent, el)
  parent.kids.pop()
  const at = ref ? parent.kids.indexOf(ref) : parent.kids.length
  parent.kids.splice(at, 0, el)
}
/** grid columns from the cells' widths (twips); an even split when the rows do not say */
function gridXml(tbl: El): string {
  const rows = children(tbl, 'w:tr').map((tr) =>
    children(tr, 'w:tc').flatMap((tc) => {
      const pr = child(tc, 'w:tcPr')
      const gs = pr && child(pr, 'w:gridSpan')
      const span = Number((gs && attr(gs, 'w:val')) || 1)
      const w = pr && child(pr, 'w:tcW')
      const dxa = w && (attr(w, 'w:type') ?? 'dxa') === 'dxa' ? Number(attr(w, 'w:w')) : NaN
      return Array.from({ length: Math.max(1, span) }, () => dxa / Math.max(1, span))
    }),
  )
  const cols = Math.max(1, ...rows.map((r) => r.length))
  const known = rows.find((r) => r.length === cols && r.every((w) => w > 0))
  const pr = child(tbl, 'w:tblPr')
  const tblW = pr && child(pr, 'w:tblW')
  const total = tblW && attr(tblW, 'w:type') === 'dxa' ? Number(attr(tblW, 'w:w')) || 9000 : 9000
  const widths = known ?? Array.from({ length: cols }, () => total / cols)
  return `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${Math.round(w)}"/>`).join('')}</w:tblGrid>`
}

/** PowerPoint and Excel drawings: every shape's non-visual properties have a cNvPr with an id. */
export function shapeIds(root: El, prefix: 'p' | 'xdr'): void {
  const nv = /^(p|xdr):nv(Sp|Pic|GrpSp|CxnSp|GraphicFrame)Pr$/
  const nextId = idAllocator(ids(root, `${prefix}:cNvPr`))
  // the two branches of a markup-compatibility block are one shape, so Office gives them one id
  const fallbacks = walk(root).filter((el) => el.name === 'mc:Fallback')
  const again = new Set(fallbacks.flatMap((el) => walk(el)))
  for (const el of walk(root)) {
    if (!nv.test(el.name) || !el.name.startsWith(prefix + ':')) continue
    if (el.parent?.name === 'p:spTree' && el.name === 'p:nvGrpSpPr') continue
    const label = again.has(el) && child(el, `${prefix}:cNvPr`)
    if (label && attr(label, 'id')) continue
    nextId(ensure(el, `${prefix}:cNvPr`, `<${prefix}:cNvPr/>`, true), 'Shape')
  }
  // a picture needs its spPr (it may be empty)
  for (const el of walk(root))
    if (el.name === `${prefix}:pic`) ensure(el, `${prefix}:spPr`, `<${prefix}:spPr/>`)
}

const TEXT = new Set(['w:t', 'w:delText', 'w:instrText', 'x:t'])
/** Text with leading or trailing spaces keeps them only with xml:space="preserve". */
export function preserveSpaces(root: El): void {
  for (const el of walk(root)) {
    if (!TEXT.has(el.name) || attr(el, 'xml:space')) continue
    const text = el.kids.length === 1 && typeof el.kids[0] === 'string' ? el.kids[0] : ''
    if (text !== text.trim()) setAttr(el, 'xml:space', 'preserve')
  }
}

const CELL_TEXT_MAX = 32_767
/** Cuts a cell's text where Excel does, which calls a longer one damage; whether any was. */
export function cutCellTexts(root: El): boolean {
  let cut = false
  for (const cell of walk(root)) {
    // a text is never longer than its markup
    if ((cell.name !== 'x:si' && cell.name !== 'x:is') || cell.e - cell.s <= CELL_TEXT_MAX) continue
    let room = CELL_TEXT_MAX
    // a phonetic run (`rPh`) is no part of the text
    for (const el of [cell, ...children(cell, 'x:r')].flatMap((run) => children(run, 'x:t'))) {
      // one character may be written `_xHHHH_`
      const characters = textOf(el).match(/_x[\dA-Fa-f]{4}_|[^]/g) ?? []
      if (characters.length > room) {
        const kept = characters.slice(0, room).join('')
        el.kids = [escapeText(kept.replace(/[\ud800-\udbff]$/, ''))]
        touch(el)
        cut = true
      }
      room -= Math.min(room, characters.length)
    }
  }
  return cut
}

export function orderAll(root: El): void {
  for (const el of walk(root)) order(el)
}
