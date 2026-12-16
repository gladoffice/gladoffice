// SPDX-License-Identifier: Apache-2.0
// Ids carried over from the previous files: sheets by name, then by position; rows by the
// longest common subsequence of their content, then by similarity in order (a row with a
// partner keeps its id). A first import derives every id from the sheet name and the row, so
// two people importing one xlsx get the same files.
import { cellText } from './gst'
import { freshId } from './ids'
import { isRow, rowsOf, type Row, type RowItem, type Sheet } from './model'

const sigOf = (it: RowItem): string =>
  isRow(it)
    ? 'r' + JSON.stringify(it.attrs) + '|' + it.cells.map(cellText).join('\n')
    : 'g' + it.gap

/**
 * Give every sheet its id: previous sheets by name, then by position; a new sheet's id is
 * derived from its name (so two branches that add a sheet of one name write one file). Order
 * keys are carried too: a kept sheet keeps its key while the keys stay increasing, a new sheet
 * gets one between its neighbours (or 1000 after the last).
 */
export function assignSheetIds(
  sheets: Omit<Sheet, 'id'>[],
  prev: Sheet[],
): Map<Omit<Sheet, 'id'>, Sheet | undefined> {
  const byName = new Map(prev.map((s) => [s.name, s]))
  const used = new Set<string>()
  const partner = new Map<Omit<Sheet, 'id'>, Sheet | undefined>()
  const names = new Set(sheets.map((s) => s.name))
  for (const s of sheets) partner.set(s, byName.get(s.name))
  const taken = new Set([...partner.values()].filter(Boolean))
  sheets.forEach((s, i) => {
    const p = prev[i]
    if (!partner.get(s) && p && !taken.has(p) && !names.has(p.name)) {
      partner.set(s, p)
      taken.add(p)
    }
  })
  for (const s of sheets) {
    const p = partner.get(s)
    if (p && !used.has(p.id)) used.add(((s as Sheet).id = p.id))
  }
  for (const s of sheets) if (!(s as Sheet).id) (s as Sheet).id = freshId(used, 'sheet:' + s.name)
  // order keys
  let last = 0
  sheets.forEach((s, i) => {
    const p = partner.get(s)
    if (p && p.order > last) s.order = p.order
    else {
      const next = sheets.slice(i + 1).find((t) => (partner.get(t)?.order ?? 0) > last)
      const bound = next ? partner.get(next)!.order : Infinity
      s.order =
        bound - last > 1000
          ? last + 1000
          : bound - last > 1
            ? Math.floor((last + bound) / 2)
            : last + 1
    }
    last = s.order
  })
  return partner
}

/** Row ids for a sheet: from its previous version when there is one. */
export function assignRowIds(sh: Sheet, prev: Sheet | undefined): void {
  if (sh.raw !== undefined) return
  const now = rowsOf(sh)
  const old = prev && prev.raw === undefined ? rowsOf(prev) : []
  if (old.length) {
    const a = old.map(sigOf)
    const b = now.map(sigOf)
    let i = 0
    let j = 0
    for (const [oi, nj] of [...lcs(a, b), [a.length, b.length] as [number, number]]) {
      pairBlock(old.slice(i, oi).filter(isRow), now.slice(j, nj).filter(isRow))
      if (oi < a.length) {
        const n = now[nj]!
        if (isRow(n)) n.id = (old[oi] as Row).id
      }
      i = oi + 1
      j = nj + 1
    }
  }
  const used = new Set<string>()
  for (const it of now) if (isRow(it) && it.id) used.add(it.id)
  for (const it of now)
    if (isRow(it) && !it.id) it.id = freshId(used, old.length ? undefined : `${sh.name}:${it.num}`)
}

/**
 * The matched index pairs of a longest common subsequence (Myers' O(ND) on the part between the
 * common prefix and suffix; past a budget of differences the middle is left unmatched).
 */
export function lcs(a: string[], b: string[], budget = 4000): [number, number][] {
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  let ea = a.length
  let eb = b.length
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) {
    ea--
    eb--
  }
  const out: [number, number][] = []
  for (let k = 0; k < s; k++) out.push([k, k])
  // a loop, not push(...): the middle can match more rows than a call takes arguments
  for (const pair of myers(a, b, s, ea, s, eb, budget)) out.push(pair)
  for (let k = 0; ea + k < a.length; k++) out.push([ea + k, eb + k])
  return out
}

function myers(
  a: string[],
  b: string[],
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  budget: number,
): [number, number][] {
  const n = a1 - a0
  const m = b1 - b0
  if (!n || !m) return []
  const max = Math.min(n + m, budget)
  const off = max + 1
  const v = new Int32Array(2 * max + 3)
  const trace: Int32Array[] = []
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[off + k - 1]! < v[off + k + 1]!)
          ? v[off + k + 1]!
          : v[off + k - 1]! + 1
      let y = x - k
      while (x < n && y < m && a[a0 + x] === b[b0 + y]) {
        x++
        y++
      }
      v[off + k] = x
      if (x >= n && y >= m) return backtrack(trace, v, d, k, off, a, b, a0, b0)
    }
  }
  return []
}

function backtrack(
  trace: Int32Array[],
  last: Int32Array,
  dEnd: number,
  kEnd: number,
  off: number,
  a: string[],
  b: string[],
  a0: number,
  b0: number,
): [number, number][] {
  const out: [number, number][] = []
  let x = last[off + kEnd]!
  let y = x - kEnd
  for (let d = dEnd; d > 0; d--) {
    const v = trace[d]!
    const k = x - y
    const prevK = k === -d || (k !== d && v[off + k - 1]! < v[off + k + 1]!) ? k + 1 : k - 1
    const px = v[off + prevK]!
    const py = px - prevK
    while (x > px && y > py && a[a0 + x - 1] === b[b0 + y - 1]) {
      out.push([a0 + x - 1, b0 + y - 1])
      x--
      y--
    }
    x = px
    y = py
  }
  while (x > 0 && y > 0) {
    out.push([a0 + x - 1, b0 + y - 1])
    x--
    y--
  }
  return out.reverse()
}

/** 1 for identical rows; a cell in both rows with other content counts half */
function similarity(a: Row, b: Row): number {
  const da = new Map(a.cells.map((c) => [c.col, cellText(c)]))
  const db = new Map(b.cells.map((c) => [c.col, cellText(c)]))
  if (!da.size && !db.size) return JSON.stringify(a.attrs) === JSON.stringify(b.attrs) ? 1 : 0.5
  let same = 0
  let near = 0
  for (const [k, v] of da) {
    if (!db.has(k)) continue
    if (db.get(k) === v) same++
    else near++
  }
  return (same + 0.5 * near) / Math.max(da.size, db.size, 1)
}

/** Pair the rows of a replaced block in order by similarity (a small DP; blocks are short). */
function pairBlock(olds: Row[], news: Row[]): void {
  if (!olds.length || !news.length) return
  if (olds.length === news.length || olds.length * news.length > 40000) {
    for (let k = 0; k < Math.min(olds.length, news.length); k++) news[k]!.id = olds[k]!.id
    return
  }
  const sim = olds.map((o) => news.map((n) => similarity(o, n)))
  const best = Array.from({ length: olds.length + 1 }, () => new Float64Array(news.length + 1))
  for (let a = olds.length - 1; a >= 0; a--)
    for (let b = news.length - 1; b >= 0; b--) {
      const take = sim[a]![b]! >= 0.5 ? sim[a]![b]! + best[a + 1]![b + 1]! : -1
      best[a]![b] = Math.max(take, best[a + 1]![b]!, best[a]![b + 1]!)
    }
  let a = 0
  let b = 0
  while (a < olds.length && b < news.length) {
    if (sim[a]![b]! >= 0.5 && best[a]![b] === sim[a]![b]! + best[a + 1]![b + 1]!) {
      news[b]!.id = olds[a]!.id
      a++
      b++
    } else if (best[a]![b] === best[a + 1]![b]) a++
    else b++
  }
}
