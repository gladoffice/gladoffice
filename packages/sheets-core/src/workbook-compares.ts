// SPDX-License-Identifier: Apache-2.0
// Which cells' texts a workbook compares with others (docs/spec/translate-document.md, Workbooks):
// a translation would change what the comparison finds, so these texts stay.
import {
  areasOf,
  LIMIT,
  offsetInRule,
  type Area,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import { editSheetReferences } from '@gladoffice/xlsx-gateway/glad/sheet-references'
import { nameOwnTable } from '@gladoffice/xlsx-gateway/glad/table-references'
import { extractFunctionNames } from './formula-functions'
import { formulaReads, type NamedCells, type Read } from './formula-reads'

/** A formula and the cells that hold it; it is written for their first one. */
export interface PlacedFormula {
  sheet: string
  area: Area
  text: string
}

/** Functions that give a text on or only count it: every other one may compare its arguments. */
const HARMLESS = new Set(
  (
    'SUM PRODUCT SUMPRODUCT AVERAGE AVERAGEA MIN MINA MAX MAXA COUNT COUNTA COUNTBLANK MEDIAN STDEV ' +
    'STDEV.S STDEV.P VAR VAR.S VAR.P SUBTOTAL AGGREGATE LARGE SMALL IF IFERROR IFNA AND OR NOT ' +
    'ISBLANK ISNUMBER ISTEXT ISERROR ISNA ISERR ISFORMULA N T TRUE FALSE NA INDEX CHOOSE OFFSET ' +
    'INDIRECT ROW ROWS COLUMN COLUMNS ADDRESS TRANSPOSE HYPERLINK CONCAT CONCATENATE TEXTJOIN TEXT ' +
    'UPPER LOWER PROPER TRIM CLEAN VALUE ROUND ROUNDUP ROUNDDOWN INT ABS MOD POWER SQRT SIGN TRUNC ' +
    'CEILING FLOOR MROUND EXP LN LOG LOG10 PI RAND RANDBETWEEN TODAY NOW DATE YEAR MONTH DAY HOUR ' +
    'MINUTE SECOND TIME WEEKDAY WEEKNUM EDATE EOMONTH NETWORKDAYS WORKDAY PMT PV FV RATE NPV IRR'
  ).split(' '),
)
const OPERATOR = String.raw`(?:<=|>=|<>|=|<|>)`
/** A comparison with nothing or with a number holds for any text alike, not one joined to more. */
const SAFE = new RegExp(
  String.raw`${OPERATOR}\s*(?:""|-?\d[\d.]*%?(?![\w.:!]))(?!\s*&)|(?<!&\s*)""\s*${OPERATOR}`,
  'g',
)

const withoutTexts = (formula: string) =>
  formula.replace(/"(?:[^"]|"")*"/g, (text) => (text === '""' ? text : '"x"'))

/** Whether the formula may compare a text it reads. */
export function comparesTexts(formula: string): boolean {
  const text = withoutTexts(formula)
  return (
    /[<>=]/.test(text.replace(SAFE, '')) ||
    extractFunctionNames(text).some((name) => !HARMLESS.has(name))
  )
}

/** Cells of one sheet, by column as rows from and to. */
export class CellSet {
  private readonly columns = new Map<number, [number, number][]>()

  /** `columns`: how many the sheet uses, for an area of whole rows */
  add({ startRow, endRow, startColumn, endColumn }: Area, columns: number): void {
    for (let column = startColumn; column <= Math.min(endColumn, columns); column++) {
      const spans = this.columns.get(column) ?? []
      if (spans.some(([from, to]) => from <= startRow && to >= endRow)) continue
      let [start, end] = [startRow, endRow]
      const apart = spans.filter(([from, to]) => {
        if (to < start - 1 || from > end + 1) return true
        ;[start, end] = [Math.min(start, from), Math.max(end, to)]
        return false
      })
      this.columns.set(column, [...apart, [start, end]])
    }
  }

  meets({ startRow, endRow, startColumn, endColumn }: Area): boolean {
    for (const [column, spans] of this.columns)
      if (column >= startColumn && column <= endColumn)
        if (spans.some(([from, to]) => from <= endRow && to >= startRow)) return true
    return false
  }
}

/**
 * The compared cells of a workbook: those that `areas` name, those its comparing formulas read,
 * and what a formula in such a cell takes its text from.
 */
export function comparedCells(
  workbook: NamedCells,
  formulas: readonly PlacedFormula[],
  areas: readonly { sheet: string; area: Area }[],
  /** the last column any sheet uses */
  lastColumn: number,
): (sheet: string, area: Area) => boolean {
  const readsOf = formulaReads({ sheets: workbook.sheets })
  // sheets can each have a name of their own: it stands for all of these places
  const names = new Map<string, string[]>()
  for (const { name, formula } of workbook.definedNames ?? []) {
    const key = name.toLowerCase()
    names.set(key, [...(names.get(key) ?? []), formula])
  }
  const tablesOf = new Map(workbook.sheets.map(({ name, tables = [] }) => [name, tables]))
  const tables = new Set(
    workbook.sheets.flatMap(({ tables = [] }) => tables.map(({ name }) => name?.toLowerCase())),
  )
  let everywhere = false
  const cells = new Map<string, CellSet>()
  const add = (sheet: string, area: Area) => {
    const key = sheet.toLowerCase()
    if (!cells.has(key)) cells.set(key, new CellSet())
    cells.get(key)!.add(area, lastColumn)
  }
  const has = (sheet: string, area: Area) =>
    everywhere || !!cells.get(sheet.toLowerCase())?.meets(area)

  /** names as what they stand for, and no other workbook: it is not translated */
  const plain = (formula: string, depth = 0): string =>
    editSheetReferences(
      formula,
      ({ external, address, name, end }) => {
        if (external) return '0'
        if (address || !name || /^(?:TRUE|FALSE)$/i.test(name)) return undefined
        if (/^\s*\(/.test(formula.slice(end))) return undefined
        const bodies = names.get(name.toLowerCase())
        if (bodies && depth < 8)
          return `(${bodies.map((body) => plain(body, depth + 1)).join(',')})`
        return tables.has(name.toLowerCase()) ? undefined : '0'
      },
      true,
    )

  const pending = formulas.map(({ sheet, area, text }) => {
    const formula = text.replace(/^=/, '')
    const cell = { row: area.startRow, column: area.startColumn, formula }
    return {
      sheet,
      area,
      text: plain(nameOwnTable(cell, tablesOf.get(sheet) ?? []) ?? formula),
    }
  })
  const readBy = ({ sheet, area, text }: PlacedFormula): Read[] => {
    const first = readsOf(text, sheet)
    const [rows, columns] = [area.endRow - area.startRow, area.endColumn - area.startColumn]
    if (!first) return ['any']
    if (!rows && !columns) return first
    const last = readsOf(offsetInRule(text, rows, columns), sheet)
    return first.map((read, i) => {
      const end = last?.[i]
      if (read === 'any' || !end || end === 'any') return 'any'
      const [a, b] = [read.area, end.area]
      // going round the sheet's edge, a relative reference reads both sides of it
      const round = b.startRow < a.startRow || b.startColumn < a.startColumn
      return {
        sheet: read.sheet,
        area: round
          ? { startRow: 0, endRow: LIMIT.row - 1, startColumn: 0, endColumn: LIMIT.column - 1 }
          : { ...a, endRow: b.endRow, endColumn: b.endColumn },
      }
    })
  }
  const addReads = (formula: PlacedFormula, unknown: boolean) => {
    for (const read of readBy(formula))
      if (read !== 'any') add(read.sheet, read.area)
      else everywhere ||= unknown
  }

  for (const { sheet, area } of areas) add(sheet, area)
  let left = pending.filter((formula) => {
    const compares = comparesTexts(formula.text)
    // a place made of texts: these stay, what stands there is compared by who reads this cell
    if (compares || /\bINDIRECT\s*\(/i.test(formula.text)) addReads(formula, compares)
    return !compares
  })
  for (let again = true; again && !everywhere;) {
    again = false
    left = left.filter((formula) => {
      if (!has(formula.sheet, formula.area)) return true
      addReads(formula, true)
      again = true
      return false
    })
  }
  return has
}

/** The cells of `ranges`, a rule's `sqref`, and its formula for all of them. */
export function ruleFormula(sheet: string, ranges: string, text: string): PlacedFormula[] {
  const all = areasOf(ranges)
  const first = all[0]
  if (!first) return []
  const area = {
    startRow: Math.min(...all.map((each) => each.startRow)),
    endRow: Math.max(...all.map((each) => each.endRow)),
    startColumn: Math.min(...all.map((each) => each.startColumn)),
    endColumn: Math.max(...all.map((each) => each.endColumn)),
  }
  const [rows, columns] = [area.startRow - first.startRow, area.startColumn - first.startColumn]
  return [{ sheet, area, text: rows || columns ? offsetInRule(text, rows, columns) : text }]
}
