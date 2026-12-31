// SPDX-License-Identifier: Apache-2.0
// What an op reads from a formula cell: the engine's result, never the empty value a file
// without stored results holds (docs/spec/sheets-agent.md, Formula values headless).
import {
  columnIndex,
  formatAddress,
  parseAddress,
  parseRange,
  type RangeBounds,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { type RecalcResult, withOpenWorkbook } from './xlsx'
import {
  arrayFormulaCells,
  cellAt,
  countedResults,
  isEngineGap,
  recalcBands,
} from './xlsx-formulas'
import { editedCells } from './xlsx-gateway-ops'

interface BatchState {
  before: WorkbookSnapshot
  current: WorkbookSnapshot
  /** an earlier op moved rows, columns or sheets, so the file's addresses are not the batch's */
  moved: boolean
  sourcePath: string | undefined
}

/** The engine's results for a range of the file, the batch's cell edits applied. */
export async function engineResults(
  { before, current, sourcePath }: BatchState,
  sheet: string,
  bounds: RangeBounds,
  reject: (message: string) => never,
): Promise<Map<string, RecalcResult['cells'][number]>> {
  const nameOf = (id: string) => current.sheets.find((s) => s.id === id)?.name ?? id
  const edits = editedCells(before, current, nameOf).flatMap((ref) => {
    const at = ref.lastIndexOf('!')
    const name = ref.slice(0, at)
    if (!before.sheets.some((s) => s.name === name)) return []
    const { row, column } = parseAddress(ref.slice(at + 1))
    const cell = current.sheets.find((s) => s.name === name)?.cells[ref.slice(at + 1)]
    const input = cell?.formula
      ? `=${cell.formula.replace(/^=/, '')}`
      : typeof cell?.value === 'boolean'
        ? String(cell.value).toUpperCase()
        : typeof cell?.value === 'string' && cell.value && !cell.error
          ? // the engine reads a text as typed: `007` would be a number, `#N/A` an error
            `'${cell.value}`
          : String(cell?.value ?? '')
    return [{ sheet: name, row, column, input }]
  })
  const results = await withOpenWorkbook(sourcePath!, async (client, wb) => {
    const arrays = await arrayFormulaCells(client, wb)
    if (arrays.length)
      reject(
        `the workbook holds array formulas (${arrays.slice(0, 3).join(', ')}), which the local engine does not compute`,
      )
    const cells: RecalcResult['cells'] = []
    for (const range of recalcBands(bounds)) {
      const reads = [{ sheet, range }]
      const read = await client.recalcCells({ path: sourcePath!, edits, reads })
      cells.push(...(read as RecalcResult).cells)
    }
    const formulas = current.sheets
      .filter(({ name }) => before.sheets.some((s) => s.name === name))
      .flatMap(({ name, cells }) =>
        Object.entries(cells).flatMap(([address, { formula }]) =>
          formula ? [{ sheet: name, ...parseAddress(address), formula }] : [],
        ),
      )
    const counted = await countedResults(client, sourcePath!, wb, formulas, edits)
    return cells.map((c) =>
      c.isFormula && !counted.has(cellAt({ ...c, sheet }))
        ? { ...c, isError: true, formatted: '#NAME?' }
        : c,
    )
  })
  return new Map(results.map((c) => [formatAddress(c.row, c.column), c]))
}

/**
 * The workbook with the engine's results of the formulas in `areas` filled in. Formulas the
 * engine cannot compute refuse the op, and an error does unless `errorsCount` (a filter).
 */
export async function withFormulaValues(
  state: BatchState,
  sheetId: string,
  areas: readonly RangeBounds[],
  reject: (message: string) => never,
  errorsCount = false,
): Promise<WorkbookSnapshot> {
  const { before, current } = state
  const sheet = current.sheets.find((s) => s.id === sheetId)
  if (!sheet) return current
  const pending = Object.entries(sheet.cells).flatMap(([address, cell]) => {
    if (!cell.formula) return []
    const { row, column } = parseAddress(address)
    const read = areas.some(
      (a) =>
        row >= a.startRow && row <= a.endRow && column >= a.startColumn && column <= a.endColumn,
    )
    return read ? [{ address, row, column }] : []
  })
  if (!pending.length) return current
  const named = pending.slice(0, 3).map((p) => p.address)
  if (state.sourcePath === undefined || state.moved || !before.sheets.some((s) => s.id === sheetId))
    reject(
      `${named.join(', ')} hold formulas the engine cannot compute in this batch (it moves rows, columns or sheets); send this op in a later batch`,
    )
  const rows = pending.map((p) => p.row)
  const columns = pending.map((p) => p.column)
  const least = (all: number[]) => all.reduce((a, b) => Math.min(a, b))
  const most = (all: number[]) => all.reduce((a, b) => Math.max(a, b))
  const bounds = {
    startRow: least(rows),
    endRow: most(rows),
    startColumn: least(columns),
    endColumn: most(columns),
  }
  const results = await engineResults(state, sheet.name, bounds, reject)
  const cells = { ...sheet.cells }
  const unusable = pending.flatMap(({ address }) => {
    const result = results.get(address)
    const gap = !result || isEngineGap(result.formatted)
    if (gap || (result.isError && !errorsCount))
      return [`${address} (${gap ? 'not computed' : result.formatted})`]
    const plain = result.isError ? undefined : (result.number ?? result.boolean)
    cells[address] = {
      ...cells[address],
      value: plain ?? (result.formatted || null),
      error: result.isError || undefined,
    }
    return []
  })
  if (unusable.length)
    reject(
      `the local engine gives no value this op can use for the formulas in ${unusable.slice(0, 5).join(', ')}${unusable.length > 5 ? ` and ${unusable.length - 5} more` : ''}; correct them, or leave them out of the range`,
    )
  return {
    ...current,
    sheets: current.sheets.map((s) => (s === sheet ? { ...sheet, cells } : s)),
  }
}

/** The cells whose values an op reads, for the ops that need them before they are planned. */
export function valuesRead(op: {
  op: string
  [field: string]: unknown
}): { sheetId: string; area: RangeBounds } | undefined {
  const sheetId = String(op.op === 'copyRange' ? (op.sourceSheetId ?? op.sheetId) : op.sheetId)
  try {
    if (op.op === 'removeDuplicates') return { sheetId, area: parseRange(String(op.range)) }
    if (op.op === 'copyRange' && op.filterColumn !== undefined)
      return { sheetId, area: parseRange(String(op.source)) }
    if (op.op === 'subtotal') {
      const column = columnIndex(String(op.groupBy))
      const area = parseRange(String(op.range))
      return { sheetId, area: { ...area, startColumn: column, endColumn: column } }
    }
  } catch {
    // a malformed range is the op's own refusal
  }
  return undefined
}
