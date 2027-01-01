// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { IRange } from '@univerjs/core'
import {
  CFNumberOperator,
  CFValueType,
  type IValueConfig,
} from '@univerjs/preset-sheets-conditional-formatting'
import {
  dataBarNeedsLayout,
  dataBarNeedsValues,
  layoutDataBar,
  evaluateThresholdFormula,
  isSelfContainedFormula,
  defaultThreshold,
  clampColorScaleStops,
  type ThresholdReader,
  THRESHOLD_RANGE_CELL_CAP,
} from '../cf-thresholds'
import { resolveDvListSource } from '@gladoffice/sheets-core/data-validation'
import { iconSetConfigs, type CfValueConfig } from '@gladoffice/sheets-core/cf-scale-rules'
import { formatInFile, formatInGrid } from '@gladoffice/xlsx-gateway/glad/format-origin'
import type {
  WorkbookCfState,
  WorkbookRangeResult,
  WorkbookCellStyle,
} from '../../shared/desktop-api'
import { gradientBackground } from '../cell-gradient'
import { replayedSheets } from '../edit-journal-moves'
import { isSheetRemoved } from '../edit-journal'
import {
  splitFormatId,
  movedFormat,
  savedFormat,
  savedFormats,
  type FileFormat,
} from '../format-rules'
import { movesFor } from '../moved-file-state'
import {
  type UniverRuntime,
  type LazyWorkbookState,
  type UniverWorksheet,
  journalSuppression,
} from '../univer-state'
import { columnLetter } from './visuals'
import { SIDECAR_RANGE_CELL_LIMIT } from './range-loading'
import { toUniverBorder } from './style-map'

/// Snapshots the live filter model of every filter-dirty sheet into the
/// declarative save payload. Color filters have no XLSX mapping here and
/// abort the save.
/// Snapshots the full CF rule set of every dirty sheet (Univer's model is
/// the wire format; the gateway maps it to OOXML). What has no form there
/// goes to `fault` with its place and never stops the save.
export function collectCfStates(
  runtime: UniverRuntime | null,
  state: LazyWorkbookState,
  fault: Parameters<typeof savedFormats>[4] = () => {},
): WorkbookCfState[] {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!workbook) return []
  const states: WorkbookCfState[] = []
  for (const sheetId of replayedSheets(state.editJournal, state.editJournal.cfDirty)) {
    if (isSheetRemoved(state.editJournal, sheetId)) continue
    const worksheet = workbook.getSheetBySheetId(sheetId)
    if (!worksheet) continue
    const file = state.appliedCfSheets.get(sheetId) ?? []
    const { sheet, moves } = movesFor(state, sheetId)
    const rules = worksheet.getConditionalFormattingRules()
    states.push({
      sheetId,
      rules: savedFormats(rules, file, sheet, moves, fault),
      shown: file.map(({ n, type, priority }) => ({ n, type, priority })),
    })
  }
  return states
}

/// Excel paints only the highest-precedence rule of a "paint-once" type
/// (colorScale / dataBar / iconSet) on a cell; stacked rules of the same
/// type do not blend. Univer keeps whichever it evaluates last, so a
/// lower-precedence duplicate could win. Drop a rule whose every range is
/// fully covered by a higher-precedence same-type rule — the common shape
/// (tdf105272 carries three identical stacked scales plus the real one).
const PAINT_ONCE_TYPES = new Set(['colorScale', 'dataBar', 'iconSet'])

export function dropShadowedPaintOnceRules(
  rules: WorkbookRangeResult['conditionalRules'],
): WorkbookRangeResult['conditionalRules'] {
  const covers = (
    outer: (typeof rules)[number]['ranges'][number],
    inner: (typeof rules)[number]['ranges'][number],
  ): boolean =>
    outer.startRow <= inner.startRow &&
    outer.endRow >= inner.endRow &&
    outer.startColumn <= inner.startColumn &&
    outer.endColumn >= inner.endColumn
  return rules.filter(
    (rule) =>
      !PAINT_ONCE_TYPES.has(rule.ruleType) ||
      !rules.some(
        (other) =>
          other !== rule &&
          other.ruleType === rule.ruleType &&
          other.priority < rule.priority &&
          rule.ranges.every((range) => other.ranges.some((cover) => covers(cover, range))),
      ),
  )
}

export async function applyConditionalRules(
  worksheet: UniverWorksheet,
  state: LazyWorkbookState,
  sheetId: string,
  rules: WorkbookRangeResult['conditionalRules'],
): Promise<void> {
  if (state.appliedCfSheets.has(sheetId)) return
  const shown: FileFormat[] = []
  state.appliedCfSheets.set(sheetId, shown)
  // Lower xlsx priority number = higher precedence; Univer's addRule
  // unshifts, so the rule added LAST sits first and wins conflicts — add in
  // descending priority, and of equals the first in the file last. Installing the file's own
  // rules must not mark the sheet's CF as edited.
  const ordered = dropShadowedPaintOnceRules(rules)
    .reverse()
    .sort((a, b) => b.priority - a.priority)
  // Resolve name/reference cfvos to numbers BEFORE the suppression window —
  // the sidecar round-trips must not sit inside journalSuppression.
  const prepared = []
  for (const rule of ordered) {
    const n = rules.indexOf(rule)
    try {
      const resolved = await resolveRuleCfvos(state, sheetId, rule)
      prepared.push({ n, rule: await resolveDataBarLayout(state, sheetId, resolved) })
    } catch {
      // Resolution is best-effort: an odd reference must not cost the
      // sheet its conditional formatting (this sheet is already marked
      // applied, so a throw here would skip CF permanently).
      prepared.push({ n, rule })
    }
  }
  const { sheet, moves } = movesFor(state, sheetId)
  journalSuppression.active = true
  try {
    for (const { n, rule } of prepared) {
      try {
        const build = () =>
          rule.dxf
            ? buildConditionalRule(worksheet, [rule.dxf], { ...rule, dxfIndex: 0 })
            : buildConditionalRule(worksheet, state.file.dxfStyles, rule)
        const built = build()
        if (!built) continue
        const opened = formatInGrid(built)
        const as = structuredClone(savedFormat(opened))
        const id = built.cfId
        // each with an id of its own
        const parts = movedFormat(opened, sheet, moves) ?? [opened]
        for (const [at, part] of parts.entries())
          worksheet.addConditionalFormattingRule({
            ...part,
            cfId: at === 0 ? id : splitFormatId(id, build()!.cfId),
          })
        const { ruleType: type, priority, dxfIndex: dxfId } = rule
        const linked = rule.negativeSameAsPositive !== undefined
        shown.push({ n, id, linked, type, priority, dxfId, as })
      } catch {
        // An unsupported rule must not break the rest of the sheet.
      }
    }
  } finally {
    journalSuppression.active = false
  }
}

/// Bar geometry Univer cannot express directly: x14 autoMin/autoMax bounds
/// (anchored at zero for one-signed data), 2006/x14 minLength/maxLength
/// extents, and the x14 cell-midpoint axis. Each becomes a pair of static
/// num bounds computed from the rule range's cached values — see
/// cf-thresholds.ts for the math and its limits.
async function resolveDataBarLayout(
  state: LazyWorkbookState,
  sheetId: string,
  rule: WorkbookRangeResult['conditionalRules'][number],
): Promise<WorkbookRangeResult['conditionalRules'][number]> {
  if (rule.ruleType !== 'dataBar' || !dataBarNeedsLayout(rule)) return rule
  const values = dataBarNeedsValues(rule)
    ? await readCachedValues(state, sheetId, rule.ranges, CF_AUTO_BOUNDS_CELL_CAP)
    : null
  const cfvos = layoutDataBar(rule, values)
  return cfvos === null ? rule : { ...rule, cfvos }
}

/// Scale cfvos (dataBar/colorScale/iconSet) whose value is a formula, a
/// defined name, or a cell reference: fold them to numbers against the
/// sidecar's cached cell values (Univer's formula registry only sees the
/// streamed window and knows no file table names). An unfoldable formula
/// takes the slot's default threshold rather than a stop Univer cannot
/// compute, which would leave the rule unpainted.
async function resolveRuleCfvos(
  state: LazyWorkbookState,
  sheetId: string,
  rule: WorkbookRangeResult['conditionalRules'][number],
): Promise<WorkbookRangeResult['conditionalRules'][number]> {
  if (!['dataBar', 'colorScale', 'iconSet'].includes(rule.ruleType) || rule.cfvos.length === 0) {
    return rule
  }
  const needsWork = rule.cfvos.some(
    (cfvo) =>
      cfvo.kind === 'formula' ||
      (cfvo.value !== undefined &&
        !Number.isFinite(Number(cfvo.value)) &&
        ['num', 'percent', 'percentile'].includes(cfvo.kind)),
  )
  let cfvos = rule.cfvos
  if (needsWork) {
    const reader = thresholdReader(state, sheetId)
    const resolvedCfvos: typeof cfvos = []
    for (const [index, cfvo] of rule.cfvos.entries()) {
      if (cfvo.kind === 'formula') {
        const resolved =
          cfvo.value === undefined ? null : await evaluateThresholdFormula(cfvo.value, reader)
        if (resolved !== null) {
          resolvedCfvos.push({ ...cfvo, kind: 'num', value: String(resolved) })
        } else if (cfvo.value !== undefined && isSelfContainedFormula(cfvo.value)) {
          // `TODAY()-30` and friends: no cell input, so Univer's own engine
          // computes them correctly whatever the streamed window holds.
          resolvedCfvos.push(cfvo)
        } else {
          resolvedCfvos.push({
            ...defaultThreshold(rule.ruleType, index, rule.cfvos.length),
            gte: cfvo.gte,
          })
        }
        continue
      }
      if (
        cfvo.value === undefined ||
        Number.isFinite(Number(cfvo.value)) ||
        !['num', 'percent', 'percentile'].includes(cfvo.kind)
      ) {
        resolvedCfvos.push(cfvo)
        continue
      }
      // Legacy writers put defined names / expressions into typed cfvos.
      const resolved = await evaluateThresholdFormula(cfvo.value, reader)
      resolvedCfvos.push(
        resolved === null
          ? { ...defaultThreshold(rule.ruleType, index, rule.cfvos.length), gte: cfvo.gte }
          : { ...cfvo, value: String(resolved) },
      )
    }
    cfvos = resolvedCfvos
  }
  if (rule.ruleType === 'colorScale') cfvos = clampColorScaleStops(cfvos)
  return cfvos === rule.cfvos ? rule : { ...rule, cfvos }
}

/// Sidecar-backed lookups for the threshold evaluator, scoped to the sheet
/// the rule lives on.
function thresholdReader(state: LazyWorkbookState, sheetId: string): ThresholdReader {
  const sheetByName = (name: string | null) =>
    name === null
      ? state.file.sheets.find((entry) => entry.id === sheetId)
      : state.file.sheets.find(
          (entry) => entry.name.toLowerCase() === name.replaceAll("''", "'").toLowerCase(),
        )
  return {
    async readValues(sheetName, range) {
      const sheet = sheetByName(sheetName)
      if (!sheet) return null
      // Clip to the sheet's extent: a `$B$2:$B$1000` over a 20-row sheet
      // must read the 19 rows, not fail the whole threshold.
      const clipped = {
        startRow: range.startRow,
        startColumn: range.startColumn,
        endRow: Math.min(range.endRow, sheet.rowCount - 1),
        endColumn: Math.min(range.endColumn, sheet.columnCount - 1),
      }
      if (clipped.endRow < clipped.startRow || clipped.endColumn < clipped.startColumn) return []
      return readCachedValues(state, sheet.id, [clipped], THRESHOLD_RANGE_CELL_CAP)
    },
    definedName(name) {
      const lower = name.toLowerCase()
      return (
        state.file.definedNames.find((entry) => entry.name.toLowerCase() === lower)?.formula ?? null
      )
    },
    cellsOf: (reference) => resolveDvListSource(reference, state.file),
  }
}

/// Numeric values of the populated cells of `ranges` (NaN for text), read
/// from the sidecar cache in preload-sized chunks; null when the ranges
/// exceed `cap` cells or a read fails.
async function readCachedValues(
  state: LazyWorkbookState,
  sheetId: string,
  ranges: readonly { startRow: number; endRow: number; startColumn: number; endColumn: number }[],
  cap: number,
): Promise<number[] | null> {
  const totalCells = ranges.reduce(
    (sum, area) =>
      sum + (area.endRow - area.startRow + 1) * (area.endColumn - area.startColumn + 1),
    0,
  )
  if (totalCells > cap) return null
  const values: number[] = []
  for (const area of ranges) {
    // The preload rejects reads above MAX_RANGE_CELLS — chunk by rows.
    const columns = area.endColumn - area.startColumn + 1
    const rowsPerChunk = Math.max(1, Math.floor(SIDECAR_RANGE_CELL_LIMIT / columns))
    for (let startRow = area.startRow; startRow <= area.endRow; startRow += rowsPerChunk) {
      const cells = await readCachedRange(state, sheetId, {
        startRow,
        endRow: Math.min(area.endRow, startRow + rowsPerChunk - 1),
        startColumn: area.startColumn,
        endColumn: area.endColumn,
      })
      if (cells === null) return null
      for (const value of cells) values.push(value)
    }
  }
  return values
}

async function readCachedRange(
  state: LazyWorkbookState,
  sheetId: string,
  range: { startRow: number; endRow: number; startColumn: number; endColumn: number },
): Promise<number[] | null> {
  // The referenced sheet may still be streaming when the rule's own sheet
  // renders (the budget's bar on sheet 1 sums a table on sheet 2) — an
  // incomplete read yields empty cells and a broken zero scale, so wait for
  // the index within a bounded window.
  const deadline = Date.now() + 15_000
  try {
    for (;;) {
      const result = await window.desktopApi.readWorkbookRange({
        sessionId: state.file.sessionId,
        sheetId,
        range,
      })
      // Row coverage is enough — matching how the streaming loader treats a
      // range as ready — so big sheets don't stall on full indexing.
      if (
        result.indexingComplete ||
        (result.indexedThroughRow !== null && result.indexedThroughRow >= range.endRow)
      ) {
        return result.cells.map((cell) => {
          const value = typeof cell.value === 'number' ? cell.value : Number(cell.value)
          return Number.isFinite(value) ? value : Number.NaN
        })
      }
      if (Date.now() > deadline) return null
      await new Promise((resolve) => setTimeout(resolve, 400))
    }
  } catch {
    return null
  }
}

export type CfHighlightBuilder = ReturnType<
  ReturnType<UniverWorksheet['newConditionalFormattingRule']>['whenCellNotEmpty']
>

export function buildConditionalRule(
  worksheet: UniverWorksheet,
  dxfStyles: readonly WorkbookCellStyle[],
  rule: WorkbookRangeResult['conditionalRules'][number],
) {
  const ranges: IRange[] = rule.ranges.map((area) => ({
    startRow: area.startRow,
    startColumn: area.startColumn,
    endRow: area.endRow,
    endColumn: area.endColumn,
  }))
  const builder = worksheet.newConditionalFormattingRule()
  if (rule.ruleType === 'colorScale') {
    if (rule.colors.length < 2 || rule.cfvos.length !== rule.colors.length) return null
    return builder
      .setColorScale(
        rule.cfvos.map((cfvo, index) => ({
          index,
          color: rule.colors[index] ?? '#FFFFFF',
          value: toCfValue(cfvo),
        })),
      )
      .setRanges(ranges)
      .build()
  }
  if (rule.ruleType === 'dataBar') {
    const [min, max] = rule.cfvos
    if (!min || !max) return null
    const positive = rule.colors[0] ?? '#638EC6'
    return builder
      .setDataBar({
        min: toCfValue(min),
        max: toCfValue(max),
        positiveColor: positive,
        // Explicit x14 negative fill wins; an x14 twin flagged
        // same-as-positive reuses the positive fill; otherwise Excel's
        // default negative fill is red.
        nativeColor: rule.negativeColor ?? (rule.negativeSameAsPositive ? positive : '#FF0000'),
        isShowValue: rule.showValue,
        isGradient: rule.gradient ?? true,
      })
      .setRanges(ranges)
      .build()
  }
  if (rule.ruleType === 'iconSet') {
    if (rule.cfvos.length < 3) return null
    const iconType = rule.iconSetName ?? '3TrafficLights1'
    // xlsx cfvos are ascending thresholds (first one is the catch-all minimum);
    // Univer wants a descending greaterThanOrEqual chain per icon (cf-scale-rules.ts).
    const configs = iconSetConfigs(
      iconType,
      rule.cfvos.map((cfvo) => ({
        value: toCfValue(cfvo) as CfValueConfig,
        gte: cfvo.gte ?? undefined,
      })),
      rule.iconReverse,
      rule.icons,
    )
    return builder
      .setIconSet({
        iconConfigs: configs as Parameters<typeof builder.setIconSet>[0]['iconConfigs'],
        isShowValue: rule.showValue,
      })
      .setRanges(ranges)
      .build()
  }
  const { own: origin, cell } = formatInFile(ranges)
  const coveredCells = ranges.reduce(
    (sum, r) => sum + (r.endRow - r.startRow + 1) * (r.endColumn - r.startColumn + 1),
    0,
  )
  const highlight = buildHighlightCondition(builder, rule, cell, coveredCells)
  if (!highlight) return null
  const built = applyDxfFormat(highlight, dxfStyles, rule.dxfIndex).setRanges(ranges).build()
  Object.assign(built.rule, { origin })
  patchBuiltHighlightRule(
    built.rule as BuiltHighlightRule,
    rule.ruleType,
    rule.dxfIndex === undefined ? undefined : dxfStyles[rule.dxfIndex],
  )
  // The facade builder has no setter for cfRule/@stopIfTrue; Univer's
  // evaluator honors the flag on the installed rule (matched → skip
  // lower-priority rules). Only highlight rules carry it — Excel's UI does
  // not offer stop-if-true on color scales / data bars / icon sets.
  if (rule.stopIfTrue === true) {
    ;(built as { stopIfTrue?: boolean }).stopIfTrue = true
  }
  return built
}

export type BuiltHighlightRule = {
  operator?: string
  value?: string
  /// The builder's IStyleBase plus the patched-on keys.
  style?: {
    n?: { pattern: string }
    bd?: Partial<Record<'t' | 'b' | 'l' | 'r', ReturnType<typeof toUniverBorder>>>
    [key: string]: unknown
  }
}

/// IHighlightCell supports more than the facade builder exposes: style is an
/// IStyleBase (the paint path merges its n and bd verbatim), and the
/// error-presence text operators have no setter at all; its "empty" compares
/// with "", which a cell of spaces is not. Patch the built rule for a dxf
/// number format, dxf borders, and the blank and error operators (built as a
/// placeholder text condition in buildHighlightCondition).
export function patchBuiltHighlightRule(
  target: BuiltHighlightRule,
  ruleType: string,
  dxf: WorkbookCellStyle | undefined,
): void {
  if (/^(c|notC)ontains(Blank|Error)s$/.test(ruleType)) {
    target.operator = ruleType
    delete target.value
  }
  if (!dxf) return
  if (dxf.fillGradient) {
    const bg = gradientBackground(dxf.fillGradient, dxf.fillColor)
    target.style = { ...target.style, bg }
  }
  // A numFmt-only dxf builds with no style object at all.
  if (dxf.numberFormat) {
    target.style = { ...target.style, n: { pattern: dxf.numberFormat } }
  }
  const bd = {
    ...(dxf.borderTop ? { t: toUniverBorder(dxf.borderTop) } : {}),
    ...(dxf.borderBottom ? { b: toUniverBorder(dxf.borderBottom) } : {}),
    ...(dxf.borderLeft ? { l: toUniverBorder(dxf.borderLeft) } : {}),
    ...(dxf.borderRight ? { r: toUniverBorder(dxf.borderRight) } : {}),
  }
  if (Object.keys(bd).length > 0) target.style = { ...target.style, bd }
}

function toCfValue(cfvo: { kind: string; value?: string | undefined }): IValueConfig {
  switch (cfvo.kind) {
    case 'min':
    case 'autoMin':
      return { type: CFValueType.min }
    case 'max':
    case 'autoMax':
      return { type: CFValueType.max }
    case 'percent':
      return { type: CFValueType.percent, value: Number(cfvo.value ?? 0) }
    case 'percentile':
      return { type: CFValueType.percentile, value: Number(cfvo.value ?? 0) }
    case 'formula':
      return { type: CFValueType.formula, value: toCfFormula(cfvo.value ?? '0') }
    default: {
      // Legacy writers put defined names / expressions into type="num" cfvos;
      // a NaN literal would collapse the scale to 0.
      const numeric = Number(cfvo.value ?? 0)
      return Number.isFinite(numeric)
        ? { type: CFValueType.num, value: numeric }
        : { type: CFValueType.formula, value: toCfFormula(cfvo.value ?? '0') }
    }
  }
}

/// Univer's CF formula service takes '='-prefixed formulas (same registry as
/// whenFormulaSatisfied); xlsx cfvo bodies come without the prefix.
function toCfFormula(body: string): string {
  return body.startsWith('=') ? body : `=${body}`
}

/// Formula CF costs one dependency tree per covered cell; above this, huge
/// (e.g. whole-column) rules keep the cheaper native condition.
const CELLIS_FORMULA_CELL_LIMIT = 20_000
/// Above this, auto dataBar bounds fall back to Univer's raw data extremes
/// instead of paying a chunked full-range read on open.
const CF_AUTO_BOUNDS_CELL_CAP = 512_000

/// Excel evaluates numeric cellIs rules on blank cells as 0; Univer's native
/// number conditions skip blanks (matching only notEqual/notBetween). True
/// when the two would paint blanks differently.
export function cellIsBlankDiverges(operator: string, first: number, second: number): boolean {
  let excelBlank: boolean
  switch (operator) {
    case 'greaterThan':
      excelBlank = 0 > first
      break
    case 'greaterThanOrEqual':
      excelBlank = 0 >= first
      break
    case 'lessThan':
      excelBlank = 0 < first
      break
    case 'lessThanOrEqual':
      excelBlank = 0 <= first
      break
    case 'equal':
      excelBlank = first === 0
      break
    case 'notEqual':
      excelBlank = first !== 0
      break
    case 'between':
      excelBlank = Math.min(first, second) <= 0 && 0 <= Math.max(first, second)
      break
    case 'notBetween':
      excelBlank = !(Math.min(first, second) <= 0 && 0 <= Math.max(first, second))
      break
    default:
      return false
  }
  const univerBlank = operator === 'notEqual' || operator === 'notBetween'
  return excelBlank !== univerBlank
}

function buildCellIsFormula(
  builder: ReturnType<UniverWorksheet['newConditionalFormattingRule']>,
  operator: string,
  anchor: string,
  first: number,
  second: number,
): CfHighlightBuilder | null {
  switch (operator) {
    case 'equal':
      return builder.whenFormulaSatisfied(`=${anchor}=${first}`)
    case 'notEqual':
      return builder.whenFormulaSatisfied(`=${anchor}<>${first}`)
    case 'greaterThan':
      return builder.whenFormulaSatisfied(`=${anchor}>${first}`)
    case 'greaterThanOrEqual':
      return builder.whenFormulaSatisfied(`=${anchor}>=${first}`)
    case 'lessThan':
      return builder.whenFormulaSatisfied(`=${anchor}<${first}`)
    case 'lessThanOrEqual':
      return builder.whenFormulaSatisfied(`=${anchor}<=${first}`)
    case 'between':
      return builder.whenFormulaSatisfied(
        `=AND(${anchor}>=${Math.min(first, second)},${anchor}<=${Math.max(first, second)})`,
      )
    case 'notBetween':
      return builder.whenFormulaSatisfied(
        `=NOT(AND(${anchor}>=${Math.min(first, second)},${anchor}<=${Math.max(first, second)}))`,
      )
    default:
      return null
  }
}

function buildHighlightCondition(
  builder: ReturnType<UniverWorksheet['newConditionalFormattingRule']>,
  rule: WorkbookRangeResult['conditionalRules'][number],
  anchor: string,
  coveredCells = 0,
): CfHighlightBuilder | null {
  const firstNumber = Number(rule.formulas[0])
  const secondNumber = Number(rule.formulas[1])
  switch (rule.ruleType) {
    case 'cellIs':
      if (!Number.isFinite(firstNumber)) {
        return buildCellIsNonNumeric(builder, rule, anchor, coveredCells)
      }
      if (
        (rule.operator === 'between' || rule.operator === 'notBetween') &&
        !Number.isFinite(secondNumber)
      ) {
        return null
      }
      if (
        rule.operator !== undefined &&
        coveredCells > 0 &&
        coveredCells <= CELLIS_FORMULA_CELL_LIMIT &&
        cellIsBlankDiverges(rule.operator, firstNumber, secondNumber)
      ) {
        return buildCellIsFormula(builder, rule.operator, anchor, firstNumber, secondNumber)
      }
      switch (rule.operator) {
        case 'greaterThan':
          return builder.whenNumberGreaterThan(firstNumber)
        case 'greaterThanOrEqual':
          return builder.whenNumberGreaterThanOrEqualTo(firstNumber)
        case 'lessThan':
          return builder.whenNumberLessThan(firstNumber)
        case 'lessThanOrEqual':
          return builder.whenNumberLessThanOrEqualTo(firstNumber)
        case 'equal':
          return builder.whenNumberEqualTo(firstNumber)
        case 'notEqual':
          return builder.whenNumberNotEqualTo(firstNumber)
        case 'between':
          return Number.isFinite(secondNumber)
            ? builder.whenNumberBetween(firstNumber, secondNumber)
            : null
        case 'notBetween':
          return Number.isFinite(secondNumber)
            ? builder.whenNumberNotBetween(firstNumber, secondNumber)
            : null
        default:
          return null
      }
    case 'containsText':
    case 'notContainsText':
    case 'beginsWith':
    case 'endsWith':
      return buildTextCondition(builder, rule, anchor, coveredCells)
    case 'containsBlanks':
      return builder.whenCellEmpty()
    case 'notContainsBlanks':
      return builder.whenCellNotEmpty()
    case 'containsErrors':
    case 'notContainsErrors':
      // Univer's calculate unit evaluates these operators but the facade
      // builder has no setter; build a placeholder text condition and
      // re-target the operator on the built rule (patchBuiltHighlightRule).
      return builder.whenTextContains('')
    case 'duplicateValues':
      return builder.setDuplicateValues()
    case 'uniqueValues':
      return builder.setUniqueValues()
    case 'aboveAverage': {
      const below = rule.aboveAverage === false
      if (!rule.stdDev) {
        const op = below ? 'lessThan' : 'greaterThan'
        const key = rule.equalAverage ? (`${op}OrEqual` as const) : op
        return builder.setAverage(CFNumberOperator[key])
      }
      const areas = rule.ranges
        .map(
          (range) =>
            `$${columnLetter(range.startColumn)}$${range.startRow + 1}:$${columnLetter(range.endColumn)}$${range.endRow + 1}`,
        )
        .join(',')
      const direction = below ? '<' : '>'
      const deviation = `${below ? '-' : '+'}${rule.stdDev}*STDEV.P(${areas})`
      return builder.whenFormulaSatisfied(
        `=AND(ISNUMBER(${anchor}),${anchor}${direction}${rule.equalAverage ? '=' : ''}AVERAGE(${areas})${deviation})`,
      )
    }
    case 'top10':
      return rule.rank === undefined
        ? null
        : builder.setRank({
            isBottom: rule.bottom,
            isPercent: rule.percent,
            value: rule.rank,
          })
    // Excel writes a date rule ("last week") with the formula that says the same
    case 'timePeriod':
    case 'expression':
      if (
        rule.ruleType === 'timePeriod' &&
        rule.operator &&
        coveredCells > CELLIS_FORMULA_CELL_LIMIT
      )
        return builder.whenDate(rule.operator as Parameters<typeof builder.whenDate>[0])
      return rule.formulas[0] ? builder.whenFormulaSatisfied(`=${rule.formulas[0]}`) : null
    default:
      return null
  }
}

/// Excel's text operators compare case-insensitively (containsText is
/// SEARCH-based), but Univer's evaluator is a raw indexOf — "SHORT" never
/// matches a containsText "Short" rule. Install the rule as a formula and
/// keep the cheaper native condition for huge ranges, where the case gap is
/// the lesser evil.
function buildTextCondition(
  builder: ReturnType<UniverWorksheet['newConditionalFormattingRule']>,
  rule: WorkbookRangeResult['conditionalRules'][number],
  anchor: string,
  coveredCells: number,
): CfHighlightBuilder | null {
  const text = rule.text
  // in the extension list the text is a formula, which the rule's own one has in it
  if (!text && rule.dxf && rule.formulas[0])
    return builder.whenFormulaSatisfied(`=${rule.formulas[0]}`)
  if (!text) return null
  if (coveredCells > 0 && coveredCells <= CELLIS_FORMULA_CELL_LIMIT) {
    const formula = synthesizeTextConditionFormula(rule.ruleType, text, anchor)
    if (formula) return builder.whenFormulaSatisfied(toCfFormula(formula))
  }
  switch (rule.ruleType) {
    case 'containsText':
      return builder.whenTextContains(text)
    case 'notContainsText':
      return builder.whenTextDoesNotContain(text)
    case 'beginsWith':
      return builder.whenTextStartsWith(text)
    case 'endsWith':
      return builder.whenTextEndsWith(text)
    default:
      return null
  }
}

function synthesizeTextConditionFormula(
  ruleType: string,
  text: string,
  anchor: string,
): string | null {
  const quoted = `"${text.replace(/"/g, '""')}"`
  switch (ruleType) {
    case 'containsText':
      return `NOT(ISERROR(SEARCH(${quoted},${anchor})))`
    case 'notContainsText':
      return `ISERROR(SEARCH(${quoted},${anchor}))`
    case 'beginsWith':
      return `LEFT(${anchor},LEN(${quoted}))=${quoted}`
    case 'endsWith':
      return `RIGHT(${anchor},LEN(${quoted}))=${quoted}`
    default:
      return null
  }
}

/// cellIs with a non-numeric operand: a quoted string or a cell reference /
/// expression, both installed as a formula rule so text compares the way
/// Excel does (case-insensitive: `"A"` highlights `a`). Univer's native text
/// rule is a strict `===`, so it is only the fallback for huge ranges where
/// a formula per cell is too expensive.
function buildCellIsNonNumeric(
  builder: ReturnType<UniverWorksheet['newConditionalFormattingRule']>,
  rule: WorkbookRangeResult['conditionalRules'][number],
  anchor: string,
  coveredCells = 0,
): CfHighlightBuilder | null {
  const first = rule.formulas[0]
  const second = rule.formulas[1]
  if (!first) return null
  const quoted = /^"([\s\S]*)"$/.exec(first)
  switch (rule.operator) {
    case 'equal':
      if (!quoted) return builder.whenFormulaSatisfied(`=${anchor}=(${first})`)
      return coveredCells > 0 && coveredCells <= CELLIS_FORMULA_CELL_LIMIT
        ? builder.whenFormulaSatisfied(`=${anchor}=${escapeCfWildcards(first)}`)
        : builder.whenTextEqualTo(quoted[1]!.replace(/""/g, '"'))
    case 'notEqual':
      return builder.whenFormulaSatisfied(`=${anchor}<>${wrapOperand(first)}`)
    case 'greaterThan':
      return builder.whenFormulaSatisfied(`=${anchor}>${wrapOperand(first)}`)
    case 'greaterThanOrEqual':
      return builder.whenFormulaSatisfied(`=${anchor}>=${wrapOperand(first)}`)
    case 'lessThan':
      return builder.whenFormulaSatisfied(`=${anchor}<${wrapOperand(first)}`)
    case 'lessThanOrEqual':
      return builder.whenFormulaSatisfied(`=${anchor}<=${wrapOperand(first)}`)
    case 'between':
      return second
        ? builder.whenFormulaSatisfied(
            `=AND(${anchor}>=${wrapOperand(first)},${anchor}<=${wrapOperand(second)})`,
          )
        : null
    case 'notBetween':
      return second
        ? builder.whenFormulaSatisfied(
            `=NOT(AND(${anchor}>=${wrapOperand(first)},${anchor}<=${wrapOperand(second)}))`,
          )
        : null
    default:
      return null
  }
}

/// Univer's `=` treats `*` / `?` in a string operand as wildcards; Excel's
/// does not, so they are `~`-escaped before the literal enters the formula.
function escapeCfWildcards(quotedOperand: string): string {
  return quotedOperand.replace(/[*?]/g, '~$&')
}

/// Quoted strings must stay verbatim; anything else gets parenthesized so
/// composite expressions keep their precedence inside the comparison.
function wrapOperand(operand: string): string {
  return /^"[\s\S]*"$/.test(operand) ? operand : `(${operand})`
}

function applyDxfFormat(
  highlight: CfHighlightBuilder,
  dxfStyles: readonly WorkbookCellStyle[],
  dxfIndex: number | undefined,
): CfHighlightBuilder {
  const dxf = dxfIndex === undefined ? undefined : dxfStyles[dxfIndex]
  if (!dxf) return highlight
  let styled = highlight
  if (dxf.fillColor) styled = styled.setBackground(dxf.fillColor)
  if (dxf.fontColor) styled = styled.setFontColor(dxf.fontColor)
  if (dxf.bold) styled = styled.setBold(true)
  if (dxf.italic) styled = styled.setItalic(true)
  if (dxf.underline) styled = styled.setUnderline(true)
  if (dxf.strikethrough) styled = styled.setStrikethrough(true)
  return styled
}
