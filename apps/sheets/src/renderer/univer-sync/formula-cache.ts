// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { CellValueType } from '@univerjs/core'
import { functionDate } from '@univerjs/engine-formula'
import { usesLocaleDependentFunction } from '../formula-closure'
import { extractFunctionNames } from '@gladoffice/sheets-core/formula-functions'
import { byShape, NODE, nodesOf } from '../formula-parser'
import { TABLE_ROWS } from '../table-references'
import type { BaseAstNode } from '@univerjs/engine-formula'

/// #ERROR! is not Excel's: it is IronCalc's parse/evaluation failure, and a
/// file that carries it was polluted by an earlier save of that failure.
export const EXCEL_ERROR_LITERALS = new Set([
  '#NULL!',
  '#DIV/0!',
  '#VALUE!',
  '#REF!',
  '#NAME?',
  '#NUM!',
  '#N/A',
  '#SPILL!',
  '#CALC!',
  '#ERROR!',
])

/// Sidecar results that must not displace the file's cached value. #NAME?
/// flags a function IronCalc lacks. #ERROR! is IronCalc's own failure to
/// parse or evaluate — external-workbook references (`[1]Sheet1!A1`) are the
/// common source — and it cascades through every dependent, where Excel
/// keeps showing the last cached values (public issue 235). Locale-dependent
/// results the engine's en locale can never reproduce stay cached too.
export function engineResultKeepsCache(
  formatted: string,
  formulaText: string | undefined,
): boolean {
  if (formatted === '#NAME?' || formatted === '#ERROR!') return true
  return formulaText !== undefined && usesLocaleDependentFunction(formulaText)
}

/// The recalc overlay's verdict per cell. Before any edit, the file's cached
/// value is Excel's own result, so a blank or error result over a usable
/// cache is a capability gap, not news: IFERROR around a function the engine
/// lacks yields the fallback literal, and array-context idioms
/// (AGGREGATE/ROW division) collapse the same way. Once the user has edited,
/// a blank or error may be the true result of the new inputs.
const DATE_FUNCTIONS = new Set((functionDate as [unknown, string][]).map(([, name]) => name))

export function recalcResultKeepsCache(
  formatted: string,
  formulaText: string | undefined,
  cached: string | number | boolean | null | undefined,
  hasEdits: boolean,
  date1904 = false,
): boolean {
  if (engineResultKeepsCache(formatted, formulaText)) return true
  if (formulaText && cached !== null && cached !== undefined && callsOutsideSource(formulaText))
    return true
  // The sidecar engine (IronCalc) only knows the 1900 date system.
  if (
    date1904 &&
    formulaText &&
    extractFunctionNames(formulaText).some((n) => DATE_FUNCTIONS.has(n))
  )
    return true
  if (hasEdits) return false
  return (formatted === '' || EXCEL_ERROR_LITERALS.has(formatted)) && hasUsableCachedValue(cached)
}

/// A cached formula value installed as bare `{ f, v }` lets Univer coerce
/// numeric-looking text ("1") into a number, which then picks up the cell's
/// numeric format — a [h]:mm cell rendered 24:00 where Excel shows 1.
export function cachedFormulaCellData(
  formula: string,
  value: string | number | boolean | null | undefined,
): { f: string; v?: string | number | boolean; t?: CellValueType } {
  if (value === null || value === undefined) return { f: formula }
  return typeof value === 'string'
    ? { f: formula, v: value, t: CellValueType.STRING }
    : { f: formula, v: value }
}

/** What a reference names, a cell, a column or a row; undefined for what the engine does not read. */
function kindOf(reference: BaseAstNode | undefined): string | undefined {
  const token = reference?.getToken() ?? ''
  const [, column, row] = /^(?:[^[\]]*!)?\$?([A-Z]{0,3})\$?(\d{0,7})$/i.exec(token) ?? []
  const isInGrid = !(column?.length === 3 && column.toUpperCase() > 'XFD') && Number(row) <= 2 ** 20
  return isInGrid && (column || row) ? `${column && 'column'}${row && 'row'}` : undefined
}

/** Whether the engine takes this part of a formula for something else than Excel does. */
function isUnknown(node: BaseAstNode): boolean {
  const [kind, token] = [node.nodeType as number, node.getToken()]
  // what Univer calls a function, or a name, that it does not have
  if (kind === NODE.function) return token === 'Error'
  if (kind === NODE.union) {
    const [from, to] = node.getChildren()
    return !kindOf(from) || kindOf(from) !== kindOf(to) || to!.getToken().includes('!')
  }
  if (kind === NODE.reference)
    return (
      node.getParent()?.nodeType !== (NODE.union as number) &&
      !token.startsWith(TABLE_ROWS) &&
      kindOf(node) !== 'columnrow'
    )
  // Univer's `@` takes no cell, and no range to depend on
  return (
    kind === NODE.error ||
    (kind === NODE.suffix && token === '#') ||
    (kind === NODE.prefix && token === '@')
  )
}

/// Whether the engine's result of a formula would not be Excel's, whatever the inputs.
export const engineLacksFormula = byShape(
  (formula, tree) =>
    // Google Sheets exports unevaluable functions as
    // IFERROR(__xludf.DUMMYFUNCTION("..."), <literal>); recalculating turns
    // the float-repr literal (46235.0) into a string that numfmt skips.
    // The cached <v> IS the computed value — keep it, like Excel does.
    formula.includes('__xludf.') ||
    callsOutsideSource(formula) ||
    usesLocaleDependentFunction(formula) ||
    (tree !== undefined && (!tree || nodesOf(tree).some(isUnknown))),
)

/// A formula is held to the file's value only where the engine lacks it and the file has one; with
/// nothing to keep, the engine's attempt beats a blank cell. An array master (legacy CSE
/// or dynamic array) with a usable cache always keeps it, like Excel showing
/// the cached spill on open: the engine's array-context evaluation is
/// unreliable (AGGREGATE/ROW-division idioms collapse to the IFERROR
/// fallback), and a master re-spilling while a viewport install left its
/// followers holding cached values reports #SPILL!.
export function formulaCellKeepsCache(cell: {
  readonly formula?: string | undefined
  readonly arrayRef?: string | undefined
  readonly value?: string | number | boolean | null | undefined
}): boolean {
  if (!cell.formula) return false
  // Excel's own answer without the connection is the file's last value, an error one included.
  if (cell.value !== null && cell.value !== undefined && callsOutsideSource(cell.formula))
    return true
  return hasUsableCachedValue(cell.value) && (!!cell.arrayRef || engineLacksFormula(cell.formula))
}

/// Functions whose value comes from outside the workbook and is never computed here by design:
/// an OLAP connection (CUBE*), the network (WEBSERVICE: no third-party requests) or a COM server
/// (RTD). A formula calling one keeps the file's value, whatever it is, through every edit.
export const OUTSIDE_SOURCE_FUNCTIONS = new Set([
  'CUBEKPIMEMBER',
  'CUBEMEMBER',
  'CUBEMEMBERPROPERTY',
  'CUBERANKEDMEMBER',
  'CUBESET',
  'CUBESETCOUNT',
  'CUBEVALUE',
  'RTD',
  'WEBSERVICE',
])

function callsOutsideSource(formula: string): boolean {
  return /CUBE|RTD|WEBSERVICE/i.test(formula)
    ? extractFunctionNames(formula).some((name) => OUTSIDE_SOURCE_FUNCTIONS.has(name))
    : false
}

/// A cached value worth keeping: present, and not the sign that the last writer could not
/// evaluate the formula either (LibreOffice caches #NAME? for functions it lacks, IronCalc
/// #ERROR!). Another error is Excel's answer.
export function hasUsableCachedValue(value: string | number | boolean | null | undefined): boolean {
  return value !== null && value !== undefined && value !== '#NAME?' && value !== '#ERROR!'
}
