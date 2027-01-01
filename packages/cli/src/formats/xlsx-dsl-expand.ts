// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Expanding and normalizing workbook DSL ops: payload sheets, convert-to-values, formula sort, field checks (xlsx-dsl.ts).
import {
  columnLabel,
  formatAddress,
  parseAddress,
  parseRange,
  rangeAddresses,
  rangeCellCount,
  type RangeBounds,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import { shiftIndex } from '@gladoffice/xlsx-gateway/domain/formula-shift'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import {
  buildChartVisual,
  chartCellLimitError,
  type ChartGridValue,
  type SheetVisual,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { regionLocale } from '@gladoffice/platform/region'
import { setSortLocale } from '@gladoffice/xlsx-gateway/glad/text-order'
import type { ChangePlan, WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import {
  MAX_RANGE_OP_CELLS,
  workbookOperationSchema,
  type WorkbookOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { toEngineSheetOp } from '@gladoffice/sheets-core/op-catalog'
import { resolveSheetRanges, SheetRefError } from '@gladoffice/sheets-core/sheet-refs'
import { classifyOpError, RESEND } from '../op-errors'
import { CliError, EXIT } from '../result'
import { formulaSyntaxError } from './formula-syntax'
import { didYouMean, sheetNotFoundHints } from '../suggest'
import { computedValues } from './xlsx'
import { computedForOp, isEngineGap } from './xlsx-formulas'
import { engineResults } from './xlsx-op-values'
import { sortedRows, type SortRows } from './xlsx-sort'
import { unknownOpField } from './xlsx-catalog'
import { fileFilterDraft, filteredRows, isUnread } from './xlsx-gateway-wire'
import { cellAfter, shiftBounds, shiftsAfter, type BatchOp } from './xlsx-batch-order'
import {
  editedCells,
  REFUSED_DSL_OPS,
  refusedOpVariant,
  type SheetFileState,
  type WorkbookFileState,
} from './xlsx-gateway-ops'
import {
  OP_REJECTED,
  pinned,
  withGuess,
  unknownOpSuggestion,
  closestSheetOp,
  SUPPORTED_DSL_OPS,
  NO_SHEET,
  VISUAL_OPS,
} from './xlsx-dsl'
import { describeError } from './xlsx-dsl-read'

/**
 * The per-sheet state a payload op extends. Payload ops follow every shift of
 * their sheet, so the file's filter range and notes are moved along with the
 * grid the gateway's structural pass produces; a sheet deleted in the batch
 * leaves nothing behind for one recreated under its name.
 */
export function payloadFileSheets(
  file: WorkbookFileState,
  before: WorkbookSnapshot,
  gone: readonly string[],
  show: (sheet: string, row: number) => void,
  ops: readonly BatchOp[],
  namesById: ReadonlyMap<string, string>,
  beforeNames: ReadonlyMap<string, string>,
): Map<string, SheetFileState> {
  const out = new Map<string, SheetFileState>()
  // the file's state, read under the file name, keyed by the name the save uses (final)
  for (const [id, name] of namesById) {
    const fileName = beforeNames.get(id)
    const state = fileName === undefined ? undefined : file.sheets.get(fileName)
    if (!state) continue
    const specs = shiftsAfter(ops, -1, id)
    const go = cellAfter(ops, -1, id)
    const cut: SheetFileState['cut'] = []
    const notes = state.notes.flatMap((note) => {
      const moved = go(note.row, note.column)
      if (!moved) cut.push({ row: note.row, column: note.column, note })
      return moved ? [{ ...note, ...moved }] : []
    })
    const links = new Map(
      [...state.links].flatMap(([ref, target]) => {
        const { row, column } = parseAddress(ref)
        const moved = go(row, column)
        if (!moved) cut.push({ row, column, target })
        return moved ? [[formatAddress(moved.row, moved.column), target] as const] : []
      }),
    )
    const cell = (row: number, column: number) =>
      shiftBounds({ startRow: row, endRow: row, startColumn: column, endColumn: column }, specs)
    const rowShifts = specs.filter((s) => s.axis === 'row')
    const hiddenRows: number[] = []
    const original = state.filters.map(fileFilterDraft)
    const remaining = original.map((filter) => {
      const { table, range, columns } = filter
      const kept = new Map(columns)
      for (const col of columns.keys())
        if ((table && gone.includes(table)) || !cell(range.startRow, range.startColumn + col))
          kept.delete(col)
      return { ...filter, columns: kept }
    })
    const released = new Set<number>()
    if (
      state.hiddenRows.length &&
      original.some((f, i) => f.columns.size !== remaining[i]!.columns.size)
    ) {
      const sheet = before.sheets.find((s) => s.id === id)
      const failed = (filters: typeof original) =>
        new Set(filters.flatMap((f) => filteredRows(f, sheet, file.date1904 === true)))
      const explained = failed(original)
      const kept = failed(remaining)
      const unread = (filters: typeof original, row: number) =>
        filters.some((f) => row > f.range.startRow && row <= f.range.endRow && isUnread(f))
      for (const row of state.hiddenRows)
        if (
          !kept.has(row) &&
          (explained.has(row) || (unread(original, row) && !unread(remaining, row)))
        )
          released.add(row)
    }
    for (const row of state.hiddenRows) {
      const moved = rowShifts.reduce<number | null>(
        (at, s) => (at === null ? null : shiftIndex(at, s)),
        row,
      )
      if (moved === null) continue
      if (released.has(row)) show(name, moved)
      else hiddenRows.push(moved)
    }
    if (!specs.length) {
      out.set(name, { ...state, notes, links, hiddenRows })
      continue
    }
    out.set(name, {
      ...state,
      filters: state.filters.flatMap((filter) => {
        const range = shiftBounds(filter.range, specs)
        if (!range) return []
        const columns = filter.columns.flatMap((column) => {
          const { startRow, startColumn } = filter.range
          const moved = cell(startRow, startColumn + column.colId)
          return moved ? [{ ...column, colId: moved.startColumn - range.startColumn }] : []
        })
        return [{ ...filter, range, columns }]
      }),
      tables: state.tables.flatMap((table) => {
        const range = shiftBounds(table.range, specs)
        return range ? [{ ...table, range }] : []
      }),
      hiddenRows,
      rowOutline: new Map(
        [...state.rowOutline].flatMap(([row, level]) => {
          const moved = cell(row, 0)
          return moved ? [[moved.startRow, level] as const] : []
        }),
      ),
      colOutline: new Map(
        [...state.colOutline].flatMap(([column, level]) => {
          const moved = cell(0, column)
          return moved ? [[moved.startColumn, level] as const] : []
        }),
      ),
      notes,
      links,
      cut,
    })
  }
  return out
}

/**
 * The adapter's snapshot holds formulas, not their results, so convertToValues
 * is rewritten into setCell ops with the values the workbook engine computes
 * from the file on disk; error results keep their formula. The engine sees none
 * of this batch's cell edits, and precedents can sit anywhere, so any cell edited
 * by an earlier op disqualifies (same rule as addPivot), except cells an earlier
 * convert froze and nothing rewrote since: those hold the engine's own results.
 */
export async function expandConvertToValues(
  op: NormalizedOp,
  before: WorkbookSnapshot,
  current: WorkbookSnapshot,
  namesById: Record<string, string>,
  sourcePath: string | undefined,
  warnings: string[],
  frozen: Map<string, unknown>,
): Promise<NormalizedOp[]> {
  const index = op.__index
  const parsed = workbookOperationSchema.safeParse(toEngineSheetOp(op))
  if (!parsed.success || parsed.data.op !== 'convert_to_values') {
    const message = parsed.success ? 'invalid op' : describeError(parsed.error)
    throw new CliError(
      EXIT.usage,
      `ops[${index}] (${op.op}) rejected: ${message}`,
      pinned(index, op.op, message),
      OP_REJECTED,
    )
  }
  const { sheetId, range } = parsed.data
  const sheetName = namesById[sheetId] ?? sheetId
  const bounds = parseRange(range)
  const cells = current.sheets.find((s) => s.id === sheetId)?.cells ?? {}
  const formulaCells = rangeAddresses(bounds).filter((address) => cells[address]?.formula)
  if (formulaCells.length === 0) {
    warnings.push(`ops[${index}] (convertToValues): no formulas in ${sheetName}!${range}`)
    return []
  }
  const reject = (message: string): never => {
    throw new CliError(
      EXIT.usage,
      `ops[${index}] (convertToValues): ${message}`,
      pinned(index, op.op, message),
      OP_REJECTED,
    )
  }
  const stillFrozen = (cell: string): boolean => {
    if (!frozen.has(cell)) return false
    const [sheet, address] = cell.split('!') as [string, string]
    const id = Object.entries(namesById).find(([, name]) => name === sheet)?.[0] ?? sheet
    const now = current.sheets.find((s) => s.id === id)?.cells[address]
    return now?.formula === undefined && (now?.value ?? null) === frozen.get(cell)
  }
  const edited = editedCells(before, current, (id) => namesById[id] ?? id).filter(
    (cell) => !stillFrozen(cell),
  )
  if (edited.length) {
    reject(
      `earlier ops in this batch edit cells (${edited.slice(0, 5).join(', ')}), which the formula engine cannot see; apply the edits in a previous batch, then convert`,
    )
  }
  if (sourcePath === undefined) reject('needs the workbook file on disk')
  const values = await computedForOp(computedValues(sourcePath!, sheetName, bounds), reject)
  const replacements: NormalizedOp[] = []
  const errors: string[] = []
  for (const address of formulaCells) {
    const { row, column } = parseAddress(address)
    const computed = values.get(`${row}|${column}`)
    if (!computed || computed.isError) {
      errors.push(address)
      continue
    }
    replacements.push({ op: 'setCell', sheetId, address, value: computed.value, __index: index })
    frozen.set(`${sheetName}!${address}`, computed.value)
  }
  if (errors.length) {
    warnings.push(
      `ops[${index}] (convertToValues): ${errors.length} formula(s) evaluate to an error and keep their formula (${errors.slice(0, 5).join(', ')})`,
    )
  }
  return replacements
}

/**
 * What an op that writes values and formulas to other cells would lose of its source, or undefined.
 * `now` gives where the batch has put an area of the file.
 */
export function lostByMove(
  op: NormalizedOp,
  { richCells, arrays }: SheetFileState,
  now: (area: RangeBounds) => RangeBounds | null,
): string | undefined {
  const source = parseRange(String(op.source ?? op.range))
  const taken = (area: RangeBounds) => {
    const at = now(area)
    return at && areasOverlap(at, source) ? at : undefined
  }
  const name = (at: RangeBounds) => formatAddress(at.startRow, at.startColumn)
  for (const cell of richCells) {
    const at = taken(cell)
    if (at)
      return `${name(at)} holds a picture or linked data that ${op.op} would lose. Leave its cells out.`
  }
  // these paste results
  if (op.op === 'copyRange' && (op.paste === 'values' || op.filterColumn !== undefined)) return
  for (const { range, spills } of arrays) {
    // a sort moves the file's own cell, an array in one cell too
    if (op.op === 'sortRange' && rangeCellCount(range) === 1) continue
    const at = taken(range)
    const firstOnly =
      at &&
      Math.min(at.endRow, source.endRow) === at.startRow &&
      Math.min(at.endColumn, source.endColumn) === at.startColumn
    if (at && !(spills && firstOnly))
      return `${name(at)} is an array formula or data table, and ${op.op} would leave values or an ordinary formula. Leave its cells out.`
  }
  return undefined
}

/**
 * The rows a sortRange takes (xlsx-sort.ts). Formula keys are the values the engine computes
 * from the file, so cells an earlier op of the batch edited disqualify.
 */
export async function resolveSort(
  op: NormalizedOp,
  before: WorkbookSnapshot,
  current: WorkbookSnapshot,
  namesById: Record<string, string>,
  sourcePath: string | undefined,
  file: WorkbookFileState,
  ops: readonly BatchOp[],
): Promise<SortRows> {
  const index = op.__index
  const reject = (message: string): never => {
    throw new CliError(
      EXIT.usage,
      `ops[${index}] (sortRange) rejected: ${message}`,
      pinned(index, op.op, message),
      OP_REJECTED,
    )
  }
  const parsed = workbookOperationSchema.safeParse(toEngineSheetOp(op))
  if (!parsed.success) return reject(describeError(parsed.error))
  const { sheetId, range, byColumn, order, thenBy, hasHeader } = parsed.data as Extract<
    WorkbookOperation,
    { op: 'sort_range' }
  >
  let bounds: RangeBounds
  try {
    bounds = parseRange(range)
  } catch (err) {
    return reject(describeError(err))
  }
  if (rangeCellCount(bounds) > MAX_RANGE_OP_CELLS)
    reject(`sortRange covers more than ${MAX_RANGE_OP_CELLS} cells. Sort a smaller range.`)
  const target = current.sheets.find((s) => s.id === sheetId)
  const cells = target?.cells ?? {}
  const sheetName = target?.name ?? namesById[sheetId] ?? sheetId
  const state = file.sheets.get(namesById[sheetId] ?? sheetName)
  const excluded = new Set<number>()
  if (state?.hiddenRows.length) {
    const sheet = before.sheets.find((s) => s.id === sheetId)
    const shifts = shiftsAfter(ops, -1, sheetId).filter((s) => s.axis === 'row')
    // Excel marks both manual and filtered rows hidden. Only the latter stay put.
    for (const filter of state.filters.map(fileFilterDraft)) {
      const failed = new Set(filteredRows(filter, sheet, file.date1904 === true))
      const unread = isUnread(filter)
      for (const row of state.hiddenRows) {
        if (
          !failed.has(row) &&
          !(unread && row > filter.range.startRow && row <= filter.range.endRow)
        )
          continue
        const shifted = shifts.reduce<number | null>(
          (at, s) => (at === null ? null : shiftIndex(at, s)),
          row,
        )
        if (shifted !== null) excluded.add(shifted)
      }
    }
  }
  let values: Map<string, { value: unknown; isError: boolean }> | undefined
  const keyColumns = [byColumn, ...(thenBy ?? []).map((key) => key.column)]
  const formulaKey = keyColumns.find((column) => {
    const at = parseAddress(`${column}1`).column
    return rangeAddresses(bounds).some(
      (address) =>
        cells[address]?.formula &&
        parseAddress(address).column === at &&
        !excluded.has(parseAddress(address).row),
    )
  })
  if (formulaKey !== undefined) {
    const edited = editedCells(before, current, (id) => namesById[id] ?? id)
    if (edited.length) {
      reject(
        `the sort key ${formulaKey} holds formulas and earlier ops in this batch edit cells (${edited.slice(0, 5).join(', ')}), which the formula engine cannot see; apply the edits in a previous batch, then sort`,
      )
    }
    if (sourcePath === undefined) reject('needs the workbook file on disk')
    values = await computedForOp(
      computedValues(sourcePath!, namesById[sheetId] ?? sheetName, bounds),
      reject,
    )
  }
  setSortLocale(regionLocale())
  try {
    const sorted = sortedRows(
      { range, byColumn, order, ...(thenBy ? { thenBy } : {}), hasHeader },
      sheetName,
      excluded,
      (address) => cells[address] ?? { value: null },
      (address) => {
        const { row, column } = parseAddress(address)
        const v = values?.get(`${row}|${column}`)
        if (v && isEngineGap(v.value))
          throw new Error(`the local engine cannot compute the sort key in ${address}`)
        return v && !v.isError ? (v.value as string | number | boolean | null) : null
      },
    )
    // The save moves cells but leaves merges in place, hiding values under their anchors.
    const { area, rows } = sorted
    for (const merge of target?.merges ?? []) {
      const block = parseRange(merge)
      if (!areasOverlap(area, block)) continue
      const end = Math.min(area.endRow, block.endRow)
      for (let row = Math.max(area.startRow, block.startRow); row <= end; row++) {
        if (rows[row - area.startRow] !== row)
          throw new Error(`${range} overlaps the existing merged range ${merge}.`)
      }
    }
    return sorted
  } catch (err) {
    return reject(describeError(err))
  }
}

/**
 * Merge as the grid does it: the merged cell shows the first value of the range and the
 * others are cleared. Left in the file they would stay out of sight and still count in sums.
 */
export function expandMerge(
  op: NormalizedOp,
  current: WorkbookSnapshot,
  warnings: string[],
): NormalizedOp[] {
  const parsed = workbookOperationSchema.safeParse(toEngineSheetOp(op))
  if (!parsed.success || parsed.data.op !== 'merge_cells') return [op]
  const { sheetId, range } = parsed.data
  const bounds = parseRange(range)
  const cells = current.sheets.find((s) => s.id === sheetId)?.cells ?? {}
  const filled = Object.entries(cells)
    .map(([address, cell]) => ({ address, cell, ...parseAddress(address) }))
    .filter(
      ({ cell, row, column }) =>
        (cell.formula || (cell.value !== null && cell.value !== '')) &&
        row >= bounds.startRow &&
        row <= bounds.endRow &&
        column >= bounds.startColumn &&
        column <= bounds.endColumn,
    )
    .sort((a, b) => a.row - b.row || a.column - b.column)
  const [first] = filled
  const corner = formatAddress(bounds.startRow, bounds.startColumn)
  const cleared = filled.filter(({ address }) => address !== corner)
  if (!first || !cleared.length) return [op]
  const at = { sheetId, __index: op.__index }
  const lost = cleared.filter((c) => c !== first).map((c) => c.address)
  if (lost.length)
    warnings.push(
      `ops[${op.__index}] (mergeCells): ${range} keeps the first value only; cleared ${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ` and ${lost.length - 5} more` : ''}`,
    )
  // down to the last filled row, as a whole column is over the op's limit
  const [right, bottom] = [columnLabel(bounds.endColumn), cleared.at(-1)!.row + 1]
  const [left, top] = [bounds.startColumn, bounds.startRow + 1]
  return [
    op,
    ...(first.address === corner
      ? []
      : [
          first.cell.formula
            ? { op: 'setFormula', address: corner, formula: first.cell.formula, ...at }
            : { op: 'setCell', address: corner, value: first.cell.value, ...at },
        ]),
    ...(left < bounds.endColumn ? [`${columnLabel(left + 1)}${top}:${right}${top}`] : [])
      .concat(bottom > top ? `${columnLabel(left)}${top + 1}:${right}${bottom}` : [])
      .map((range) => ({ op: 'clearRange', range, ...at })),
  ]
}

export function idByName_(idByName: Map<string, string>, id: string): string {
  return [...idByName].find(([, v]) => v === id)?.[0] ?? id
}

export function mergePlans(plans: ChangePlan[]): ChangePlan {
  return {
    transactionId: plans[0]?.transactionId ?? '',
    baseRevision: plans[0]?.baseRevision ?? 0,
    cellChanges: plans.flatMap((p) => p.cellChanges),
    formatChanges: plans.flatMap((p) => p.formatChanges),
    structuralChanges: plans.flatMap((p) => p.structuralChanges),
    sheetRenames: plans.flatMap((p) => p.sheetRenames),
    warnings: plans.flatMap((p) => p.warnings),
  }
}

/** Accepts `sheet` (a name) as well as the DSL's `sheetId`; a missing sheet means the default one. */
export type NormalizedOp = Record<string, unknown> & { op: string; __index: number }

/**
 * An op only the GladOffice app runs: `unavailable`, needing the app, runnable in the open
 * tab with live_tab_execute (docs/spec/agent-connector.md, Results and errors).
 */
function appOnly(detail: Record<string, unknown>, refused = true): Record<string, unknown> {
  if (!refused) return detail
  const where = { needs: 'app', run_in: 'live_tab_execute' }
  const [failure] = detail.failures as Record<string, unknown>[]
  if (failure) Object.assign(failure, where)
  return { ...detail, ...where }
}

export function normalizeOp(
  raw: unknown,
  index: number,
  idByName: Map<string, string>,
  fallbackId: string | undefined,
): NormalizedOp {
  if (!raw || typeof raw !== 'object' || typeof (raw as { op?: unknown }).op !== 'string') {
    throw new CliError(
      EXIT.usage,
      `ops[${index}]: each op must be an object with an "op" name`,
      pinned(index, '', 'each op must be an object with an "op" name', 'invalid_argument'),
      { reason: 'invalid_argument' },
    )
  }
  const op = { ...(raw as Record<string, unknown>), __index: index } as NormalizedOp
  if (!(SUPPORTED_DSL_OPS as readonly string[]).includes(op.op)) {
    const reason = Object.hasOwn(REFUSED_DSL_OPS, op.op) ? REFUSED_DSL_OPS[op.op] : undefined
    const message = reason
      ? `"${op.op}" is not available headless (${reason}); use the GladOffice app`
      : `unknown op "${op.op}"`
    throw new CliError(
      EXIT.usage,
      `ops[${index}]: ${message}`,
      withGuess(
        appOnly(
          pinned(index, op.op, message, reason ? 'unavailable' : 'unknown_op', {
            supported: [...SUPPORTED_DSL_OPS],
            not_available: Object.keys(REFUSED_DSL_OPS),
          }),
          !!reason,
        ),
        reason ? undefined : closestSheetOp(op.op),
      ),
      {
        reason: reason ? 'unavailable' : 'unknown_op',
        suggestion: reason
          ? 'open the workbook in GladOffice for this edit'
          : unknownOpSuggestion(op.op),
      },
    )
  }
  const variant = refusedOpVariant(op)
  if (variant) {
    const message = `"${op.op}" with ${variant.variant} is not available headless (${variant.reason}); use the GladOffice app`
    throw new CliError(
      EXIT.usage,
      `ops[${index}]: ${message}`,
      appOnly(pinned(index, op.op, message, 'unavailable')),
      { reason: 'unavailable', suggestion: 'open the workbook in GladOffice for this edit' },
    )
  }
  // same convention as setRange and --cells: a value starting with "=" is a formula,
  // unless type: "text" says the string is literal cell text
  const literal = op.op === 'setCell' && op.type === 'text'
  if (op.op === 'setCell') delete op.type
  if (!literal && op.op === 'setCell' && typeof op.value === 'string' && op.value.startsWith('=')) {
    op.op = 'setFormula'
    op.formula = op.value
    delete op.value
  }
  rejectMalformedFormulas(op, index)
  const resolve = (wanted: string): string => {
    const id =
      idByName.get(wanted) ?? ([...idByName.values()].includes(wanted) ? wanted : undefined)
    if (!id) {
      const names = [...idByName.keys()]
      const guess = didYouMean(wanted, names)
      const message = `sheet not found: ${wanted}${guess ? ` (did you mean "${guess}"?)` : ''}`
      throw new CliError(
        EXIT.usage,
        `ops[${index}]: ${message}`,
        withGuess(pinned(index, op.op, message, 'sheet_not_found', { sheets: names }), guess),
        sheetNotFoundHints(wanted, names),
      )
    }
    return id
  }
  // a range on another sheet names it in the range itself (Expenses!A1:E10), as in the app
  if (op.op === 'addPivot' || op.op === 'addChart' || op.op === 'setDataValidation') {
    const own = typeof op.sheet === 'string' ? resolve(op.sheet) : op.sheetId
    let resolved: Record<string, unknown>
    try {
      resolved = resolveSheetRanges(
        { ...op, sheetId: own },
        [...idByName].map(([name, id]) => ({ id, name })),
      )
    } catch (err) {
      if (!(err instanceof SheetRefError)) throw err
      const names = [...idByName.keys()]
      throw new CliError(
        EXIT.usage,
        `ops[${index}] (${op.op}) rejected: ${err.message}`,
        withGuess(
          pinned(index, op.op, err.message, err.sheet ? 'sheet_not_found' : 'op_rejected'),
          err.guess,
        ),
        err.sheet ? sheetNotFoundHints(err.sheet, names) : OP_REJECTED,
      )
    }
    if (resolved.sheetId !== own) delete op.sheet
    Object.assign(op, resolved)
  }
  const nameToId = (holder: Record<string, unknown>, nameKey: string, idKey: string) => {
    const wanted = typeof holder[nameKey] === 'string' ? holder[nameKey] : holder[idKey]
    delete holder[nameKey]
    if (typeof wanted === 'string') holder[idKey] = resolve(wanted)
  }
  nameToId(op, 'sourceSheet', 'sourceSheetId')
  nameToId(op, 'targetSheet', 'targetSheetId')
  // editChart.seriesData names the sheet of its ranges as an op names its own
  if (op.op === 'editChart' && Array.isArray(op.seriesData))
    op.seriesData = op.seriesData.map((entry: unknown) => {
      if (!entry || typeof entry !== 'object') return entry
      const copy = { ...(entry as Record<string, unknown>) }
      nameToId(copy, 'sheet', 'sheetId')
      return copy
    })
  if (!NO_SHEET.has(op.op)) {
    nameToId(op, 'sheet', 'sheetId')
    if (op.sheetId === undefined && !VISUAL_OPS.has(op.op)) op.sheetId = fallbackId
  }
  rejectUnknownField(op, index)
  return op
}

/** A formula no spreadsheet parses (`=SUM(B2:B3`) is refused before anything is written. */
function rejectMalformedFormulas(op: NormalizedOp, index: number): void {
  const formulas: string[] = []
  if (op.op === 'setFormula' && typeof op.formula === 'string') formulas.push(op.formula)
  if (op.op === 'addDefinedName' && typeof op.ref === 'string') formulas.push(op.ref)
  // a conditional format's or a validation's own formula, and the limits given as formulas
  const rule = Object(op.rule ?? op.validation) as Record<string, unknown>
  const limits = [rule.min, rule.mid, rule.max, ...[rule.thresholds].flat()]
  for (const v of [rule.formula, ...limits.map((limit) => Object(limit).value)])
    if (typeof v === 'string' && v.startsWith('=')) formulas.push(v)
  if (op.op === 'setRange' && Array.isArray(op.values))
    for (const row of op.values as unknown[])
      if (Array.isArray(row))
        for (const v of row) if (typeof v === 'string' && v.startsWith('=')) formulas.push(v)
  for (const formula of formulas) {
    const problem = formulaSyntaxError(formula)
    if (!problem) continue
    const message = `formula "${formula}" cannot be parsed: ${problem}`
    throw new CliError(
      EXIT.usage,
      `ops[${index}] (${op.op}) rejected: ${message}`,
      pinned(index, op.op, message, 'op_rejected'),
      { reason: 'op_rejected', suggestion: `fix the formula, ${RESEND}` },
    )
  }
}

/** A misspelt field (colour for color) is refused with the closest one, as design apply does. */
function rejectUnknownField(op: NormalizedOp, index: number): void {
  const { __index: _index, ...fields } = op
  if (VISUAL_OPS.has(op.op)) delete fields.sheetId
  const hit = unknownOpField(fields)
  if (!hit) return
  const known = hit.known
    .map((k) =>
      k === 'sheetId'
        ? 'sheet'
        : k === 'sourceSheetId'
          ? 'sourceSheet'
          : k === 'targetSheetId'
            ? 'targetSheet'
            : k,
    )
    .filter((k) => k !== 'op')
  const where = hit.path ? `${hit.path}.` : ''
  const guess = didYouMean(hit.field, known)
  const message = `unknown field "${where}${hit.field}"${guess ? ` (did you mean "${where}${guess}"?)` : ''}; ${hit.path ? hit.path : op.op} takes ${known.join(', ')}`
  throw new CliError(
    EXIT.usage,
    `ops[${index}] (${op.op}) rejected: ${message}`,
    {
      // unknown_field with the field and the closest one, each with its path
      failures: [classifyOpError(index, op.op, message)],
    },
    {
      reason: 'unknown_field',
      suggestion: `${guess ? `use "${guess}"` : `use one of the fields guide("sheets", "${op.op}") lists`}, ${RESEND}`,
    },
  )
}

/**
 * addChart over formulas without a stored result (create and sheet apply store none:
 * spreadsheet.md, Formula results in the saved file): the chart is built from the engine's
 * results, the batch's earlier cell edits applied, so its data check and cache see numbers.
 * Undefined when every cell in reach has a value (the adapter builds the chart then).
 */
export async function chartOverFormulas(
  op: Extract<WorkbookOperation, { op: 'add_chart' }>,
  id: string,
  before: WorkbookSnapshot,
  current: WorkbookSnapshot,
  moved: boolean,
  sourcePath: string | undefined,
  reject: (message: string) => never,
): Promise<SheetVisual | undefined> {
  const sheet = current.sheets.find((s) => s.id === op.sheetId)
  if (!sheet) return undefined
  const bounds = parseRange(op.dataRange)
  if (chartCellLimitError(bounds, op.columns)) return undefined
  const charted = op.columns?.map((letters) => letters.toUpperCase())
  const noResult = (a: string) =>
    !!sheet.cells[a]?.formula &&
    sheet.cells[a]?.value == null &&
    (!charted || charted.includes(a.replace(/\d+$/, '')))
  const pending = rangeAddresses(bounds).filter(noResult)
  if (!pending.length) return undefined
  // the engine reads the file on disk: its sheets and cells must still be where the batch found them
  if (sourcePath === undefined || moved || !before.sheets.some((s) => s.id === sheet.id))
    reject(
      `${pending.slice(0, 3).join(', ')} hold formulas the engine cannot compute in this batch (it moves rows, columns or sheets); add the chart in a later batch`,
    )
  const state = { before, current, moved, sourcePath }
  const byAddress = await engineResults(state, sheet.name, bounds, reject)
  const values = []
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    const line: ChartGridValue[] = []
    for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
      const address = formatAddress(row, column)
      if (!noResult(address)) {
        line.push(sheet.cells[address]?.value ?? null)
        continue
      }
      const result = byAddress.get(address)
      // a formula error has no value to plot: refused, never drawn as 0
      if (result?.isError)
        reject(`${address} holds the error ${result.formatted}, which a chart cannot plot`)
      line.push(result ? (result.number ?? result.boolean ?? result.formatted) : null)
    }
    values.push(line)
  }
  try {
    return buildChartVisual({
      id,
      sheetId: sheet.id,
      sheetName: sheet.name,
      chartType: op.chartType,
      dataRange: op.dataRange,
      columns: op.columns,
      colors: op.colors,
      title: op.title,
      anchorCell: op.anchorCell,
      values,
      columnWidthPx: (column) => sheet.colWidths?.[columnLabel(column)] ?? 64,
    })
  } catch (error) {
    return reject(describeError(error))
  }
}
