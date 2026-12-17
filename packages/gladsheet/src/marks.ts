// SPDX-License-Identifier: Apache-2.0
// Layout marks (docs/spec/gladsheet.md, Merges and the check): small files under
// marks/<sid>/<id>.txt that record when a save moved the rows of a sheet (`move`) or wrote
// references into it by row number (`refs`, against the sheet's move mark of the time). Two
// branches add different files, so git never conflicts on them; the check reads them.
import { CONFLICT_LINE, dec, enc, textOf, walk, type XEl } from '@gladoffice/gladformat'
import { colLetters, quoteSheet } from './a1'
import { GladsheetError } from './errors'
import { pointsInto, refersToRows } from './formula'
import { ID, freshId } from './ids'
import { isRow, rowsOf, type Sheet, type Workbook } from './model'
import { parseXml } from './xml'
import type { GladsheetFiles } from './index'

interface Mark {
  id: string
  sid: string
  path: string
  kind: 'move' | 'refs'
  /** the move mark(s) it follows, or `start` */
  after: string[]
  /** move: the rows it inserted; deleted: how many it deleted */
  rows: string[]
  deleted: number
  /** refs: cells (sheet id, row id, column), names (scope, name) and lines (sheet id, text) */
  cells: [string, string, string][]
  names: [string, string][]
  lines: [string, string][]
}

const MARK_ENTRY = /^marks\/([a-km-z2-9]{6})\/([a-km-z2-9]{6})\.txt$/
const AFTER = /^(start|[a-km-z2-9]{6})$/

function markText(m: Mark): string {
  const out = [`${m.kind} after ${m.after.join(' ')}`]
  for (let i = 0; i < m.rows.length; i += 10) out.push('rows ' + m.rows.slice(i, i + 10).join(' '))
  if (m.deleted) out.push(`deleted ${m.deleted}`)
  const sorted = (xs: string[]) => [...new Set(xs)].sort()
  // concat, not push(...): a mark can name more cells than a call takes arguments
  return out
    .concat(
      sorted(m.cells.map((c) => `cell ${c.join(' ')}`)),
      sorted(m.names.map((n) => `name ${n.join(' ')}`)),
      sorted(m.lines.map(([s, t]) => `line ${s} ${t.slice(0, 60)}`)),
    )
    .join('\n')
    .concat('\n')
}

/** Read a mark strictly; throws GladsheetError (`syntax`, `conflict`) with the line. */
function parseMark(text: string, path: string): Mark {
  const [, sid, id] = MARK_ENTRY.exec(path)!
  const lines = text.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  const fail = (msg: string, ln: number): never => {
    throw new GladsheetError(
      CONFLICT_LINE.test(lines[ln - 1] ?? '') ? 'conflict' : 'syntax',
      msg,
      path,
      ln,
    )
  }
  lines.forEach((l, i) => {
    if (CONFLICT_LINE.test(l))
      fail('a git conflict marker: resolve the conflict, then check again', i + 1)
  })
  const head = /^(move|refs) after (.+)$/.exec(lines[0] ?? '')
  if (!head) return fail('a mark starts with "move after …" or "refs after …"', 1)
  const after = head[2]!.split(' ')
  if (!after.every((a) => AFTER.test(a)) || (head[1] === 'refs' && after.length !== 1))
    fail('"after" names mark ids or start', 1)
  const m: Mark = {
    id: id!,
    sid: sid!,
    path,
    kind: head[1] as Mark['kind'],
    after,
    rows: [],
    deleted: 0,
    cells: [],
    names: [],
    lines: [],
  }
  lines.slice(1).forEach((l, i) => {
    const ln = i + 2
    const w = l.split(' ')
    if (m.kind === 'move' && w[0] === 'rows' && w.length > 1 && w.slice(1).every((x) => ID.test(x)))
      m.rows.push(...w.slice(1))
    else if (m.kind === 'move' && /^deleted \d+$/.test(l)) m.deleted = Number(w[1])
    else if (
      m.kind === 'refs' &&
      w[0] === 'cell' &&
      w.length === 4 &&
      ID.test(w[1]!) &&
      ID.test(w[2]!) &&
      /^[A-Z]{1,3}$/.test(w[3]!)
    )
      m.cells.push([w[1]!, w[2]!, w[3]!])
    else if (
      m.kind === 'refs' &&
      w[0] === 'name' &&
      w.length === 3 &&
      (w[1] === '*' || ID.test(w[1]!))
    )
      m.names.push([w[1]!, w[2]!])
    else if (m.kind === 'refs' && w[0] === 'line' && w.length >= 3 && ID.test(w[1]!))
      m.lines.push([w[1]!, l.slice(l.indexOf(' ', 5) + 1)])
    else fail(`not a ${m.kind} mark line "${l.slice(0, 40)}"`, ln)
  })
  return m
}

/** Every mark, by sheet id. Throws on the first malformed one. */
export function readMarks(files: GladsheetFiles): Map<string, Mark[]> {
  const out = new Map<string, Mark[]>()
  for (const [n, d] of [...files].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (!MARK_ENTRY.test(n)) {
      if (n.startsWith('marks/'))
        throw new GladsheetError('syntax', 'not a mark entry (marks/<sheet id>/<id>.txt)', n)
      continue
    }
    const m = parseMark(dec(d), n)
    out.set(m.sid, [...(out.get(m.sid) ?? []), m])
  }
  return out
}

/** The current move mark of a sheet: its single move mark, `start` without one; none when several. */
export function currentMove(marks: Mark[]): string | undefined {
  const moves = marks.filter((m) => m.kind === 'move')
  return moves.length === 0 ? 'start' : moves.length === 1 ? moves[0]!.id : undefined
}

/** A sheet whose marks the check reports. */
function flagged(marks: Mark[]): boolean {
  const cur = currentMove(marks)
  return cur === undefined || marks.some((m) => m.kind === 'refs' && m.after[0] !== cur)
}

const GUID = /\{[0-9A-Fa-f-]{36}\}/g
const ADDRESS = /(?<![A-Za-z0-9_$])\$?[A-Z]{1,3}\$?[1-9]\d*(?![A-Za-z0-9_(])/
const positionalLines = (sh: Sheet): Set<string> => {
  const out = new Set<string>()
  for (const s of sh.sections) {
    if (s.t === 'merges') for (const r of s.refs) out.add(r)
    else if (s.t === 'x' && ADDRESS.test(s.xml.replace(GUID, ''))) out.add('#x ' + s.xml)
  }
  return out
}
const xLines = (sh: Sheet): Set<string> =>
  new Set(sh.sections.filter((s) => s.t === 'x').map((s) => '#x ' + (s as { xml: string }).xml))

/**
 * The marks of a save: `files` (the new entries) gain the marks of `wb` against `prev` (the
 * previous files read): kept, folded, replaced or collapsed as the spec says.
 */
export function writeMarks(
  files: GladsheetFiles,
  wb: Workbook,
  prev: Workbook,
  prevFiles: GladsheetFiles,
  reviewed: boolean,
): void {
  let old: Map<string, Mark[]>
  try {
    old = readMarks(prevFiles)
  } catch {
    old = new Map()
  }
  const prevById = new Map(prev.sheets.map((s) => [s.id, s]))
  const marks = new Map<string, Mark[]>()
  const fresh = (sid: string, kind: Mark['kind'], after: string[]): Mark => {
    const used = new Set((marks.get(sid) ?? []).map((m) => m.id))
    const id = freshId(used)
    return {
      id,
      sid,
      path: `marks/${sid}/${id}.txt`,
      kind,
      after,
      rows: [],
      deleted: 0,
      cells: [],
      names: [],
      lines: [],
    }
  }
  // the sheets this save moved, with the move mark it wrote
  const moved = new Map<string, string>()
  for (const sh of wb.sheets) {
    let ms = [...(old.get(sh.id) ?? [])]
    const p = prevById.get(sh.id)
    if (!p) continue
    if (reviewed && ms.length && flagged(ms)) ms = [fresh(sh.id, 'move', ['start'])]
    marks.set(sh.id, ms)
    if (sh.raw !== undefined || p.raw !== undefined) continue
    const before = new Map(
      rowsOf(p)
        .filter(isRow)
        .map((r) => [r.id, r.num]),
    )
    const now = rowsOf(sh).filter(isRow)
    const ids = new Set(now.map((r) => r.id))
    if (!now.some((r) => before.has(r.id) && before.get(r.id) !== r.num)) continue
    const moves = ms
      .filter((m) => m.kind === 'move')
      .map((m) => m.id)
      .sort()
    const m = fresh(sh.id, 'move', moves.length ? moves : ['start'])
    m.rows = now.filter((r) => !before.has(r.id)).map((r) => r.id)
    m.deleted = [...before.keys()].filter((id) => !ids.has(id)).length
    moved.set(sh.id, m.id)
    marks.set(sh.id, flagged(ms) ? [...ms, m] : [m])
  }
  // positional references this save wrote into a sheet, one it moved as well as one it did not:
  // another branch may have moved the same rows, and then these are the cells a row off. They
  // are written against the layout of this save (the move mark it wrote, or the current one).
  const targets = wb.sheets.filter((s) => prevById.has(s.id) && s.raw === undefined)
  const refs = new Map<string, Mark>()
  const refOf = (sid: string) => {
    let m = refs.get(sid)
    if (!m) {
      const layout = moved.get(sid) ?? currentMove(marks.get(sid) ?? []) ?? 'start'
      refs.set(sid, (m = fresh(sid, 'refs', [layout])))
    }
    return m
  }
  for (const t of wb.sheets) {
    if (t.raw !== undefined) continue
    const p = prevById.get(t.id)
    const was = new Map<string, string>()
    if (p)
      for (const r of rowsOf(p).filter(isRow))
        for (const c of r.cells) if (c.kind === 'f') was.set(`${r.id} ${c.col}`, c.val!)
    for (const r of rowsOf(t).filter(isRow))
      for (const c of r.cells) {
        if (c.kind !== 'f' || was.get(`${r.id} ${c.col}`) === c.val) continue
        for (const s of targets)
          if (refersToRows(c.val!, t.name, s.name))
            refOf(s.id).cells.push([t.id, r.id, colLetters(c.col)])
      }
    const added = (now: Set<string>, then: Set<string>) => [...now].filter((l) => !then.has(l))
    for (const s of targets) {
      if (s.id === t.id) {
        for (const l of added(positionalLines(t), p ? positionalLines(p) : new Set()))
          refOf(s.id).lines.push([t.id, l])
      } else
        for (const l of added(xLines(t), p ? xLines(p) : new Set()))
          if (pointsInto(l, s.name)) refOf(s.id).lines.push([t.id, l])
    }
  }
  const was = new Map(prev.names.map((n) => [`${n.scope ?? '*'} ${n.name}`, n.ref]))
  for (const n of wb.names) {
    const key = `${n.scope ?? '*'} ${n.name}`
    if (was.get(key) === n.ref) continue
    for (const s of targets)
      if (pointsInto(n.ref, s.name)) refOf(s.id).names.push([n.scope ?? '*', n.name])
  }
  // a chart's series live in a carried part, outside every sheet: its line is under the target
  const wasCharts = new Set(chartFormulas(prev).map((c) => c.join(' ')))
  const charts = chartFormulas(wb)
  for (const [part, f] of charts) {
    const line = `${part} ${f}`
    if (wasCharts.has(line)) continue
    for (const s of targets) if (pointsInto(f, s.name)) refOf(s.id).lines.push([s.id, line])
  }
  for (const [sid, m] of refs) {
    const ms = marks.get(sid) ?? []
    if (flagged(ms)) {
      marks.set(sid, [...ms, m])
      continue
    }
    const same = ms.filter((x) => x.kind === 'refs' && x.after[0] === m.after[0])
    for (const x of same) {
      m.cells = m.cells.concat(x.cells)
      m.names = m.names.concat(x.names)
      m.lines = m.lines.concat(x.lines)
    }
    marks.set(sid, [...ms.filter((x) => !same.includes(x)), m])
  }
  const live = liveRefs(wb, charts)
  for (const [sid, ms] of marks)
    for (let m of ms) {
      // what the workbook no longer has is nothing to review, and its text (a deleted name,
      // a removed line) must not outlive it in the file
      const cells = m.cells.filter(([s, r]) => live.rows.has(`${s} ${r}`))
      const names = m.names.filter(([s, n]) => live.names.has(`${s} ${n}`))
      const lines = m.lines.filter(([s, t]) => live.lines.has(`${s} ${t.slice(0, 60)}`))
      const pruned =
        cells.length + names.length + lines.length !==
        m.cells.length + m.names.length + m.lines.length
      if (m.kind === 'refs' && !cells.length && !names.length && !lines.length) continue
      // a mark is never edited in place: a branch that folds it away would conflict with the
      // edit; a pruned mark is a new file (nothing names a refs mark by its id)
      if (pruned) m = fresh(sid, m.kind, m.after)
      Object.assign(m, { cells, names, lines })
      marks.set(sid, [...(marks.get(sid) ?? []), m])
      files.set(m.path, enc(markText(m)))
    }
}

const CHART_PART = /(^|\/)charts\/[^/]+\.xml$/

/** The series formulas (`<c:f>`) of the carried chart parts, with their part. */
export function chartFormulas(wb: Workbook): [part: string, formula: string][] {
  const out: [string, string][] = []
  for (const [p, xml] of wb.parts) {
    if (!CHART_PART.test(p)) continue
    let root: XEl
    try {
      root = parseXml(xml, p)
    } catch {
      continue
    }
    walk(root, (e) => {
      if (/(^|:)f$/.test(e.name)) out.push([p, textOf(e)])
    })
  }
  return out
}

/** The rows, names and positional lines of a workbook, as marks name them. */
function liveRefs(wb: Workbook, chartLines: [string, string][]) {
  const rows = new Set<string>()
  const lines = new Set<string>()
  for (const sh of wb.sheets) {
    for (const r of rowsOf(sh)) if (isRow(r)) rows.add(`${sh.id} ${r.id}`)
    for (const l of [...positionalLines(sh), ...xLines(sh)]) lines.add(`${sh.id} ${l.slice(0, 60)}`)
  }
  const charts = chartLines.map((c) => c.join(' ').slice(0, 60))
  for (const sh of wb.sheets) for (const l of charts) lines.add(`${sh.id} ${l}`)
  const names = new Set(wb.names.map((n) => `${n.scope ?? '*'} ${n.name}`))
  return { rows, names, lines }
}

/** `Orders!B7` for a cell mark against the current files, or undefined when the row is gone. */
export function cellName(
  sheets: Map<string, Sheet>,
  [sid, rid, col]: [string, string, string],
): string | undefined {
  const sh = sheets.get(sid)
  if (!sh) return undefined
  let nums = rowNums.get(sh)
  if (!nums)
    rowNums.set(sh, (nums = new Map(rowsOf(sh).flatMap((r) => (isRow(r) ? [[r.id, r.num]] : [])))))
  const num = nums.get(rid)
  return num !== undefined ? `${quoteSheet(sh.name)}!${col}${num}` : undefined
}

/** each sheet's row numbers by row id, built once: a mark can name every row of a sheet */
const rowNums = new WeakMap<Sheet, Map<string, number>>()
