// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  columnIndex,
  formatAddress,
  parseAddress,
  parseRange,
  rangeAddresses,
  rangeCellCount,
  type RangeBounds,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import { splitsPivot } from '@gladoffice/xlsx-gateway/glad/pivot-place'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import { regionLocale } from '@gladoffice/platform/region'
import { setSortLocale } from '@gladoffice/xlsx-gateway/glad/text-order'
import type { SheetVisual } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import type { ChangePlan, WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { workbookPackage, type WorkbookPackage } from './xlsx-package'
import { readWorkbook } from '@gladoffice/xlsx-gateway/glad/basic-workbook'
import type { CellEdit, SheetStructuralOps } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { SheetEditPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import type { StructuralOp } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import {
  copyTargetBounds,
  MAX_RANGE_OP_CELLS,
  expandToPrimitiveOps,
  isLayoutOp,
  layoutOpLabel,
  structuralOpLabel,
  workbookOperationSchema,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { tableMoveError, tableRowCopies } from '@gladoffice/sheets-core/table-edits'
import {
  sheetOpDiagnostic,
  toEngineSheetOp,
  type SheetOperation,
} from '@gladoffice/sheets-core/op-catalog'
import { closestOp } from '@gladoffice/platform/op-catalog'
import type { PathContext } from '../fs'
import { classifyOpError, RESEND } from '../op-errors'
import { CliError, EXIT, type ErrorHints, type ErrorReason } from '../result'
import { sheetNotFoundHints } from '../suggest'
import { clearsPivot, takePivot } from './xlsx-pivots'
import { computedValues, fileVisuals, type FileVisual } from './xlsx'
import { fileTables, findFileVisual, rowColumnOp, TABLE_OPS } from './xlsx-file-objects'
import {
  assertDuplicateSourceUntouched,
  assertPayloadsFollowShifts,
  BATCH_WORKBOOK,
  bindLinkTarget,
  bindPendingLinks,
  cellAfter,
  moveGiven,
  renamePendingReferences,
  REPLAYED_OPS,
  replayStructure,
  SHIFTING_OPS,
  resolveLinkTargets,
  shiftBounds,
  pendingFormatCopies,
  shiftsAfter,
  type BatchOp,
} from './xlsx-batch-order'
import { buildGatewayPayloads, GATEWAY_DSL_OPS, type GatewayPayloads } from './xlsx-gateway-ops'
import {
  payloadFileSheets,
  chartOverFormulas,
  expandConvertToValues,
  expandMerge,
  idByName_,
  lostByMove,
  mergePlans,
  type NormalizedOp,
  normalizeOp,
  resolveSort,
} from './xlsx-dsl-expand'
import { validateCopyRange } from '@gladoffice/xlsx-gateway/glad/copy-range'
import { growPlan, isGrown, isMoved, movePlan, isSorted, sortPlan } from './xlsx-sort'
import { expandSubtotal, expandTextToColumns } from './xlsx-dsl-headless'
import { valuesRead, withFormulaValues } from './xlsx-op-values'
import {
  readWorkbookMeta,
  pictureCovered,
  usedByPivots,
  diffCells,
  buildSheetPlan,
  patchToStyleEdit,
  mergeStyleEdits,
  describeError,
  enumGuess,
} from './xlsx-dsl-read'
export { patchToStyleEdit } from './xlsx-dsl-read'

export const OP_REJECTED: ErrorHints = {
  reason: 'op_rejected',
  suggestion: `fix the op against \`gladoffice guide sheets\`, ${RESEND}`,
}
export const VISUAL_OPS = new Set(['editChart', 'editShape', 'deleteVisual', 'setAltText'])

/** Pins a rejection to one op so a non-atomic `sheet apply` can drop that op and rerun the rest. */
export function pinned(
  index: number,
  op: string,
  message: string,
  reason?: ErrorReason,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  const failure = classifyOpError(index, op, message)
  if (reason) failure.code = reason
  return { failures: [failure], ...extra }
}
/** The closest op on the failure itself, as the other domains put it. */
export function withGuess(detail: Record<string, unknown>, guess: string | undefined) {
  const [failure] = detail.failures as Record<string, unknown>[]
  if (guess && failure) failure.did_you_mean = guess
  return detail
}
/** Names other spreadsheet APIs give our ops, for the suggestion only: their fields differ. */
const OP_HINTS: Record<string, string> = {
  setnumberformat: 'formatRange',
  setformat: 'formatRange',
  setfont: 'formatRange',
  setfill: 'formatRange',
  setborder: 'formatRange',
  setalignment: 'formatRange',
  setheading: 'applyCellStyle',
  setstyle: 'applyCellStyle',
  setvalue: 'setCell',
  setvalues: 'setRange',
  freezepanes: 'setFreeze',
  addvalidation: 'setDataValidation',
  addpivottable: 'addPivot',
}
export function closestSheetOp(op: string): string | undefined {
  const key = op.toLowerCase()
  return (
    (Object.hasOwn(OP_HINTS, key) ? OP_HINTS[key] : undefined) ?? closestOp(op, SUPPORTED_DSL_OPS)
  )
}
export function unknownOpSuggestion(op: string): string {
  const guess = closestSheetOp(op)
  return guess
    ? `did you mean "${guess}"? (\`gladoffice guide sheets\` lists every op), ${RESEND}`
    : `run \`gladoffice guide sheets\` for the op list, ${RESEND}`
}
const TWO_BATCHES: ErrorHints = {
  reason: 'op_rejected',
  suggestion: 'split the ops into two `sheet apply` calls',
}

/**
 * The sheets AI DSL, headless. The app validates and expands a batch with the
 * workbook DSL, runs it on Univer and saves through the gateway from Univer's
 * journal. Here the in-memory workbook adapter plays Univer's part: it
 * validates the batch, applies it to a snapshot read straight from the file,
 * and the difference between the snapshots becomes the gateway's edits. Ops
 * the adapter validates but cannot hold (links, filters, rules, visuals, tab
 * state) become the gateway's declarative payloads (xlsx-gateway-ops.ts).
 */
const ADAPTER_DSL_OPS = [
  'setCell',
  'setFormula',
  'setRange',
  'clearCell',
  'clearRange',
  'fillRange',
  'copyRange',
  'moveRange',
  'findReplace',
  'sortRange',
  'formatRange',
  'mergeCells',
  'unmergeCells',
  'setRowHeight',
  'setColWidth',
  'insertRows',
  'deleteRows',
  'insertCols',
  'deleteCols',
  'addSheet',
  'deleteSheet',
  'renameSheet',
  'convertToValues',
  'removeDuplicates',
  'applyCellStyle',
  // expand into the ops above (xlsx-dsl-headless.ts)
  'textToColumns',
  'subtotal',
  // the file's tables: whole rows and columns, and table edits of the save (xlsx-file-objects.ts)
  'addTableRow',
  'addTableColumn',
  'deleteTableRow',
  'deleteTableColumn',
  'deleteTable',
  // a clearRange, and the save takes the PivotTable out (xlsx-pivots.ts)
  'deletePivot',
] as const

export const SUPPORTED_DSL_OPS = [...ADAPTER_DSL_OPS, ...GATEWAY_DSL_OPS] as const

/** Gateway ops the adapter refuses to apply to its snapshot (validation still runs through plan()). */
const ADAPTER_SKIPS = new Set<string>(GATEWAY_DSL_OPS.filter((op) => op !== 'addChart'))
/** Ops that write values to other cells and leave behind what only the file's cell holds. */
const MOVES_VALUES = new Set([
  'sortRange',
  'moveRange',
  'copyRange',
  'fillRange',
  'removeDuplicates',
])
/** Ops that touch no cell address: they may ride in a structural batch. */
const TAB_ONLY = new Set([
  'renameSheet',
  'protectSheet',
  'protectWorkbook',
  'setTabColor',
  'setSheetHidden',
  'moveSheet',
  'addDefinedName',
  'deleteDefinedName',
  'setPageSetup',
  'setFreeze',
  'clearFilter',
  'reapplyFilter',
  'clearConditionalFormats',
  'editChart',
])
const SHEET_TAB = new Set(['renameSheet', 'setSheetHidden', 'moveSheet'])
/** Ops the save's sheet plan carries (buildSheetPlan). */
const SHEET_PLAN_OPS = new Set([...SHEET_TAB, 'addSheet', 'deleteSheet', 'duplicateSheet'])
/** Layout ops the gateway saves as row/column changes of their sheet. */
const ROW_COL = new Set([
  'mergeCells',
  'unmergeCells',
  'setRowHeight',
  'setColWidth',
  'setRowsHidden',
  'setColsHidden',
])
/** Ops without a worksheet of their own. */
export const NO_SHEET = new Set([
  'addSheet',
  'addDefinedName',
  'deleteDefinedName',
  'protectWorkbook',
])

const STRUCTURAL = new Set([...REPLAYED_OPS, 'duplicateSheet'])
/** Saved from their own addresses after the structural pass, so they must come after any shift of their sheet. */
const PAYLOAD_OPS = new Set(
  [...ADAPTER_SKIPS, 'addChart'].filter(
    (op) => !TAB_ONLY.has(op) && op !== 'duplicateSheet' && op !== 'addTable',
  ),
)
/** OOXML column widths are in characters of the default font; 7 px per character is Calibri 11. */
const PX_PER_CHAR = 7

export interface DslOutcome {
  /** every payload names sheets by their final names (the save renames first) */
  edits: CellEdit[]
  structuralOps: SheetStructuralOps[]
  sheetPlan?: SheetEditPlan
  gateway: GatewayPayloads
  plan: string[]
  warnings: string[]
  /** ops that ran and changed nothing, by their index in the batch */
  noops: { index: number; op: string; output: string }[]
}

export async function runWorkbookDsl(
  source: Buffer | WorkbookPackage,
  rawOps: unknown[],
  defaultSheet?: string,
  ctx?: PathContext,
  opts: { sourcePath?: string } = {},
): Promise<DslOutcome> {
  const visuals =
    opts.sourcePath && rawOps.some((op) => VISUAL_OPS.has((op as { op: string })?.op))
      ? await fileVisuals(opts.sourcePath)
      : new Map<string, FileVisual>()
  const charts = new Map(
    [...visuals.values()].flatMap((v) => (v.chart ? [[v.chart.chartPath, v.chart] as const] : [])),
  )
  // one opening of the package for the cells and the metadata (Codex review 15), checking
  // the CRC of only the entries it reads, as sheet check does (Codex review 16)
  const { source: entries } = Buffer.isBuffer(source) ? workbookPackage(source) : source
  const imported = await readWorkbook(entries)
  const meta = await readWorkbookMeta(entries)
  // readBasicWorkbook stops at cell values; the adapter's merge-overlap check needs the file's merges
  const snapshot: WorkbookSnapshot = {
    ...imported.snapshot,
    sheets: imported.snapshot.sheets.map((sheet) => {
      const merges = meta.merges.get(sheet.name)
      return merges?.length ? { ...sheet, merges } : sheet
    }),
  }
  const idByName = new Map(Object.entries(imported.sheetNamesById).map(([id, name]) => [name, id]))
  const names = [...idByName.keys()]
  if (defaultSheet !== undefined && !idByName.has(defaultSheet)) {
    throw new CliError(
      EXIT.usage,
      `sheet not found: ${defaultSheet}`,
      { sheets: names },
      sheetNotFoundHints(defaultSheet, names),
    )
  }
  const active =
    meta.activeSheet !== null && idByName.has(meta.activeSheet) ? meta.activeSheet : null
  const fallback = defaultSheet ?? active ?? snapshot.sheets[0]?.name
  const convertWarnings: string[] = []
  const frozen = new Map<string, unknown>()
  const adapter = new InMemoryWorkbookAdapter(snapshot, BATCH_WORKBOOK)
  const before = adapter.getSnapshot()
  // one plan per op, applied before the next is planned: sortRange / findReplace
  // expand against the workbook as the previous ops left it, not the file's snapshot,
  // and a sheet added or renamed by an earlier op is addressable by the ops after it
  const ops: NormalizedOp[] = []
  const plans: ChangePlan[] = []
  const formatChanges: { position: number; change: ChangePlan['formatChanges'][number] }[] = []
  const labels: string[] = []
  // charts over formulas without a stored result, built from the engine's (chartOverFormulas)
  const formulaCharts: SheetVisual[] = []
  let live = idByName
  const copies = new Map<object, ReturnType<typeof tableRowCopies>>()
  const tables = fileTables(meta.tables, idByName)
  const noops: DslOutcome['noops'] = []
  const pivotRemovals: ReturnType<typeof takePivot>['removed'][] = []
  const rejected = (index: number, op: string, err: unknown): never => {
    const message = describeError(err)
    throw new CliError(
      EXIT.usage,
      `ops[${index}] (${op}) rejected: ${message}`,
      pinned(index, op, message),
      OP_REJECTED,
    )
  }
  const movesCells = (op: NormalizedOp) => STRUCTURAL.has(op.op) || SHEET_TAB.has(op.op)
  for (const [index, raw] of rawOps.entries()) {
    // current tab names first, the file's names still accepted after a rename; the default
    // sheet is a name too, so it follows a sheet recreated under it
    const fallbackId = fallback ? (live.get(fallback) ?? idByName.get(fallback)) : undefined
    const normalized = normalizeOp(raw, index, new Map([...idByName, ...live]), fallbackId)
    if (VISUAL_OPS.has(normalized.op)) {
      const chart = normalized.op === 'editChart'
      const id = String(chart ? normalized.chartPath : normalized.visualId)
      const visual = findFileVisual(visuals, id)
      const sheet = normalized.sheetId ?? (defaultSheet ? fallbackId : undefined)
      const matches = (v: FileVisual) =>
        (!sheet || idByName.get(v.sheetName) === sheet) && (!chart || v.chart)
      if (!visual || !matches(visual)) {
        const known = [...visuals.values()].filter(matches).map((v) => v.id)
        const message = `no ${chart ? 'chart' : 'visual'} "${id}" here (ids: ${known.join(', ')})`
        throw new CliError(
          EXIT.usage,
          `ops[${index}] (${normalized.op}) rejected: ${message}`,
          pinned(index, normalized.op, message, 'target_not_found', { visuals: known }),
          {
            reason: 'target_not_found',
            suggestion: 'sheet read lists them under features.visuals and features.charts',
          },
        )
      }
      if (chart) normalized.chartPath = visual.chartPath
      normalized.sheetId = idByName.get(visual.sheetName)
    }
    const read = valuesRead(normalized)
    const valued = read
      ? await withFormulaValues(
          {
            before,
            current: adapter.getSnapshot(),
            moved: ops.some(movesCells),
            sourcePath: opts.sourcePath,
          },
          read.sheetId,
          [read.area],
          (message) => rejected(index, normalized.op, message),
        )
      : undefined
    const sheetName = imported.sheetNamesById[String(normalized.sheetId)] ?? ''
    if (normalized.op === 'subtotal' && meta.sheets.get(sheetName)?.feedsPivot)
      rejected(index, 'subtotal', 'a pivot reads this sheet and would count the totals as data')
    if (MOVES_VALUES.has(normalized.op)) {
      const own = String(normalized.sourceSheetId ?? normalized.sheetId)
      const state = meta.sheets.get(imported.sheetNamesById[own] ?? '')
      const shifts = shiftsAfter(ops as BatchOp[], -1, own)
      const go = cellAfter(ops, -1, own)
      const lost =
        state &&
        lostByMove(normalized, state, (area) => {
          // a sort takes only an area of one cell elsewhere
          if (rangeCellCount(area) > 1) return shiftBounds(area, shifts)
          const at = go(area.startRow, area.startColumn)
          return at && parseRange(formatAddress(at.row, at.column))
        })
      if (lost) rejected(index, normalized.op, lost)
    }
    if (normalized.op === 'sortRange') {
      const names = imported.sheetNamesById
      const current = adapter.getSnapshot()
      const sorted = {
        ...normalized,
        sheetId: String(normalized.sheetId),
        __sorted: await resolveSort(normalized, before, current, names, opts.sourcePath, meta, ops),
      }
      moveGiven(ops, sorted)
      const plan = tables.carry(sortPlan(current, sorted), sorted)
      const covered = pictureCovered(ops, plan)
      if (covered) rejected(index, normalized.op, covered)
      adapter.apply(plan)
      ops.push(sorted)
      plans.push(plan)
      const formulas = plan.cellChanges.some(({ after }) => after.formula)
      labels.push(
        `Sort ${String(normalized.range)} by ${String(normalized.byColumn)} (${String(normalized.order)})${formulas ? ', formulas moved with their rows' : ''}`,
      )
      continue
    }
    // convertToValues expands into several ops that all pin the caller's index
    let expanded: NormalizedOp[] = []
    const pivotNow = (area: RangeBounds) =>
      shiftBounds(area, shiftsAfter(ops, -1, normalized.sheetId))
    if (normalized.op === 'deletePivot') {
      try {
        const { removed, clear } = takePivot(normalized, sheetName, meta.sheets, pivotNow)
        pivotRemovals.push(removed)
        expanded = clear
        labels.push(`delete PivotTable "${removed.name}"`)
      } catch (err) {
        rejected(index, normalized.op, err)
      }
    } else if (TABLE_OPS.has(normalized.op)) {
      try {
        expanded = tables.expand(normalized, adapter.getSnapshot().sheets)
      } catch (err) {
        rejected(index, normalized.op, err)
      }
      if (normalized.op === 'deleteTable')
        labels.push(`delete table ${String(normalized.tableName)} (its cells stay)`)
    } else
      expanded =
        normalized.op === 'convertToValues'
          ? await expandConvertToValues(
              normalized,
              before,
              adapter.getSnapshot(),
              imported.sheetNamesById,
              opts.sourcePath,
              convertWarnings,
              frozen,
            )
          : normalized.op === 'textToColumns'
            ? expandTextToColumns(normalized, adapter.getSnapshot())
            : normalized.op === 'subtotal'
              ? expandSubtotal(normalized, valued ?? adapter.getSnapshot())
              : normalized.op === 'mergeCells'
                ? expandMerge(normalized, adapter.getSnapshot(), convertWarnings)
                : [normalized]
    // the filters of the save compare texts by it; a conversion running beside sets its own region
    setSortLocale(regionLocale())
    const labelsBefore = labels.length
    for (const op of expanded) {
      const held = clearsPivot(op, meta.sheets.get(sheetName)?.pivots, pivotNow)
      if (held) rejected(index, normalized.op, held)
      if (isGrown(op)) {
        const plan = growPlan(adapter.getSnapshot(), op)
        adapter.apply(plan)
        ops.push(op)
        plans.push(plan)
        continue
      }
      // A subtotal can insert rows too. Check each line where the earlier ones left the pivot.
      if (SHIFTING_OPS.has(op.op)) {
        const name = imported.sheetNamesById[String(op.sheetId)]!
        for (const pivot of meta.sheets.get(name)?.pivots ?? []) {
          const now = shiftBounds(pivot.range, shiftsAfter(ops, -1, op.sheetId))!
          const { axis, start, delta } = shiftsAfter([op], -1, op.sheetId)[0]!
          if (splitsPivot(now, axis, start, delta))
            rejected(
              index,
              normalized.op,
              `PivotTable "${pivot.name}" stands at ${areaText(now)}; no row or column goes in or out of it`,
            )
        }
      }
      if (op.op === 'deleteCols') {
        const lost = usedByPivots(meta, ops, op as BatchOp, imported.sheetNamesById, before)
        if (lost)
          rejected(
            index,
            normalized.op,
            `${lost}. Take the field out with editPivot first, or delete the PivotTable`,
          )
      }
      ops.push(op)
      const position = ops.length - 1
      bindLinkTarget(op as BatchOp, live, position)
      // the place in the batch is ours: a strict schema of the engine would refuse it
      const { __index: _index, ...engineFields } = op
      const engineOp = toEngineSheetOp(engineFields)
      // the adapter's plan() rehearses every op on its snapshot, which has nowhere
      // to keep links, rules or visuals: gateway ops are validated by schema only
      if (ADAPTER_SKIPS.has(op.op)) {
        const parsed = workbookOperationSchema.safeParse(engineOp)
        if (!parsed.success) {
          const guess = enumGuess(parsed.error, engineOp)
          const message = describeError(parsed.error) + (guess ? ` (did you mean "${guess}"?)` : '')
          throw new CliError(
            EXIT.usage,
            `ops[${index}] (${op.op}) rejected: ${message}`,
            withGuess(pinned(index, op.op, message), guess),
            OP_REJECTED,
          )
        }
        const typed = parsed.data
        if (typed.op === 'add_table') tables.add(typed, op)
        const { op: engineName, ...fields } = typed
        Object.assign(op, fields)
        // the checks the schema cannot express (pivot layout, rule thresholds)
        if (
          engineName === 'add_pivot' ||
          engineName === 'add_conditional_format' ||
          engineName === 'edit_chart'
        ) {
          try {
            expandToPrimitiveOps([typed])
          } catch (err) {
            throw new CliError(
              EXIT.usage,
              `ops[${index}] (${op.op}) rejected: ${describeError(err)}`,
              undefined,
              OP_REJECTED,
            )
          }
        }
        let label = isLayoutOp(typed) ? layoutOpLabel(typed) : structuralOpLabel(typed as never)
        // the gateway's label leaves data labels out
        if (typed.op === 'edit_chart' && typed.dataLabels !== undefined) {
          label += `${label.endsWith(': ') ? '' : ', '}data labels ${typed.dataLabels}`
        }
        const sheetId = 'sheetId' in typed ? typed.sheetId : undefined
        labels.push(sheetId ? label.replaceAll(sheetId, () => idByName_(live, sheetId)) : label)
        continue
      }
      const { data } = workbookOperationSchema.safeParse(engineOp)
      if (data?.op === 'move_range') {
        const error = tableMoveError(data, tables.on, tables.added, [
          ...meta.tableNames,
          ...meta.definedNames.map((n) => n.name),
        ])
        if (error) rejected(index, op.op, error)
      }
      if (data?.op === 'add_chart') {
        const visual = await chartOverFormulas(
          data,
          `demo-chart-${data.sheetId}-f${formulaCharts.length + 1}`,
          before,
          adapter.getSnapshot(),
          ops.some(movesCells),
          opts.sourcePath,
          (message) => rejected(index, op.op, message),
        )
        if (visual) {
          formulaCharts.push(visual)
          labels.push(layoutOpLabel(data))
          continue
        }
      }
      let plan: ChangePlan
      try {
        // planned over the formulas' values, applied to the workbook that holds the formulas
        const planner =
          valued && op === normalized
            ? new InMemoryWorkbookAdapter(valued, BATCH_WORKBOOK)
            : adapter
        if (data?.op === 'move_range') {
          validateCopyRange(data, MAX_RANGE_OP_CELLS)
          const moved = Object.assign(op, {
            sheetId: data.sheetId,
            __move: {
              kind: 'move-range' as const,
              from: parseRange(data.source),
              to: copyTargetBounds(data),
            },
          })
          plan = movePlan(adapter.getSnapshot(), moved)
        } else
          plan = planner.plan({
            dslVersion: 1,
            transactionId: `gladoffice-${Date.now()}-${position}`,
            baseRevision: adapter.revision,
            summary: 'gladoffice sheet apply',
            operations: [engineOp],
          })
      } catch (err) {
        const message = describeError(err)
        throw new CliError(
          EXIT.usage,
          `ops[${index}] (${op.op}) rejected: ${message}`,
          pinned(index, op.op, message),
          OP_REJECTED,
        )
      }
      if (data?.op === 'copy_range' || data?.op === 'move_range' || data?.op === 'fill_range')
        plan = tables.carry(plan, data)
      if (data?.op === 'insert_rows') {
        const { sheetId, row, count } = data
        const at = row - 1
        const cells = adapter.getSnapshot().sheets.find((s) => s.id === sheetId)!.cells
        const rows = tables.on(sheetId).flatMap((table) => {
          const { area, headers } = table
          if (at <= area.startRow || at > area.endRow) return []
          if (op === normalized)
            for (const fill of tables.calculatedFills(table, cells, { index: at, count }))
              expanded.push({ ...fill, sheetId, __index: index })
          return tableRowCopies(area, Math.max(at - 1, area.startRow + headers), at, count)
        })
        copies.set(plan.structuralChanges[0]!.op, rows)
      }
      if (op.op === 'findReplace' && !plan.cellChanges.length && !plan.structuralChanges.length)
        noops.push({
          index,
          op: op.op,
          output: `0 replaced: no text in ${String(op.range)} holds "${String(op.find)}", or it already reads "${String(op.replace)}" (formulas and numbers are not searched)`,
        })
      const covered = pictureCovered(ops, plan)
      if (covered) rejected(index, op.op, covered)
      try {
        adapter.apply(plan)
      } catch (err) {
        const message = describeError(err)
        throw new CliError(
          EXIT.usage,
          `ops[${index}] (${op.op}) rejected: ${message}`,
          pinned(index, op.op, message),
          OP_REJECTED,
        )
      }
      if (data?.op === 'copy_range' && !data.filterColumn && (data.paste ?? 'all') === 'all')
        plan = {
          ...plan,
          structuralChanges: [...plan.structuralChanges, { op: data, label: 'Copy rules' }],
        }
      plans.push(plan)
      try {
        tables.observe(op, op.sheetId as string | undefined, plan.structuralChanges)
      } catch (err) {
        rejected(index, op.op, err)
      }
      for (const rename of plan.sheetRenames) {
        renamePendingReferences(ops as BatchOp[], rename.before, rename.after)
      }
      formatChanges.push(...plan.formatChanges.map((change) => ({ position, change })))
      labels.push(
        ...plan.structuralChanges.map((c) => c.label),
        ...plan.formatChanges.map((c) => c.label),
        ...plan.sheetRenames.map((r) => `rename sheet ${r.before} → ${r.after}`),
        ...(plan.cellChanges.length ? [`${plan.cellChanges.length} cell change(s)`] : []),
      )
      if (plan.structuralChanges.length || plan.sheetRenames.length) {
        live = new Map(adapter.getSnapshot().sheets.map((s) => [s.name, s.id]))
        bindPendingLinks(ops as BatchOp[], live, position)
      }
    }
    // the cells a merge clears are its warning, not steps of the plan
    if (normalized.op === 'mergeCells') labels.splice(labelsBefore + 1)
  }
  const plan = mergePlans(plans)
  const built = adapter.getSnapshot()
  const after = {
    ...built,
    sheets: built.sheets.map((s) => {
      const added = formulaCharts.filter((v) => v.sheetId === s.id)
      return added.length ? { ...s, visuals: [...(s.visuals ?? []), ...added] } : s
    }),
  }
  // the writer renames first (phase 1) and then addresses every sheet by its final name;
  // a sheet the batch deletes keeps its file name
  const beforeNames = new Map(before.sheets.map((s) => [s.id, s.name]))
  const namesById = new Map(after.sheets.map((s) => [s.id, s.name]))
  const sheetNameOf = (op: BatchOp) =>
    namesById.get(op.sheetId as string) ??
    beforeNames.get(op.sheetId as string) ??
    String(op.sheetId)
  // per changed sheet: one added and renamed is only an addition, rename chains collapse
  const sheetRenames = after.sheets.flatMap((s) => {
    const was = beforeNames.get(s.id)
    return was !== undefined && was !== s.name ? [{ sheetName: was, newName: s.name }] : []
  })
  // everything addressed to a sheet that a later deleteSheet removes is dropped: the
  // cell diff never sees the sheet, and a payload or format naming it would fail the save
  // deleteSheet names its own target; duplicateSheet names the source it copies from the file
  const onDeletedSheet = (op: BatchOp) =>
    typeof op.sheetId === 'string' &&
    !namesById.has(op.sheetId) &&
    op.op !== 'deleteSheet' &&
    op.op !== 'duplicateSheet'
  const deletedSheetWarnings = ops.flatMap((op) =>
    onDeletedSheet(op)
      ? [
          `ops[${op.__index}] (${op.op}) dropped: sheet ${sheetNameOf(op)} is deleted later in the batch`,
        ]
      : [],
  )

  // the writer refuses name edits next to sheet or row/column changes (sheet indexes move)
  const nameOps = ops.filter((op) => op.op === 'addDefinedName' || op.op === 'deleteDefinedName')
  const sheetOps = ops.filter(
    (op) => STRUCTURAL.has(op.op) || SHEET_TAB.has(op.op) || ROW_COL.has(op.op),
  )
  if (nameOps.length && sheetOps.length) {
    throw new CliError(
      EXIT.usage,
      `ops rejected: defined-name ops cannot share a batch with sheet or row/column ops (${[...new Set(sheetOps.map((o) => o.op))].join(', ')}); run them as two batches`,
      undefined,
      TWO_BATCHES,
    )
  }
  // and a new table next to moved lines or merges on its own sheet; a size moves no cell
  for (const table of ops.filter((op) => op.op === 'addTable')) {
    const clash = ops.find(
      (op) =>
        op !== table &&
        tables.rowsFor.get(op) !== table &&
        (STRUCTURAL.has(op.op) || op.op === 'mergeCells' || op.op === 'unmergeCells') &&
        (op.sheetId === undefined || op.sheetId === table.sheetId),
    )
    if (clash) {
      throw new CliError(
        EXIT.usage,
        `ops rejected: addTable cannot share a batch with row/column or merge ops on the same sheet (${clash.op}); run them as two batches`,
        undefined,
        TWO_BATCHES,
      )
    }
  }
  // a ranged clear names the rules it removes by their final addresses
  const rangedClear = (op: { op: string; range?: unknown }) =>
    op.op === 'clearConditionalFormats' && op.range !== undefined
  assertPayloadsFollowShifts(ops, (op) => PAYLOAD_OPS.has(op.op) || rangedClear(op), sheetNameOf)
  assertDuplicateSourceUntouched(
    ops,
    (op) => (!STRUCTURAL.has(op.op) && !TAB_ONLY.has(op.op)) || rangedClear(op),
    sheetNameOf,
  )

  const edits = new Map<string, CellEdit>()
  const key = (e: CellEdit) => `${e.sheetName}|${e.row}|${e.column}`
  // the gateway replays row/column and sheet ops before it writes cells, so the
  // edits are diffed against that replayed state and carry post-shift addresses
  // (renames too: the formulas they rewrite in the file are the save's rename pass, not edits)
  const base = ops.some(
    (op) => REPLAYED_OPS.has(op.op) || op.op === 'renameSheet' || isSorted(op) || isMoved(op),
  )
    ? replayStructure(before, ops)
    : before
  for (const e of diffCells(base, after, namesById)) edits.set(key(e), e)
  const copyFormats = pendingFormatCopies(ops as BatchOp[], edits, (id) => namesById.get(id))
  for (const { position, change } of formatChanges) {
    copyFormats(position)
    if (!namesById.has(change.sheetId)) continue
    const sheetName = namesById.get(change.sheetId) ?? change.sheetId
    // the range is whole up to the next sort, then each cell goes by itself
    const sort = ops.findIndex((op, at) => at > position && isSorted(op))
    const until = sort < 0 ? ops.length : sort
    const shifts = shiftsAfter(ops.slice(0, until), position, change.sheetId)
    const drawn = parseRange(change.range)
    const bounds = shiftBounds(drawn, shifts)
    if (!bounds) continue
    // the edges of the range as the op drew them: a deleted one takes its line along
    const edge = (line: Partial<typeof drawn>) => shiftBounds({ ...drawn, ...line }, shifts)
    const top = edge({ endRow: drawn.startRow })?.startRow
    const bottom = edge({ startRow: drawn.endRow })?.endRow
    const left = edge({ endColumn: drawn.startColumn })?.startColumn
    const right = edge({ startColumn: drawn.endColumn })?.endColumn
    const go = cellAfter(ops, until - 1, change.sheetId)
    const borderType = change.format.border?.type
    const edgesOnly = borderType !== undefined && borderType !== 'all' && borderType !== 'none'
    const whole = patchToStyleEdit(change.format)
    for (const address of rangeAddresses(bounds)) {
      const from = parseAddress(address)
      const at = go(from.row, from.column)
      if (!at) continue
      const { row, column } = at
      const style = edgesOnly
        ? patchToStyleEdit(change.format, {
            Top: from.row === top,
            Bottom: from.row === bottom,
            Left: from.column === left,
            Right: from.column === right,
          })
        : whole
      const k = `${sheetName}|${row}|${column}`
      const existing = edits.get(k)
      // an outline or one side leaves the cells inside the range alone
      if (!existing && Object.keys(style).length === 0) continue
      edits.set(
        k,
        existing
          ? { ...existing, style: mergeStyleEdits(existing.style ?? {}, style) }
          : { sheetName, row, column, writeValue: false, cell: { value: null }, style },
      )
    }
  }
  copyFormats(ops.length)

  // in the order of the batch: a move to another sheet comes before or after what that one does
  const structuralOps: { sheetName: string; ops: StructuralOp[] }[] = []
  const push = (sheetName: string, op: StructuralOp) => {
    const last = structuralOps.at(-1)
    if (last?.sheetName === sheetName) last.ops.push(op)
    else structuralOps.push({ sheetName, ops: [op] })
  }
  for (const { op } of plan.structuralChanges) {
    if ('sheetId' in op && typeof op.sheetId === 'string' && !namesById.has(op.sheetId)) continue
    const sheetName =
      'sheetId' in op && typeof op.sheetId === 'string'
        ? (namesById.get(op.sheetId) ?? imported.sheetNamesById[op.sheetId] ?? op.sheetId)
        : ''
    if (isMoved(op)) {
      const source = namesById.get(op.sourceSheetId ?? op.sheetId)!
      push(
        source,
        source === sheetName ? op.__move : { ...op.__move, toSheet: sheetName, strict: true },
      )
      continue
    }
    if (isGrown(op)) {
      push(sheetName, op.__grow)
      continue
    }
    if (isSorted(op)) {
      push(sheetName, op.__sorted)
      continue
    }
    const rowColumn = rowColumnOp(op)
    if (rowColumn) {
      push(sheetName, rowColumn)
      for (const copy of copies.get(op) ?? [])
        push(sheetName, { kind: 'copy-rules', ...copy, toSheet: sheetName })
      continue
    }
    switch (op.op) {
      case 'copy_range':
        push(
          namesById.get(op.sourceSheetId ?? op.sheetId) ??
            beforeNames.get(op.sourceSheetId ?? op.sheetId)!,
          {
            kind: 'copy-rules',
            from: parseRange(op.source),
            to: copyTargetBounds(op),
            toSheet: sheetName,
            transpose: !!op.transpose,
          },
        )
        break
      case 'merge_cells':
        push(sheetName, { kind: 'merge-cells', range: parseRange(op.range) })
        break
      case 'unmerge_cells':
        push(sheetName, { kind: 'unmerge-cells', range: parseRange(op.range) })
        break
      case 'set_row_height':
        push(sheetName, {
          kind: 'set-row-size',
          start: op.row - 1,
          end: op.row - 1 + op.count - 1,
          size: op.heightPoints,
        })
        break
      case 'set_col_width': {
        const start = columnIndex(op.column)
        push(sheetName, {
          kind: 'set-col-size',
          start,
          end: start + op.count - 1,
          size: Math.max(Math.round((op.widthPx / PX_PER_CHAR) * 256) / 256, 1 / 256),
        })
        break
      }
      default:
        // sheet ops land in the sheet plan below; range-level content ops are
        // already covered by the cell diff
        break
    }
  }

  resolveLinkTargets(ops as BatchOp[], namesById)
  const tableEdits = tables.edits(namesById)
  const sheets = payloadFileSheets(
    meta,
    snapshot,
    tableEdits.flatMap((edit) => (edit.remove ? edit.name : [])),
    (sheet, row) => push(sheet, { kind: 'set-rows-hidden', start: row, end: row, hidden: false }),
    ops,
    namesById,
    beforeNames,
  )
  const gateway = await buildGatewayPayloads({
    ops: (ops as unknown as (SheetOperation & { __index: number })[]).filter(
      (op) => !onDeletedSheet(op as unknown as BatchOp),
    ),
    // duplicateSheet may copy a sheet the batch then deletes: only that source keeps its
    // file name, and after the live sheets so reverse lookups by name find those first
    namesById: new Map([
      ...namesById,
      ...ops.flatMap((op): [string, string][] =>
        op.op === 'duplicateSheet' &&
        typeof op.sheetId === 'string' &&
        !namesById.has(op.sheetId) &&
        beforeNames.has(op.sheetId)
          ? [[op.sheetId, beforeNames.get(op.sheetId)!]]
          : [],
      ),
    ]),
    before: snapshot,
    after,
    file: { ...meta, sheets },
    charts,
    visuals,
    tableEdits,
    ctx,
    sourcePath: opts.sourcePath,
    ...(opts.sourcePath === undefined
      ? {}
      : { computed: (sheet, bounds) => computedValues(opts.sourcePath!, sheet, bounds) }),
    withValues: (sheetId, areas, reject) =>
      withFormulaValues(
        { before, current: after, moved: ops.some(movesCells), sourcePath: opts.sourcePath },
        sheetId,
        areas,
        reject,
        true,
      ),
  })
  // a sheet the batch deletes takes its PivotTables along
  gateway.pivotRemovals = pivotRemovals.flatMap(({ sheetId, name }) =>
    namesById.has(sheetId) ? [{ sheetName: namesById.get(sheetId)!, name }] : [],
  )
  for (const { sheetName, ops: hiddenOps } of gateway.hiddenOps) {
    for (const op of hiddenOps) push(sheetName, op)
  }
  for (const { sheetName, row, column, value, ...format } of gateway.bakedCells) {
    edits.set(`${sheetName}|${row}|${column}`, {
      sheetName,
      row,
      column,
      writeValue: true,
      cell: { value },
      ...(Object.keys(format).length > 0 ? { style: patchToStyleEdit(format) } : {}),
    })
  }

  const sheetPlan = buildSheetPlan(before, after, sheetRenames, gateway.tabs, meta.order)
  // the writer pins a new pivot's coordinates on both its sheets: nothing may move them in the same
  // save; sizes, merges, hiding and panes move no cell
  const pivot = ops.find((op) => op.op === 'addPivot')
  if (pivot && gateway.pivotAdditions.length) {
    const pivotSheets = new Set(
      gateway.pivotAdditions.flatMap((p) => [p.sheetName, p.sourceSheetName]),
    )
    const mover =
      sheetPlan !== undefined
        ? ops.find((op) => SHEET_PLAN_OPS.has(op.op))
        : ops.find((op) => SHIFTING_OPS.has(op.op) && pivotSheets.has(sheetNameOf(op as BatchOp)))
    if (mover || sheetPlan !== undefined) {
      const what = !mover
        ? 'sheet ops'
        : sheetPlan === undefined
          ? `ops[${mover.__index}] (${mover.op}), which moves cells on ${sheetNameOf(mover as BatchOp)}`
          : `ops[${mover.__index}] (${mover.op}), which changes the sheets`
      throw new CliError(
        EXIT.usage,
        `ops rejected: addPivot (ops[${pivot.__index}]) cannot share a batch with ${what}; run them as two batches`,
        undefined,
        TWO_BATCHES,
      )
    }
  }
  return {
    edits: [...edits.values()],
    structuralOps,
    ...(sheetPlan ? { sheetPlan } : {}),
    gateway,
    plan: labels,
    noops,
    warnings: [
      ...deletedSheetWarnings,
      ...convertWarnings,
      ...tables.warnings(built.sheets),
      ...plan.warnings.map(sheetOpDiagnostic),
      ...gateway.warnings,
    ],
  }
}
