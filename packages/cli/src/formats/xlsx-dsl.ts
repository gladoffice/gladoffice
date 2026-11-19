// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  columnIndex,
  parseAddress,
  parseRange,
  rangeAddresses,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import type { ChangePlan, WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import {
  readBasicWorkbook,
  type CellEdit,
  type SheetStructuralOps,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { SheetEditPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import type { StructuralOp } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import {
  expandToPrimitiveOps,
  isLayoutOp,
  layoutOpLabel,
  structuralOpLabel,
  workbookOperationSchema,
  type WorkbookOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { PathContext } from '../fs'
import { classifyOpError } from '../op-errors'
import { CliError, EXIT, type ErrorHints, type ErrorReason } from '../result'
import { didYouMean, sheetNotFoundHints } from '../suggest'
import { chartPathsById, computedValues } from './xlsx'
import {
  assertDuplicateSourceUntouched,
  assertPayloadsFollowShifts,
  REPLAYED_OPS,
  replayStructure,
  shiftBounds,
  shiftsAfter,
  type BatchOp,
} from './xlsx-batch-order'
import { buildGatewayPayloads, GATEWAY_DSL_OPS, type GatewayPayloads } from './xlsx-gateway-ops'
import {
  payloadFileSheets,
  expandConvertToValues,
  expandFormulaSort,
  idByName_,
  mergePlans,
  type NormalizedOp,
  normalizeOp,
} from './xlsx-dsl-expand'
import { expandSubtotal, expandTextToColumns } from './xlsx-dsl-headless'
import {
  readWorkbookMeta,
  diffCells,
  buildSheetPlan,
  patchToStyleEdit,
  mergeStyleEdits,
  describeError,
} from './xlsx-dsl-read'
export { patchToStyleEdit } from './xlsx-dsl-read'

export const OP_REJECTED: ErrorHints = {
  reason: 'op_rejected',
  suggestion: 'fix the op against `gladoffice guide sheets`, then resend the whole batch',
}
/**
 * edit_chart takes the chart id sheet read lists (visual-1) as well as the chart's part
 * (xl/charts/chart1.xml): ids are turned into parts before the ops are checked.
 */
async function resolveChartIds(
  rawOps: unknown[],
  sourcePath: string | undefined,
): Promise<unknown[]> {
  const byId = (op: unknown): op is { op: 'edit_chart'; chartPath: string } =>
    !!op &&
    typeof op === 'object' &&
    (op as { op?: unknown }).op === 'edit_chart' &&
    typeof (op as { chartPath?: unknown }).chartPath === 'string' &&
    /^visual-\d+$/.test((op as { chartPath: string }).chartPath)
  if (!rawOps.some(byId)) return rawOps
  const paths = sourcePath ? await chartPathsById(sourcePath) : new Map<string, string>()
  return rawOps.map((op, index) => {
    if (!byId(op)) return op
    const path = paths.get(op.chartPath)
    if (path) return { ...op, chartPath: path }
    const known = [...paths.keys()]
    const message = `no chart "${op.chartPath}" in the file${known.length ? ` (charts: ${known.join(', ')})` : ''}`
    throw new CliError(
      EXIT.usage,
      `ops[${index}] (edit_chart) rejected: ${message}`,
      pinned(index, 'edit_chart', message, 'target_not_found', { charts: known }),
      {
        reason: 'target_not_found',
        suggestion: 'sheet read lists the charts under features.charts',
      },
    )
  })
}

/** Pins a rejection to one op so a non-atomic `sheet apply` can drop that op and rerun the rest. */
export function pinned(
  index: number,
  op: string,
  message: string,
  reason?: ErrorReason,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  const failure = classifyOpError(index, op, message)
  if (reason) failure.reason = reason
  return { failures: [failure], ...extra }
}
/** The closest op on the failure itself, as the other domains put it. */
export function withGuess(detail: Record<string, unknown>, guess: string | undefined) {
  const [failure] = detail.failures as Record<string, unknown>[]
  if (guess && failure) failure.did_you_mean = guess
  return detail
}
export function unknownOpSuggestion(op: string): string {
  const guess = didYouMean(op, SUPPORTED_DSL_OPS)
  return guess
    ? `did you mean "${guess}"? (\`gladoffice guide sheets\` lists every op), then resend the whole batch`
    : 'run `gladoffice guide sheets` for the op list, then resend the whole batch'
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
  'set_cell',
  'set_formula',
  'set_range',
  'clear_cell',
  'clear_range',
  'fill_range',
  'copy_range',
  'find_replace',
  'sort_range',
  'format_range',
  'merge_cells',
  'unmerge_cells',
  'set_row_height',
  'set_col_width',
  'insert_rows',
  'delete_rows',
  'insert_cols',
  'delete_cols',
  'add_sheet',
  'delete_sheet',
  'rename_sheet',
  'convert_to_values',
  'remove_duplicates',
  'apply_cell_style',
  // expand into the ops above (xlsx-dsl-headless.ts)
  'text_to_columns',
  'subtotal',
] as const

export const SUPPORTED_DSL_OPS = [...ADAPTER_DSL_OPS, ...GATEWAY_DSL_OPS] as const

/** Gateway ops the adapter refuses to apply to its snapshot (validation still runs through plan()). */
const ADAPTER_SKIPS = new Set<string>(GATEWAY_DSL_OPS.filter((op) => op !== 'add_chart'))
/** Ops that touch no cell address: they may ride in a structural batch. */
const TAB_ONLY = new Set([
  'rename_sheet',
  'protect_sheet',
  'protect_workbook',
  'set_tab_color',
  'set_sheet_hidden',
  'move_sheet',
  'add_defined_name',
  'delete_defined_name',
  'set_page_setup',
  'set_freeze',
  'clear_filter',
  'clear_conditional_formats',
  'edit_chart',
])
const SHEET_TAB = new Set(['rename_sheet', 'set_sheet_hidden', 'move_sheet'])
/** Layout ops the gateway saves as row/column changes of their sheet. */
const ROW_COL = new Set([
  'merge_cells',
  'unmerge_cells',
  'set_row_height',
  'set_col_width',
  'set_rows_hidden',
  'set_cols_hidden',
])
/** Ops without a worksheet of their own. */
export const NO_SHEET = new Set([
  'add_sheet',
  'add_defined_name',
  'delete_defined_name',
  'edit_chart',
  'protect_workbook',
])

const STRUCTURAL = new Set([...REPLAYED_OPS, 'duplicate_sheet'])
/** Saved from their own addresses after the structural pass, so they must come after any shift of their sheet. */
const PAYLOAD_OPS = new Set(
  [...ADAPTER_SKIPS, 'add_chart'].filter(
    (op) => !TAB_ONLY.has(op) && op !== 'duplicate_sheet' && op !== 'add_table',
  ),
)
/** OOXML column widths are in characters of the default font; 7 px per character is Calibri 11. */
const PX_PER_CHAR = 7

export interface DslOutcome {
  edits: CellEdit[]
  /** original sheet name → new name, for callers that touch the written file afterwards */
  renames: Record<string, string>
  structuralOps: SheetStructuralOps[]
  sheetPlan?: SheetEditPlan
  gateway: GatewayPayloads
  plan: string[]
  warnings: string[]
}

export async function runWorkbookDsl(
  source: Buffer,
  rawOps: unknown[],
  defaultSheet?: string,
  ctx?: PathContext,
  opts: { sourcePath?: string } = {},
): Promise<DslOutcome> {
  rawOps = await resolveChartIds(rawOps, opts.sourcePath)
  const imported = await readBasicWorkbook(source)
  const meta = await readWorkbookMeta(source)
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
  const adapter = new InMemoryWorkbookAdapter(snapshot)
  const before = adapter.getSnapshot()
  // one plan per op, applied before the next is planned: sort_range / find_replace
  // expand against the workbook as the previous ops left it, not the file's snapshot,
  // and a sheet added or renamed by an earlier op is addressable by the ops after it
  const ops: NormalizedOp[] = []
  const plans: ChangePlan[] = []
  const formatChanges: { position: number; change: ChangePlan['formatChanges'][number] }[] = []
  const labels: string[] = []
  let live = idByName
  for (const [index, raw] of rawOps.entries()) {
    // current tab names first, the file's names still accepted after a rename; the default
    // sheet is a name too, so it follows a sheet recreated under it
    const fallbackId = fallback ? (live.get(fallback) ?? idByName.get(fallback)) : undefined
    const normalized = normalizeOp(raw, index, new Map([...idByName, ...live]), fallbackId)
    // convert_to_values expands into several ops that all pin the caller's index
    const expanded =
      normalized.op === 'sort_range'
        ? await expandFormulaSort(
            normalized,
            before,
            adapter.getSnapshot(),
            imported.sheetNamesById,
            opts.sourcePath,
          )
        : normalized.op === 'convert_to_values'
          ? await expandConvertToValues(
              normalized,
              before,
              adapter.getSnapshot(),
              imported.sheetNamesById,
              opts.sourcePath,
              convertWarnings,
              frozen,
            )
          : normalized.op === 'text_to_columns'
            ? expandTextToColumns(normalized, adapter.getSnapshot())
            : normalized.op === 'subtotal'
              ? expandSubtotal(normalized, adapter.getSnapshot())
              : [normalized]
    const labelsBefore = labels.length
    for (const op of expanded) {
      ops.push(op)
      const position = ops.length - 1
      // the adapter's plan() rehearses every op on its snapshot, which has nowhere
      // to keep links, rules or visuals: gateway ops are validated by schema only
      if (ADAPTER_SKIPS.has(op.op)) {
        const parsed = workbookOperationSchema.safeParse(op)
        if (!parsed.success) {
          const message = describeError(parsed.error)
          throw new CliError(
            EXIT.usage,
            `ops[${index}] (${op.op}) rejected: ${message}`,
            pinned(index, op.op, message),
            OP_REJECTED,
          )
        }
        Object.assign(op, parsed.data)
        const typed = parsed.data
        // the checks the schema cannot express (pivot layout, rule thresholds)
        if (
          typed.op === 'add_pivot' ||
          typed.op === 'add_conditional_format' ||
          typed.op === 'edit_chart'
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
        labels.push(sheetId ? label.replaceAll(sheetId, idByName_(live, sheetId)) : label)
        continue
      }
      let plan: ChangePlan
      try {
        plan = adapter.plan({
          dslVersion: 1,
          transactionId: `gladoffice-${Date.now()}-${position}`,
          baseRevision: adapter.getSnapshot().revision,
          summary: 'gladoffice sheet apply',
          operations: [op],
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
      plans.push(plan)
      formatChanges.push(...plan.formatChanges.map((change) => ({ position, change })))
      labels.push(
        ...plan.structuralChanges.map((c) => c.label),
        ...plan.formatChanges.map((c) => c.label),
        ...plan.sheetRenames.map((r) => `rename sheet ${r.before} → ${r.after}`),
        ...(plan.cellChanges.length ? [`${plan.cellChanges.length} cell change(s)`] : []),
      )
      if (plan.structuralChanges.length || plan.sheetRenames.length) {
        live = new Map(adapter.getSnapshot().sheets.map((s) => [s.name, s.id]))
      }
    }
    // a sort expanded into cell writes is still one sort in the plan
    if (normalized.op === 'sort_range' && expanded[0] !== normalized) {
      labels.splice(
        labelsBefore,
        labels.length - labelsBefore,
        `Sort ${String(normalized.range)} by ${String(normalized.byColumn)} (${String(normalized.order)}), formulas moved with their rows`,
      )
    }
  }
  const plan = mergePlans(plans)
  const after = adapter.getSnapshot()
  // the gateway addresses sheets by the names in the file; renames ride the sheet plan
  const beforeNames = new Map(before.sheets.map((s) => [s.id, s.name]))
  const namesById = new Map(after.sheets.map((s) => [s.id, beforeNames.get(s.id) ?? s.name]))
  const sheetNameOf = (op: BatchOp) =>
    namesById.get(op.sheetId as string) ??
    beforeNames.get(op.sheetId as string) ??
    String(op.sheetId)
  // per changed sheet: one added and renamed is only an addition, rename chains collapse
  const sheetRenames = after.sheets.flatMap((s) => {
    const was = beforeNames.get(s.id)
    return was !== undefined && was !== s.name ? [{ sheetName: was, newName: s.name }] : []
  })
  // the writer keys sheet writes by file name: an add_sheet taking one would receive both
  const idsByName = new Map<string, string[]>()
  for (const [id, n] of namesById) idsByName.set(n, [...(idsByName.get(n) ?? []), id])
  for (const [n, ids] of idsByName) {
    if (ids.length < 2) continue
    const hit = ops.find((op) => ids.includes(op.sheetId as string) && op.op !== 'rename_sheet')
    if (!hit) continue
    const renamedTo = sheetRenames.find((r) => r.sheetName === n)?.newName
    throw new CliError(
      EXIT.usage,
      `ops rejected: add_sheet "${n}" reuses the file name of the sheet renamed to "${renamedTo}" while ops[${hit.__index}] (${hit.op}) addresses one of them; run them as two batches`,
      undefined,
      TWO_BATCHES,
    )
  }
  // everything addressed to a sheet that a later delete_sheet removes is dropped: the
  // cell diff never sees the sheet, and a payload or format naming it would fail the save
  // delete_sheet names its own target; duplicate_sheet names the source it copies from the file
  const onDeletedSheet = (op: BatchOp) =>
    typeof op.sheetId === 'string' &&
    !namesById.has(op.sheetId) &&
    op.op !== 'delete_sheet' &&
    op.op !== 'duplicate_sheet'
  const deletedSheetWarnings = ops.flatMap((op) =>
    onDeletedSheet(op)
      ? [
          `ops[${op.__index}] (${op.op}) dropped: sheet ${sheetNameOf(op)} is deleted later in the batch`,
        ]
      : [],
  )

  // the writer refuses name edits next to sheet or row/column changes (sheet indexes move)
  const nameOps = ops.filter(
    (op) => op.op === 'add_defined_name' || op.op === 'delete_defined_name',
  )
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
  // and a new table next to row/column changes on its own sheet
  for (const table of ops.filter((op) => op.op === 'add_table')) {
    const clash = ops.find(
      (op) =>
        op !== table &&
        (STRUCTURAL.has(op.op) || ROW_COL.has(op.op)) &&
        (op.sheetId === undefined || op.sheetId === table.sheetId),
    )
    if (clash) {
      throw new CliError(
        EXIT.usage,
        `ops rejected: add_table cannot share a batch with row/column, merge or size ops on the same sheet (${clash.op}); run them as two batches`,
        undefined,
        TWO_BATCHES,
      )
    }
  }
  assertPayloadsFollowShifts(ops, PAYLOAD_OPS, sheetNameOf)
  assertDuplicateSourceUntouched(
    ops,
    (op) => !STRUCTURAL.has(op.op) && !TAB_ONLY.has(op.op),
    sheetNameOf,
  )

  const edits = new Map<string, CellEdit>()
  const key = (e: CellEdit) => `${e.sheetName}|${e.row}|${e.column}`
  // the gateway replays row/column and sheet ops before it writes cells, so the
  // edits are diffed against that replayed state and carry post-shift addresses
  const base = ops.some((op) => REPLAYED_OPS.has(op.op)) ? replayStructure(before, ops) : before
  for (const e of diffCells(base, after, namesById)) edits.set(key(e), e)
  for (const { position, change } of formatChanges) {
    if (!namesById.has(change.sheetId)) continue
    const sheetName = namesById.get(change.sheetId) ?? change.sheetId
    const style = patchToStyleEdit(change.format)
    const bounds = shiftBounds(parseRange(change.range), shiftsAfter(ops, position, change.sheetId))
    if (!bounds) continue
    for (const address of rangeAddresses(bounds)) {
      const { row, column } = parseAddress(address)
      const k = `${sheetName}|${row}|${column}`
      const existing = edits.get(k)
      edits.set(
        k,
        existing
          ? { ...existing, style: mergeStyleEdits(existing.style ?? {}, style) }
          : { sheetName, row, column, writeValue: false, cell: { value: null }, style },
      )
    }
  }

  const structuralOps = new Map<string, StructuralOp[]>()
  const push = (sheetName: string, op: StructuralOp) =>
    structuralOps.set(sheetName, [...(structuralOps.get(sheetName) ?? []), op])
  for (const { op } of plan.structuralChanges) {
    if ('sheetId' in op && typeof op.sheetId === 'string' && !namesById.has(op.sheetId)) continue
    const sheetName =
      'sheetId' in op && typeof op.sheetId === 'string'
        ? (namesById.get(op.sheetId) ?? imported.sheetNamesById[op.sheetId] ?? op.sheetId)
        : ''
    switch (op.op) {
      case 'insert_rows':
        push(sheetName, { kind: 'insert-rows', index: op.row - 1, count: op.count })
        break
      case 'delete_rows':
        push(sheetName, { kind: 'remove-rows', index: op.row - 1, count: op.count })
        break
      case 'insert_cols':
        push(sheetName, { kind: 'insert-cols', index: columnIndex(op.column), count: op.count })
        break
      case 'delete_cols':
        push(sheetName, { kind: 'remove-cols', index: columnIndex(op.column), count: op.count })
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

  const gateway = await buildGatewayPayloads({
    ops: (ops as unknown as (WorkbookOperation & { __index: number })[]).filter(
      (op) => !onDeletedSheet(op as unknown as BatchOp),
    ),
    // duplicate_sheet may copy a sheet the batch then deletes: only that source keeps its
    // file name, and after the live sheets so reverse lookups by name find those first
    namesById: new Map([
      ...namesById,
      ...ops.flatMap((op): [string, string][] =>
        op.op === 'duplicate_sheet' &&
        typeof op.sheetId === 'string' &&
        !namesById.has(op.sheetId) &&
        beforeNames.has(op.sheetId)
          ? [[op.sheetId, beforeNames.get(op.sheetId)!]]
          : [],
      ),
    ]),
    before: snapshot,
    after,
    file: { ...meta, sheets: payloadFileSheets(meta.sheets, ops, namesById, beforeNames) },
    ctx,
    ...(opts.sourcePath === undefined
      ? {}
      : { computed: (sheet, bounds) => computedValues(opts.sourcePath!, sheet, bounds) }),
  })
  for (const { sheetName, ops: hiddenOps } of gateway.hiddenOps) {
    for (const op of hiddenOps) push(sheetName, op)
  }
  for (const cell of gateway.bakedCells) {
    edits.set(`${cell.sheetName}|${cell.row}|${cell.column}`, {
      sheetName: cell.sheetName,
      row: cell.row,
      column: cell.column,
      writeValue: true,
      cell: { value: cell.value },
      ...(cell.numberFormat === undefined
        ? {}
        : { style: patchToStyleEdit({ numberFormat: cell.numberFormat }) }),
    })
  }

  const sheetPlan = buildSheetPlan(before, after, sheetRenames, gateway.tabs, meta.order)
  // the writer pins a new pivot's coordinates on both its sheets: nothing may move them in the same save
  if (gateway.pivotAdditions.length) {
    const pivotSheets = new Set(
      gateway.pivotAdditions.flatMap((p) => [p.sheetName, p.sourceSheetName]),
    )
    const mover =
      sheetPlan !== undefined
        ? 'sheet ops'
        : [...structuralOps].find(([name, ops]) => pivotSheets.has(name) && ops.length)?.[0]
    if (mover) {
      throw new CliError(
        EXIT.usage,
        `ops rejected: add_pivot cannot share a batch with ${sheetPlan !== undefined ? 'sheet ops' : `row/column ops on ${mover}`}; run them as two batches`,
        undefined,
        TWO_BATCHES,
      )
    }
  }
  return {
    edits: [...edits.values()],
    renames: Object.fromEntries(sheetRenames.map((r) => [r.sheetName, r.newName])),
    structuralOps: [...structuralOps].map(([sheetName, ops]) => ({ sheetName, ops })),
    ...(sheetPlan ? { sheetPlan } : {}),
    gateway,
    plan: labels,
    warnings: [...deletedSheetWarnings, ...convertWarnings, ...plan.warnings, ...gateway.warnings],
  }
}
