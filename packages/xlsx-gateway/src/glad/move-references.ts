// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// What a formula, a rule, a range or a link says after cells moved, and where a cell went: the
/// one answer for the app, the CLI and MCP (docs/spec/editors/spreadsheet.md, Moved references).
/// Text in, text out. References are read by sheet-references.ts; everything that is not a
/// reference is copied as written, and a text with nothing to change comes back as it was.
import { parameterPrefixes } from '@gladoffice/ooxml-repair/formulas'
import { offsetFormulaRefs } from '../domain/formula-shift'
import { copySourceOffset } from './copy-range'
import { columnIndex, columnLabel } from '../domain/cell-address'
import { grownArea, type Growth } from './grow-references'
import {
  formatSheetQualifier,
  renameSheetInFormula,
  sameSheetName,
  scanSheetRanges,
  scanSheetReferences,
  splitSheetLocation,
} from './sheet-references'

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
      /** refuse the move rather than leave a rule behind; the app's cut is done by its save */
      readonly strict?: boolean | undefined
      readonly sheet: string
      readonly from: Area
      readonly toSheet: string
      readonly locals?: readonly string[] | undefined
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
  /** a table that got rows moves no cell; `pinned`: only references that are the same for every
   *  cell of a rule */
  | (Growth & { readonly sheet: string; readonly pinned?: boolean })
  | { readonly kind: 'rename'; readonly sheet: string; readonly newName: string }
  /** `sheets`: the worksheets in the order of their tabs before, for the ends of 3-D spans */
  | { readonly kind: 'remove-sheet'; readonly sheet: string; readonly sheets: readonly string[] }
  /** a defined name; `sheet` is the one it belongs to, '' for the workbook (then the caller leaves
   *  out the sheets with a name of their own spelled the same). `lambda`: it holds a LAMBDA, so
   *  `Rate(1)` calls it; without that such a call is a function's (DATE and a name Date) */
  | {
      readonly kind: 'rename-name'
      readonly sheet: string
      readonly name: string
      readonly newName: string
      readonly lambda?: boolean | undefined
    }

export const LIMIT = { row: 1_048_576, column: 16_384 }
const AXES = ['row', 'column'] as const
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

export const holds = (outer: Area, inner: Area) =>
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
function spanAfter(span: Span, change: Lines, axis: MoveAxis): Span | null {
  const [start, end] = span
  const limit = LIMIT[axis]
  // whole columns stay whole whatever happens to their rows
  if (isWhole(span, axis)) return span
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

/** Whole columns have every row. */
const isWhole = ([start, end]: Span, axis: MoveAxis) => start === 0 && end === LIMIT[axis] - 1

/** The line on a sheet that goes round. */
const around = (line: number, limit: number) => ((line % limit) + limit) % limit

const cellAt = (row: number, column: number): Area => ({
  startRow: row,
  endRow: row,
  startColumn: column,
  endColumn: column,
})

/** What a reference to `area` on the move's sheet reads afterwards; null when it is deleted. */
function areaAfter(area: Area, move: Move): Area | null {
  if (move.kind === 'grow') return area
  if (move.kind === 'remove-sheet') return null
  if (move.kind === 'block') {
    if (!holds(move.from, area)) return area
    const rows = move.toRow - move.from.startRow
    const columns = move.toColumn - move.from.startColumn
    return offsetArea(area, rows, columns)
  }
  const lines = linesFor(area, move)
  if (!lines) return area
  const span = spanAfter(spanOf(area, lines.axis), lines.change, lines.axis)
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
export interface Address {
  readonly area: Area
  /** what the address leaves out: a whole column names no rows */
  readonly whole: MoveAxis | undefined
  readonly single: boolean
  /** `$` before the start and end of each axis */
  readonly marks: { readonly row: readonly string[]; readonly column: readonly string[] }
}

const END = String.raw`(\$?)([A-Z]{1,3})?(\$?)([0-9]+)?`
const ADDRESS = new RegExp(`^${END}(?::${END})?$`, 'i')

function readAddress(text: string): Address | undefined {
  const match = ADDRESS.exec(text)
  const [columns, rows] = [match?.[2] !== undefined, match?.[4] !== undefined]
  if (!match || !(columns || rows)) return undefined
  const single = match[5] === undefined
  const end = (at: 0 | 4) => ({
    column: columns ? columnIndex(match[at + 2] ?? 'A') : 0,
    row: rows ? Number(match[at + 4]) - 1 : 0,
    columnMark: columns ? match[at + 1]! : '',
    // `$5` alone: its `$` stands where a column's would
    rowMark: rows ? match[at + 3]! || (columns ? '' : match[at + 1]!) : '',
  })
  const first = end(0)
  const last = single ? first : end(4)
  const [top, bottom] = first.row <= last.row ? [first, last] : [last, first]
  const [left, right] = first.column <= last.column ? [first, last] : [last, first]
  return {
    area: {
      startRow: top.row,
      endRow: rows ? bottom.row : LIMIT.row - 1,
      startColumn: left.column,
      endColumn: columns ? right.column : LIMIT.column - 1,
    },
    whole: rows ? (columns ? undefined : 'column') : 'row',
    single,
    marks: {
      row: [top.rowMark, bottom.rowMark],
      column: [left.columnMark, right.columnMark],
    },
  }
}

/** Whether a copy leaves the lines alone. `$A1:XFD1` is no whole row but one that grew to it. */
const staysWhole = ({ area, marks }: Address, axis: MoveAxis) =>
  isWhole(spanOf(area, axis), axis) && marks[axis][0] === marks[axis][1]

export function axisReferences(
  formula: string,
  sheetName: string,
  axis: MoveAxis,
  qualifiedOnly: boolean,
) {
  return scanSheetRanges(formula, true).flatMap(({ first, second }) => {
    const token = second ? `${first.address}:${second.address}` : first.address
    const ref = readAddress(token)
    if (!ref || staysWhole(ref, axis)) return []
    const [start, end] = spanOf(ref.area, axis)
    const { qualifier } = first
    return [
      {
        shifts:
          qualifier === undefined
            ? !qualifiedOnly
            : !first.external &&
              qualifier.last === undefined &&
              sameSheetName(qualifier.first, sheetName),
        range: !ref.single,
        start,
        startRelative: ref.marks[axis][0] === '',
        end,
        endRelative: ref.marks[axis][1] === '',
      },
    ]
  })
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

/** The formula with what `edit` gives for each thing read in it; undefined leaves that as it is. */
function rewrite<T extends { readonly start: number; readonly end: number }>(
  formula: string,
  found: readonly T[],
  edit: (item: T, index: number) => string | undefined,
): string {
  let result = ''
  let at = 0
  found.forEach((item, index) => {
    const text = edit(item, index)
    if (text === undefined) return
    result += formula.slice(at, item.start) + text
    at = item.end
  })
  return at === 0 ? formula : result + formula.slice(at)
}

/**
 * A formula that stands on `home` (name before the change; '' for a name or chart of the
 * workbook), rewritten. `movedTo`: the formula itself goes to that sheet with the block, so what
 * it reads unqualified on `home` gets its name. A sorted formula is a copy: offsetFormula.
 */
export function moveFormula(formula: string, home: string, move: Move, movedTo = home): string {
  if (move.kind === 'rename') return renameSheetInFormula(formula, move.sheet, move.newName)
  if (move.kind === 'rename-name') return renameName(formula, home, move)
  if (move.kind === 'remove-sheet') return withoutSheet(formula, move)
  if (move.kind === 'sort') return formula
  if (!sameSheetName(home, move.sheet) && !formula.includes('!')) return formula
  const leaves = !sameSheetName(movedTo, home)
  const target = move.kind === 'block' ? move.toSheet : move.sheet
  const locals = leaves && move.kind === 'block' && move.locals?.length ? move.locals : undefined
  const parameters = locals && parameterPrefixes(formula)
  return rewrite(formula, scanSheetRanges(formula, !!locals), ({ first, second, separator }) => {
    const { qualifier, name, end } = first
    if (
      locals &&
      !qualifier &&
      locals.includes(name.toLowerCase()) &&
      !parameters!.has(first.start) &&
      !/^\s*\(/.test(formula.slice(end))
    )
      return `${formatSheetQualifier(home)}!${name}`
    if (first.address === '' || qualifier?.last !== undefined) return undefined
    if (!sameSheetName(qualifier?.first ?? home, move.sheet)) return undefined
    const token = second ? `${first.address}:${second.address}` : first.address
    let follows = false
    const moved = editAddress(token, (area, address) => {
      if (move.kind === 'grow') return grownArea(area, address, move)
      follows = move.kind === 'block' && holds(move.from, area)
      return areaAfter(area, move)
    })
    const changesSheet = follows && !sameSheetName(target, move.sheet)
    let prefix = qualifier === undefined ? '' : `${qualifier.text}!`
    if (changesSheet) {
      const reads = qualifier === undefined && leaves
      prefix = reads ? '' : `${formatSheetQualifier(target)}!`
    } else if (leaves && qualifier === undefined) prefix = `${formatSheetQualifier(home)}!`
    if (moved === token && !changesSheet && !(leaves && qualifier === undefined)) return undefined
    if (moved === null) return `${prefix}#REF!`
    if (second === undefined) return prefix + moved
    const [from, to] = moved.split(':')
    return `${prefix}${from}${separator}${second.qualifier ? prefix : ''}${to}`
  })
}

/** A span keeps the sheets that are left: its end goes to the next one inwards. */
function withoutSheet(
  formula: string,
  { sheet, sheets }: Extract<Move, { kind: 'remove-sheet' }>,
): string {
  const place = (name: string) => sheets.findIndex((other) => sameSheetName(other, name))
  return rewrite(
    formula,
    scanSheetRanges(formula),
    ({ first: { qualifier, address, name }, end }) => {
      const ends = qualifier && [qualifier.first, qualifier.last ?? qualifier.first]
      if (!ends?.some((name) => sameSheetName(name, sheet))) return undefined
      const [from, to] = ends.map(place) as [number, number]
      const inwards = Math.sign(to - from)
      // both ends on the sheet, or one that names none
      if (inwards === 0 || from < 0 || to < 0)
        return formula.startsWith('#REF!', end) ? '' : '#REF!'
      const left = sameSheetName(ends[0]!, sheet)
        ? [sheets[from + inwards]!, ends[1]!]
        : [ends[0]!, sheets[to - inwards]!]
      const span = sameSheetName(left[0]!, left[1]!) ? [left[0]!] : left
      return `${formatSheetQualifier(span[0]!, span[1])}!${address}${name}`
    },
  )
}

/** One A1 range of cells on `sheet`; null when none of its cells is on that sheet any more: they
 *  are deleted, covered by a block, or gone to another sheet with one (`cellMover` tells which). */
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

/** A conditional format or validation. Its formulas are written for one cell (`ownCell`); what
 *  lies before the first line of the sheet is read from its other end. */
export interface Rule {
  readonly kind: 'format' | 'validation'
  readonly ranges: string
  readonly formulas: readonly string[]
}

/**
 * The cell the formulas of a rule are written for. Excel takes the corner of the box around all
 * ranges of a format, also when it lies in none of them: B1 for `B3:C6 F1:G2`. No workbook we have
 * tells which cell it takes for a validation of several ranges; the grid takes the first range's.
 */
export function ownCell(kind: Rule['kind'], areas: readonly Area[]): Area {
  const counted = kind === 'format' ? areas : areas.slice(0, 1)
  return cellAt(
    counted.reduce((row, { startRow }) => Math.min(row, startRow), LIMIT.row),
    counted.reduce((column, { startColumn }) => Math.min(column, startColumn), LIMIT.column),
  )
}

export const qualified = (f: string) => scanSheetReferences(f).some((ref) => ref.qualifier)

export const needsSheetReference = (before: Rule, after: Rule) =>
  after.formulas.some((text, i) => qualified(text) && !qualified(before.formulas[i]!))

/** `area` in rectangles that lie inside `block` or outside it. */
function cutOut(area: Area, block: Area): Area[] {
  const apart = AXES.some((axis) => {
    const [[start, end], [from, to]] = [spanOf(area, axis), spanOf(block, axis)]
    return start > to || end < from
  })
  if (apart) return [area]
  return cutSpan(spanOf(area, 'row'), [block.startRow, block.endRow + 1]).flatMap((rows) => {
    const lines = within(rows, spanOf(block, 'row')) ? [block.startColumn, block.endColumn + 1] : []
    const strip = withSpan(area, 'row', rows)
    return cutSpan(spanOf(area, 'column'), lines).map((span) => withSpan(strip, 'column', span))
  })
}

export function outside(area: Area, block: Area): Area[] {
  return cutOut(area, block).filter((part) => !holds(block, part))
}

const subtract = (areas: Area[], blocks: readonly Area[]) =>
  blocks.reduce((left, block) => left.flatMap((one) => outside(one, block)), areas)

export function remainingRefs(refs: string[], blocks: readonly Area[]): string[] {
  return refs.flatMap((ref) => {
    if (!ref.includes(':') && !/[a-z]\$?\d/i.test(ref)) return ref
    const [area] = areasOf(ref)
    if (!area) return ref
    const parts = subtract([area], blocks)
    return parts[0] === area ? ref : parts.map(areaText)
  })
}

const taken = (areas: readonly Area[], from: Area) =>
  areas.flatMap((area) => cutOut(area, from)).filter((area) => holds(from, area))

type Copy = { from: Area; to: Area; transpose: boolean }
export function copiedRule(rule: Rule, { from, to, transpose }: Copy, same: boolean): Rule[] {
  const areas = areasOf(rule.ranges)
  const place = (r: number, c: number) => {
    const { row, column } = copySourceOffset({ transpose }, r - from.startRow, c - from.startColumn)
    return cellAt(to.startRow + row, to.startColumn + column)
  }
  const parts = taken(areas, from).map((a) => ({
    ...place(a.startRow, a.startColumn),
    endRow: place(a.endRow, a.endColumn).endRow,
    endColumn: place(a.endRow, a.endColumn).endColumn,
  }))
  const turn =
    transpose &&
    parts.length > 0 &&
    rule.formulas.some((formula) =>
      scanSheetReferences(formula, true).some(({ address }) => {
        const ref = readAddress(address)
        return ref && AXES.some((axis) => !staysWhole(ref, axis) && ref.marks[axis].includes(''))
      }),
    )
  const base = ownCell(rule.kind, areas)
  const rebase = (ranges: Area[], rotate: boolean): Rule[] => {
    if (!ranges.length) return []
    const now = ownCell(rule.kind, ranges)
    const rows = now.startRow - base.startRow
    const columns = now.startColumn - base.startColumn
    const formulas = rule.formulas.map((f) =>
      rotate
        ? offsetFormulaRefs(f, rows, columns, {
            transpose: true,
            row: base.startRow,
            column: base.startColumn,
          })
        : offsetInRule(f, rows, columns),
    )
    return [{ ...rule, ranges: ranges.map(areaText).join(' '), formulas }]
  }
  if (!same) return rebase(parts, turn)
  if (turn) return [...rebase(subtract(areas, [to]), false), ...rebase(parts, true)]
  const old = taken(areas, to)
  if (!subtract(old, parts).length && !subtract(parts, old).length) return [rule]
  const rest = subtract(areas, [to])
  // a table typed longer row by row keeps one range, not one for each row
  const above = parts.length === 1 && rest.findIndex((a) => endsAbove(a, parts[0]!))
  if (above !== false && above >= 0) {
    rest[above] = { ...rest[above]!, endRow: parts[0]!.endRow }
    return rebase(rest, false)
  }
  return rebase([...rest, ...parts], false)
}

const endsAbove = (a: Area, b: Area): boolean =>
  a.endRow + 1 === b.startRow && a.startColumn === b.startColumn && a.endColumn === b.endColumn

/** A rule belongs to its cells: its ranges, cut where a move takes or covers only some of them. */
function cutForMove(areas: readonly Area[], sheet: string, move: Move): readonly Area[] {
  const here = sameSheetName(sheet, move.sheet)
  if (move.kind === 'block') {
    const parts = here ? areas.flatMap((area) => cutOut(area, move.from)) : areas
    if (!sameSheetName(sheet, move.toSheet)) return parts
    const goes = (area: Area) => here && holds(move.from, area)
    return parts.flatMap((area) => (goes(area) ? [area] : cutOut(area, landing(move))))
  }
  if (!here || (move.kind !== 'insert-cells' && move.kind !== 'delete-cells')) return areas
  const { area: cells, axis } = move
  const band = withSpan(cells, axis, [0, LIMIT[axis] - 1])
  const before = (area: Area) => spanOf(area, axis)[1] < spanOf(cells, axis)[0]
  return areas.flatMap((area) => (before(area) ? [area] : cutOut(area, band)))
}

/**
 * The rule after the move. Every cell that stays in its ranges keeps the formula it had, moved as
 * if it stood in the cell; ends that no longer go along with the cell get a `$`. Where cells come to
 * read differently, as next to a deleted row or beside a block that took only some of the cells
 * they read, the rule is split; none is left when all its cells are gone. A rule without a formula
 * relative to its cells (scales, bars, duplicates) is never split. New cells inside a range go with
 * the ones above them.
 */
export function moveRule(rule: Rule, sheet: string, move: Move, carry = false): Rule[] {
  const dest = carry && move.kind === 'block' ? move.toSheet : sheet
  const moved = (formulas: readonly string[]) =>
    formulas.map((formula) => moveFormula(formula, sheet, move, dest))
  // a sort leaves the rules where they are
  if (move.kind === 'sort' || move.kind === 'rename' || move.kind === 'rename-name')
    return [{ ...rule, formulas: moved(rule.formulas) }]
  if (move.kind === 'grow') {
    const grow = { ...move, pinned: true }
    return [{ ...rule, formulas: rule.formulas.map((f) => moveFormula(f, sheet, grow)) }]
  }
  const own = areasOf(rule.ranges)
  const old = carry && move.kind === 'block' ? taken(own, move.from) : cutForMove(own, sheet, move)
  if (carry && !old.length) return []
  const cut = old.length === own.length ? rule.ranges : old.map(areaText).join(' ')
  const ranges =
    carry && move.kind === 'block'
      ? old.map((area) => areaText(areaAfter(area, move)!)).join(' ')
      : moveRanges(cut, sheet, move)
  if (ranges === null) return []
  const now = areasOf(ranges)
  if (old.length === 0) return [{ ...rule, ranges }]
  const base = ownCell(rule.kind, own)
  const go = cellMover(sheet, move)
  const inCell = (row: number, column: number) =>
    rule.formulas.map((formula) =>
      offsetInRule(formula, row - base.startRow, column - base.startColumn),
    )
  const [rows, columns] = AXES.map((axis) => turns(rule.formulas, base, move, axis)) as [
    Turns,
    Turns,
  ]
  let changed = ranges !== rule.ranges
  const parts: Part[] = []
  for (const area of old)
    for (const [startRow, endRow] of cutSpan(spanOf(area, 'row'), rows.lines))
      for (const [startColumn, endColumn] of cutSpan(spanOf(area, 'column'), columns.lines)) {
        const [fromRow, toRow] = rows.samples([startRow, endRow])
        const [fromColumn, toColumn] = columns.samples([startColumn, endColumn])
        const to = go(fromRow, fromColumn)
        if (!to || !sameSheetName(to.sheet, dest)) continue
        const { row, column } = to
        const was = inCell(fromRow, fromColumn)
        const own = moved(was)
        changed ||= row !== fromRow || column !== fromColumn || own.some((f, i) => f !== was[i])
        const last = moved(inCell(toRow, toColumn))
        const goesOn = { row: toRow > fromRow, column: toColumn > fromColumn }
        parts.push({
          area: offsetArea(
            { startRow, endRow, startColumn, endColumn },
            row - fromRow,
            column - fromColumn,
          ),
          row,
          column,
          formulas: own.map((formula, index) => withFixedEnds(formula, last[index]!, goesOn)),
          pastEdge: rows.pastEdge(fromRow) || columns.pastEdge(fromColumn),
        })
      }
  if (!changed) return [rule]
  // a cell that reads around the edge of the sheet means nothing by it: it goes with the others
  const inside = parts.filter(({ pastEdge }) => !pastEdge)
  const kinds = new Map<string, { parts: Part[]; areas: Area[] }>()
  const claims = (inside.length > 0 ? inside : parts).map((part) => {
    const key = part.formulas.map((formula) => relativeTo(part, formula)).join('\0')
    const kind = kinds.get(key) ?? { parts: [], areas: [] }
    kinds.set(key, kind)
    kind.parts.push(part)
    return { area: part.area, kind }
  })
  const ruleOf = (parts: readonly Part[], areas: readonly Area[], ranges: string): Rule => {
    const { startRow, startColumn } = ownCell(rule.kind, areas)
    const part = parts.find(({ area }) => holds(area, cellAt(startRow, startColumn))) ?? parts[0]!
    const formulas = part.formulas.map((formula) =>
      offsetInRule(formula, startRow - part.row, startColumn - part.column),
    )
    return { ...rule, ranges, formulas }
  }
  const [only] = kinds.values()
  if (!only) return [{ ...rule, ranges }]
  if (kinds.size === 1) return [ruleOf(only.parts, now, ranges)]
  for (const area of now)
    for (const { area: part, kind } of tiles(area, claims)) kind.areas.push(part)
  return [...kinds.values()]
    .filter(({ areas }) => areas.length > 0)
    .map(({ parts, areas }) => ruleOf(parts, areas, areas.map(areaText).join(' ')))
}

/** Cells of a rule that move and read alike, with the formulas for one of them. */
interface Part {
  /** where they are now */
  readonly area: Area
  readonly row: number
  readonly column: number
  readonly formulas: readonly string[]
  /** its cells read past the edge of the sheet */
  readonly pastEdge: boolean
}

/** What is the same for two parts exactly when one formula says both: references as distances from
 *  the cell. Not that formula for a common cell: going round, `C1:D1` can become the whole row. */
function relativeTo({ row, column }: Part, formula: string): string {
  return rewrite(formula, scanSheetReferences(formula), ({ address, start, end }) => {
    const read = readAddress(address)
    if (!read) return undefined
    const ends = (axis: MoveAxis, from: number) => {
      const lines = spanOf(read.area, axis).map((line, index) =>
        read.marks[axis][index] === '' ? String(around(line - from, LIMIT[axis])) : `$${line}`,
      )
      return staysWhole(read, axis) ? 'all' : lines.sort().join(':')
    }
    const prefix = formula.slice(start, end - address.length)
    return `${prefix}{${ends('row', row)},${ends('column', column)}}`
  })
}

/** The areas a list of addresses names (`A1:B2 D:D`). */
export const areasOf = (ranges: string): Area[] =>
  ranges.split(/\s+/).flatMap((ref) => readAddress(ref)?.area ?? [])

export const areaText = ({ startRow, endRow, startColumn, endColumn }: Area): string => {
  const first = columnLabel(startColumn) + String(startRow + 1)
  const last = columnLabel(endColumn) + String(endRow + 1)
  return first === last ? first : `${first}:${last}`
}

/** The span cut before each of `lines`. */
function cutSpan([start, end]: Span, lines: readonly number[]): Span[] {
  const cuts = [...new Set(lines)].filter((line) => line > start && line <= end)
  const starts = [start, ...cuts.sort((a, b) => a - b)]
  return starts.map((from, index) => [from, (starts[index + 1] ?? end + 1) - 1])
}

/** The lines of one axis before which a move begins to treat cells differently. */
function seams(move: Move, axis: MoveAxis): number[] {
  const edges = (area: Area) => [spanOf(area, axis)[0], spanOf(area, axis)[1] + 1]
  if (move.kind === 'block') return [...edges(move.from), ...edges(landing(move))]
  if (!('axis' in move)) return []
  if (axis !== move.axis) return 'area' in move ? edges(move.area) : []
  const change = 'area' in move ? cellsChange(move) : move
  // a range is torn unless it holds the last line of the dragged ones or of those they pass
  if (change.kind === 'reorder')
    return [change.from, change.from + change.count, change.before].flatMap((seam) => [
      seam - 1,
      seam,
      seam + 1,
    ])
  const { kind, at, count } = change
  return [at, kind === 'insert' ? LIMIT[axis] - count : at + count]
}

interface Turns {
  /** the lines before which a cell of the rule begins to move or read differently */
  readonly lines: readonly number[]
  /** whether the cell on a line reads past the edge of the sheet */
  readonly pastEdge: (line: number) => boolean
  /** two lines that tell how the cells of a part read, the first and the last; on an axis that
   *  does not move they all read alike, so one that reads no further than the edge will do */
  readonly samples: (part: Span) => Span
}

function turns(formulas: readonly string[], base: Area, move: Move, axis: MoveAxis): Turns {
  const own = seams(move, axis)
  const limit = LIMIT[axis]
  const [from] = spanOf(base, axis)
  const reach = new Set<number>()
  const fixed = new Set<number>()
  for (const { address } of formulas.flatMap((formula) => scanSheetReferences(formula))) {
    const read = readAddress(address)
    if (!read || staysWhole(read, axis)) continue
    spanOf(read.area, axis).forEach((line, index) => {
      if (read.marks[axis][index] !== '') fixed.add(line)
      // the shorter way round: from A1, A1048576 is the row before
      else reach.add(around(line - from + limit / 2, limit) - limit / 2)
    })
  }
  const before = (met: readonly number[]) =>
    [...reach].flatMap((by) => met.map((line) => line - by))
  const edges = [0, limit]
  const pastEdge = (line: number) => [...reach].some((by) => line + by < 0 || line + by >= limit)
  if (own.length > 0)
    return {
      lines: [...own, ...before([...own, ...fixed, ...edges])],
      pastEdge,
      samples: (part) => part,
    }
  const samples = (part: Span): Span => {
    const starts = cutSpan(part, before(edges)).map(([start]) => start)
    const line = starts.find((start) => !pastEdge(start)) ?? part[0]
    return [line, line]
  }
  return { lines: [], pastEdge, samples }
}

/** `first` and `last` are what the first and the last cell of a part read: an end that is the same
 *  in both, though the cells go on, stands still, and is written so. */
function withFixedEnds(
  first: string,
  last: string,
  goesOn: Readonly<Record<MoveAxis, boolean>>,
): string {
  const others = scanSheetReferences(last)
  return rewrite(first, scanSheetReferences(first), ({ address, start, end }, index) => {
    const read = readAddress(address)
    const other = readAddress(others[index]?.address ?? '')
    if (!read || !other) return undefined
    const marks = (axis: MoveAxis) => {
      const [own, far] = [spanOf(read.area, axis), spanOf(other.area, axis)]
      const stands = goesOn[axis] && !staysWhole(read, axis)
      return own.map((line, i) => (stands && line === far[i] ? '$' : read.marks[axis][i]!))
    }
    const fixed = { ...read, marks: { row: marks('row'), column: marks('column') } }
    return first.slice(start, end - address.length) + writeAddress(fixed, read.area, address)
  })
}

/** `area` in rectangles of one kind each. Cells nobody claims go with those above them, else with
 *  those to the left, else below. */
function tiles<K>(
  area: Area,
  claims: readonly { area: Area; kind: K }[],
): { area: Area; kind: K }[] {
  const lines = (axis: MoveAxis) =>
    cutSpan(
      spanOf(area, axis),
      claims.flatMap((claim) => [spanOf(claim.area, axis)[0], spanOf(claim.area, axis)[1] + 1]),
    )
  const rows = lines('row')
  const strips: { kinds: K[]; startColumn: number; endColumn: number }[] = []
  for (const [startColumn, endColumn] of lines('column')) {
    const found = rows.map(
      ([row]) => claims.find((claim) => holds(claim.area, cellAt(row, startColumn)))?.kind,
    )
    const strip = strips.at(-1)
    const first = found.find((own) => own !== undefined) ?? claims[0]!.kind
    let above: K | undefined
    const kinds = found.map((own, index) => (above = own ?? above) ?? strip?.kinds[index] ?? first)
    if (strip && kinds.every((own, index) => own === strip.kinds[index]))
      strip.endColumn = endColumn
    else strips.push({ kinds, startColumn, endColumn })
  }
  return strips.flatMap(({ kinds, startColumn, endColumn }) => {
    const starts = kinds.flatMap((kind, index) => (kind === kinds[index - 1] ? [] : [index]))
    return starts.map((from, index) => {
      const to = (starts[index + 1] ?? rows.length) - 1
      const [startRow, endRow] = [rows[from]![0], rows[to]![1]]
      return { area: { startRow, endRow, startColumn, endColumn }, kind: kinds[from]! }
    })
  })
}

/** The place an internal link opens (`Data!A2`, `#Data!A2`, a name); kept as written when its
 *  cell is deleted, for a link is no formula. */
export function moveLocation(location: string, home: string, move: Move): string {
  if (move.kind === 'grow') return location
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
  const here = sameSheetName(sheet, move.sheet)
  if (move.kind === 'block') {
    const to = landing(move)
    const covered = sameSheetName(sheet, move.toSheet)
    return (row, column) => {
      const at = cellAt(row, column)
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
      stay(holds(move.area, cellAt(row, column)) ? (now.get(row) ?? row) : row, column)
  }
  return (row, column) => {
    const at = areaAfter(cellAt(row, column), move)
    return at && stay(at.startRow, at.startColumn)
  }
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
  if (rows === 0 && columns === 0) return formula
  return offsetReferences(formula, (token) => offsetAddress(token, rows, columns, ignoreAbsolute))
}

/** The same for a cell of a shared formula in a file; null when a reference leaves the grid, for
 *  the save then keeps the cell's value in place of a formula. */
export function offsetSharedFormula(formula: string, rows: number, columns: number): string | null {
  let left = false
  const text = offsetReferences(formula, (token) => {
    const moved = offsetAddress(token, rows, columns, false)
    left ||= moved === null
    return moved
  })
  return left ? null : text
}

/** The same in a rule, where the sheet goes round. */
export const offsetInRule = (formula: string, rows: number, columns: number): string =>
  offsetReferences(formula, (token) => offsetAddress(token, rows, columns, false, true))

// a copy moves references into other workbooks and sheet spans too
const offsetReferences = (formula: string, edit: (token: string) => string | null): string =>
  rewrite(formula, scanSheetReferences(formula, true), ({ address, start, end }) => {
    if (address === '') return undefined
    const moved = edit(address)
    return moved === address
      ? undefined
      : formula.slice(start, end - address.length) + (moved ?? '#REF!')
  })

function offsetAddress(
  token: string,
  rows: number,
  columns: number,
  ignoreAbsolute: boolean,
  goesRound = false,
) {
  const address = readAddress(token)
  if (!address) return token
  const { area, marks } = address
  const line = (axis: MoveAxis, index: 0 | 1, by: number) => {
    const mark = marks[axis][index]!
    const at = spanOf(area, axis)[index] + (ignoreAbsolute || mark === '' ? by : 0)
    return { at: goesRound ? around(at, LIMIT[axis]) : at, mark }
  }
  const ends = (axis: MoveAxis, by: number) => {
    if (staysWhole(address, axis)) by = 0
    const [first, last] = [line(axis, 0, by), line(axis, 1, by)]
    // a pinned end can be passed by the other one; a rule has it first from where they meet, so
    // that all its cells from there on have the ends in one order
    const swapped =
      first.at > last.at || (goesRound && first.at === last.at && first.mark < last.mark)
    return swapped ? [last, first] : [first, last]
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
  if (!goesRound && holds(moved, area) && holds(area, moved)) return token
  const written = { row: row.map(({ mark }) => mark), column: column.map(({ mark }) => mark) }
  return writeAddress({ ...address, marks: written }, moved, token)
}

function renameName(
  formula: string,
  home: string,
  { sheet, name, newName, lambda }: Extract<Move, { kind: 'rename-name' }>,
): string {
  const found = scanSheetReferences(formula, true)
  return rewrite(formula, found, ({ qualifier, name: word, external, start, end }) => {
    if (external || word.toLowerCase() !== name.toLowerCase()) return undefined
    const owned = sheet === '' ? !qualifier?.first : sameSheetName(qualifier?.first ?? home, sheet)
    if (!owned || (!lambda && /^\s*\(/.test(formula.slice(end)))) return undefined
    return formula.slice(start, end - word.length) + newName
  })
}
