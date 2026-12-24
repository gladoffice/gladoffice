// SPDX-License-Identifier: Apache-2.0
/// What a formula, a rule, a range or a link says after cells moved, and where a cell went: the
/// one answer for the app, the CLI and MCP (docs/spec/editors/spreadsheet.md, Moved references).
/// Text in, text out. References are read by sheet-references.ts; everything that is not a
/// reference is copied as written, and a text with nothing to change comes back as it was.
import { columnIndex, columnLabel } from '../domain/cell-address'
import {
  formatSheetQualifier,
  renameSheetInFormula,
  sameSheetName,
  scanSheetRanges,
  scanSheetReferences,
  splitSheetLocation,
} from '../gateway/sheet-references'

/** An area of cells; rows and columns 0-based, ends included. */
export interface Area {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
}

export type MoveAxis = 'row' | 'column'

/** One change of the workbook. `sheet` is the name before the change. */
export type Move =
  | {
      readonly kind: 'insert' | 'delete'
      readonly axis: MoveAxis
      readonly sheet: string
      readonly at: number
      readonly count: number
    }
  /** whole rows or columns dragged: `count` lines from `from` stand before the line that was `before` */
  | {
      readonly kind: 'reorder'
      readonly axis: MoveAxis
      readonly sheet: string
      readonly from: number
      readonly count: number
      readonly before: number
    }
  /** Insert or Delete Cells: only the rows or columns `area` spans are pushed along `axis` */
  | {
      readonly kind: 'insert-cells' | 'delete-cells'
      readonly axis: MoveAxis
      readonly sheet: string
      readonly area: Area
    }
  /** a block cut and pasted or dragged; what it lands on is overwritten */
  | {
      readonly kind: 'block'
      readonly sheet: string
      readonly from: Area
      readonly toSheet: string
      readonly toRow: number
      readonly toColumn: number
    }
  /** rows of `area` sorted: `rows[i]` is the row whose cells now stand in `area.startRow + i` */
  | {
      readonly kind: 'sort'
      readonly sheet: string
      readonly area: Area
      readonly rows: readonly number[]
    }
  | { readonly kind: 'rename'; readonly sheet: string; readonly newName: string }
  | { readonly kind: 'remove-sheet'; readonly sheet: string }
  /** a defined name; `sheet` is the one it belongs to, '' for the workbook (then the caller leaves
   *  out the sheets with a name of their own spelled the same) */
  | {
      readonly kind: 'rename-name'
      readonly sheet: string
      readonly name: string
      readonly newName: string
    }

const LIMIT = { row: 1_048_576, column: 16_384 }
type Span = readonly [start: number, end: number]
type Lines =
  | { readonly kind: 'insert' | 'delete'; readonly at: number; readonly count: number }
  | {
      readonly kind: 'reorder'
      readonly from: number
      readonly count: number
      readonly before: number
    }

const spanOf = (area: Area, axis: MoveAxis): Span =>
  axis === 'row' ? [area.startRow, area.endRow] : [area.startColumn, area.endColumn]

const withSpan = (area: Area, axis: MoveAxis, [start, end]: Span): Area =>
  axis === 'row'
    ? { ...area, startRow: start, endRow: end }
    : { ...area, startColumn: start, endColumn: end }

const across = (axis: MoveAxis): MoveAxis => (axis === 'row' ? 'column' : 'row')

const within = ([start, end]: Span, [from, to]: Span) => start >= from && end <= to

const holds = (outer: Area, inner: Area) =>
  within(spanOf(inner, 'row'), spanOf(outer, 'row')) &&
  within(spanOf(inner, 'column'), spanOf(outer, 'column'))

/** A line's place after the change, past the grid's edge too; null when it is deleted. */
function lineAfter(line: number, change: Lines): number | null {
  if (change.kind === 'reorder') {
    const { from, count, before } = change
    if (before >= from && before <= from + count) return line
    if (line >= from && line < from + count)
      return line + before - from - (before > from ? count : 0)
    if (line >= from + count && line < before) return line - count
    return line >= before && line < from ? line + count : line
  }
  const { kind, at, count } = change
  if (line < at) return line
  if (kind === 'insert') return line + count
  return line < at + count ? null : line - count
}

/** The line that stands at `line` after the change; only asked for lines that were there before. */
function lineBefore(line: number, change: Lines): number {
  if (change.kind !== 'reorder') {
    if (line < change.at) return line
    return change.kind === 'insert' ? line - change.count : line + change.count
  }
  const { from, count, before } = change
  const to = before > from ? before - count : before
  return lineAfter(line, {
    kind: 'reorder',
    from: to,
    count,
    before: from + (to < from ? count : 0),
  })!
}

/// Dragged lines can tear a range. It then keeps the lines that stayed, and grows with its first
/// or last line when that one was dragged outwards, as Excel's ranges do.
function reordered([start, end]: Span, change: Extract<Lines, { kind: 'reorder' }>): Span {
  const moved: Span = [change.from, change.from + change.count - 1]
  const at = (line: number) => lineAfter(line, change)!
  // a dragged block swaps with the lines it passes: ends and seams give every hull
  const hull = (spans: Span[]): Span => {
    const seams = [change.from, change.from + change.count, change.before].flatMap((s) => [
      s - 1,
      s,
    ])
    const lines = spans.flatMap(([a, b]) =>
      [a, b, ...seams.filter((s) => s >= a && s <= b)].map(at),
    )
    return [Math.min(...lines), Math.max(...lines)]
  }
  const whole = hull([[start, end]])
  if (whole[1] - whole[0] === end - start) return whole
  const kept = hull(
    [
      [start, Math.min(end, moved[0] - 1)] as const,
      [Math.max(start, moved[1] + 1), end] as const,
    ].filter(([a, b]) => a <= b),
  )
  const holdsStart = moved[0] <= start && moved[1] >= start
  const holdsEnd = moved[0] <= end && moved[1] >= end
  return [
    holdsStart ? Math.min(kept[0], at(start)) : kept[0],
    holdsEnd ? Math.max(kept[1], at(end)) : kept[1],
  ]
}

/** Null when nothing of the span is left, or its near end left the grid. */
function spanAfter(span: Span, change: Lines, limit: number): Span | null {
  const [start, end] = span
  // whole columns stay whole whatever happens to their rows
  if (start === 0 && end === limit - 1) return span
  if (change.kind === 'reorder') return reordered(span, change)
  const near = lineAfter(start, change) ?? change.at
  const far = lineAfter(end, change) ?? change.at - 1
  return near > far || near >= limit ? null : [near, Math.min(far, limit - 1)]
}

const cellsChange = (move: Extract<Move, { area: Area; axis: MoveAxis }>): Lines => {
  const [at, end] = spanOf(move.area, move.axis)
  return { kind: move.kind === 'insert-cells' ? 'insert' : 'delete', at, count: end - at + 1 }
}

/** The change along the lines of one axis that `area` takes part in, if any. */
function linesFor(area: Area, move: Move): { axis: MoveAxis; change: Lines } | undefined {
  if (move.kind === 'insert' || move.kind === 'delete' || move.kind === 'reorder')
    return { axis: move.axis, change: move }
  if (move.kind !== 'insert-cells' && move.kind !== 'delete-cells') return undefined
  const side = across(move.axis)
  return within(spanOf(area, side), spanOf(move.area, side))
    ? { axis: move.axis, change: cellsChange(move) }
    : undefined
}

/** What a reference to `area` on the move's sheet reads afterwards; null when it is deleted. */
function areaAfter(area: Area, move: Move): Area | null {
  if (move.kind === 'remove-sheet') return null
  if (move.kind === 'block') {
    if (!holds(move.from, area)) return area
    const rows = move.toRow - move.from.startRow
    const columns = move.toColumn - move.from.startColumn
    return offsetArea(area, rows, columns)
  }
  const lines = linesFor(area, move)
  if (!lines) return area
  const span = spanAfter(spanOf(area, lines.axis), lines.change, LIMIT[lines.axis])
  return span && withSpan(area, lines.axis, span)
}

const offsetArea = (area: Area, rows: number, columns: number): Area => ({
  startRow: area.startRow + rows,
  endRow: area.endRow + rows,
  startColumn: area.startColumn + columns,
  endColumn: area.endColumn + columns,
})

const landing = (move: Extract<Move, { kind: 'block' }>): Area =>
  offsetArea(move.from, move.toRow - move.from.startRow, move.toColumn - move.from.startColumn)

/** An address as its area and how it was written; ends in order (`B5:A1` covers `A1:B5`). */
interface Address {
  readonly area: Area
  /** what the address leaves out: a whole column names no rows */
  readonly whole: MoveAxis | undefined
  readonly single: boolean
  /** `$` before the start and end of each axis */
  readonly marks: { readonly row: readonly string[]; readonly column: readonly string[] }
}

function readAddress(text: string): Address | undefined {
  const ends = text
    .toUpperCase()
    .split(':')
    .map((end) => /^(\$?)([A-Z]{1,3})(\$?)([0-9]+)$|^(\$?)([A-Z]{1,3})$|^(\$?)([0-9]+)$/.exec(end))
  const [first, last = first] = ends
  if (ends.length > 2 || !first || !last) return undefined
  const read = (axis: MoveAxis) => {
    const [mark, value] = axis === 'row' ? [3, 4] : [1, 2]
    const [alone, bare] = axis === 'row' ? [7, 8] : [5, 6]
    const lines = [first, last].map((end) => {
      const written = end[value] ?? end[bare]
      const line = axis === 'row' ? Number(written) - 1 : columnIndex(written ?? 'A')
      return { written, line, mark: end[mark] ?? end[alone] ?? '' }
    })
    return lines[0]!.line <= lines[1]!.line ? lines : lines.reverse()
  }
  const rows = read('row')
  const columns = first[8] === undefined ? read('column') : undefined
  const whole =
    columns === undefined ? 'column' : rows[0]!.written === undefined ? 'row' : undefined
  return {
    area: {
      startRow: whole === 'row' ? 0 : rows[0]!.line,
      endRow: whole === 'row' ? LIMIT.row - 1 : rows[1]!.line,
      startColumn: columns ? columns[0]!.line : 0,
      endColumn: columns ? columns[1]!.line : LIMIT.column - 1,
    },
    whole,
    single: ends.length === 1,
    marks: {
      row: rows.map(({ mark }) => mark),
      column: columns ? columns.map(({ mark }) => mark) : ['', ''],
    },
  }
}

function writeAddress(address: Address, area: Area, like: string): string {
  const { whole, single, marks } = address
  const end = (index: 0 | 1) => {
    const column = marks.column[index]! + columnLabel(index ? area.endColumn : area.startColumn)
    const row = marks.row[index]! + String((index ? area.endRow : area.startRow) + 1)
    return whole === 'row' ? column : whole === 'column' ? row : column + row
  }
  const text = single ? end(0) : `${end(0)}:${end(1)}`
  return like === like.toUpperCase() ? text : text.toLowerCase()
}

/** `text` after `change` of its area: as written when that stays, null when nothing is left. */
function editAddress(text: string, change: (area: Area, address: Address) => Area | null) {
  const address = readAddress(text)
  if (!address) return text
  const area = change(address.area, address)
  if (area === null) return null
  return holds(area, address.area) && holds(address.area, area)
    ? text
    : writeAddress(address, area, text)
}

/**
 * A formula that stands on `home` (name before the change; '' for a name or chart of the
 * workbook), rewritten. `movedTo`: the formula itself goes to that sheet with the block, so what
 * it reads unqualified on `home` gets its name. A sorted formula is a copy: offsetFormula.
 */
export function moveFormula(formula: string, home: string, move: Move, movedTo = home): string {
  if (move.kind === 'rename') return renameSheetInFormula(formula, move.sheet, move.newName)
  if (move.kind === 'rename-name') return renameName(formula, home, move)
  if (move.kind === 'sort') return formula
  if (!sameSheetName(home, move.sheet) && !formula.includes('!')) return formula
  const leaves = !sameSheetName(movedTo, home)
  const target = move.kind === 'block' ? move.toSheet : move.sheet
  let result = ''
  let at = 0
  for (const { first, second, separator, start, end } of scanSheetRanges(formula)) {
    const { qualifier } = first
    if (first.address === '' || qualifier?.last !== undefined) continue
    if (!sameSheetName(qualifier?.first ?? home, move.sheet)) continue
    const token = second ? `${first.address}:${second.address}` : first.address
    let follows = false
    const moved = editAddress(token, (area) => {
      follows = move.kind === 'block' && holds(move.from, area)
      return areaAfter(area, move)
    })
    const changesSheet = follows && !sameSheetName(target, move.sheet)
    let prefix = qualifier === undefined ? '' : `${qualifier.text}!`
    if (changesSheet) {
      const reads = qualifier === undefined && leaves
      prefix = reads ? '' : `${formatSheetQualifier(target)}!`
    } else if (leaves && qualifier === undefined) prefix = `${formatSheetQualifier(home)}!`
    // its name would name no sheet
    if (move.kind === 'remove-sheet') prefix = ''
    const [from, to] = (moved ?? '#REF!').split(':')
    if (moved === token && !changesSheet && !(leaves && qualifier === undefined)) continue
    const written =
      second === undefined || moved === null
        ? prefix + (moved ?? '#REF!')
        : `${prefix}${from}${separator}${prefix}${to}`
    result += formula.slice(at, start) + written
    at = end
  }
  return at === 0 ? formula : result + formula.slice(at)
}

/** One A1 range of cells on `sheet`; null when none of its cells is on that sheet any more. */
export function moveRange(ref: string, sheet: string, move: Move): string | null {
  if (move.kind === 'rename' || move.kind === 'rename-name' || move.kind === 'sort') return ref
  const here = sameSheetName(sheet, move.sheet)
  if (move.kind === 'block') {
    const stays = sameSheetName(move.toSheet, move.sheet)
    return editAddress(ref, (area) => {
      if (here && holds(move.from, area)) return stays ? areaAfter(area, move) : null
      return sameSheetName(sheet, move.toSheet) && holds(landing(move), area) ? null : area
    })
  }
  return here ? editAddress(ref, (area) => areaAfter(area, move)) : ref
}

/** A list of ranges separated by spaces (`sqref`); null when nothing is left. */
export function moveRanges(refs: string, sheet: string, move: Move): string | null {
  const ranges = refs.split(/\s+/).filter((ref) => ref !== '')
  const moved = ranges.map((ref) => moveRange(ref, sheet, move))
  if (moved.every((ref, index) => ref === ranges[index])) return refs
  const left = moved.filter((ref) => ref !== null)
  return left.length === 0 ? null : left.join(' ')
}

/**
 * A conditional format or validation. Its formulas are written for the first cell of its first
 * range and stay right for every cell when that cell changes; null when nothing is left.
 */
export function moveRule(
  rule: { readonly ranges: string; readonly formulas: readonly string[] },
  sheet: string,
  move: Move,
): { ranges: string; formulas: string[] } | null {
  const ranges = moveRanges(rule.ranges, sheet, move)
  if (ranges === null) return null
  const refs = rule.ranges.trim().split(/\s+/)
  const left = refs.find((ref) => moveRange(ref, sheet, move) !== null)!
  const old = readAddress(refs[0]!)?.area
  const now = readAddress(ranges.trim().split(/\s+/)[0]!)?.area
  const origin = now && firstCellBefore(readAddress(left)!.area, now, sheet, move)
  const rows = origin && old ? origin.startRow - old.startRow : 0
  const columns = origin && old ? origin.startColumn - old.startColumn : 0
  return {
    ranges,
    formulas: rule.formulas.map((formula) =>
      moveFormula(offsetFormula(formula, rows, columns), sheet, move),
    ),
  }
}

/** Where the first cell of a range stood. Dragged rows can put another one first in a range that
 *  keeps its address. */
function firstCellBefore(old: Area, now: Area, sheet: string, move: Move): Area {
  const lines = sameSheetName(sheet, move.sheet) ? linesFor(now, move) : undefined
  if (!lines) return old
  const [start, end] = spanOf(now, lines.axis)
  return withSpan(now, lines.axis, [lineBefore(start, lines.change), end])
}

/** The place an internal link opens (`Data!A2`, `#Data!A2`, a name); kept as written when its
 *  cell is deleted, for a link is no formula. */
export function moveLocation(location: string, home: string, move: Move): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(location) && !location.includes('!')) return location
  const hash = location.startsWith('#') ? '#' : ''
  const split = splitSheetLocation(location.slice(hash.length))
  const sheet = split?.sheet ?? home
  const target = split?.target ?? location.slice(hash.length)
  const moved = moveFormula(target, sheet, move)
  const renamed = move.kind === 'rename' && split && sameSheetName(sheet, move.sheet)
  if ((moved === target && !renamed) || moved.includes('#REF!')) return location
  if (!split || splitSheetLocation(moved)) return hash + moved
  return `${hash}${formatSheetQualifier(renamed ? move.newName : sheet)}!${moved}`
}

/** Where cells of `sheet` go; null for a cell that is deleted, overwritten or pushed off. */
export function cellMover(
  sheet: string,
  move: Move,
): (row: number, column: number) => { sheet: string; row: number; column: number } | null {
  const stay = (row: number, column: number) => ({ sheet, row, column })
  if (move.kind === 'rename')
    return sameSheetName(sheet, move.sheet)
      ? (row, column) => ({ sheet: move.newName, row, column })
      : stay
  const cell = (row: number, column: number): Area => ({
    startRow: row,
    endRow: row,
    startColumn: column,
    endColumn: column,
  })
  const here = sameSheetName(sheet, move.sheet)
  if (move.kind === 'block') {
    const to = landing(move)
    const covered = sameSheetName(sheet, move.toSheet)
    return (row, column) => {
      const at = cell(row, column)
      if (here && holds(move.from, at)) {
        const { startRow, startColumn } = areaAfter(at, move)!
        return { sheet: move.toSheet, row: startRow, column: startColumn }
      }
      return covered && holds(to, at) ? null : stay(row, column)
    }
  }
  if (!here || move.kind === 'rename-name') return stay
  if (move.kind === 'sort') {
    const now = new Map(move.rows.map((from, index) => [from, move.area.startRow + index]))
    return (row, column) =>
      stay(holds(move.area, cell(row, column)) ? (now.get(row) ?? row) : row, column)
  }
  return (row, column) => {
    const at = areaAfter(cell(row, column), move)
    return at && stay(at.startRow, at.startColumn)
  }
}

/// Other workbooks' references are stepped over by the reader, yet a copy moves them too. Their
/// bracket is masked by letters of the same length; only positions are read from the mask.
function withBooksMasked(formula: string): string {
  if (!formula.includes('[')) return formula
  return formula.replace(
    /"(?:[^"]|"")*"|'(?:[^']|'')*'(?=!)|\[[0-9]+\](?=[\p{L}_][\p{L}\p{N}_.]*(?::[\p{L}_][\p{L}\p{N}_.]*)?!)/gu,
    (run) => {
      if (run.startsWith('"') || !run.includes('[')) return run
      return run.startsWith("'") ? `'${'_'.repeat(run.length - 2)}'` : '_'.repeat(run.length)
    },
  )
}

/**
 * A formula copied, filled or sorted so many rows down and columns to the right. `$` pins a line
 * unless `ignoreAbsolute`; a reference that leaves the grid becomes `#REF!`.
 */
export function offsetFormula(
  formula: string,
  rows: number,
  columns: number,
  ignoreAbsolute = false,
): string {
  return offsetReferences(formula, rows, columns, ignoreAbsolute).text
}

/** The same for a cell of a shared formula in a file; null when a reference leaves the grid, for
 *  the save then keeps the cell's value in place of a formula. */
export function offsetSharedFormula(formula: string, rows: number, columns: number): string | null {
  const { text, left } = offsetReferences(formula, rows, columns, false)
  return left ? null : text
}

function offsetReferences(formula: string, rows: number, columns: number, ignoreAbsolute: boolean) {
  if (rows === 0 && columns === 0) return { text: formula, left: false }
  let result = ''
  let at = 0
  let left = false
  for (const { address, end } of scanSheetReferences(withBooksMasked(formula))) {
    if (address === '') continue
    const token = formula.slice(end - address.length, end)
    const moved = offsetAddress(token, rows, columns, ignoreAbsolute)
    if (moved === token) continue
    left ||= moved === null
    result += formula.slice(at, end - address.length) + (moved ?? '#REF!')
    at = end
  }
  return { text: result + formula.slice(at), left }
}

function offsetAddress(token: string, rows: number, columns: number, ignoreAbsolute: boolean) {
  const address = readAddress(token)
  if (!address) return token
  const { area, marks } = address
  const line = (axis: MoveAxis, index: 0 | 1, by: number) => ({
    at: spanOf(area, axis)[index] + (ignoreAbsolute || marks[axis][index] === '' ? by : 0),
    mark: marks[axis][index]!,
  })
  const ends = (axis: MoveAxis, by: number) => {
    const [start, end] = spanOf(area, axis)
    if (start === 0 && end === LIMIT[axis] - 1) by = 0
    const both = [line(axis, 0, by), line(axis, 1, by)]
    // a pinned end can be passed by the other one
    return both[0]!.at <= both[1]!.at ? both : both.reverse()
  }
  const row = ends('row', rows)
  const column = ends('column', columns)
  const inside = (axis: MoveAxis, lines: { at: number }[]) =>
    lines.every(({ at }) => at >= 0 && at < LIMIT[axis])
  if (!inside('row', row) || !inside('column', column)) return null
  const moved: Area = {
    startRow: row[0]!.at,
    endRow: row[1]!.at,
    startColumn: column[0]!.at,
    endColumn: column[1]!.at,
  }
  if (holds(moved, area) && holds(area, moved)) return token
  const written = { row: row.map(({ mark }) => mark), column: column.map(({ mark }) => mark) }
  return writeAddress({ ...address, marks: written }, moved, token)
}

const NAME_AT = /[\p{L}_\\][\p{L}\p{N}_.\\?]*/uy

/** Index after the run opening at `index`: a quoted text or a bracket with `'` escapes. */
function runEnd(formula: string, index: number): number {
  const open = formula[index]!
  let depth = 0
  for (let i = index; i < formula.length; i++) {
    const character = formula[i]
    if (open === '[') {
      if (character === "'") i++
      else if (character === '[') depth++
      else if (character === ']' && --depth === 0) return i + 1
    } else if (i > index && character === open) {
      if (formula[i + 1] !== open) return i + 1
      i++
    }
  }
  return formula.length
}

function renameName(
  formula: string,
  home: string,
  { sheet, name, newName }: Extract<Move, { kind: 'rename-name' }>,
): string {
  let result = ''
  let at = 0
  let qualifier: string | undefined
  for (let i = 0; i < formula.length;) {
    const character = formula[i]!
    NAME_AT.lastIndex = i
    const word = NAME_AT.exec(formula)?.[0]
    // a number, a cell or another workbook's name never begins a name
    const skip = word === undefined && /[0-9$.]/.test(character)
    const end = word
      ? i + word.length
      : /["'[]/.test(character)
        ? runEnd(formula, i)
        : skip
          ? i + (/^[\p{L}\p{N}_.$]+/u.exec(formula.slice(i))?.[0].length ?? 1)
          : i + 1
    if (formula[end] === '!') {
      const run = formula.slice(i, end)
      // [0]!Rate is this workbook's; [1]Data!Rate and '[Book.xlsx]Data'!Rate are another one's
      if (run === '[0]') qualifier = ''
      else if (formula[i - 1] === ']' || /[[\]]/.test(run)) qualifier = '\0'
      else qualifier = word ?? run.slice(1, -1).replaceAll("''", "'")
      i = end + 1
      continue
    }
    const owned = sheet === '' ? (qualifier ?? '') === '' : sameSheetName(qualifier ?? home, sheet)
    if (word && formula[end] !== '[' && owned && word.toLowerCase() === name.toLowerCase()) {
      result += formula.slice(at, i) + newName
      at = end
    }
    qualifier = undefined
    i = end
  }
  return at === 0 ? formula : result + formula.slice(at)
}
