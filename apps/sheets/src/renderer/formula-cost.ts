// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Static cost analysis for user/AI formulas before they reach Univer's
/// formula engine, which runs on the renderer main thread. Criteria-family
/// functions (COUNTIF/SUMIF/…) and lookups evaluate once per element when
/// their criteria/lookup-value argument is itself a range — the classic
/// distinct-count idiom SUMPRODUCT(1/COUNTIF(D2:D88588,D2:D88588)) does
/// |range|×|criteria| ≈ 7.8e9 comparisons and freezes the app for minutes.
/// Such formulas are rejected at propose/edit time instead.

import { fitsFormula } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { offsetFormulaRefs } from '@gladoffice/xlsx-gateway/domain/formula-shift'
import { deserializeRangeWithSheet, type BaseAstNode } from '@univerjs/engine-formula'
import { t } from './i18n/locale'
import { byShape, NODE, nodesOf, parseFormula } from './formula-parser'
import type { ActiveWorkbook, UniverRuntime } from './univer-state'

export interface FormulaCostSheet {
  readonly name: string
  /** data extent; whole-axis references clamp to these */
  readonly rows: number
  readonly columns: number
}

export const lazyFormulaCostSheets = (workbook: ActiveWorkbook): FormulaCostSheet[] =>
  workbook.getSheets().map((sheet) => ({
    name: sheet.getSheetName(),
    rows: sheet.getMaxRows(),
    columns: sheet.getMaxColumns(),
  }))

/// Excel grid maximums — the clamp when a whole-axis reference targets a
/// sheet we know nothing about (conservative: unknown big beats unknown ok).
const MAX_SHEET_ROWS = 1_048_576
const MAX_SHEET_COLUMNS = 16_384

/// Above this many element operations for one formula, evaluation visibly
/// blocks the UI thread (measured: 88587² comparisons froze the renderer for
/// minutes; ~4e6 stays well under a second).
export const MAX_QUADRATIC_COST = 4_000_000

/// Per function: [scanArg, perElementArg] index pairs (0-based). The cost of
/// a pair is |scanArg| × |perElementArg| when the per-element argument is
/// itself a multi-cell range (array context: one full scan per element).
/// Repeated pairs (COUNTIFS/SUMIFS families) are expanded dynamically.
const CRITERIA_PAIRS: Readonly<Record<string, 'if' | 'ifs-lead' | 'lookup'>> = {
  COUNTIF: 'if',
  SUMIF: 'if',
  AVERAGEIF: 'if',
  COUNTIFS: 'ifs-lead',
  SUMIFS: 'ifs-lead',
  AVERAGEIFS: 'ifs-lead',
  MINIFS: 'ifs-lead',
  MAXIFS: 'ifs-lead',
  MATCH: 'lookup',
  XMATCH: 'lookup',
  LOOKUP: 'lookup',
  VLOOKUP: 'lookup',
  HLOOKUP: 'lookup',
  XLOOKUP: 'lookup',
}

function argPairs(kind: 'if' | 'ifs-lead' | 'lookup', argCount: number): [number, number][] {
  if (kind === 'if') return [[0, 1]]
  if (kind === 'lookup') return [[1, 0]]
  // COUNTIFS(cr1,c1,cr2,c2,…) — pairs from 0; SUMIFS/… lead with the
  // sum/min/max range, pairs from 1. COUNTIFS is the only 'ifs' without a
  // lead range, and its even/odd layout matches pairs-from-0.
  const pairs: [number, number][] = []
  const start = argCount % 2 === 0 ? 0 : 1
  for (let index = start; index + 1 < argCount; index += 2) {
    pairs.push([index, index + 1])
  }
  return pairs
}

const has = (kind: number) => (node: BaseAstNode) => (node.nodeType as number) === kind

/** Each criteria or lookup call that has a range for one value: its data, and that argument. */
const scansOf = (tree: BaseAstNode): [BaseAstNode, BaseAstNode][] =>
  nodesOf(tree)
    .filter(has(NODE.function))
    .flatMap((call) => {
      const kind = CRITERIA_PAIRS[call.getToken().toUpperCase()]
      const args = call.getChildren()
      return (kind ? argPairs(kind, args.length) : []).flatMap(([scan, element]) =>
        args[scan] && args[element] && nodesOf(args[element]).some(has(NODE.union))
          ? [[args[scan], args[element]] as [BaseAstNode, BaseAstNode]]
          : [],
      )
    })
const mayScan = byShape((_, tree) => !!tree && scansOf(tree).length > 0)

/** The cells of the largest reference; 0 without one. */
function largestReferenceCells(
  tree: BaseAstNode,
  hostSheet: string,
  sheets: readonly FormulaCostSheet[],
): number {
  const sizes = nodesOf(tree).map((node) => {
    const ends = has(NODE.union)(node) ? node.getChildren() : [node]
    // the engine's own reference to the formula's row has brackets
    if (!ends.every(has(NODE.reference)) || node.getToken().includes('[')) return 0
    const { sheetName, range } = deserializeRangeWithSheet(
      ends.map((end) => end.getToken()).join(':'),
    )
    const named = (sheetName || hostSheet).toLowerCase()
    const sheet = sheets.find(({ name }) => name.toLowerCase() === named)
    const rows = range.endRow - range.startRow + 1 || (sheet?.rows ?? MAX_SHEET_ROWS)
    const columns = range.endColumn - range.startColumn + 1 || (sheet?.columns ?? MAX_SHEET_COLUMNS)
    return rows * columns
  })
  return Math.max(0, ...sizes)
}

/// Estimated element operations from array-context criteria/lookup calls in
/// the formula. 0 means "no quadratic pattern detected".
export function estimateQuadraticCost(
  formula: string,
  hostSheet: string,
  sheets: readonly FormulaCostSheet[],
): number {
  const tree = mayScan(formula) && parseFormula(formula)
  if (!tree) return 0
  const costs = scansOf(tree).map(([scan, element]) => {
    const elements = largestReferenceCells(element, hostSheet, sheets)
    return elements <= 1
      ? 0
      : elements * Math.max(1, largestReferenceCells(scan, hostSheet, sheets))
  })
  return costs.reduce((sum, cost) => sum + cost, 0)
}

/// Every formula text inside a set-range-values command payload (`value` /
/// `cellValue` in any of Univer's accepted shapes: single ICellData, 2D
/// array, or {row:{col:…}} matrix — all walked generically).
export function collectCellFormulaTexts(payload: unknown, out: string[] = []): string[] {
  if (!payload || typeof payload !== 'object') return out
  const record = payload as Record<string, unknown>
  if (typeof record.f === 'string' && record.f.startsWith('=')) out.push(record.f)
  if ('v' in record || 's' in record || 'p' in record) return out
  for (const child of Object.values(record)) collectCellFormulaTexts(child, out)
  return out
}

export function formulaCheck(runtime: UniverRuntime) {
  let cost: FormulaCostSheet[]
  return (sheetId: string, texts: string[]) => {
    if (!texts.every(fitsFormula)) return t('appFormulaTooLong')
    if (!texts.some(mayScan)) return
    const workbook = runtime.univerAPI.getActiveWorkbook()!
    cost ??= lazyFormulaCostSheets(workbook)
    const host = workbook.getSheetBySheetId(sheetId)!.getSheetName()
    if (texts.some((f) => quadraticFormulaError(f, host, cost))) return t('appFormulaTooExpensive')
  }
}

/// Model/user-facing guard: null when the formula is fine, otherwise an
/// explanation of why it is rejected.
export function quadraticFormulaError(
  formula: string,
  hostSheet: string,
  sheets: readonly FormulaCostSheet[],
): string | null {
  const cost = estimateQuadraticCost(formula, hostSheet, sheets)
  if (cost <= MAX_QUADRATIC_COST) return null
  return (
    `This formula would perform about ${cost.toLocaleString('en-US')} element comparisons ` +
    '(a criteria/lookup function receives a large range as its per-element argument) and would freeze the app. ' +
    'Do not write distinct-count/array-criteria formulas over large ranges. ' +
    'For statistics questions (distinct counts, frequencies, sums), use the aggregate_range tool and answer in text instead.'
  )
}

/// Fill guard: a filled formula evaluates once per copy, so its
/// per-evaluation cost (largest referenced range plus any quadratic criteria
/// cost) multiplies by the copy count. Relative references that only touch a
/// cell's own row (=B2+1) cost ~1 per copy and pass; absolute ranges over
/// the whole column (=SUM(B$2:B$88588)) or lookups against large tables
/// re-scan everything per row and are rejected. Anchored-start/relative-end
/// ranges (running totals like =SUM(B$2:B2)) expand as they fill, so the
/// copy at the fill's far corner is costed too — the source copy alone
/// would look like one cell per copy and slip through.
export function fillFormulaCostError(
  formula: string,
  copies: number,
  rowDelta: number,
  columnDelta: number,
  hostSheet: string,
  sheets: readonly FormulaCostSheet[],
): string | null {
  const lastCopy = offsetFormulaRefs(formula, rowDelta, columnDelta)
  const candidates = lastCopy === formula ? [formula] : [formula, lastCopy]
  const perEvaluation = Math.max(
    ...candidates.map((candidate) => {
      const tree = parseFormula(candidate)
      const largest = tree ? largestReferenceCells(tree, hostSheet, sheets) : 0
      return Math.max(1, largest) + estimateQuadraticCost(candidate, hostSheet, sheets)
    }),
  )
  const total = perEvaluation * copies
  if (total <= MAX_QUADRATIC_COST) return null
  return (
    `Filling this formula across ${copies.toLocaleString('en-US')} cells would perform about ` +
    `${total.toLocaleString('en-US')} element operations and freeze the app ` +
    '(each copy re-scans the large range it references). ' +
    'Rewrite it with relative references so each row only touches its own cells, ' +
    'or narrow the referenced range before filling.'
  )
}
