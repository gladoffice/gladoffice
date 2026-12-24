// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { CellValueType } from '@univerjs/core'
import { functionDate } from '@univerjs/engine-formula'
import { usesLocaleDependentFunction, containsUnresolvedNames } from '../formula-closure'
import { extractFunctionNames } from '@gladoffice/sheets-core/formula-functions'
import { offsetFormula } from '@gladoffice/xlsx-gateway/glad/move-references'
import { withoutTables } from '../table-references'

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

const keepsCacheMemo = new Map<string, boolean>()

/// What the file's names stand for, by name in lower case, of those the engine has.
let nameDefinitions: ReadonlyMap<string, string> = new Map()

export function setNameDefinitions(definitions: ReadonlyMap<string, string>): void {
  nameDefinitions = definitions
  keepsCacheMemo.clear()
}

/// The engine reads a relative reference in a name from A1, not from the cell that uses the name,
/// nor one to the sheet that does (`!$A$1`).
function engineKnowsName(name: string): boolean {
  const formula = nameDefinitions.get(name.toLowerCase())
  return (
    formula !== undefined &&
    offsetFormula(formula, 1, 1) === formula &&
    !/(?<![\p{L}\d_'])!/u.test(formula) &&
    !engineLacksFormula(formula)
  )
}

/// Window onto the running formula engine's function registry. Installed
/// once the Univer instance exists; without one every function counts as
/// supported, so the decision below degrades to its pre-probe behaviour.
export interface SupportedFunctionProbe {
  /// False until the engine has registered its builtins — the registry says
  /// nothing about support before that, so no verdict is memoised.
  readonly ready: () => boolean
  /// Whether the engine implements a function, by canonical name
  /// (uppercase, storage markers stripped).
  readonly supports: (name: string) => boolean
}

let supportedFunctionProbe: SupportedFunctionProbe | null = null

export function setSupportedFunctionProbe(probe: SupportedFunctionProbe | null): void {
  supportedFunctionProbe = probe
  // Verdicts memoised under the previous registry are stale.
  keepsCacheMemo.clear()
}

export const engineHasFunction = (name: string): boolean =>
  supportedFunctionProbe?.supports(name.toUpperCase()) ?? false

/// True when the formula calls a function the engine lacks. Recalculating
/// such a formula yields #NAME? — or, when the author wrapped the call in
/// IFERROR/ISERROR/IFNA/IFS/CHOOSE, the fallback literal (0, "") in place of
/// the true value. The file's cached <v> is Excel's own result: keep it.
function callsUnsupportedFunction(formula: string, probe: SupportedFunctionProbe): boolean {
  return extractFunctionNames(formula).some((name) => !probe.supports(name))
}

/// Whether the engine's result of a formula would not be Excel's, whatever the inputs.
export function engineLacksFormula(formula: string): boolean {
  const known = keepsCacheMemo.get(formula)
  if (known !== undefined) return known
  if (keepsCacheMemo.size > 20_000) keepsCacheMemo.clear()
  const probe = supportedFunctionProbe
  // A verdict taken before the builtins landed would pin "supported" on
  // every function for the rest of the session.
  const registryReady = probe === null || probe.ready()
  // for a name defined by itself
  keepsCacheMemo.set(formula, true)
  // Google Sheets exports unevaluable functions as
  // IFERROR(__xludf.DUMMYFUNCTION("..."), <literal>); recalculating turns
  // the float-repr literal (46235.0) into a string that numfmt skips.
  // The cached <v> IS the computed value — keep it, like Excel does.
  const lacks =
    formula.includes('__xludf.') ||
    callsOutsideSource(formula) ||
    usesLocaleDependentFunction(formula) ||
    containsUnresolvedNames(withoutTables(formula), engineKnowsName) ||
    (probe !== null && registryReady && callsUnsupportedFunction(formula, probe))
  if (registryReady) keepsCacheMemo.set(formula, lacks)
  else keepsCacheMemo.delete(formula)
  return lacks
}

/// A formula is held to the file's value only where the engine lacks it and the file has one; with
/// nothing to keep, the engine's attempt beats a blank cell. Shared by the cell installer and
/// collectArrayFollowers, so a master and its followers never disagree. An array master (legacy CSE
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
