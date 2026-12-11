// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Expanding and normalizing workbook DSL ops: payload sheets, convert-to-values, formula sort, field checks (xlsx-dsl.ts).
import {
  parseAddress,
  parseRange,
  rangeAddresses,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { ChangePlan, WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { workbookOperationSchema } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { splitSheetRef } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { formatSheetQualifier } from '@gladoffice/xlsx-gateway/gateway/sheet-references'
import { toEngineSheetOp } from '@gladoffice/sheets-core/op-catalog'
import { classifyOpError, RESEND } from '../op-errors'
import { CliError, EXIT } from '../result'
import { formulaSyntaxError } from './formula-syntax'
import { didYouMean, sheetNotFoundHints } from '../suggest'
import { computedValues } from './xlsx'
import { computedForOp } from './xlsx-formulas'
import { sortWithFormulas } from './xlsx-sort'
import { unknownOpField } from './xlsx-catalog'
import { shiftBounds, shiftsAfter, type BatchOp } from './xlsx-batch-order'
import {
  editedCells,
  REFUSED_DSL_OPS,
  refusedOpVariant,
  type SheetFileState,
} from './xlsx-gateway-ops'
import {
  OP_REJECTED,
  pinned,
  withGuess,
  unknownOpSuggestion,
  closestSheetOp,
  SUPPORTED_DSL_OPS,
  NO_SHEET,
} from './xlsx-dsl'
import { describeError } from './xlsx-dsl-read'

/**
 * The per-sheet state a payload op extends. Payload ops follow every shift of
 * their sheet, so the file's filter range and notes are moved along with the
 * grid the gateway's structural pass produces; a sheet deleted in the batch
 * leaves nothing behind for one recreated under its name.
 */
export function payloadFileSheets(
  fileSheets: ReadonlyMap<string, SheetFileState>,
  ops: readonly BatchOp[],
  namesById: ReadonlyMap<string, string>,
  beforeNames: ReadonlyMap<string, string>,
): Map<string, SheetFileState> {
  const out = new Map<string, SheetFileState>()
  // the file's state, read under the file name, keyed by the name the save uses (final)
  for (const [id, name] of namesById) {
    const fileName = beforeNames.get(id)
    const state = fileName === undefined ? undefined : fileSheets.get(fileName)
    if (!state) continue
    const specs = shiftsAfter(ops, -1, id)
    if (!specs.length) {
      out.set(name, state)
      continue
    }
    const cell = (row: number, column: number) =>
      shiftBounds({ startRow: row, endRow: row, startColumn: column, endColumn: column }, specs)
    const filterRange = state.autoFilter ? shiftBounds(state.autoFilter.range, specs) : null
    out.set(name, {
      ...state,
      autoFilter: filterRange ? { ...state.autoFilter!, range: filterRange } : null,
      hiddenRows: state.hiddenRows.flatMap((row) => cell(row, 0)?.startRow ?? []),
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
      notes: state.notes.flatMap((note) => {
        const moved = cell(note.row, note.column)
        return moved ? [{ ...note, row: moved.startRow, column: moved.startColumn }] : []
      }),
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
 * A sort over rows with formulas, which the gateway refuses, becomes the cell writes of
 * the sorted block when every formula stays in its own row (xlsx-sort.ts). A block
 * without formulas is the gateway's own sortRange. Formula keys are the values the
 * engine computes from the file, so cells an earlier op of the batch edited disqualify.
 */
export async function expandFormulaSort(
  op: NormalizedOp,
  before: WorkbookSnapshot,
  current: WorkbookSnapshot,
  namesById: Record<string, string>,
  sourcePath: string | undefined,
): Promise<NormalizedOp[]> {
  const index = op.__index
  const parsed = workbookOperationSchema.safeParse(toEngineSheetOp(op))
  if (!parsed.success || parsed.data.op !== 'sort_range') return [op]
  const { sheetId, range, byColumn, order, thenBy, hasHeader } = parsed.data
  let bounds
  try {
    bounds = parseRange(range)
  } catch {
    return [op]
  }
  const cells = current.sheets.find((s) => s.id === sheetId)?.cells ?? {}
  if (!rangeAddresses(bounds).some((address) => cells[address]?.formula)) return [op]
  const sheetName =
    current.sheets.find((s) => s.id === sheetId)?.name ?? namesById[sheetId] ?? sheetId
  const reject = (message: string): never => {
    throw new CliError(
      EXIT.usage,
      `ops[${index}] (sortRange) rejected: ${message}`,
      pinned(index, op.op, message),
      OP_REJECTED,
    )
  }
  let values: Map<string, { value: unknown; isError: boolean }> | undefined
  const keyColumns = [byColumn, ...(thenBy ?? []).map((key) => key.column)]
  const formulaKey = keyColumns.find((column) => {
    const at = parseAddress(`${column}1`).column
    return rangeAddresses(bounds).some(
      (address) => cells[address]?.formula && parseAddress(address).column === at,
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
  try {
    const writes = sortWithFormulas(
      { range, byColumn, order, ...(thenBy ? { thenBy } : {}), hasHeader },
      sheetName,
      (address) => cells[address] ?? { value: null },
      (address) => {
        const { row, column } = parseAddress(address)
        const v = values?.get(`${row}|${column}`)
        return v && !v.isError ? (v.value as string | number | boolean | null) : null
      },
    )
    return writes.map((w) =>
      'formula' in w
        ? { op: 'setFormula', sheetId, address: w.address, formula: w.formula, __index: index }
        : { op: 'setCell', sheetId, address: w.address, value: w.value, __index: index },
    )
  } catch (err) {
    return reject(describeError(err))
  }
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
  // a range on another sheet names it in the range itself (Expenses!A1:E10)
  if (op.op === 'addPivot' && typeof op.sourceRange === 'string') {
    const split = qualifiedRange(op.sourceRange, index, op.op, 'sourceRange')
    if (split) {
      const own = typeof op.sheet === 'string' ? op.sheet : undefined
      if (own !== undefined && own !== split.sheet) {
        const message = `sourceRange names sheet ${split.sheet} but the op's sheet is ${own}; leave out one of them`
        throw new CliError(
          EXIT.usage,
          `ops[${index}] (${op.op}) rejected: ${message}`,
          pinned(index, op.op, message, 'op_rejected'),
          OP_REJECTED,
        )
      }
      resolve(split.sheet)
      op.sheet = split.sheet
      op.sourceRange = split.range
    }
  }
  const validation =
    op.op === 'setDataValidation' ? (op.validation as Record<string, unknown>) : null
  if (validation?.kind === 'listRef' && typeof validation.range === 'string') {
    const split = qualifiedRange(validation.range, index, op.op, 'validation.range')
    if (split) {
      resolve(split.sheet)
      op.validation = {
        ...validation,
        range: `${formatSheetQualifier(split.sheet)}!${split.range}`,
      }
    }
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
    if (op.sheetId === undefined) op.sheetId = fallbackId
  }
  rejectUnknownField(op, index)
  return op
}

const PLAIN_RANGE = /^[A-Z]{1,3}[1-9][0-9]{0,6}(:[A-Z]{1,3}[1-9][0-9]{0,6})?$/

/** `Sheet!A1:E10` and `'Sheet name'!A1:E10` as sheet and range; null for a plain range. */
function qualifiedRange(
  ref: string,
  index: number,
  op: string,
  field: string,
): { sheet: string; range: string } | null {
  const split = ref.includes('!') ? splitSheetRef(ref) : null
  const range = split ? split.range : ref
  if (!PLAIN_RANGE.test(range)) {
    const message = `${field}: expected a cell or range such as A1:E10 or Sheet!A1:E10, got "${ref}"`
    throw new CliError(
      EXIT.usage,
      `ops[${index}] (${op}) rejected: ${message}`,
      pinned(index, op, message, 'op_rejected'),
      OP_REJECTED,
    )
  }
  return split ? { sheet: split.sheetName, range } : null
}

/** A formula no spreadsheet parses (`=SUM(B2:B3`) is refused before anything is written. */
function rejectMalformedFormulas(op: NormalizedOp, index: number): void {
  const formulas: string[] = []
  if (op.op === 'setFormula' && typeof op.formula === 'string') formulas.push(op.formula)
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
