// SPDX-License-Identifier: Apache-2.0
// What every formula and value of a workbook must be after a run of edits, worked out without the
// app's own code: each cell carries a number, the edits are done on arrays of these numbers, and a
// reference is right when it still names the cells it named. Needs jsdom.
import { strFromU8, unzipSync } from 'fflate'

export interface Box {
  readonly r0: number
  readonly c0: number
  readonly r1: number
  readonly c1: number
}
interface Ref extends Box {
  readonly sheet: string
  /** '$' before r0, c0, r1, c1 */
  readonly pinned: readonly boolean[]
  readonly whole?: 'rows' | 'columns' | undefined
  /** rows dragged out of it or into it: which of its cells it keeps is not this oracle's to say */
  readonly torn?: boolean
}
type Part = string | Ref
interface Formula {
  readonly parts: readonly Part[]
  /** an array formula's own range, as its size */
  readonly array?: readonly [rows: number, columns: number] | undefined
  readonly cm?: string | undefined
}
export interface Book {
  readonly grids: ReadonlyMap<string, readonly (readonly number[])[]>
  readonly formulas: ReadonlyMap<number, Formula>
  readonly values: ReadonlyMap<number, string>
  /** what a cell looks like by its own style; none for the workbook's default */
  readonly looks: ReadonlyMap<number, string>
  /** defined names, a sheet's own with its number first */
  readonly names: ReadonlyMap<string, Formula>
  /** the header cells of each table */
  readonly headers: readonly (readonly number[])[]
}

export type Edit =
  | { kind: 'insert' | 'delete'; axis: 'row' | 'column'; sheet: string; at: number; count: number }
  | { kind: 'reorder'; sheet: string; from: number; count: number; before: number }
  | { kind: 'insert-cells' | 'delete-cells'; axis: 'row' | 'column'; sheet: string; box: Box }
  | { kind: 'move'; sheet: string; box: Box; toSheet: string; row: number; column: number }
  | { kind: 'sort'; sheet: string; box: Box; rows: readonly number[] }
  | { kind: 'type'; sheet: string; row: number; column: number; text: string }
  | { kind: 'fill'; sheet: string; box: Box }
  | { kind: 'paste'; sheet: string; box: Box; row: number; column: number }
  | { kind: 'rename'; sheet: string; to: string }

const HEIGHT = 80
const WIDTH = 40
const LAST_ROW = 1_048_576

let last = 0
const fresh = () => ++last
const blank = (length: number) => Array.from({ length }, fresh)

const letters = (column: number): string =>
  (column >= 26 ? letters(Math.floor(column / 26) - 1) : '') +
  String.fromCharCode(65 + (column % 26))
const number = (text: string) =>
  [...text].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1

// what is no reference comes first: strings, table columns, other workbooks, sheet spans
const TOKEN =
  /"(?:[^"]|"")*"|'?\[[^\]]+\][^!'"(),]*'?!\$?[A-Z]+\$?\d*(?::\$?[A-Z]+\$?\d*)?|\[(?:[^[\]']|'.|\[(?:[^[\]']|'.)*\])*\]|(?:'(?:[^']|'')*'|[\w.\u0080-\uffff]+)(?::[\w.]+)?!(?:#REF!|\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?|\$?[A-Z]{1,3}:\$?[A-Z]{1,3}|\$?\d+:\$?\d+)|(?:\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?|\$?[A-Z]{1,3}:\$?[A-Z]{1,3}|\$?\d+:\$?\d+)(?![\w.(])|[\w.$\\\u0080-\uffff]+|#REF!|[^]/g
const REF =
  /^(?:(?:'((?:[^']|'')*)'|([^'!]+))!)?(?:(\$?)([A-Z]{1,3})(\$?)(\d+)(?::(\$?)([A-Z]{1,3})(\$?)(\d+))?|(\$?)([A-Z]{1,3}):(\$?)([A-Z]{1,3})|(\$?)(\d+):(\$?)(\d+))$/

function parse(text: string, home: string): Part[] {
  return (text.match(TOKEN) ?? []).map((token) => {
    if (token.endsWith('#REF!')) return '#REF!'
    const m = REF.exec(token)
    if (!m || m[2]?.includes(':') || m[2]?.includes('[') || m[1]?.includes('[')) return token
    const sheet = m[1]?.replaceAll("''", "'") ?? m[2] ?? home
    if (m[4]) {
      const [r0, c0] = [Number(m[6]) - 1, number(m[4])]
      const [r1, c1] = m[8] ? [Number(m[10]) - 1, number(m[8])] : [r0, c0]
      const pinned = [!!m[5], !!m[3], !!(m[8] ? m[9] : m[5]), !!(m[8] ? m[7] : m[3])]
      const whole = r0 === 0 && r1 === LAST_ROW - 1 ? 'columns' : undefined
      return { sheet, r0, c0, r1: whole ? HEIGHT - 1 : r1, c1, pinned, whole }
    }
    if (m[12]) {
      const pinned = [true, !!m[11], true, !!m[13]]
      return {
        sheet,
        r0: 0,
        c0: number(m[12]),
        r1: HEIGHT - 1,
        c1: number(m[14]!),
        pinned,
        whole: 'columns',
      }
    }
    const pinned = [!!m[15], true, !!m[17], true]
    return {
      sheet,
      r0: Number(m[16]) - 1,
      c0: 0,
      r1: Number(m[18]) - 1,
      c1: WIDTH - 1,
      pinned,
      whole: 'rows',
    }
  })
}

/** A copy of the formula so many cells further. */
function offset(formula: Formula, rows: number, columns: number): Formula {
  const parts = formula.parts.map((part): Part => {
    if (typeof part === 'string') return part
    const [r0, c0, r1, c1] = part.pinned
    const down = part.whole === 'columns' ? 0 : rows
    const right = part.whole === 'rows' ? 0 : columns
    const moved = {
      ...part,
      r0: part.r0 + (r0 ? 0 : down),
      c0: part.c0 + (c0 ? 0 : right),
      r1: part.r1 + (r1 ? 0 : down),
      c1: part.c1 + (c1 ? 0 : right),
    }
    if (moved.r0 < 0 || moved.c0 < 0 || moved.r1 < 0 || moved.c1 < 0) return '#REF!'
    const pinned = [...part.pinned]
    if (moved.r0 > moved.r1) {
      ;[moved.r0, moved.r1] = [moved.r1, moved.r0]
      ;[pinned[0], pinned[2]] = [pinned[2]!, pinned[0]!]
    }
    if (moved.c0 > moved.c1) {
      ;[moved.c0, moved.c1] = [moved.c1, moved.c0]
      ;[pinned[1], pinned[3]] = [pinned[3]!, pinned[1]!]
    }
    return { ...moved, pinned }
  })
  return { ...formula, parts }
}

const transpose = (cells: number[][]) => cells[0]!.map((_, c) => cells.map((row) => row[c]!))
const inside = (a: Box, b: Box) => a.r0 >= b.r0 && a.r1 <= b.r1 && a.c0 >= b.c0 && a.c1 <= b.c1

/** The edit on the arrays alone. */
function moveCells(grids: Book['grids'], edit: Edit): Map<string, number[][]> {
  const next = new Map([...grids].map(([name, rows]) => [name, rows.map((row) => [...row])]))
  const cells = next.get(edit.sheet)!
  const byRow = !('axis' in edit) || edit.axis === 'row'
  const lines = byRow ? cells : transpose(cells)
  const length = lines[0]!.length
  const full = lines.length
  if (edit.kind === 'insert')
    lines.splice(edit.at, 0, ...Array.from({ length: edit.count }, () => blank(length)))
  if (edit.kind === 'delete') lines.splice(edit.at, edit.count)
  if (edit.kind === 'reorder') {
    const taken = lines.splice(edit.from, edit.count)
    lines.splice(edit.before > edit.from ? edit.before - edit.count : edit.before, 0, ...taken)
  }
  if (edit.kind === 'insert-cells' || edit.kind === 'delete-cells') {
    const { r0, c0, r1, c1 } = edit.box
    const [first, final, start, end] = byRow ? [c0, c1, r0, r1] : [r0, r1, c0, c1]
    for (let side = first; side <= final; side++) {
      const band = lines.map((line) => line[side]!)
      if (edit.kind === 'insert-cells') band.splice(start, 0, ...blank(end - start + 1))
      else band.splice(start, end - start + 1)
      while (band.length < full) band.push(fresh())
      lines.forEach((line, at) => (line[side] = band[at]!))
    }
  }
  if (edit.kind === 'move') {
    const { r0, c0, r1, c1 } = edit.box
    const taken = cells.slice(r0, r1 + 1).map((row) => row.slice(c0, c1 + 1))
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells[r]![c] = fresh()
    const target = next.get(edit.toSheet)!
    taken.forEach((row, r) => row.forEach((id, c) => (target[edit.row + r]![edit.column + c] = id)))
  }
  if (edit.kind === 'sort') {
    const before = cells.map((row) => [...row])
    edit.rows.forEach((from, at) => {
      for (let c = edit.box.c0; c <= edit.box.c1; c++)
        cells[edit.box.r0 + at]![c] = before[from]![c]!
    })
  }
  while (lines.length < full) lines.push(blank(length))
  lines.length = full
  if (!byRow) next.set(edit.sheet, transpose(lines))
  if (edit.kind === 'rename')
    return new Map([...next].map(([name, rows]) => [name === edit.sheet ? edit.to : name, rows]))
  return next
}

type Places = Map<number, { sheet: string; row: number; column: number }>
function places(grids: Book['grids']): Places {
  const found: Places = new Map()
  for (const [sheet, rows] of grids)
    rows.forEach((row, r) => row.forEach((id, c) => found.set(id, { sheet, row: r, column: c })))
  return found
}

/** Whether a reference is left as it is written, whatever happens to its cells. */
function stays(ref: Ref, edit: Edit): boolean {
  if (ref.sheet !== edit.sheet) return true
  switch (edit.kind) {
    case 'move':
      return !inside(ref, edit.box)
    case 'insert':
    case 'delete':
      return ref.whole === (edit.axis === 'row' ? 'columns' : 'rows')
    case 'reorder':
      return ref.whole === 'columns'
    case 'insert-cells':
    case 'delete-cells':
      if (ref.whole) return true
      return edit.axis === 'row'
        ? ref.c0 < edit.box.c0 || ref.c1 > edit.box.c1
        : ref.r0 < edit.box.r0 || ref.r1 > edit.box.r1
    default:
      return true
  }
}

function follow(ref: Ref, edit: Edit, before: Book['grids'], after: Places): Part {
  if (edit.kind === 'rename') return ref.sheet === edit.sheet ? { ...ref, sheet: edit.to } : ref
  if (stays(ref, edit)) return ref
  const grid = before.get(ref.sheet)!
  let [r0, c0, r1, c1, left] = [Infinity, Infinity, -1, -1, 0]
  let sheet = ref.sheet
  for (let r = ref.r0; r <= ref.r1; r++)
    for (let c = ref.c0; c <= ref.c1; c++) {
      const id = grid[r]?.[c]
      if (id === undefined) throw new Error('a reference past the oracle: ' + JSON.stringify(ref))
      const place = after.get(id)
      if (!place) continue
      left += 1
      sheet = place.sheet
      r0 = Math.min(r0, place.row)
      r1 = Math.max(r1, place.row)
      c0 = Math.min(c0, place.column)
      c1 = Math.max(c1, place.column)
    }
  if (left === 0) return '#REF!'
  if (ref.whole === 'rows') [c0, c1] = [ref.c0, ref.c1]
  if (ref.whole === 'columns') [r0, r1] = [ref.r0, ref.r1]
  const torn =
    ref.torn || (edit.kind === 'reorder' && (r1 - r0 + 1) * (c1 - c0 + 1) !== left && !ref.whole)
  return { ...ref, sheet, r0, c0, r1, c1, torn }
}

export function apply(book: Book, edit: Edit): Book {
  const grids = moveCells(book.grids, edit)
  const after = places(grids)
  const was = places(book.grids)
  const followed = (formula: Formula): Formula => ({
    ...formula,
    parts: formula.parts.map((part) =>
      typeof part === 'string' ? part : follow(part, edit, book.grids, after),
    ),
  })
  const names = new Map([...book.names].map(([name, formula]) => [name, followed(formula)]))
  const formulas = new Map<number, Formula>()
  for (const [id, formula] of book.formulas) {
    const place = after.get(id)
    if (!place) continue
    const moved = followed(formula)
    formulas.set(id, edit.kind === 'sort' ? offset(moved, place.row - was.get(id)!.row, 0) : moved)
  }
  const values = new Map([...book.values].filter(([id]) => after.has(id)))
  const put = (id: number, formula: Formula | undefined, value: string | undefined) => {
    formulas.delete(id)
    values.delete(id)
    if (formula) formulas.set(id, formula)
    else if (value !== undefined) values.set(id, value)
  }
  if (edit.kind === 'type') {
    const id = grids.get(edit.sheet)![edit.row]![edit.column]!
    const formula = edit.text.startsWith('=')
    put(id, formula ? { parts: parse(edit.text.slice(1), edit.sheet) } : undefined, edit.text)
  }
  const looks = new Map(book.looks)
  if (edit.kind === 'fill' || edit.kind === 'paste') {
    const rows = grids.get(edit.sheet)!
    const { r0, c0, r1, c1 } = edit.box
    const copy = (r: number, c: number, down: number, right: number) => {
      const [from, to] = [rows[r]![c]!, rows[r + down]![c + right]!]
      const { array: _array, cm: _cm, ...formula } = formulas.get(from) ?? { parts: [] }
      put(to, formulas.has(from) ? offset(formula, down, right) : undefined, values.get(from))
      const look = looks.get(from)
      if (look === undefined) looks.delete(to)
      else looks.set(to, look)
    }
    for (let c = c0; c <= c1; c++)
      for (let r = r0; r <= r1; r++)
        if (edit.kind === 'paste') copy(r, c, edit.row - r0, edit.column - c0)
        else if (r > r0) copy(r0, c, r - r0, 0)
  }
  return { grids, formulas, values, looks, names, headers: book.headers }
}

/** Whether every table has its headers side by side as they were: the file names a column by its
 *  header, one without gets a name, and formulas say it. That is not this oracle's to know. */
export function keepsHeaders(before: Book, after: Book): boolean {
  const at = places(after.grids)
  return before.headers.every((ids) => {
    const first = at.get(ids[0]!)
    return ids.every((id, n) => {
      const place = at.get(id)
      const beside = place && place.row === first?.row && place.column === first.column + n
      return beside && after.values.get(id) === before.values.get(id)
    })
  })
}

const cellsIn = (xml: string) =>
  [...new DOMParser().parseFromString(xml, 'text/xml').getElementsByTagName('*')].filter(
    ({ localName }) => localName === 'c',
  )
/** XML without what a writer is free to add: namespaces, and the mark that spaces count. */
const bare = (xml: string) => xml.replaceAll(/ (?:xmlns(?::\w+)?|xml:space)="[^"]*"/g, '')
const child = (node: Element, name: string) =>
  [...node.children].find(({ localName }) => localName === name)

/** A workbook as the file has it; shared formulas are written out. */
export function readBook(bytes: Uint8Array): Book {
  const parts = unzipSync(bytes)
  const xml = (path: string) =>
    new DOMParser().parseFromString(parts[path] ? strFromU8(parts[path]) : '<none/>', 'text/xml')
  const all = (doc: Document, name: string) =>
    [...doc.getElementsByTagName('*')].filter(({ localName }) => localName === name)
  const targets = new Map(
    all(xml('xl/_rels/workbook.xml.rels'), 'Relationship').map((rel) => [
      rel.getAttribute('Id'),
      rel.getAttribute('Target')!.replace(/^\/?(xl\/)?/, 'xl/'),
    ]),
  )
  const strings = all(xml('xl/sharedStrings.xml'), 'si').map((si) =>
    [...si.children].map((run) => bare(run.outerHTML)).join(''),
  )
  const styleSheet = xml('xl/styles.xml')
  const listed = (name: string) => [...(all(styleSheet, name)[0]?.children ?? [])]
  const [fonts, fills, borders] = ['fonts', 'fills', 'borders'].map(listed)
  // a copy made on the screen has what the theme gave the text, black and the font by its name
  for (const font of fonts!)
    for (const part of [...font.children])
      if (part.localName === 'scheme' || /="(?:FF000000|1)"/.test(bare(part.outerHTML)))
        if (part.localName === 'scheme' || part.localName === 'color') part.remove()
  const styles = listed('cellXfs').map((xf) =>
    [
      fonts![Number(xf.getAttribute('fontId'))],
      fills![Number(xf.getAttribute('fillId'))],
      borders![Number(xf.getAttribute('borderId'))],
      ...xf.children,
    ].reduce((look, part) => look + bare(part?.outerHTML ?? ''), `${xf.getAttribute('numFmtId')} `),
  )
  const grids = new Map<string, number[][]>()
  const formulas = new Map<number, Formula>()
  const values = new Map<number, string>()
  const looks = new Map<number, string>()
  const headers: number[][] = []
  for (const sheet of all(xml('xl/workbook.xml'), 'sheet')) {
    const name = sheet.getAttribute('name')!
    const path = targets.get(sheet.getAttribute('r:id'))
    if (!path?.includes('worksheets/')) continue
    const grid = Array.from({ length: HEIGHT }, () => blank(WIDTH))
    grids.set(name, grid)
    for (const rel of all(xml(path.replace(/[^/]+$/, '_rels/$&.rels')), 'Relationship')) {
      const table = xml(rel.getAttribute('Target')!.replace(/^(?:\.\.|\/xl)/, 'xl')).documentElement
      if (table.localName !== 'table' || table.getAttribute('headerRowCount') === '0') continue
      const [, left, row, right] = /^([A-Z]+)(\d+):([A-Z]+)/.exec(table.getAttribute('ref')!)!
      headers.push(grid[Number(row) - 1]!.slice(number(left!), number(right!) + 1))
    }
    const shared = new Map<string, { formula: Formula; row: number; column: number }>()
    for (const cell of cellsIn(strFromU8(parts[path]!))) {
      const [, column, row] = /^([A-Z]+)(\d+)$/.exec(cell.getAttribute('r')!)!
      const at = { row: Number(row) - 1, column: number(column!) }
      const id = grid[at.row]?.[at.column]
      if (id === undefined) throw new Error(`${name}!${column}${row} is past the oracle`)
      const look = styles[Number(cell.getAttribute('s') ?? 0)]
      if (look !== undefined && look !== styles[0]) looks.set(id, look)
      const f = child(cell, 'f')
      const v = child(cell, 'v')?.textContent ?? undefined
      if (!f) {
        const inline = child(cell, 'is')?.innerHTML
        const value =
          cell.getAttribute('t') === 's'
            ? strings[Number(v)]
            : inline === undefined
              ? v
              : bare(inline)
        if (value !== undefined) values.set(id, value)
        continue
      }
      const si = f.getAttribute('t') === 'shared' ? f.getAttribute('si')! : undefined
      const master = si !== undefined && !f.textContent ? shared.get(si) : undefined
      const size =
        f.getAttribute('t') === 'array'
          ? /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(f.getAttribute('ref')!)
          : null
      const formula: Formula = master
        ? offset(master.formula, at.row - master.row, at.column - master.column)
        : {
            parts: parse(f.textContent ?? '', name),
            cm: cell.getAttribute('cm') ?? undefined,
            array: size
              ? [
                  Number(size[4] ?? size[2]) - Number(size[2]) + 1,
                  number(size[3] ?? size[1]!) - number(size[1]!) + 1,
                ]
              : undefined,
          }
      if (si !== undefined && f.textContent) shared.set(si, { formula, ...at })
      formulas.set(id, formula)
    }
    // the other results of an array with a fixed area are no values of their own
    for (const [r, row] of grid.entries())
      for (const [c, id] of row.entries()) {
        const { array: size, cm } = formulas.get(id) ?? {}
        if (!size || cm) continue
        for (const line of grid.slice(r, r + size[0]))
          for (const result of line.slice(c, c + size[1])) values.delete(result)
      }
  }
  const names = new Map(
    all(xml('xl/workbook.xml'), 'definedName').map((name) => [
      `${name.getAttribute('localSheetId') ?? ''} ${name.getAttribute('name')}`,
      { parts: parse(name.textContent ?? '', '') },
    ]),
  )
  return { grids, formulas, values, looks, names, headers }
}

/** A plain text and a number typed read like the file's own. */
const plain = (value: string) => value.replace(/^<t(?: [^>]*)?>([^<]*)<\/t>$/, '$1')

const show = (formula: Formula) =>
  formula.parts
    .map((part) => {
      if (typeof part === 'string') return part
      if (part.torn) return `${part.sheet}!~`
      const [r0, c0, r1, c1] = part.pinned.map((pin) => (pin ? '$' : ''))
      const box = `${c0}${letters(part.c0)}${r0}${part.r0 + 1}:${c1}${letters(part.c1)}${r1}${part.r1 + 1}`
      return `${part.sheet}!${part.whole ?? ''}${box}`
    })
    .join('') +
  (formula.array ? ` {${formula.array.join('x')}}` : '') +
  (formula.cm ? ` cm=${formula.cm}` : '')

/** Every cell with a content, by address. */
function shown(book: Book): Map<string, string> {
  const found = new Map<string, string>()
  for (const [name, formula] of book.names) found.set(`name ${name}`, show(formula))
  for (const [sheet, rows] of book.grids)
    rows.forEach((row, r) =>
      row.forEach((id, c) => {
        const formula = book.formulas.get(id)
        const value = book.values.get(id)
        const at = `${sheet}!${letters(c)}${r + 1}`
        if (formula) found.set(at, '=' + show(formula))
        else if (value !== undefined) found.set(at, plain(value))
      }),
    )
  return found
}

/** The dynamic arrays of `want` that `have` leaves to be calculated on opening, as spreadsheet.md
 *  (Former spills) has a save do: then no result may be there. */
function leaveSpills({ grids, formulas }: Book, want: Map<string, string>, have: typeof want) {
  for (const [sheet, rows] of grids)
    rows.forEach((row, r) =>
      row.forEach((id, c) => {
        const formula = formulas.get(id)
        const at = `${sheet}!${letters(c)}${r + 1}`
        if (!formula?.cm || !formula.array) return
        const alone = '=' + show({ ...formula, array: [1, 1] })
        if (have.get(at) !== alone) return
        const [height, width] = formula.array
        for (let n = 0; n < height * width; n += 1)
          want.delete(`${sheet}!${letters(c + (n % width))}${r + 1 + Math.floor(n / width)}`)
        want.set(at, alone)
      }),
    )
}

/** What differs, as lines to read; a torn reference is compared by its sheet alone. */
export function differences(expected: Book, actual: Book): string[] {
  const [want, have] = [shown(expected), shown(actual)]
  leaveSpills(expected, want, have)
  const loose = (text: string | undefined, like: string | undefined) =>
    like?.includes('!~')
      ? text?.replaceAll(/(?<=!)(?:rows|columns)?\$?[A-Z]+\$?\d+:\$?[A-Z]+\$?\d+/g, '~')
      : text
  return [...new Set([...want.keys(), ...have.keys()])].flatMap((at) => {
    const a = want.get(at)
    const b = have.get(at)
    if (a === b || (a?.includes('!~') && loose(a, a) === loose(b, a))) return []
    return [`${at}: ${a ?? 'nothing'} -> ${b ?? 'nothing'}`]
  })
}

/** Whose formulas are not those of the saved file at the same places, as lines to read. */
export function misread(
  saved: Book,
  formulas: Iterable<{ sheet: string; row: number; column: number; formula: string }>,
): string[] {
  const say = (formula: Formula) =>
    show({ parts: formula.parts })
      .replaceAll(/_xl(?:fn|ws|pm)\.|\s/g, '')
      // shown to the person as F2#
      .replaceAll(/([\w.!$:']+)#(?![\w'])/g, 'ANCHORARRAY($1)')
  const have = new Map(
    [...formulas].map(({ sheet, row, column, formula }) => [
      `${sheet}!${letters(column)}${row + 1}`,
      say({ parts: parse(formula.replace(/^=/, ''), sheet) }),
    ]),
  )
  const want = new Map(
    [...saved.grids].flatMap(([sheet, rows]) =>
      rows.flatMap((row, r) =>
        row.flatMap((id, c): [string, string][] => {
          const formula = saved.formulas.get(id)
          return formula ? [[`${sheet}!${letters(c)}${r + 1}`, say(formula)]] : []
        }),
      ),
    ),
  )
  // the grid names the table where the file has a column alone
  const isShown = (file = '', grid = '') =>
    file === grid || (/[(,]\[/.test(file) && file === grid.replaceAll(/([(,])[\w.]+(?=\[)/g, '$1'))
  return [...new Set([...want.keys(), ...have.keys()])].flatMap((at) =>
    isShown(want.get(at), have.get(at))
      ? []
      : [`${at}: ${want.get(at) ?? 'nothing'} -> ${have.get(at) ?? 'nothing'}`],
  )
}

/** The cells that do not look the way the cell that went there looked in the file. */
export function strayLooks(expected: Book, actual: Book): string[] {
  return [...actual.grids].flatMap(([sheet, rows]) =>
    rows.flatMap((row, r) =>
      row.flatMap((id, c) => {
        const want = expected.looks.get(expected.grids.get(sheet)![r]![c]!)
        const have = actual.looks.get(id)
        if (want === have) return []
        return [`${sheet}!${letters(c)}${r + 1}: ${want ?? 'plain'} -> ${have ?? 'plain'}`]
      }),
    ),
  )
}
