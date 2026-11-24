// SPDX-License-Identifier: Apache-2.0
// The sheet file `sheets/<sid>.gst` (docs/format/gladsheet.md, The sheet file): written from a
// Sheet and read back strictly, every refusal with the file and the line.
import { CONFLICT_LINE } from '@gladoffice/gladformat'
import { colLetters, colNumber } from './a1'
import { GladsheetError, type GladsheetIssue } from './errors'
import { ID, freshId } from './ids'
import { isRow, type Cell, type Row, type RowItem, type Section, type Sheet } from './model'

export const REL_BASE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
/** runs of empty rows up to this long get row blocks of their own; longer runs are `gap <n>` */
export const SMALL_GAP = 32

// ---- key=value lists ----
const KV = /([^\s="{}]+)=("(?:[^"\\]|\\.)*"|[^\s"{}]*)/y

export function kvEmit(d: Record<string, string>): string {
  return Object.entries(d)
    .map(([k, v]) => `${k}=${v === '' || /[\s"{}\\]/.test(v) ? JSON.stringify(v) : v}`)
    .join(' ')
}

/** Parse `k=v k="v w"`; undefined when the text is not such a list. */
export function kvParse(s: string): Record<string, string> | undefined {
  const d: Record<string, string> = {}
  let i = 0
  while (i < s.length) {
    KV.lastIndex = i
    const m = KV.exec(s)
    if (!m) return undefined
    let v = m[2]!
    if (v.startsWith('"')) {
      try {
        v = JSON.parse(v) as string
      } catch {
        return undefined
      }
    }
    d[m[1]!] = v
    i = KV.lastIndex
    if (i < s.length) {
      if (s[i] !== ' ') return undefined
      i++
    }
  }
  return d
}

// ---- values ----
export const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/
export const ERROR =
  /^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|GETTING_DATA|SPILL!|CALC!|FIELD!|BLOCKED!|UNKNOWN!|CONNECT!|BUSY!|PYTHON!)$/

const escFormula = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
const unescFormula = (s: string) =>
  s.replace(/\\(.)/g, (_, c: string) =>
    c === 'n' ? '\n' : c === 'r' ? '\r' : c === 't' ? '\t' : c,
  )

export function valueText(c: Cell): string {
  switch (c.kind) {
    case undefined:
      return ''
    case 'n':
    case 'e':
      return c.val!
    case 's':
      return JSON.stringify(c.val)
    case 'b':
      return c.val === '1' ? 'TRUE' : 'FALSE'
    case 'f':
      return '=' + escFormula(c.val!)
    case 'x':
      return 'x' + JSON.stringify(c.val)
  }
}

function parseValue(tok: string): Pick<Cell, 'kind' | 'val'> | undefined {
  if (tok === '') return {}
  if (tok.startsWith('"') || tok.startsWith('x"')) {
    try {
      const v = JSON.parse(tok.startsWith('x') ? tok.slice(1) : tok) as unknown
      if (typeof v !== 'string') return undefined
      return { kind: tok.startsWith('x') ? 'x' : 's', val: v }
    } catch {
      return undefined
    }
  }
  if (tok === 'TRUE' || tok === 'FALSE') return { kind: 'b', val: tok === 'TRUE' ? '1' : '0' }
  if (tok.startsWith('=')) return { kind: 'f', val: unescFormula(tok.slice(1)) }
  if (ERROR.test(tok)) return { kind: 'e', val: tok }
  if (NUMBER.test(tok)) return { kind: 'n', val: tok }
  return undefined
}

export function cellText(c: Cell): string {
  let head = colLetters(c.col)
  if (c.style) head += ' ~' + c.style
  const a: Record<string, string> = { ...c.attrs }
  for (const [k, v] of Object.entries(c.fattrs)) a['f.' + k] = v
  if (Object.keys(a).length) head += ' {' + kvEmit(a) + '}'
  const v = valueText(c)
  return v ? head + ' ' + v : head
}

const CELL_LINE =
  /^([A-Z]{1,3})(?: ~([0-9a-f]{6,64}))?(?: \{((?:[^}"]|"(?:[^"\\]|\\.)*")*)\})?(?: (.*))?$/

export function parseCellText(s: string): Cell | undefined {
  const m = CELL_LINE.exec(s)
  if (!m) return undefined
  const a = kvParse(m[3] ?? '')
  const v = parseValue(m[4] ?? '')
  if (!a || !v || (m[4] !== undefined && m[4] === '')) return undefined
  const cell: Cell = { col: colNumber(m[1]!), attrs: {}, fattrs: {}, ...v }
  if (m[2]) cell.style = m[2]
  for (const [k, val] of Object.entries(a))
    if (k.startsWith('f.')) cell.fattrs[k.slice(2)] = val
    else cell.attrs[k] = val
  return cell
}

// ---- the sheet ----
const shortType = (t: string) => (t.startsWith(REL_BASE) ? t.slice(REL_BASE.length) : t)
const longType = (t: string) => (t.includes('/') ? t : REL_BASE + t)

const rangeOf = (min: number, max: number) =>
  min === max ? colLetters(min) : `${colLetters(min)}:${colLetters(max)}`

export function sheetText(sh: Sheet): string {
  const head: Record<string, string> = { name: sh.name, order: String(sh.order) }
  if (sh.state) head.state = sh.state
  if (sh.part) head.part = sh.part
  if (sh.relType) head.type = shortType(sh.relType)
  if (sh.contentType) head.ct = sh.contentType
  const out = ['#gst 1', '#sheet ' + kvEmit(head)]
  if (sh.rootTag) out.push('#root ' + sh.rootTag)
  for (const r of sh.rels) {
    const d: Record<string, string> = { id: r.id, type: shortType(r.type), target: r.target }
    if (r.external) d.mode = 'External'
    out.push('#rel ' + kvEmit(d))
  }
  if (sh.raw !== undefined) {
    out.push('#raw ' + JSON.stringify(sh.raw))
    return out.join('\n') + '\n'
  }
  for (const sec of sh.sections) {
    if (sec.t === 'x') out.push('#x ' + sec.xml)
    else if (sec.t === 'cols') {
      out.push('[cols]')
      for (const c of sec.cols) {
        const { min, max, ...rest } = c
        const kv = kvEmit(rest)
        out.push(rangeOf(Number(min), Number(max)) + (kv ? ' ' + kv : ''))
      }
    } else if (sec.t === 'merges') out.push('[merges]', ...sec.refs)
    else {
      out.push('[rows id-cell]')
      for (const it of sec.items) {
        if (!isRow(it)) {
          out.push(`gap ${it.gap}`)
          continue
        }
        const ra = kvEmit(it.attrs)
        out.push(`row ${it.id}` + (ra ? ' ' + ra : ''))
        for (const c of it.cells) out.push('  ' + cellText(c))
      }
    }
  }
  return out.join('\n') + '\n'
}

/** the keys of a `#sheet` line, in the order the writer emits them */
export const SHEET_KEYS = ['name', 'order', 'state', 'part', 'type', 'ct']
const REL_KEYS = new Set(['id', 'type', 'target', 'mode'])
const COLS_LINE = /^([A-Z]{1,3})(?::([A-Z]{1,3}))?(?: (.*))?$/
const MERGE_LINE = /^[A-Z]{1,3}\d+(?::[A-Z]{1,3}\d+)?$/

export interface ReadSheet {
  sheet: Omit<Sheet, 'id'>
  /** repairs made on read (duplicate row ids) */
  warnings: GladsheetIssue[]
  /** style names the sheet uses, with the line of the first use */
  styleUses: Map<string, number>
}

/** Read a `.gst` strictly; throws GladsheetError (`syntax`, `conflict`) with the line. */
export function readSheetText(text: string, path: string): ReadSheet {
  const fail = (msg: string, line: number, code: 'syntax' | 'conflict' = 'syntax'): never => {
    throw new GladsheetError(code, msg, path, line)
  }
  const lines = text.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  lines.forEach((l, i) => {
    if (CONFLICT_LINE.test(l))
      fail('a git conflict marker: resolve the conflict, then check again', i + 1, 'conflict')
  })
  if (lines[0] !== '#gst 1')
    fail(
      lines[0]?.startsWith('#gst ')
        ? 'a newer sheet file version'
        : 'not a .gst file (no "#gst 1")',
      1,
    )
  const sh: Omit<Sheet, 'id'> = {
    name: '',
    order: 0,
    rootTag: '',
    rels: [],
    sections: [],
    cache: new Map(),
  }
  const warnings: GladsheetIssue[] = []
  const styleUses = new Map<string, number>()
  const useStyle = (s: string | undefined, ln: number) => {
    if (s && !styleUses.has(s)) styleUses.set(s, ln)
  }
  let section: Section | undefined
  let row: Row | undefined
  let seenSheet = false
  const rowIds = new Set<string>()
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!
    const ln = i + 1
    const directive = (p: string) => line.startsWith(p)
    if (directive('#sheet ')) {
      const a = kvParse(line.slice(7))
      if (!a) fail('a #sheet line that is not key=value pairs', ln)
      for (const k of Object.keys(a!))
        if (!SHEET_KEYS.includes(k)) fail(`unknown #sheet key "${k}"`, ln)
      if (!a!.name) fail('a #sheet line without a name', ln)
      if (!/^\d+$/.test(a!.order ?? '')) fail('a #sheet line without an integer order', ln)
      sh.name = a!.name!
      sh.order = Number(a!.order)
      if (a!.state) sh.state = a!.state
      if (a!.part) sh.part = a!.part
      if (a!.type) sh.relType = longType(a!.type)
      if (a!.ct) sh.contentType = a!.ct
      seenSheet = true
    } else if (directive('#root ')) {
      sh.rootTag = line.slice(6)
      if (!/^<[A-Za-z][^<>]*>$/.test(sh.rootTag)) fail('#root is not a start tag', ln)
    } else if (directive('#rel ')) {
      const a = kvParse(line.slice(5))
      if (!a || !a.id || !a.type || a.target === undefined)
        fail('a #rel line needs id, type and target', ln)
      for (const k of Object.keys(a!)) if (!REL_KEYS.has(k)) fail(`unknown #rel key "${k}"`, ln)
      sh.rels.push({
        id: a!.id!,
        type: longType(a!.type!),
        target: a!.target!,
        external: a!.mode === 'External',
      })
    } else if (directive('#raw ')) {
      try {
        sh.raw = JSON.parse(line.slice(5)) as string
      } catch {
        fail('#raw is not a JSON string', ln)
      }
      if (typeof sh.raw !== 'string') fail('#raw is not a JSON string', ln)
    } else if (directive('#x ')) {
      sh.sections.push({ t: 'x', xml: line.slice(3) })
      section = undefined
    } else if (line === '[cols]') {
      section = { t: 'cols', cols: [] }
      sh.sections.push(section)
    } else if (line === '[merges]') {
      section = { t: 'merges', refs: [] }
      sh.sections.push(section)
    } else if (line.startsWith('[rows ')) {
      if (line !== '[rows id-cell]') fail(`a row layout this reader does not know: ${line}`, ln)
      if (sh.sections.some((s) => s.t === 'rows')) fail('a second [rows] section', ln)
      section = { t: 'rows', items: [] }
      sh.sections.push(section)
      row = undefined
    } else if (!section) fail(`unexpected line "${line.slice(0, 40)}"`, ln)
    else if (section.t === 'cols') {
      const m = COLS_LINE.exec(line)
      const a = m && kvParse(m[3] ?? '')
      if (!m || !a) fail(`not a column line "${line.slice(0, 40)}"`, ln)
      if (a!.style?.startsWith('~')) useStyle(a!.style.slice(1), ln)
      section.cols.push({
        min: String(colNumber(m![1]!)),
        max: String(colNumber(m![2] ?? m![1]!)),
        ...a!,
      })
    } else if (section.t === 'merges') {
      if (!MERGE_LINE.test(line)) fail(`not a merged range "${line.slice(0, 40)}"`, ln)
      section.refs.push(line)
    } else if (section.t === 'rows') {
      if (line.startsWith('gap ')) {
        if (!/^gap [1-9]\d*$/.test(line)) fail('a gap line needs a positive number', ln)
        section.items.push({ gap: Number(line.slice(4)) })
        row = undefined
      } else if (line.startsWith('row ')) {
        const sp = line.indexOf(' ', 4)
        let id = sp < 0 ? line.slice(4) : line.slice(4, sp)
        const a = sp < 0 ? {} : kvParse(line.slice(sp + 1))
        if (!ID.test(id)) fail(`a row id is 6 characters of [a-km-z2-9]: "${id}"`, ln)
        if (!a) fail('row attributes are not key=value pairs', ln)
        if (rowIds.has(id)) {
          const fresh = freshId(rowIds, `${path}:${ln}`)
          warnings.push({
            code: 'duplicate-id',
            severity: 'warning',
            path,
            line: ln,
            message: `row id ${id} is used twice in the sheet (given ${fresh} on read)`,
          })
          id = fresh
        } else rowIds.add(id)
        if (a!.s?.startsWith('~')) useStyle(a!.s.slice(1), ln)
        row = { num: 0, id, attrs: a!, cells: [], line: ln }
        section.items.push(row)
      } else if (line.startsWith('  ')) {
        if (!row) fail('a cell line outside a row block', ln)
        const c = parseCellText(line.slice(2))
        if (!c) fail(`not a cell line "${line.slice(2, 42)}"`, ln)
        const last = row!.cells[row!.cells.length - 1]
        if (last && last.col >= c!.col) fail('cells of a row are not in column order', ln)
        useStyle(c!.style, ln)
        row!.cells.push(c!)
      } else fail(`unexpected line "${line.slice(0, 40)}"`, ln)
    }
  }
  if (!seenSheet) fail('no #sheet line', 1)
  if (!sh.rootTag && sh.raw === undefined) fail('no #root line', 1)
  numberRows(sh.sections)
  return { sheet: sh, warnings, styleUses }
}

/** The row numbers are the positions. */
export function numberRows(sections: Section[]): void {
  for (const s of sections) {
    if (s.t !== 'rows') continue
    let n = 0
    for (const it of s.items as RowItem[]) {
      if (isRow(it)) it.num = ++n
      else n += it.gap
    }
  }
}
