// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { CellValueType } from '@univerjs/core'
import { functionDate } from '@univerjs/engine-formula'
import { usesLocaleDependentFunction } from '../formula-closure'
import { bareFormat } from '@gladoffice/sheets-core/numfmt-dbnum'
import { extractFunctionNames } from '@gladoffice/sheets-core/formula-functions'
import { mayBeArray } from '@gladoffice/xlsx-gateway/glad/spill-rule'
import { byShape, INDEX_AS_RANGE_END, NODE, nodesOf } from '../formula-parser'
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

const sheetOf = (reference: BaseAstNode | undefined) =>
  /^(.*)!/.exec(reference?.getToken() ?? '')?.[1]?.toLowerCase()

/** A side of a range: what it names, and the sheet it says. INDEX and OFFSET give a cell of the range
 *  they are given; one that gives more is told when it is computed. */
function sideOf(side: BaseAstNode | undefined) {
  const token = side?.getToken().toUpperCase()
  const args = side?.getChildren() ?? []
  const isCell = token === INDEX_AS_RANGE_END || (token === 'OFFSET' && args.length === 3)
  if (!isCell) return { kind: kindOf(side), sheet: sheetOf(side), isPlain: true }
  const [first = args[0]] =
    (args[0]?.nodeType as number) === NODE.union ? args[0]!.getChildren() : []
  return { kind: kindOf(first) && 'columnrow', sheet: sheetOf(first), isPlain: false }
}

/** `SUMIF2`: a function that reads a whole range as its third argument. */
const READS_RANGE =
  /^(?:(?:AND|AREAS|AVEDEV|AVERAGE|AVERAGEA|COLUMNS|CONCAT|CORREL|COUNT|COUNTA|COUNTBLANK|COVAR|COVARIANCE.P|COVARIANCE.S|DEVSQ|FILTER|GCD|GEOMEAN|HARMEAN|INTERCEPT|KURT|LCM|MAX|MAXA|MEDIAN|MIN|MINA|MODE|MODE.SNGL|OR|PEARSON|PRODUCT|ROWS|RSQ|SKEW|SKEW.P|SLOPE|SORT|SORTBY|STDEV|STDEV.P|STDEV.S|STDEVA|STDEVP|STDEVPA|STEYX|SUM|SUMPRODUCT|SUMSQ|SUMX2MY2|SUMX2PY2|SUMXMY2|TEXTJOIN|UNIQUE|VAR|VAR.P|VAR.S|VARA|VARP|VARPA|XOR)\d+|(?:COUNTIF|INDEX|INDEX.END|IRR|LARGE|N|PERCENTILE|PERCENTILE.EXC|PERCENTILE.INC|PERCENTRANK|QUARTILE|QUARTILE.EXC|QUARTILE.INC|SMALL|T|TRIMMEAN)0|(?:HLOOKUP|MATCH|RANK|RANK.AVG|RANK.EQ|VLOOKUP|XMATCH)1|(?:NPV|SUBTOTAL)[1-9]\d*|(?:NETWORKDAYS|WORKDAY)2|XIRR[01]|(?:AGGREGATE|LOOKUP|XLOOKUP|XNPV)[12]|(?:DAVERAGE|DCOUNT|DCOUNTA|DGET|DMAX|DMIN|DSUM)[02]|(?:AVERAGEIFS|MAXIFS|MINIFS|SUMIFS)(?:0|\d*[13579])|(?:AVERAGEIF|COUNTIFS|SUMIF)\d*[02468])$/

/** `LEFT0`: what takes a range cell by cell in this argument in Excel as in our engine, in SUMPRODUCT
 *  too, and what only outside of it. A formula with anything else on the way is held. */
const BY_CELL =
  /^(?:(?:R_\d+|[-+*/^&=<>%]+|ABS|CEILING|CHAR|CODE|CONCATENATE|COS|DATE|DATEVALUE|DAY|EXACT|EXP|FIND|FLOOR|HOUR|INT|ISBLANK|ISERROR|ISNUMBER|ISTEXT|LEFT|LEN|LN|LOG|LOG10|LOWER|MID|MINUTE|MOD|MONTH|NOT|POWER|PROPER|REPLACE|RIGHT|ROUND|ROUNDDOWN|ROUNDUP|SEARCH|SIGN|SIN|SQRT|SUBSTITUTE|TEXT|TIME|TRIM|TRUNC|UPPER|VALUE|WEEKDAY|YEAR)\d+|(?:COUNTIF|SUMIF)1|COUNTIFS\d*[13579]|SUMIFS\d*[02468]|MATCH0)$/
const BY_CELL_IN_A_CELL = /^(?:(?:CHOOSE|IF|IFERROR|IFNA)\d+|AVERAGEIF1|HLOOKUP0|RANK0|VLOOKUP0)$/

const isUnion = ({ nodeType }: BaseAstNode) => (nodeType as number) === NODE.union
const isCell = (node: BaseAstNode) =>
  (node.nodeType as number) === NODE.reference && kindOf(node) === 'columnrow'

/** Excel takes one cell of a range in SUM(B2:B5*2) unless entered as an array. In an array
 *  the operations on the way to SUM must work element by element, as in SUMPRODUCT. */
function isCutToOneCell(range: BaseAstNode, array: boolean): boolean {
  const passed: string[] = []
  // the functions take all of a constant, `{1;2}`; for a cell Excel takes its first, not our own row
  const isConstant = range.getToken().startsWith('{')
  for (let node = range, reader; (reader = node.getParent()); node = reader) {
    const name = reader.getToken().trim().toUpperCase()
    const args = reader.getChildren()
    const argument = name + args.indexOf(node)
    if (
      (name === 'IF' || name === 'CHOOSE') &&
      args.length === 3 &&
      isCell(args[0]!) &&
      args.slice(1).every(isUnion) &&
      reader.getParent()?.getToken().toUpperCase() === 'SUM'
    )
      return false
    const isOfLambda = (reader.nodeType as number) === NODE.root && !!reader.getParent()
    if (isOfLambda || READS_RANGE.test(argument))
      return array || /^(?:AGGREGATE|LOOKUP|SUMPRODUCT)$/.test(name)
        ? !passed.every((of) => BY_CELL.test(of))
        : !isConstant && passed.length > 0
    passed.push(argument)
  }
  return isConstant || !passed.every((of) => BY_CELL.test(of) || BY_CELL_IN_A_CELL.test(of))
}

/** Whether the engine takes this part of a formula for something else than Excel does. */
function isUnknown(node: BaseAstNode, all: BaseAstNode[], array: boolean): boolean {
  const [kind, token] = [node.nodeType as number, node.getToken()]
  const isRange = isUnion(node) || (kind === NODE.parameter && all.some(isUnion))
  const isSide = isUnion(node.getParent() ?? node) && !isUnion(node)
  const isMany = isRange || (!isSide && /^(?:INDEX$|OFFSET$|\{)/i.test(token))
  if (isMany && isCutToOneCell(node, array)) return true
  if (kind === NODE.function && /^TEXT$/i.test(token)) {
    const format = node.getChildren()[1]?.getToken()
    if (!format?.startsWith('"')) return false
    const code = bareFormat(format.slice(1, -1))
    return /#_#\/#|e[+-]#+(?![#0?])|\[[hms]+\][^;]*\[[hms]+\]/i.test(code)
  }
  // what Univer calls a function, or a name, that it does not have; a table named in a text is none
  if (kind === NODE.function) return /^(?:Error|INDIRECT)$/i.test(token)
  if (kind === NODE.union) {
    const [from, to] = node.getChildren().map(sideOf)
    if (array && from?.kind !== 'columnrow') return true
    // of `Jan!B:Jan!B` Univer makes #REF!
    const isOfSheet = to?.sheet
      ? from?.sheet === to.sheet && to.kind === 'columnrow'
      : !from?.sheet || (from.isPlain && to?.isPlain)
    return !from?.kind || from.kind !== to?.kind || !isOfSheet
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
const lacksFormula = (array: boolean) =>
  byShape(
    (formula, tree) =>
      // Google Sheets exports unevaluable functions as
      // IFERROR(__xludf.DUMMYFUNCTION("..."), <literal>); recalculating turns
      // the float-repr literal (46235.0) into a string that numfmt skips.
      // The cached <v> IS the computed value — keep it, like Excel does.
      formula.includes('__xludf.') ||
      callsOutsideSource(formula) ||
      usesLocaleDependentFunction(formula) ||
      // a LAMBDA can lose a variable; Jan:Mar!B2 is other cells when a sheet comes or goes, and
      // Jan!B2:Jan!B5 is not
      /LAMBDA|(?<!!\$?[A-Z]*\$?\d*):(?:[\p{L}\p{N}_.\\]+|(?:[^:"']|'')*')!/iu.test(formula) ||
      (array && mayBeArray(formula)) ||
      (tree === undefined
        ? array
        : !tree || nodesOf(tree).some((node, _, all) => isUnknown(node, all, array))),
  )
export const engineLacksFormula = lacksFormula(false)
const lacksArray = lacksFormula(true)

/// A formula is held to the file's value only where the engine lacks it and the file has one; with
/// nothing to keep, the engine's attempt beats a blank cell. A multi-cell array keeps its
/// results together: a master spilling over cached followers reports #SPILL!.
export function formulaCellKeepsCache(cell: {
  readonly formula?: string | undefined
  readonly arrayRef?: string | undefined
  readonly value?: string | number | boolean | null | undefined
}): boolean {
  if (!cell.formula) return false
  // Excel's own answer without the connection is the file's last value, an error one included.
  if (cell.value !== null && cell.value !== undefined && callsOutsideSource(cell.formula))
    return true
  if (!hasUsableCachedValue(cell.value)) return false
  if (!cell.arrayRef) return engineLacksFormula(cell.formula)
  const [first, last = first] = cell.arrayRef.split(':')
  return first !== last || lacksArray(cell.formula)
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
