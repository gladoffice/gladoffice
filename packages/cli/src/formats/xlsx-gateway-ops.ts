// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  columnIndex,
  columnLabel,
  parseAddress,
  parseRange,
  rangeCellCount,
  type RangeBounds,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { SheetOperation } from '@gladoffice/sheets-core/op-catalog'
import { outlineLevelRuns } from '@gladoffice/sheets-core/outline-subtotal'
import { dvRuleModel } from '@gladoffice/sheets-core/data-validation'
import { customFilters } from '@gladoffice/sheets-core/filter-conditions'
import { filterFor } from '@gladoffice/sheets-core/sheet-filters'
import { freeName } from '@gladoffice/sheets-core/free-name'
import {
  absRangeRef,
  seriesDataEdit,
  seriesDataProblem,
} from '@gladoffice/sheets-core/chart-series'
import type {
  WorkbookSnapshot,
  WorksheetState,
} from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { applyChartStateEdit, splitSheetRef } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { CfWireRule } from '@gladoffice/xlsx-gateway/gateway/xlsx-cf'
import type { DefinedNameEntry } from '@gladoffice/xlsx-gateway/gateway/xlsx-defined-names'
import { copyTargetBounds } from '@gladoffice/xlsx-gateway/glad/copy-range'
import { holds, outside } from '@gladoffice/xlsx-gateway/glad/move-references'
import type { DvWireRule } from '@gladoffice/xlsx-gateway/gateway/xlsx-dv'
import {
  areasOverlap,
  buildPivotLayout,
  PivotLayoutError,
  type PivotScalar,
} from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import type { SheetFilterState } from '@gladoffice/xlsx-gateway/gateway/xlsx-filter'
import type {
  SheetHyperlinkEdits,
  SheetPivotAddition,
  SheetSparklineAddition,
  SheetStructuralOps,
  SheetTableAddition,
  SheetVisualAddition,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { SheetNote } from '@gladoffice/xlsx-gateway/gateway/xlsx-notes'
import { pivotTaken, placePivot } from '@gladoffice/xlsx-gateway/glad/pivot-place'
import {
  PASSWORD_REFUSAL,
  protectSheetRefusal,
  sheetProtectionWish,
  sheetProtectionWrite,
  type SheetProtectionWish,
} from '@gladoffice/xlsx-gateway/glad/sheet-protection-wish'
import type { SheetTableGrowth } from '@gladoffice/xlsx-gateway/glad/table-growth'
import type { SheetPageSetupState } from '@gladoffice/xlsx-gateway/gateway/xlsx-page-setup'
import type {
  WorkbookChartEdit,
  WorkbookVisualEdit,
} from '@gladoffice/xlsx-gateway/shared/edit-schemas'
import type { PathContext } from '../fs'
import type { FileChart, FileVisual } from './xlsx-csv'
import { addVisualEdit, findFileVisual } from './xlsx-file-objects'
import { ERROR_VALUE } from './xlsx-read'
import { classifyOpError, RESEND } from '../op-errors'
import { CliError, EXIT } from '../result'
import { cellAfter, cellBefore, type BatchOp } from './xlsx-batch-order'
import {
  carryAnnotations,
  moveRules,
  chartAddFromVisual,
  copyName,
  cfWireRule,
  editedCells,
  filteredRows,
  fileFilterDraft,
  frame,
  linkTarget,
  loadImage,
  pushHidden,
  isUnread,
  ruleFrom,
  sharesRows,
  type FilterDraft,
} from './xlsx-gateway-wire'
import type {
  BakedCell,
  GatewayPayloads,
  SheetFileState,
  SheetTabOps,
  WorkbookFileState,
} from './xlsx-gateway-payloads'

export {
  EMPTY_PAYLOADS,
  GATEWAY_DSL_OPS,
  REFUSED_DSL_OPS,
  hasGatewayPayloads,
  refusedOpVariant,
  type FileTable,
  type GatewayPayloads,
  type SheetFileState,
  type SheetTabOps,
  type WorkbookFileState,
} from './xlsx-gateway-payloads'
export { editedCells } from './xlsx-gateway-wire'

interface GatewayBuildInput {
  /** the batch, normalized (sheet names resolved to ids), in order; index = position in the batch */
  ops: readonly (SheetOperation & { readonly __index: number })[]
  /** sheet id → the name the file uses */
  namesById: Map<string, string>
  /** the workbook as read from the file, before the batch */
  before: WorkbookSnapshot
  /** the workbook after the adapter applied what it could */
  after: WorkbookSnapshot
  file: WorkbookFileState
  /** the file's charts by part, when an editChart changes series (xlsx-dsl.ts) */
  charts: Map<string, FileChart>
  /** the file's visuals by id, when editShape or deleteVisual address them */
  visuals?: Map<string, FileVisual>
  /** the file's tables grown past their end or removed (xlsx-file-objects.ts) */
  tableEdits?: SheetTableGrowth[]
  ctx: PathContext | undefined
  /** formula results the workbook engine computes from the file on disk; absent when the batch runs on a buffer */
  computed?: (
    sheetName: string,
    bounds: RangeBounds,
  ) => Promise<Map<string, { value: PivotScalar; isError: boolean }>>
  /** the workbook after the batch with the results of the formulas in `areas` (xlsx-op-values.ts) */
  withValues: (
    sheetId: string,
    areas: RangeBounds[],
    reject: (message: string) => never,
  ) => Promise<WorkbookSnapshot>
}

const MAX_SPARKLINES_PER_OP = 200

type FilterChoice = Parameters<typeof filterFor>[1]

const NOTE_AUTHOR = 'GladOffice'

export async function buildGatewayPayloads(input: GatewayBuildInput): Promise<GatewayPayloads> {
  const { ops, namesById, before, after, file } = input
  const name = (sheetId: string) => namesById.get(sheetId) ?? sheetId
  const fileState = (sheetName: string): SheetFileState =>
    file.sheets.get(sheetName) ?? {
      conditionalFormats: 0,
      validated: false,
      filters: [],
      tables: [],
      hiddenRows: [],
      rowOutline: new Map(),
      colOutline: new Map(),
      passwordProtected: false,
      links: new Map(),
      notes: [],
      richCells: [],
      arrays: [],
      pivots: [],
      feedsPivot: false,
    }
  const sheetAfter = (sheetId: string): WorksheetState | undefined =>
    after.sheets.find((s) => s.id === sheetId)
  const reject = (index: number, op: string, message: string): never => {
    throw new CliError(
      EXIT.usage,
      `ops[${index}] (${op}) rejected: ${message}`,
      { failures: [classifyOpError(index, op, message)] },
      {
        reason: 'op_rejected',
        suggestion: `fix the op against \`gladoffice guide sheets\`, ${RESEND}`,
      },
    )
  }
  const gone = input.tableEdits?.flatMap((edit) => (edit.remove ? edit.name : [])) ?? []
  const tablesOn = (at: string) => fileState(at).tables.filter((t) => !gone.includes(t.name))
  const filters = new Map<string, FilterDraft[]>()
  const filtersOn = (sheet: string): FilterDraft[] => {
    const known = filters.get(sheet)
    if (known) return known
    const own = fileState(sheet).filters.flatMap((filter) =>
      filter.table && !tablesOn(sheet).some(({ name: table }) => table === filter.table)
        ? []
        : fileFilterDraft(filter),
    )
    filters.set(sheet, own)
    return own
  }
  /** The filter the op means, marked for the save. */
  const filterOf = (index: number, op: string, sheet: string, of: FilterChoice): FilterDraft => {
    try {
      const there = filtersOn(sheet).filter(({ off }) => !off)
      return Object.assign(filterFor(there, of), { changedBy: index })
    } catch (error) {
      return reject(index, op, `${sheet}: ${(error as Error).message}`)
    }
  }

  const hyperlinks = new Map<string, SheetHyperlinkEdits['edits'][number][]>()
  const notes = new Map<string, SheetNote[]>()
  type PageSetupPatch = {
    -readonly [K in keyof Omit<SheetPageSetupState, 'sheetName'>]: SheetPageSetupState[K]
  }
  const pageSetup = new Map<string, PageSetupPatch>()
  const cf = new Map<string, { rules: CfWireRule[]; cleared: boolean; remove: RangeBounds[] }>()
  const dv = new Map<string, { rules: DvWireRule[]; remove: RangeBounds[] }>()
  const protections = new Map<string, SheetProtectionWish>()
  let workbookProtection: { lockStructure: boolean } | null = null
  const hidden = new Map<string, SheetStructuralOps['ops'][number][]>()
  /** `r:` / `c:` + sheet name → outline levels as the batch's group ops have left them */
  const outlines = new Map<string, Map<number, number>>()
  const tables: SheetTableAddition[] = []
  const visuals: SheetVisualAddition[] = []
  const chartEdits: WorkbookChartEdit[] = []
  const visualEdits = new Map<string, WorkbookVisualEdit>()
  /** chart part → the chart as this batch's editChart ops have left it */
  const editedCharts = new Map(input.charts)
  const pivots: SheetPivotAddition[] = []
  const baked: BakedCell[] = []
  const sparklines: SheetSparklineAddition[] = []
  const tabs: SheetTabOps = { moves: [], hidden: [], duplicates: [] }
  const warnings: string[] = []
  let names: DefinedNameEntry[] | null = null
  const tableNames = new Set(file.tableNames.map((n) => n.toLowerCase()))
  // Excel keeps tables and defined names in one list
  const tableAndDefinedNames = () =>
    new Set([...tableNames, ...(names ?? file.definedNames).map((n) => n.name.toLowerCase())])

  for (const op of ops) {
    const i = op.__index
    switch (op.op) {
      case 'formatRange':
        if (op.format.locked === false && fileState(name(op.sheetId)).passwordProtected)
          reject(i, op.op, PASSWORD_REFUSAL)
        break
      case 'moveRange':
      case 'copyRange':
        if (op.op === 'moveRange' || (!op.filterColumn && (op.paste ?? 'all') === 'all')) {
          // the save moves and copies the rules of the file, before it writes the batch's
          const source = name(op.sourceSheetId ?? op.sheetId)
          const from = parseRange(op.source)
          const kind = op.op === 'copyRange' ? 'copy_range' : 'move_range'
          const to = copyTargetBounds({ ...op, op: kind } as never)
          const dest = name(op.sheetId)
          const given = (sheet: string, area: RangeBounds) =>
            [...(cf.get(sheet)?.rules ?? []), ...(dv.get(sheet)?.rules ?? [])].filter(
              ({ ranges }) => ranges.some((range) => areasOverlap(range, area)),
            )
          const [taken, covered] = [given(source, from), given(dest, to)]
          // a fill down inside the rule's own range needs nothing
          const fills = (rule: (typeof taken)[number]) =>
            source === dest &&
            taken.includes(rule) &&
            rule.ranges.some((range) => holds(range, from) && holds(range, to))
          if (![...taken, ...covered].every(fills))
            reject(
              i,
              op.op,
              'its cells have a validation or conditional format given earlier in this batch; send this op in a later batch',
            )
          if (op.op === 'moveRange') moveRules([cf, dv], source, { from, to, toSheet: dest })
        }
        carryAnnotations(
          op,
          name,
          fileState,
          notes,
          hyperlinks,
          (message) => reject(i, op.op, message),
          cellAfter(ops as unknown as BatchOp[], ops.indexOf(op), op.sheetId),
          (sheet) => cellBefore(ops as unknown as BatchOp[], ops.indexOf(op), sheet),
          (sheet) => cellAfter(ops.slice(0, ops.indexOf(op)) as unknown as BatchOp[], -1, sheet),
        )
        break
      case 'setHyperlink': {
        const sheet = name(op.sheetId)
        const { row, column } = parseAddress(op.address)
        const list = hyperlinks.get(sheet) ?? []
        list.push({ row, column, target: op.target === null ? null : linkTarget(op.target) })
        hyperlinks.set(sheet, list)
        break
      }
      case 'setNote': {
        const sheet = name(op.sheetId)
        const { row, column } = parseAddress(op.address)
        const list = notes.get(sheet) ?? [...fileState(sheet).notes]
        const at = list.findIndex((n) => n.row === row && n.column === column)
        if (op.text !== null && list[at]?.author.startsWith('tc='))
          reject(
            i,
            op.op,
            `${sheet}!${op.address} has a threaded comment. Reply in Excel or choose another cell for the note.`,
          )
        // A fresh note needs a fresh box even if the file had a picture here before deletion.
        const picture = at < 0 ? null : list.splice(at, 1)[0]!.picture
        if (op.text !== null)
          list.push({ row, column, author: NOTE_AUTHOR, text: op.text, picture })
        notes.set(sheet, list)
        break
      }
      case 'setFreeze': {
        const sheet = name(op.sheetId)
        pageSetup.set(sheet, {
          ...pageSetup.get(sheet),
          frozenRows: op.rows,
          frozenColumns: op.columns,
        })
        break
      }
      case 'setTabColor': {
        const sheet = name(op.sheetId)
        pageSetup.set(sheet, { ...pageSetup.get(sheet), tabColor: op.color })
        break
      }
      case 'setPageSetup': {
        const sheet = name(op.sheetId)
        const prior = pageSetup.get(sheet) ?? {}
        const patch: PageSetupPatch = { ...prior }
        if (op.orientation !== undefined) patch.orientation = op.orientation
        if (op.paperSize !== undefined) patch.paperSize = op.paperSize
        if (op.margins !== undefined) patch.margins = op.margins
        if (op.printGridlines !== undefined) patch.printGridlines = op.printGridlines
        if (op.printHeadings !== undefined) patch.printHeadings = op.printHeadings
        if (op.printArea !== undefined) patch.printArea = op.printArea
        if (op.printTitles !== undefined) patch.printTitles = op.printTitles
        if (op.header !== undefined) patch.header = op.header
        if (op.footer !== undefined) patch.footer = op.footer
        if (op.rowBreaks !== undefined) patch.rowBreaks = op.rowBreaks
        if (op.colBreaks !== undefined) patch.colBreaks = op.colBreaks
        // scale and fit-to-page are exclusive, as in the app: the op that sets one wins
        if (op.scale !== undefined) {
          patch.scale = op.scale
          patch.fitToPage = false
          delete patch.fitToWidth
          delete patch.fitToHeight
        } else if (op.fitToWidth !== undefined || op.fitToHeight !== undefined) {
          patch.fitToWidth = op.fitToWidth ?? prior.fitToWidth ?? 0
          patch.fitToHeight = op.fitToHeight ?? prior.fitToHeight ?? 0
          patch.fitToPage = patch.fitToWidth > 0 || patch.fitToHeight > 0
          delete patch.scale
        }
        if (Object.keys(patch).length === 0) reject(i, op.op, 'set at least one page setting')
        pageSetup.set(sheet, patch)
        break
      }
      case 'setRowsHidden': {
        const sheet = name(op.sheetId)
        const count = op.count ?? 1
        pushHidden(hidden, sheet, {
          kind: 'set-rows-hidden',
          start: op.row - 1,
          end: op.row - 1 + count - 1,
          hidden: op.hidden,
        })
        break
      }
      case 'setColsHidden': {
        const sheet = name(op.sheetId)
        const start = columnIndex(op.column)
        pushHidden(hidden, sheet, {
          kind: 'set-cols-hidden',
          start,
          end: start + (op.count ?? 1) - 1,
          hidden: op.hidden,
        })
        break
      }
      case 'groupRows':
      case 'groupCols': {
        // Data › Outline as the editor runs it (applyOutline): levels start from the file's
        // and follow earlier group ops of the batch.
        const sheet = name(op.sheetId)
        const rows = op.op === 'groupRows'
        const start = op.op === 'groupRows' ? op.row - 1 : columnIndex(op.column)
        const end = start + op.count - 1
        const key = `${rows ? 'r' : 'c'}:${sheet}`
        const levels =
          outlines.get(key) ??
          new Map(rows ? fileState(sheet).rowOutline : fileState(sheet).colOutline)
        outlines.set(key, levels)
        const kind = rows ? ('set-rows-outline' as const) : ('set-cols-outline' as const)
        const action = op.action ?? 'group'
        if (action === 'group' || action === 'ungroup') {
          const runs = outlineLevelRuns((index) => levels.get(index) ?? 0, start, end, action)
          if (runs.length === 0) {
            reject(
              i,
              op.op,
              action === 'group'
                ? 'the span is already at the deepest outline level (7)'
                : 'nothing in the span is grouped',
            )
          }
          for (const run of runs) {
            for (let index = run.start; index <= run.end; index += 1) levels.set(index, run.level)
            pushHidden(hidden, sheet, { kind, start: run.start, end: run.end, level: run.level })
          }
        } else {
          // the summary row/column is the one right after the span (summaryBelow/Right)
          const collapsed = action === 'hide_detail'
          pushHidden(hidden, sheet, {
            kind: rows ? 'set-rows-hidden' : 'set-cols-hidden',
            start,
            end,
            hidden: collapsed,
          })
          pushHidden(hidden, sheet, {
            kind,
            start: end + 1,
            end: end + 1,
            level: levels.get(end + 1) ?? 0,
            collapsed,
          })
        }
        break
      }
      case 'setSheetHidden':
        tabs.hidden.push({ name: name(op.sheetId), hidden: op.hidden })
        break
      case 'moveSheet':
        tabs.moves.push({ name: name(op.sheetId), position: op.position })
        break
      case 'duplicateSheet': {
        // the writer copies the source from the file: a tab this batch adds has none there
        // (one recreated under a deleted name would copy the deleted tab)
        if (!before.sheets.some((sheet) => sheet.id === op.sheetId)) {
          reject(i, op.op, 'the sheet is added in this batch; duplicate it in a later batch')
        }
        const source = name(op.sheetId)
        const taken = new Set([
          ...file.order,
          ...after.sheets.map((s) => s.name),
          ...tabs.duplicates.map((d) => d.name),
        ])
        const copy = op.name ?? copyName(source, taken)
        if (taken.has(copy)) reject(i, op.op, `a sheet named "${copy}" already exists`)
        tabs.duplicates.push({ source, name: copy })
        break
      }
      case 'protectSheet': {
        const sheet = name(op.sheetId)
        const refusal = protectSheetRefusal(op, fileState(sheet).passwordProtected)
        if (refusal) reject(i, op.op, refusal)
        protections.set(sheet, sheetProtectionWish(op, protections.get(sheet)))
        break
      }
      case 'protectWorkbook':
        workbookProtection = { lockStructure: op.protected }
        break
      case 'setFilter': {
        const sheet = name(op.sheetId)
        let range = parseRange(op.range)
        // the save writes a filter inside a table over all its rows but the totals
        const table = [
          ...tablesOn(sheet),
          ...tables.flatMap(({ sheetName, name: added, area }) =>
            sheetName === sheet ? { name: added, range: area, totalsRows: 0 } : [],
          ),
        ].find(
          ({ range: area }) =>
            range.startRow >= area.startRow &&
            range.endRow <= area.endRow &&
            range.startColumn >= area.startColumn &&
            range.endColumn <= area.endColumn,
        )
        if (table) range = { ...table.range, endRow: table.range.endRow - table.totalsRows }
        const own = filtersOn(sheet)
        const held = own.find((filter) => filter.table === table?.name)
        const draft = { range, columns: new Map(), changedBy: i, off: false }
        if (held) Object.assign(held, draft)
        else own.push({ ...draft, table: table?.name })
        break
      }
      case 'clearFilter': {
        const sheet = name(op.sheetId)
        if (!op.tableName && filtersOn(sheet).every(({ off }) => off)) {
          warnings.push(`ops[${i}] (clearFilter): ${sheet} has no filter; nothing to clear`)
          break
        }
        const draft = filterOf(i, op.op, sheet, op)
        draft.columns.clear()
        draft.off = draft.table === undefined
        break
      }
      case 'reapplyFilter': {
        const sheet = name(op.sheetId)
        const all = filtersOn(sheet).filter(({ off }) => !off)
        if (op.tableName || !all.length) filterOf(i, op.op, sheet, op)
        else for (const draft of all) draft.changedBy = i
        break
      }
      case 'setFilterCriteria': {
        const sheet = name(op.sheetId)
        const draft = filterOf(i, op.op, sheet, op)
        const colId = columnIndex(op.column) - draft.range.startColumn
        if (op.conditions) draft.columns.set(colId, { customs: customFilters(op.conditions) })
        else if (op.values) draft.columns.set(colId, { values: [...op.values] })
        else draft.columns.delete(colId)
        break
      }
      case 'addConditionalFormat': {
        const sheet = name(op.sheetId)
        const state = cf.get(sheet) ?? { rules: [], cleared: false, remove: [] }
        state.rules.push(cfWireRule(op.rule, parseRange(op.range)))
        cf.set(sheet, state)
        break
      }
      case 'clearConditionalFormats': {
        const sheet = name(op.sheetId)
        if (op.range === undefined) {
          // the whole sheet as a range too: a rule in the extension list alone is found by it
          cf.set(sheet, { rules: [], cleared: true, remove: [parseRange('A1:XFD1048576')] })
          break
        }
        // the batch's own rules go here; the file's go when the save rewrites the sheet
        const area = parseRange(op.range)
        const state = cf.get(sheet) ?? { rules: [], cleared: false, remove: [] }
        state.rules = state.rules.filter((rule) => !rule.ranges.some((r) => areasOverlap(r, area)))
        if (!state.cleared) state.remove.push(area)
        cf.set(sheet, state)
        break
      }
      case 'setDataValidation': {
        const sheet = name(op.sheetId)
        const bounds = parseRange(op.range)
        const draft = dv.get(sheet) ?? { rules: [], remove: [] }
        if (op.validation === null && draft.rules.length === 0 && !fileState(sheet).validated)
          warnings.push(
            `ops[${i}] (setDataValidation): ${sheet}!${op.range} has no validation; nothing to remove`,
          )
        draft.rules = draft.rules.flatMap(({ rule, ranges }) => {
          const left = ranges.flatMap((area) => outside(area, bounds))
          return left.length ? [{ rule: ruleFrom(rule, ranges, left), ranges: left }] : []
        })
        if (op.validation === null) draft.remove.push(bounds)
        else {
          draft.rules.push({
            ranges: [bounds],
            rule: dvRuleModel(op.validation, file.date1904 === true),
          })
        }
        dv.set(sheet, draft)
        break
      }
      case 'addDefinedName': {
        if (tableNames.has(op.name.toLowerCase()))
          reject(i, op.op, `a table named "${op.name}" already exists`)
        names ??= [...file.definedNames]
        const existing = names.findIndex((n) => n.name === op.name && n.sheetIndex === undefined)
        const entry = { name: op.name, formula: op.ref.replace(/^=/, '') }
        if (existing >= 0) names[existing] = entry
        else names.push(entry)
        break
      }
      case 'deleteDefinedName': {
        names ??= [...file.definedNames]
        const before = names.length
        names = names.filter((n) => n.name !== op.name)
        if (names.length === before) reject(i, op.op, `no defined name "${op.name}"`)
        break
      }
      case 'addChart':
        // built by the adapter into the snapshot; collected from the visuals below
        break
      case 'editChart': {
        const chart = editedCharts.get(op.chartPath)
        const edit: WorkbookChartEdit = { chartPath: op.chartPath }
        // renamed, repointed, added or removed series, as Select Data writes them (sheets-core)
        if (op.seriesData || op.switchRowColumn) {
          if (!chart) reject(i, op.op, `no chart ${op.chartPath} in the file`)
          const problem = seriesDataProblem(chart!, op)
          if (problem) reject(i, op.op, problem)
          const read = async (ref: string, sheetId?: string) => {
            const split = splitSheetRef(ref)
            const range = split?.range ?? ref
            const sheetName = split?.sheetName ?? chart!.sheetName
            const sheet =
              sheetId === undefined
                ? after.sheets.find((s) => s.name === sheetName)
                : sheetAfter(sheetId)
            if (!sheet) return reject(i, op.op, `no sheet ${sheetId ?? sheetName}`)
            const bounds = parseRange(range)
            if (rangeCellCount(bounds) > 1000)
              reject(i, op.op, `${ref} covers more than 1000 cells.`)
            const cells: [string, number, number][] = []
            for (let r = bounds.startRow; r <= bounds.endRow; r++)
              for (let c = bounds.startColumn; c <= bounds.endColumn; c++)
                cells.push([`${columnLabel(c)}${r + 1}`, r, c])
            // a formula without a result (set in this batch, or saved without one) plots
            // what the engine computes from the file on disk, never 0
            const noResult = (a: string) =>
              !!sheet.cells[a]?.formula && sheet.cells[a]?.value == null
            const pending = cells.flatMap(([a]) => (noResult(a) ? [a] : []))
            let results = new Map<string, { value: PivotScalar; isError?: boolean }>()
            if (pending.length) {
              if (input.computed === undefined || editedCells(before, after, name).length) {
                const listed = pending.slice(0, 5).join(', ')
                reject(
                  i,
                  op.op,
                  `${listed} hold formulas with no computed result yet; set them in a previous batch, then point the series at them`,
                )
              }
              results = await input.computed!(sheet.name, bounds)
            }
            const vector = cells.map(([a, r, c]) => {
              const result = noResult(a) ? results.get(`${r}|${c}`) : undefined
              const value = noResult(a) ? (result?.value ?? null) : (sheet.cells[a]?.value ?? null)
              // a formula error has no value to plot: refused, never written as 0
              if (result?.isError || (typeof value === 'string' && ERROR_VALUE.test(value)))
                reject(i, op.op, `${a} holds the error ${String(value)}, which a chart cannot plot`)
              return value
            })
            return { vector, ref: absRangeRef(sheet.name, range) }
          }
          const made = await seriesDataEdit(chart!.series, op, read, (n) => `Series${n}`)
          Object.assign(edit, made)
        }
        for (const k of [
          'title',
          'chartType',
          'seriesColors',
          'legend',
          'dataLabels',
          'grouping',
          'axisTitles',
          'valueAxis',
          'seriesAxis',
          'trendlines',
        ] as const) {
          if (op[k] !== undefined) Object.assign(edit, { [k]: op[k] })
        }
        if (Object.keys(edit).length === 1) reject(i, op.op, 'set at least one chart property')
        if (chart) editedCharts.set(op.chartPath, { ...chart, ...applyChartStateEdit(chart, edit) })
        chartEdits.push(edit)
        break
      }
      case 'editShape':
      case 'deleteVisual': {
        // the visual was found when the op was read (xlsx-dsl.ts)
        const visual = findFileVisual(input.visuals ?? new Map(), op.visualId)!
        const problem = addVisualEdit(visualEdits, visual, op)
        if (problem) reject(i, op.op, problem)
        break
      }
      case 'addImage': {
        const sheet = name(op.sheetId)
        const image = await loadImage(op.path, input.ctx, i)
        const base = parseAddress(op.anchorCell)
        // the app's frame: ~80 px per column, ~22 px per row, scaled to a ≤480 px wide picture
        const scale = Math.min(1, 480 / Math.max(1, image.width))
        const columns = Math.min(16, Math.max(2, Math.round((image.width * scale) / 80)))
        const rows = Math.min(40, Math.max(2, Math.round((image.height * scale) / 22)))
        visuals.push({
          sheetName: sheet,
          anchor: frame(base.row, base.column, rows, columns),
          image: { mediaType: image.mediaType, base64: image.base64 },
        })
        break
      }
      case 'addShape': {
        const sheet = name(op.sheetId)
        const base = parseAddress(op.anchorCell)
        const isTextBox = op.shapeType === 'textbox'
        visuals.push({
          sheetName: sheet,
          anchor: frame(base.row, base.column, isTextBox ? 4 : 6, isTextBox ? 4 : 3),
          shape: {
            shapeType: isTextBox ? 'rect' : op.shapeType,
            fillColor: op.fillColor ?? (isTextBox ? '#FFFFFF' : '#DDEBF7'),
            ...(isTextBox
              ? { text: op.text ?? 'Text', isTextBox: true }
              : op.text === undefined
                ? {}
                : { text: op.text }),
          },
        })
        break
      }
      case 'addTable': {
        const sheet = name(op.sheetId)
        const bounds = parseRange(op.range)
        const state = sheetAfter(op.sheetId)
        const columnNames: string[] = []
        for (let c = bounds.startColumn; c <= bounds.endColumn; c++) {
          const cell = state?.cells[`${columnLabel(c)}${bounds.startRow + 1}`]
          const text =
            cell?.value === null || cell?.value === undefined ? '' : String(cell.value).trim()
          if (!text)
            reject(
              i,
              op.op,
              `header cell ${columnLabel(c)}${bounds.startRow + 1} is empty; the first row of the range holds the column names`,
            )
          if (columnNames.includes(text))
            reject(i, op.op, `duplicate column name "${text}" in the header row`)
          columnNames.push(text)
        }
        if (bounds.endRow === bounds.startRow)
          reject(i, op.op, 'the range needs at least one data row under the header')
        const taken = tableAndDefinedNames()
        const tableName = op.name ?? freeName('Table', taken)
        if (taken.has(tableName.toLowerCase()))
          reject(i, op.op, `a table or defined name "${tableName}" already exists`)
        tableNames.add(tableName.toLowerCase())
        tables.push({
          sheetName: sheet,
          area: bounds,
          name: tableName,
          columnNames,
          ...(op.style === undefined ? {} : { style: op.style }),
          bandedRows: op.bandedRows ?? true,
        })
        filtersOn(sheet).push({ table: tableName, range: bounds, columns: new Map() })
        break
      }
      case 'addSparkline': {
        const sheet = name(op.sheetId)
        const bounds = parseRange(op.dataRange)
        const rows = bounds.endRow - bounds.startRow + 1
        if (rows > MAX_SPARKLINES_PER_OP) {
          reject(
            i,
            op.op,
            `dataRange ${op.dataRange} spans ${rows} rows; one op writes at most ${MAX_SPARKLINES_PER_OP} sparklines, split the range`,
          )
        }
        const base =
          op.targetCell === undefined
            ? { row: bounds.startRow, column: bounds.endColumn + 1 }
            : parseAddress(op.targetCell)
        const quoted = `'${sheet.replace(/'/g, "''")}'`
        sparklines.push({
          sheetName: sheet,
          type: op.type,
          ...(op.color === undefined ? {} : { color: op.color }),
          cells: Array.from({ length: rows }, (_, offset) => ({
            cell: `${columnLabel(base.column)}${base.row + offset + 1}`,
            sourceRef:
              `${quoted}!$${columnLabel(bounds.startColumn)}$${bounds.startRow + offset + 1}` +
              `:$${columnLabel(bounds.endColumn)}$${bounds.startRow + offset + 1}`,
          })),
        })
        break
      }
      case 'addPivot': {
        const sourceName = name(op.sheetId)
        const targetId = op.targetSheetId ?? op.sheetId
        const targetName = name(targetId)
        // the writer pins both sheets' coordinates: a sheet born in this batch has none yet
        if (!file.order.includes(targetName)) {
          reject(
            i,
            op.op,
            `target sheet "${targetName}" is added in this batch; add it in a previous batch, then create the pivot`,
          )
        }
        const source = parseRange(op.sourceRange)
        const sourceCells = sheetAfter(op.sheetId)?.cells ?? {}
        const formulaCells: string[] = []
        for (let r = source.startRow; r <= source.endRow; r++) {
          for (let c = source.startColumn; c <= source.endColumn; c++) {
            const address = `${columnLabel(c)}${r + 1}`
            if (sourceCells[address]?.formula) formulaCells.push(address)
          }
        }
        let results = new Map<string, { value: PivotScalar; isError: boolean }>()
        if (formulaCells.length) {
          // the engine evaluates formulas from the file on disk, which has none of this batch's
          // cell edits; precedents can sit anywhere, so any edited cell disqualifies
          const edited = editedCells(before, after, name)
          if (edited.length) {
            reject(
              i,
              op.op,
              `the source has formulas (${formulaCells.slice(0, 5).join(', ')}) and this batch edits cells (${edited.slice(0, 5).join(', ')}); apply the edits in a previous batch, then create the pivot`,
            )
          }
          if (input.computed === undefined) {
            reject(
              i,
              op.op,
              `the source has formulas (${formulaCells.slice(0, 5).join(', ')}); needs the workbook file on disk`,
            )
          }
          try {
            results = await input.computed!(sourceName, source)
          } catch (err) {
            // a workbook with array formulas (computedValues): this op alone is rejected
            if (err instanceof CliError && Array.isArray(err.detail?.arrayFormulas))
              reject(i, op.op, err.message)
            throw err
          }
          const errors = formulaCells.filter((address) => {
            const at = parseAddress(address)
            return results.get(`${at.row}|${at.column}`)?.isError !== false
          })
          if (errors.length) {
            reject(
              i,
              op.op,
              `source formula(s) ${errors.slice(0, 5).join(', ')} evaluate to an error; fix them before creating the pivot`,
            )
          }
        }
        const grid: PivotScalar[][] = []
        for (let r = source.startRow; r <= source.endRow; r++) {
          const row: PivotScalar[] = []
          for (let c = source.startColumn; c <= source.endColumn; c++) {
            const cell = sourceCells[`${columnLabel(c)}${r + 1}`]
            if (cell?.formula) row.push(results.get(`${r}|${c}`)?.value ?? null)
            else row.push((cell?.rawValue ?? cell?.value ?? null) as PivotScalar)
          }
          grid.push(row)
        }
        let layout
        try {
          layout = buildPivotLayout(grid, op)
        } catch (err) {
          if (err instanceof PivotLayoutError) reject(i, op.op, err.message)
          throw err
        }
        const { anchor, matrix, headerRows, block, location } = placePivot(layout!, op.targetCell)
        const ref = `${columnLabel(block.startColumn)}${block.startRow + 1}:${columnLabel(block.endColumn)}${block.endRow + 1}`
        if (targetId === op.sheetId && areasOverlap(block, source)) {
          reject(i, op.op, `the pivot output ${ref} would overlap its source ${op.sourceRange}`)
        }
        const clash =
          fileState(targetName).pivots.find((p) => areasOverlap(block, p.range)) ??
          pivots.find(
            (p) =>
              p.sheetName === targetName &&
              areasOverlap(block, pivotTaken(p.location, p.pageFieldIndices?.length ?? 0)),
          )
        if (clash) reject(i, op.op, `the pivot output ${ref} would overlap pivot "${clash.name}"`)
        const targetCells = sheetAfter(targetId)?.cells ?? {}
        const occupied = Object.entries(targetCells).filter(([address, cell]) => {
          if ((cell.value === null || cell.value === '') && !cell.formula) return false
          const at = parseAddress(address)
          return (
            at.row >= block.startRow &&
            at.row <= block.endRow &&
            at.column >= block.startColumn &&
            at.column <= block.endColumn
          )
        })
        if (occupied.length) {
          reject(
            i,
            op.op,
            `the pivot output ${ref} would overwrite ${occupied.length} non-empty cell(s) (${occupied
              .slice(0, 3)
              .map(([a]) => a)
              .join(', ')}); pick an empty targetCell or a targetSheet`,
          )
        }
        const taken = new Set(
          [...file.sheets.values()].flatMap((s) => s.pivots.map((p) => p.name.toLowerCase())),
        )
        for (const p of pivots) taken.add(p.name.toLowerCase())
        const pivotName = op.name ?? freeName('PivotTable', taken)
        if (taken.has(pivotName.toLowerCase()))
          reject(i, op.op, `a pivot named "${pivotName}" already exists`)
        pivots.push({
          sheetName: targetName,
          sourceSheetName: sourceName,
          sourceArea: source,
          location,
          name: pivotName,
          ...layout!.definition,
        })
        const formats = new Map(layout!.numberFormats.map((f) => [f.columnOffset, f.format]))
        matrix.forEach((line, r) => {
          line.forEach((value, c) => {
            if (value === null || value === '') return
            // a value's numFmt covers its data rows and grand total, as Excel formats them
            const format = r >= headerRows ? formats.get(c) : undefined
            baked.push({
              sheetName: targetName,
              row: anchor.row + r,
              column: anchor.column + c,
              value,
              ...(format === undefined ? {} : { numberFormat: format }),
            })
          })
        })
        break
      }
      default:
        break
    }
  }

  for (const sheet of after.sheets) {
    for (const visual of sheet.visuals ?? []) {
      if (!visual.id.startsWith('demo-chart-')) continue
      const chart = chartAddFromVisual(visual.chart)
      if (!chart) continue
      visuals.push({ sheetName: name(sheet.id), anchor: visual.anchor, chart })
    }
  }

  const removedCharts = new Set(
    [...(input.visuals?.values() ?? [])].flatMap((v) =>
      v.chartPath && visualEdits.get(v.id)?.remove ? [v.chartPath] : [],
    ),
  )
  const filterStates: SheetFilterState[] = []
  for (const [sheetName, drafts] of filters) {
    const changed = drafts.filter(({ changedBy }) => changedBy !== undefined)
    const last = Math.max(...changed.map(({ changedBy }) => changedBy!))
    // tables side by side share their rows: one is hidden when any filter hides it
    const judged = drafts.filter(
      ({ off, range }) => !off && changed.some((c) => sharesRows(c, range)),
    )
    const unread = judged.filter((one) => one.changedBy === undefined && isUnread(one))
    const clearing = changed.some((one) => {
      const op = ops.find(({ __index }) => __index === one.changedBy)!
      return op.op === 'clearFilter' || (op.op === 'setFilterCriteria' && op.values === null)
    })
    const inFile =
      unread.length || clearing ? fileState(sheetName) : { filters: [], hiddenRows: [] }
    const before = inFile.hiddenRows.length ? inFile.filters.map(fileFilterDraft) : []
    const areas = [...judged, ...before].flatMap(({ range, columns }) =>
      [...columns.keys()].map((colId) => {
        const column = range.startColumn + colId
        return { ...range, startColumn: column, endColumn: column }
      }),
    )
    const sheetId = [...namesById].find(([, n]) => n === sheetName)?.[0] ?? ''
    const valued = areas.length
      ? await input.withValues(sheetId, areas, (message) =>
          reject(last, ops.find(({ __index }) => __index === last)!.op, message),
        )
      : after
    const state = valued.sheets.find((s) => s.id === sheetId)
    const hiddenBy = (some: FilterDraft[]) =>
      new Set(some.flatMap((draft) => filteredRows(draft, state, file.date1904 === true)))
    const explained = hiddenBy(before)
    const kept = inFile.hiddenRows.filter(
      (row) =>
        !explained.has(row) &&
        (unread.some(({ range }) => row > range.startRow && row <= range.endRow) ||
          (clearing &&
            !before.some(
              (old) => row > old.range.startRow && row <= old.range.endRow && isUnread(old),
            ))),
    )
    const hiddenRows = [...new Set([...hiddenBy(judged), ...kept])].sort((a, b) => a - b)
    for (const { off, range, columns } of changed)
      filterStates.push({
        sheetName,
        filter: off
          ? null
          : { range, columns: [...columns].map(([colId, one]) => ({ colId, ...one })) },
        hiddenRows,
        visibilityRange: range,
      })
  }

  return {
    hyperlinkEdits: [...hyperlinks].map(([sheetName, edits]) => ({ sheetName, edits })),
    noteStates: [...notes].map(([sheetName, list]) => ({ sheetName, notes: list })),
    pageSetupStates: [...pageSetup].map(([sheetName, s]) => ({ sheetName, ...s })),
    filterStates,
    cfStates: [...cf].map(([sheetName, s]) => ({
      sheetName,
      // the last one made comes first, as on the screen
      rules: [...s.rules].reverse(),
      append: !s.cleared,
      ...(s.remove.length > 0 ? { remove: s.remove } : {}),
    })),
    dvStates: [...dv].map(([sheetName, d]) => ({
      sheetName,
      rules: d.rules,
      append: true,
      remove: d.remove,
    })),
    definedNamesState: names === null ? null : { names, preserveNames: [] },
    visualAdditions: visuals,
    sheetProtections: [...protections].map(([sheetName, wish]) => ({
      sheetName,
      ...sheetProtectionWrite(wish),
    })),
    workbookProtectionState: workbookProtection,
    tableAdditions: tables,
    tableEdits: input.tableEdits ?? [],
    visualEdits: [...visualEdits.values()],
    // a chart the batch deletes takes its pending edits with it, as in the editor
    chartEdits: chartEdits.filter((edit) => !removedCharts.has(edit.chartPath)),
    hiddenOps: [...hidden].map(([sheetName, ops]) => ({ sheetName, ops })),
    tabs,
    pivotAdditions: pivots,
    bakedCells: baked,
    sparklineAdditions: sparklines,
    warnings,
  }
}
