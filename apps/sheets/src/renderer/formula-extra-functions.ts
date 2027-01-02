// SPDX-License-Identifier: Apache-2.0
/**
 * Functions Univer lacks that the editor computes from what it has offline
 * (docs/spec/editors/spreadsheet.md, Formula results the corpus checks):
 *
 * - GETPIVOTDATA reads a value of a file PivotTable: the table's definition (its row and column
 *   lines, `@gladoffice/xlsx-gateway`'s pivot reader) says which output cell holds the value for
 *   the data field and the field/item pairs; the cell is read from the grid.
 * - INFO answers the types that mean something without a running Excel: "directory",
 *   "numfile", "origin", "recalc", "release" and "system"; the memory types Excel itself retired
 *   answer #N/A, "osversion" (which names the host system) answers #N/A too.
 * - GROUPBY groups and aggregates rows (`groupBy`), the function passed by name.
 * - CUBE*, WEBSERVICE and RTD read an outside source by design: a cell keeps the file's value;
 *   without one they answer Excel's error for a missing connection (no request is ever made).
 * - REGEXTEST(text, pattern, [case_sensitivity]), Excel's; Univer has only Google's REGEXMATCH.
 *   The headless engine computes the same function over the same pattern subset
 *   (regex-subset.ts; spreadsheet.md, Formula functions the headless engine adds).
 * - JIS(text), the Japanese name of DBCS, which also changes half-width katakana.
 */
import {
  BaseFunction,
  BooleanValueObject,
  ErrorType,
  ErrorValueObject,
  functionText,
  IFunctionService,
  Lexer,
  NullValueObject,
  NumberValueObject,
  StringValueObject,
  type ArrayValueObject,
  type BaseReferenceObject,
  type BaseValueObject,
} from '@univerjs/engine-formula'
import { compareText } from '@gladoffice/xlsx-gateway/glad/text-order'
import {
  memberCaption,
  membersOf,
  type PivotCaption,
} from '@gladoffice/xlsx-gateway/glad/pivot-members'
import type { PivotDefinition, PivotSharedItem } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'

import { arrayOf, builtin, elementwise, firstValue } from './formula-functions'
import { numberText, regexBudget, regexTest, strictNumber } from './regex-subset'
import type { UniverRuntime } from './univer-state'
import { OUTSIDE_SOURCE_FUNCTIONS } from './univer-sync/formula-cache'

/** A file PivotTable on a sheet: its definition (the output range is its `outputRef`). */
type SheetPivots = (sheetId: string) => readonly PivotDefinition[]

interface ExtraFunctionContext {
  /** The workbook's path, null while it was never saved. */
  readonly path: () => string | null
  /** The PivotTables of a sheet, by sheet id. */
  readonly pivots: SheetPivots
  readonly caption?: PivotCaption
  /** Calculation is manual (Formulas > Calculation Options). */
  readonly manual?: () => boolean
}

const textOf = (value: BaseValueObject): string => (value.isNull() ? '' : `${value.getValue()}`)

function columnIndex(letters: string): number {
  let column = 0
  for (const letter of letters.toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64
  return column - 1
}

/** The top-left and bottom-right of an A1 range (`A8:B11`), zero-based. */
function rangeOf(ref: string): { top: number; left: number; bottom: number; right: number } | null {
  const match = /^\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/i.exec(ref.trim())
  if (!match) return null
  const top = Number(match[2]) - 1
  const left = columnIndex(match[1]!)
  return {
    top,
    left,
    bottom: match[4] ? Number(match[4]) - 1 : top,
    right: match[3] ? columnIndex(match[3]) : left,
  }
}

const same = (a: unknown, b: unknown): boolean =>
  typeof a === 'number' || typeof b === 'number'
    ? Number(a) === Number(b) && `${a}`.trim() !== '' && `${b}`.trim() !== ''
    : `${a ?? ''}`.toLowerCase() === `${b ?? ''}`.toLowerCase()

/**
 * The output cell (zero-based, in the sheet) that holds `dataField` for the field/item pairs, or
 * null when the table shows no such value (GETPIVOTDATA's #REF!).
 */
function pivotValueCell(
  definition: PivotDefinition,
  dataField: string,
  pairs: readonly (readonly [string, unknown])[],
  caption: PivotCaption | undefined,
): { row: number; column: number } | null {
  const output = rangeOf(definition.outputRef)
  if (!output) return null
  const dataIndex = definition.dataFields.findIndex(
    (field) => same(field.name, dataField) || same(definition.fields[field.field]?.name, dataField),
  )
  if (dataIndex < 0) return null
  // each pair names a cache field and the index of its item among the field's pivot items
  const wanted = new Map<number, number>()
  for (const [fieldName, item] of pairs) {
    const field = definition.fields.findIndex((cacheField) => same(cacheField.name, fieldName))
    if (field < 0) return null
    const { sharedItems } = definition.fields[field]!
    const items = definition.fieldItems[field] ?? []
    // the value itself first, as 7 also names the text "007", then a caption such as a date's
    const shared = membersOf(definition.fields[field]!).indexOf(item as PivotSharedItem)
    let itemIndex = items.findIndex(({ x }) => x !== null && x === shared)
    if (itemIndex < 0)
      itemIndex = items.findIndex(
        ({ x }, at) =>
          x !== null &&
          (same(sharedItems[x], item) || same(memberCaption(definition, field, at, caption), item)),
      )
    if (itemIndex < 0) return null
    wanted.set(field, itemIndex)
  }
  const lineOn = (axisFields: readonly number[], lines: PivotDefinition['rowLines']) => {
    if (axisFields.length === 0) return 0
    const onAxis = axisFields.filter((field) => field >= 0)
    if (onAxis.length === 0 && !axisFields.includes(-2)) return 0
    return lines.findIndex((line) => {
      if (line.t !== 'data' && line.t !== 'default' && line.t !== 'grand') return false
      for (let level = 0; level < axisFields.length; level += 1) {
        const field = axisFields[level]!
        const fixed = line.t !== 'grand' && level < line.depth
        if (field === -2) continue
        if (wanted.has(field) !== fixed) return false
        if (fixed && line.members[level] !== wanted.get(field)) return false
      }
      return !axisFields.includes(-2) || line.dataField === dataIndex
    })
  }
  const covered = [...definition.rowFields, ...definition.colFields]
  if ([...wanted.keys()].some((field) => !covered.includes(field))) return null
  const row = lineOn(definition.rowFields, definition.rowLines)
  const column = lineOn(definition.colFields, definition.colLines)
  if (row < 0 || column < 0) return null
  const at = {
    row: output.top + definition.firstDataRow + row,
    column: output.left + definition.firstDataCol + column,
  }
  return at.row <= output.bottom && at.column <= output.right ? at : null
}

class GetPivotData extends BaseFunction {
  override minParams = 2
  override maxParams = 254
  override needsReferenceObject = true

  constructor(
    name: string,
    private readonly pivots: SheetPivots,
    private readonly caption: PivotCaption | undefined,
  ) {
    super(name)
  }

  override calculate(
    dataField: BaseValueObject,
    table: BaseValueObject,
    ...pairs: BaseValueObject[]
  ) {
    if (dataField.isError()) return dataField
    if (table.isError()) return table
    if (!table.isReferenceObject?.() || pairs.length % 2 === 1)
      return ErrorValueObject.create(ErrorType.REF)
    const ref = table as unknown as BaseReferenceObject
    const sheetId = ref.getSheetId()
    const { startRow, startColumn } = ref.getRangePosition()
    const definition = this.pivots(sheetId).find((candidate) => {
      const output = rangeOf(candidate.outputRef)
      return (
        output !== null &&
        startRow >= output.top &&
        startRow <= output.bottom &&
        startColumn >= output.left &&
        startColumn <= output.right
      )
    })
    if (!definition) return ErrorValueObject.create(ErrorType.REF)
    const values = pairs.map(firstValue)
    const error = [firstValue(dataField), ...values].find((value) => value.isError())
    if (error) return error
    const fieldsAndItems: [string, unknown][] = []
    for (let index = 0; index < values.length; index += 2)
      fieldsAndItems.push([textOf(values[index]!), values[index + 1]!.getValue()])
    const cell = pivotValueCell(
      definition,
      textOf(firstValue(dataField)),
      fieldsAndItems,
      this.caption,
    )
    if (!cell) return ErrorValueObject.create(ErrorType.REF)
    const data = ref.getCellData(cell.row, cell.column)
    return data ? ref.getCellValueObject(data) : NullValueObject.create()
  }
}

/// INFO's answers for this application: Excel 16 on a PC, or on a Mac.
const isMac = () => typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform ?? '')

class Info extends BaseFunction {
  override minParams = 1
  override maxParams = 1
  override needsSheetsInfo = true

  constructor(
    name: string,
    private readonly context: ExtraFunctionContext,
  ) {
    super(name)
  }

  override calculate(typeText: BaseValueObject) {
    const type = firstValue(typeText)
    if (type.isError()) return type
    const path = this.context.path()
    switch (textOf(type).trim().toLowerCase()) {
      case 'directory': {
        if (!path) return ErrorValueObject.create(ErrorType.NA)
        return StringValueObject.create(
          path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1),
        )
      }
      case 'numfile': {
        const { sheetNameMap } = this.getSheetsInfo() as { sheetNameMap?: Record<string, string> }
        return NumberValueObject.create(Object.keys(sheetNameMap ?? {}).length || 1)
      }
      case 'origin':
        return StringValueObject.create('$A:$A$1')
      case 'recalc':
        return StringValueObject.create(this.context.manual?.() ? 'Manual' : 'Automatic')
      case 'release':
        return StringValueObject.create('16.0')
      case 'system':
        return StringValueObject.create(isMac() ? 'mac' : 'pcdos')
      case 'memavail':
      case 'memused':
      case 'totmem':
      case 'osversion':
        return ErrorValueObject.create(ErrorType.NA)
      default:
        return ErrorValueObject.create(ErrorType.VALUE)
    }
  }
}

type Cell = string | number | boolean | null

const AGGREGATES: Record<string, (values: Cell[], all: Cell[]) => Cell> = {
  SUM: (v) => numbers(v).reduce((a, b) => a + b, 0),
  AVERAGE: (v) =>
    numbers(v).length ? numbers(v).reduce((a, b) => a + b, 0) / numbers(v).length : null,
  COUNT: (v) => numbers(v).length,
  COUNTA: (v) => v.filter((x) => x !== null && x !== '').length,
  MAX: (v) => (numbers(v).length ? Math.max(...numbers(v)) : 0),
  MIN: (v) => (numbers(v).length ? Math.min(...numbers(v)) : 0),
  PRODUCT: (v) => numbers(v).reduce((a, b) => a * b, 1),
  MEDIAN: (v) => {
    const sorted = numbers(v).sort((a, b) => a - b)
    if (!sorted.length) return null
    const middle = sorted.length >> 1
    return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
  },
  'STDEV.S': (v) => spread(numbers(v), 1, true),
  'STDEV.P': (v) => spread(numbers(v), 0, true),
  'VAR.S': (v) => spread(numbers(v), 1, false),
  'VAR.P': (v) => spread(numbers(v), 0, false),
  PERCENTOF: (v, all) => {
    const total = numbers(all).reduce((a, b) => a + b, 0)
    return total === 0 ? null : numbers(v).reduce((a, b) => a + b, 0) / total
  },
  CONCAT: (v) => v.map((x) => (x === null ? '' : `${x}`)).join(''),
  ARRAYTOTEXT: (v) => v.map((x) => (x === null ? '' : `${x}`)).join(', '),
}

function numbers(values: Cell[]): number[] {
  return values.filter((value): value is number => typeof value === 'number')
}

function spread(values: number[], ddof: number, root: boolean): number | null {
  if (values.length - ddof <= 0) return null
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - ddof)
  return root ? Math.sqrt(variance) : variance
}

/** An argument's cells, row by row. */
function cellsOf(value: BaseValueObject): Cell[][] {
  const plain = (cell: BaseValueObject): Cell => (cell.isNull() ? null : (cell.getValue() as Cell))
  if (!value.isArray()) return [[plain(value)]]
  const array = value as unknown as {
    getRowCount(): number
    getColumnCount(): number
    get(r: number, c: number): BaseValueObject | null
  }
  return Array.from({ length: array.getRowCount() }, (_, row) =>
    Array.from({ length: array.getColumnCount() }, (_, column) => {
      const cell = array.get(row, column)
      return cell ? plain(cell) : null
    }),
  )
}

const compareKeys = (a: Cell, b: Cell): number => {
  const rank = (x: Cell) =>
    typeof x === 'number' ? 0 : typeof x === 'string' ? 1 : typeof x === 'boolean' ? 2 : 3
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return compareText(`${a ?? ''}`, `${b ?? ''}`)
}

/**
 * GROUPBY(row_fields, values, function, [field_headers], [total_depth], [sort_order],
 * [filter_array]): one row per distinct key of row_fields, each values column aggregated by the
 * function (an eta-reduced name, `_xleta.SUM` in the file), keys sorted ascending (sort_order -1
 * descending), a grand total row unless total_depth is 0. field_headers: 0 none, 1 the first row is
 * a header not shown, 2 none but shown generated, 3 shown; omitted, the first row is a header when
 * it is text over a number in values.
 */
export function groupBy(
  rowFields: Cell[][],
  values: Cell[][],
  functionName: string,
  options: {
    headers?: number | undefined
    totalDepth?: number | undefined
    sortOrder?: number | undefined
    filter?: Cell[][] | undefined
  } = {},
): Cell[][] | ErrorType {
  const aggregate = AGGREGATES[functionName.toUpperCase()]
  if (!aggregate) return ErrorType.VALUE
  if (rowFields.length !== values.length || rowFields.length === 0) return ErrorType.VALUE
  const firstValue = values[0]?.[0]
  const headers =
    options.headers ??
    (typeof firstValue === 'string' && typeof values[1]?.[0] === 'number' ? 1 : 0)
  const hasHeaderRow = headers === 1 || headers === 3
  const start = hasHeaderRow ? 1 : 0
  const groups = new Map<string, { key: Cell[]; rows: number[] }>()
  for (let row = start; row < rowFields.length; row += 1) {
    const filter = options.filter?.[row]?.[0]
    if (options.filter && !(filter === true || (typeof filter === 'number' && filter !== 0)))
      continue
    const key = rowFields[row]!
    const id = JSON.stringify(
      key.map((cell) => (typeof cell === 'string' ? cell.toLowerCase() : cell)),
    )
    const group = groups.get(id) ?? { key, rows: [] }
    group.rows.push(row)
    groups.set(id, group)
  }
  const sorted = [...groups.values()].sort((a, b) => {
    for (let index = 0; index < a.key.length; index += 1) {
      const order = compareKeys(a.key[index]!, b.key[index]!)
      if (order !== 0) return (options.sortOrder ?? 1) < 0 ? -order : order
    }
    return 0
  })
  const columns = values[0]!.length
  const included = [...groups.values()].flatMap((group) => group.rows)
  const column = (rows: number[], index: number) => rows.map((row) => values[row]![index] ?? null)
  const out: Cell[][] = []
  if (headers === 3 || headers === 2) {
    const keyHeaders = rowFields[0]!.map((cell, index) =>
      headers === 3 ? cell : `Row Field ${index + 1}`,
    )
    const valueHeaders = values[0]!.map((cell, index) =>
      headers === 3 ? cell : `Value ${index + 1}`,
    )
    out.push([...keyHeaders, ...valueHeaders])
  }
  for (const group of sorted)
    out.push([
      ...group.key,
      ...Array.from({ length: columns }, (_, index) =>
        aggregate(column(group.rows, index), column(included, index)),
      ),
    ])
  if ((options.totalDepth ?? 1) !== 0) {
    const total: Cell[] = [
      'Total',
      ...Array.from({ length: rowFields[0]!.length - 1 }, () => null),
      ...Array.from({ length: columns }, (_, index) =>
        aggregate(column(included, index), column(included, index)),
      ),
    ]
    if ((options.totalDepth ?? 1) < 0) out.splice(headers >= 2 ? 1 : 0, 0, total)
    else out.push(total)
  }
  return out
}

class GroupBy extends BaseFunction {
  override minParams = 3
  override maxParams = 8

  override calculate(
    rowFields: BaseValueObject,
    values: BaseValueObject,
    fn: BaseValueObject,
    ...rest: BaseValueObject[]
  ) {
    for (const arg of [rowFields, values, fn, ...rest]) if (arg?.isError()) return arg
    const option = (index: number) => {
      const value = rest[index]
      return value && !value.isNull() ? Number(firstValue(value).getValue()) : undefined
    }
    const result = groupBy(cellsOf(rowFields), cellsOf(values), textOf(firstValue(fn)), {
      headers: option(0),
      totalDepth: option(1),
      sortOrder: option(2),
      filter: rest[3] && !rest[3].isNull() ? cellsOf(rest[3]) : undefined,
    })
    if (typeof result === 'string') return ErrorValueObject.create(result)
    return arrayOf(
      result.map((row) =>
        row.map((cell) =>
          cell === null
            ? NullValueObject.create()
            : typeof cell === 'number'
              ? NumberValueObject.create(cell)
              : typeof cell === 'boolean'
                ? BooleanValueObject.create(cell)
                : StringValueObject.create(cell),
        ),
      ),
    )
  }
}

/// A function whose value comes from a source the editor never reaches (an OLAP connection, the
/// network, a COM server) answers what Excel answers without it. A formula with a value in the
/// file keeps that value instead (`formulaCellKeepsCache`).
class OutsideSource extends BaseFunction {
  override minParams = 1
  override maxParams = 255

  constructor(
    name: string,
    private readonly error: ErrorType,
  ) {
    super(name)
  }

  override calculate() {
    return ErrorValueObject.create(this.error)
  }
}

/// A REGEXTEST text or pattern argument as text; null for a number the engines would not
/// write alike (refused).
function regexText(value: BaseValueObject): string | null {
  if (value.isBoolean()) return value.getValue() ? 'TRUE' : 'FALSE'
  // text that looks like a number or a date stays the text it is
  if (value.isString()) return String(value.getValue())
  if (value.isNumber()) return numberText(Number(value.getValue()))
  return textOf(value)
}

/// case_sensitivity: a number, a logical or plain decimal text; NaN otherwise (#VALUE!).
function caseMode(value: BaseValueObject | undefined): number {
  if (!value || value.isNull()) return 0
  if (value.isBoolean()) return value.getValue() ? 1 : 0
  if (value.isNumber()) return Number(value.getValue())
  return strictNumber(String(value.getValue())) ?? Number.NaN
}

/// An argument's rows and columns, read from a reference's address without its values; null
/// for a whole column or row (Univer gives NaN for its open side): the editor's sheet is
/// narrower than Excel's, so its result would have another size.
function shapeOf(value: BaseValueObject): [number, number] | null {
  if (!value.isReferenceObject?.() && !value.isArray()) return [1, 1]
  const sized = value as unknown as { getRowCount(): number; getColumnCount(): number }
  const rows = sized.getRowCount()
  const columns = sized.getColumnCount()
  return Number.isFinite(rows) && Number.isFinite(columns) ? [rows, columns] : null
}

/// An argument as rows of values: a reference's cells, an array's elements, a value as 1×1.
function valueRows(value: BaseValueObject): BaseValueObject[][] {
  if (!value.isReferenceObject?.() && !value.isArray()) return [[value]]
  const array = value.isArray()
    ? (value as ArrayValueObject)
    : (value as unknown as BaseReferenceObject).toArrayValueObject()
  return Array.from({ length: array.getRowCount() }, (_, row) =>
    Array.from(
      { length: array.getColumnCount() },
      (_, column) => array.get(row, column) ?? NullValueObject.create(),
    ),
  )
}

/// The most cells REGEXTEST answers element by element.
const MAX_ARRAY_CELLS = 200_000

/// REGEXTEST(text, pattern, [case_sensitivity]), element by element over every argument
/// (a single row or column stretches, as Excel's arrays do; past a shorter one is #N/A).
/// Patterns outside the subset both engines share (regex-subset.ts), elements past the
/// call's shared cost budget, a whole column or row, and a result of more than MAX_ARRAY_CELLS
/// cells answer #VALUE!.
class RegexTest extends BaseFunction {
  override minParams = 2
  override maxParams = 3
  // references arrive unread, so their size is known before any value is (shapeOf)
  override needsReferenceObject = true

  override calculate(text: BaseValueObject, pattern: BaseValueObject, mode?: BaseValueObject) {
    const args = [text, pattern, ...(mode ? [mode] : [])]
    // the headless engine's limit for element-wise work (spreadsheet.md), from the shapes,
    // before any argument's values are read
    const shapes = args.map(shapeOf)
    if (shapes.some((shape) => shape === null)) return ErrorValueObject.create(ErrorType.VALUE)
    const sizes = shapes as [number, number][]
    const cells = Math.max(...sizes.map(([r]) => r)) * Math.max(...sizes.map(([, c]) => c))
    if (cells > MAX_ARRAY_CELLS) return ErrorValueObject.create(ErrorType.VALUE)
    const grids = args.map(valueRows)
    const rows = Math.max(...grids.map((grid) => grid.length))
    const columns = Math.max(...grids.map((grid) => grid[0]?.length ?? 0))
    const budget = regexBudget()
    const at = (grid: BaseValueObject[][], row: number, column: number) =>
      grid[grid.length === 1 ? 0 : row]?.[grid[0]!.length === 1 ? 0 : column]
    const one = (row: number, column: number): BaseValueObject => {
      const [t, p, m] = grids.map((grid) => at(grid, row, column))
      if (!t || !p || (mode && !m)) return ErrorValueObject.create(ErrorType.NA)
      for (const value of [t, p, m]) if (value?.isError()) return value
      const textValue = regexText(t)
      const patternValue = regexText(p)
      if (textValue === null || patternValue === null)
        return ErrorValueObject.create(ErrorType.VALUE)
      const result = regexTest(textValue, patternValue, caseMode(m), budget)
      return result === null || result === 'refused'
        ? ErrorValueObject.create(ErrorType.VALUE)
        : BooleanValueObject.create(result)
    }
    if (rows === 1 && columns === 1) return one(0, 0)
    return arrayOf(
      Array.from({ length: rows }, (_, row) =>
        Array.from({ length: columns }, (_, column) => one(row, column)),
      ),
    )
  }
}

class Jis extends builtin(functionText, 'DBCS') {
  override calculate(text: BaseValueObject): BaseValueObject {
    return elementwise([text], (one) => {
      if (!one.isString()) return super.calculate(one) as BaseValueObject
      // NFKC makes a voice mark that stands alone a combining one
      const wide = `${one.getValue()}`.replace(/[ｳｶ-ﾄﾊ-ﾎ]ﾞ|[ﾊ-ﾎ]ﾟ|[｡-ﾟ]/g, (kana) =>
        kana === 'ﾞ' ? '゛' : kana === 'ﾟ' ? '゜' : kana.normalize('NFKC'),
      )
      return super.calculate(StringValueObject.create(wide)) as BaseValueObject
    })
  }
}

/// `_xleta.SUM` (how a file stores a function passed by name) reads as the text "SUM".
const ETA = /("(?:[^"]|"")*")|_xleta\.([A-Za-z][A-Za-z0-9.]*)/g

export function installExtraFunctions(
  runtime: UniverRuntime,
  context: ExtraFunctionContext,
): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const service = injector.get(IFunctionService)
  const executors = [
    new GetPivotData('GETPIVOTDATA', context.pivots, context.caption),
    new Info('INFO', context),
    new GroupBy('GROUPBY'),
    new RegexTest('REGEXTEST'),
    new Jis('JIS'),
    ...[...OUTSIDE_SOURCE_FUNCTIONS].map(
      (name) => new OutsideSource(name, name === 'WEBSERVICE' ? ErrorType.VALUE : ErrorType.NA),
    ),
  ]
  service.registerExecutors(...executors)
  const lexer = injector.get(Lexer)
  const treeBuilder = lexer.treeBuilder
  lexer.treeBuilder = function (formula: string, transformSuffix?: boolean) {
    const text = formula.includes('_xleta.')
      ? formula.replace(ETA, (match, literal, name) => (literal ? match : `"${name}"`))
      : formula
    return treeBuilder.call(this, text, transformSuffix)
  }
  return {
    dispose() {
      lexer.treeBuilder = treeBuilder
      service.unregisterExecutors(...(executors.map((executor) => executor.name) as never[]))
    },
  }
}
