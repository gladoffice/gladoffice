// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Pivot-table and slicer actions (create/edit/refresh dialogs, slicer panels).
 * Extracted from App.tsx; the App component passes a PivotActionContext built
 * fresh per call so refs and state never go stale.
 */
import { columnLabel, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  applyPivotSlicer,
  growPivotDefinition,
  recomputePivotData,
} from '@gladoffice/xlsx-gateway/domain/pivot-engine'
import {
  timelineDomainOf,
  timelineSelection,
  type MonthKey,
} from '@gladoffice/xlsx-gateway/domain/pivot-timeline'
import { pivotWithDefinition } from '@gladoffice/xlsx-gateway/glad/pivot-definition'
import type { WorkbookFile, WorkbookPivotDefinition } from '../shared/desktop-api'
import { journalSize, recordPivotCacheRefresh, recordPivotRefreshUpdate } from './edit-journal'
import { t, type StringKey } from './i18n/locale'
import {
  isPivotShowOption,
  type OoXmlPivotConfig,
  type PivotEditSeed,
  type PivotField,
} from './dialog-models'
import type {
  PivotFieldPicker,
  PivotFilterKind,
  SlicerMember,
  SlicerUiState,
  TimelineUiState,
} from './panel-models'
import { resolvePivotSource } from './pivot-source'
import {
  newPivotIndex,
  pivotAreas,
  pivotDefinition,
  pivotSourceSheetId,
  sheetPivots,
  type SheetPivot,
} from './sheet-pivots'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { inOneStep } from './undo-batch'
import { pushVisualUndo } from './univer-sync'
import {
  applyAiPivotAdd,
  applyGrownPivotOutput,
  pivotConfigToOpParts,
  readPivotSourceGrid,
} from './workbook-ops'

/// A3 editing of an existing pivot: context locked when the dialog opens, used
/// on Apply.
export interface PivotEditContext {
  sourceSheetId: string
  targetSheetId: string
  sourceRange: string
  pivotPath: string
  cachePath: string
  oldBounds: { startRow: number; startColumn: number; endRow: number; endColumn: number }
  fields: PivotField[]
}

/** The App refs/state the pivot actions need; built fresh per call. */
export interface PivotActionContext {
  univerRef: { readonly current: UniverRuntime | null }
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  pivotEditContextRef: { current: PivotEditContext | null }
  slicers: readonly SlicerUiState[]
  setSlicers: (update: (current: readonly SlicerUiState[]) => readonly SlicerUiState[]) => void
  timelines: readonly TimelineUiState[]
  setTimelines: (
    update: (current: readonly TimelineUiState[]) => readonly TimelineUiState[],
  ) => void
  /// Opens the "Insert Slicer" / "Insert Timeline" field picker.
  openFieldPicker: (kind: PivotFilterKind, picker: PivotFieldPicker) => void
  setMessage: (message: string) => void
  setPendingEdits: (count: number, place: string) => void
}

function pivotSourceValueFields(definition: WorkbookPivotDefinition): string[] {
  return definition.dataFields.flatMap(({ field }) => {
    const source = definition.fields[field]
    return source && source.formula === undefined ? [source.name] : []
  })
}

interface FoundPivot {
  sheetId: string
  pivot: SheetPivot
  definition: WorkbookPivotDefinition | undefined
}

/** The pivot whose output overlaps `area` on the sheet, or null. */
export function findPivotAt(
  state: LazyWorkbookState,
  sheetId: string,
  area: { startRow: number; endRow: number; startColumn: number; endColumn: number },
): FoundPivot | null {
  for (const pivot of sheetPivots(state, sheetId)) {
    const bounds = parseRange(pivot.outputRef)
    if (
      area.startRow <= bounds.endRow &&
      area.endRow >= bounds.startRow &&
      area.startColumn <= bounds.endColumn &&
      area.endColumn >= bounds.startColumn
    ) {
      return { sheetId, pivot, definition: pivotDefinition(state, pivot.path) }
    }
  }
  return null
}

export function findPivotAtSelection(ctx: PivotActionContext): FoundPivot | null {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  if (!runtime || !state) return null
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!worksheet || !range) return null
  return findPivotAt(state, worksheet.getSheetId(), {
    startRow: range.getRow(),
    endRow: range.getRow() + range.getHeight() - 1,
    startColumn: range.getColumn(),
    endColumn: range.getColumn() + range.getWidth() - 1,
  })
}

/**
 * A rebuilt definition (grown by a refresh, or re-filtered by a slicer) and its new output
 * area take over: later refreshes, edit protection and the sheet's pivot range follow them,
 * and the save writes them.
 */
function adoptPivotOutput(
  state: LazyWorkbookState,
  sheetMeta: WorkbookFile['sheets'][number],
  pivot: SheetPivot,
  definition: WorkbookPivotDefinition,
  bounds: ReturnType<typeof parseRange>,
  newOutputRef: string,
): void {
  const newBounds = parseRange(newOutputRef)
  const { pivotAdds } = state.editJournal
  const made = newPivotIndex(state, pivot.path)
  if (made >= 0) {
    pivotAdds[made] = pivotWithDefinition(pivotAdds[made]!, definition, newBounds)
    return
  }
  if (pivot.cachePath !== null) {
    // On save, the pivotTableDefinition's location ref becomes the new area; OOXML
    // write-back of rowItems/colItems, sharedItems and hidden entries is deferred:
    // refreshOnLoad makes Excel rebuild them on open (see the pivot-engine TODO).
    recordPivotRefreshUpdate(
      state.editJournal,
      pivot.path,
      pivot.cachePath,
      sheetMeta.id,
      newOutputRef,
    )
    recordPivotCacheRefresh(state.editJournal, pivot.cachePath)
  }
  // the source stays where the file has it (pivotDefinition)
  const { sourceRef } = state.pivotDefinitions.get(pivot.path) ?? definition
  state.pivotDefinitions.set(pivot.path, { ...definition, sourceRef, outputRef: newOutputRef })
  const staleRange = sheetMeta.pivotRanges.find(
    (range) =>
      range.startRow === bounds.startRow &&
      range.startColumn === bounds.startColumn &&
      range.endRow === bounds.endRow &&
      range.endColumn === bounds.endColumn,
  )
  if (staleRange) {
    staleRange.endRow = newBounds.endRow
    staleRange.endColumn = newBounds.endColumn
  }
  pivot.outputRef = newOutputRef
}

/// Recomputes every pivot table on the sheet from fresh source values and
/// writes the data area back (journaled like manual edits). The layout is
/// the file's own — drift fails closed inside the engine.
/** Refreshes every pivot on the sheet as one undo step. */
export function refreshPivotTables(ctx: PivotActionContext, sheetId: string): number {
  return pivotStep(ctx, () => refreshSheetPivots(ctx, sheetId))
}

/** Runs a pivot edit as one undo step; without a workbook the edit itself says so. */
function pivotStep<T>(ctx: PivotActionContext, edit: () => T): T {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  return runtime && state ? inOneStep(runtime, state, edit) : edit()
}

function refreshSheetPivots(ctx: PivotActionContext, sheetId: string): number {
  const state = ctx.lazyWorkbookRef.current
  const runtime = ctx.univerRef.current
  if (!state || !runtime) throw new Error(t('appOpenXlsxFirst'))
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const sheetMeta = state.file.sheets.find((sheet) => sheet.id === sheetId)
  if (!workbook || !sheetMeta) throw new Error(`Unknown sheet: ${sheetId}`)
  const pivots = sheetPivots(state, sheetId)
  if (pivots.length === 0) {
    throw new Error(t('appSheetNoPivot'))
  }
  if (!state.formulaMode || !state.flags.preloadComplete) {
    throw new Error(t('appPivotNeedsFullLoad'))
  }
  const target = workbook.getSheetBySheetId(sheetId)
  if (!target) throw new Error(`Unknown sheet: ${sheetId}`)
  let refreshed = 0
  for (const pivot of pivots) {
    const definition = pivotDefinition(state, pivot.path)
    if (!definition) {
      throw new Error(t('appPivotDefNotLoaded'))
    }
    const sourceSheet = workbook.getSheetBySheetId(pivotSourceSheetId(state, pivot.path) ?? '')
    if (!sourceSheet) {
      throw new Error(t('appPivotSourceSheetMissing', { name: definition.sourceSheet }))
    }
    const { values: sourceValues, cell } = readPivotSourceGrid(
      sourceSheet.getRange(definition.sourceRef),
      ctx.lazyWorkbookRef.current?.file.date1904 === true,
      pivotSourceValueFields(definition),
    )
    // (3) Automatic layout growth: when source data has new categories outside
    // the cache, first fold the new members into the layout (in memory), then
    // recompute; without new categories, take the existing data-area-only
    // write-back path.
    const growth = growPivotDefinition(definition, sourceValues)
    const grown = growth.definition
    const { data } = recomputePivotData(grown, sourceValues)
    const bounds = parseRange(definition.outputRef)
    if (!growth.grown) {
      const startRow = bounds.startRow + definition.firstDataRow
      const startColumn = bounds.startColumn + definition.firstDataCol
      if (
        startRow + data.length - 1 !== bounds.endRow ||
        startColumn + (data[0]?.length ?? 0) - 1 !== bounds.endColumn
      ) {
        throw new Error(t('appPivotLayoutMismatch'))
      }
      const dataRange =
        `${columnLabel(startColumn)}${startRow + 1}` +
        `:${columnLabel(bounds.endColumn)}${bounds.endRow + 1}`
      target
        .getRange(dataRange)
        .setValues(data.map((line) => line.map((value) => ({ v: value, f: null, si: null }))))
      // the save reads a new pivot's records from its source anyway
      if (pivot.cachePath !== null && newPivotIndex(state, pivot.path) < 0)
        recordPivotCacheRefresh(state.editJournal, pivot.cachePath)
    } else {
      const newOutputRef = applyGrownPivotOutput(target, grown, data, bounds, cell)
      adoptPivotOutput(state, sheetMeta, pivot, grown, bounds, newOutputRef)
      syncSlicers(ctx, pivot.path, grown)
    }
    refreshed += 1
  }
  ctx.setPendingEdits(journalSize(state.editJournal), `${sheetId} pivot tables`)
  return refreshed
}

export function pivotFieldOptions(
  ctx: PivotActionContext,
  sourceRange?: string,
): { label: string; colIndex: number }[] {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const range = sourceRange
    ? workbook?.getActiveSheet()?.getRange(sourceRange)
    : workbook?.getActiveRange()
  if (!range || range.getHeight() < 2) return []
  const headerRow =
    workbook
      ?.getActiveSheet()
      ?.getRange(range.getRow(), range.getColumn(), 1, range.getWidth())
      .getValues()[0] ?? []
  const start = range.getColumn()
  return headerRow.slice(0, 26).map((header, offset) => ({
    label:
      header === null || header === undefined || header === ''
        ? t('appColumnLabel', { col: columnLabel(start + offset) })
        : String(header),
    colIndex: start + offset,
  }))
}

export function handleCreatePivot(
  ctx: PivotActionContext,
  config: OoXmlPivotConfig,
): string | null {
  const runtime = ctx.univerRef.current
  if (!runtime) return t('appWorkbookNotReady')
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  if (!workbook || !worksheet) return t('appOpenWorkbookFirst')
  const state = ctx.lazyWorkbookRef.current
  if (!state) return t('appOpenXlsxFirst')
  const sheetId = worksheet.getSheetId()
  const parts = pivotConfigToOpParts(config, pivotFieldOptions(ctx, config.sourceRange))
  if (typeof parts === 'string') return parts
  try {
    inOneStep(runtime, state, () =>
      applyAiPivotAdd(runtime, state, {
        op: 'add_pivot',
        sheetId,
        sourceRange: config.sourceRange,
        targetCell: config.targetCell || 'A1',
        ...parts,
      }),
    )
    ctx.setPendingEdits(journalSize(state.editJournal), `${sheetId} a new pivot table`)
    ctx.setMessage(t('appPivotCreated', { cell: config.targetCell || 'A1' }))
    return null
  } catch (e) {
    return e instanceof Error ? e.message : t('appPivotCreateFailed')
  }
}

/// A3 editing of an existing pivot: pivot under the cursor → dialog prefill
/// context. When it returns null, the reason was already shown via setMessage.
/// The context is also stored in a ref for Apply.
export function pivotEditInitial(ctx: PivotActionContext): PivotEditSeed | null {
  const state = ctx.lazyWorkbookRef.current
  if (!state) {
    ctx.setMessage(t('appOpenXlsxFirst'))
    return null
  }
  const found = findPivotAtSelection(ctx)
  if (!found) {
    ctx.setMessage(t('appPutCursorInPivot'))
    return null
  }
  const target = pivotEditTarget(state, ctx.univerRef.current, found)
  if ('refusal' in target) {
    ctx.setMessage(t(target.refusal, target.params))
    return null
  }
  ctx.pivotEditContextRef.current = target.context
  return target.seed
}

/**
 * Whether a found pivot can be edited, and its edit context and dialog seed: shared
 * by the Edit PivotTable dialog and the AI edit_pivot op.
 */
export function pivotEditTarget(
  state: LazyWorkbookState,
  runtime: UniverRuntime | null,
  found: FoundPivot,
):
  | { context: PivotEditContext; seed: PivotEditSeed }
  | { refusal: StringKey; params?: Record<string, string> } {
  const { sheetId, pivot, definition } = found
  if (pivot.cachePath === null) return { refusal: 'appPivotNoCacheDef' }
  if (!definition) return { refusal: 'appPivotDefNotLoadedSave' }
  if (definition.unsupported.length > 0) {
    return {
      refusal: 'appPivotEditUnsupported',
      params: { reasons: definition.unsupported.join('; ') },
    }
  }
  // MVP boundary: existing grouping/filters/report filters/calculated fields
  // cannot be prefilled into the dialog, and a layout change would drop them —
  // fail closed.
  if (
    definition.fields.some(
      (field) => field.grouping !== undefined || field.formula !== undefined,
    ) ||
    definition.filters.length > 0 ||
    definition.pageFields.length > 0 ||
    definition.dataFields.some(({ showDataAs }) => !isPivotShowOption(showDataAs))
  ) {
    return { refusal: 'appPivotEditHasFeatures' }
  }
  if (definition.rowFields.some((field) => field < 0)) {
    return { refusal: 'appPivotEditValuesOnRows' }
  }
  const supportedAggs = new Set(['sum', 'count', 'average', 'max', 'min'])
  if (definition.dataFields.some((dataField) => !supportedAggs.has(dataField.subtotal))) {
    return { refusal: 'appPivotEditAggUnsupported' }
  }
  const sourceSheetId = pivotSourceSheetId(state, pivot.path)
  if (!sourceSheetId || !runtime?.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sourceSheetId)) {
    return { refusal: 'appPivotSourceSheetNotFound', params: { name: definition.sourceSheet } }
  }
  const sourceBounds = parseRange(definition.sourceRef)
  const bounds = parseRange(pivot.outputRef)
  // No calculated fields (guaranteed above), so cache-field indices map
  // one-to-one to dialog field indices.
  const fields: PivotField[] = definition.fields.map((field, index) => ({
    label: field.name,
    colIndex: sourceBounds.startColumn + index,
  }))
  return {
    context: {
      sourceSheetId,
      targetSheetId: sheetId,
      sourceRange: definition.sourceRef,
      pivotPath: pivot.path,
      cachePath: pivot.cachePath,
      oldBounds: {
        startRow: bounds.startRow,
        startColumn: bounds.startColumn,
        endRow: bounds.endRow,
        endColumn: bounds.endColumn,
      },
      fields,
    },
    seed: {
      fields,
      sourceRange: definition.sourceRef,
      initial: {
        rowFieldIndices: definition.rowFields.filter((field) => field >= 0),
        colFieldIndices: definition.colFields.filter((field) => field >= 0),
        values: definition.dataFields.map((dataField) => ({
          fieldIndex: dataField.field,
          agg: dataField.subtotal as 'sum' | 'count' | 'average' | 'max' | 'min',
          ...(isPivotShowOption(dataField.showDataAs) ? { showDataAs: dataField.showDataAs } : {}),
          ...(dataField.numFmt !== undefined ? { numFmt: dataField.numFmt } : {}),
        })),
        targetCell: `${columnLabel(bounds.startColumn)}${bounds.startRow + 1}`,
      },
    },
  }
}

export function handleEditPivotApply(
  ctx: PivotActionContext,
  config: OoXmlPivotConfig,
): string | null {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  const context = ctx.pivotEditContextRef.current
  if (!runtime || !state || !context) return t('appWorkbookNotReady')
  const parts = pivotConfigToOpParts(config, context.fields)
  if (typeof parts === 'string') return parts
  try {
    inOneStep(runtime, state, () => {
      applyAiPivotAdd(
        runtime,
        state,
        {
          op: 'add_pivot',
          sheetId: context.sourceSheetId,
          ...(context.targetSheetId === context.sourceSheetId
            ? {}
            : { targetSheetId: context.targetSheetId }),
          sourceRange: context.sourceRange,
          targetCell: config.targetCell,
          ...parts,
        },
        {
          pivotPath: context.pivotPath,
          cachePath: context.cachePath,
          oldBounds: context.oldBounds,
        },
      )
      panelsAfterPivotEdit(ctx, context.pivotPath)
    })
    ctx.setPendingEdits(journalSize(state.editJournal), `${context.targetSheetId} pivot table`)
    ctx.setMessage(t('appPivotLayoutUpdated'))
    return null
  } catch (error) {
    return error instanceof Error ? error.message : t('appPivotEditFailed')
  }
}

export function getSourceRange(ctx: PivotActionContext): string {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!range || !worksheet) return ''
  const source = resolvePivotSource(
    worksheet,
    {
      startRow: range.getRow(),
      startColumn: range.getColumn(),
      endRow: range.getRow() + range.getHeight() - 1,
      endColumn: range.getColumn() + range.getWidth() - 1,
    },
    ctx.lazyWorkbookRef.current,
  )
  const start = `${columnLabel(source.startColumn)}${source.startRow + 1}`
  const end = `${columnLabel(source.endColumn)}${source.endRow + 1}`
  return `${start}:${end}`
}

export function isSelectionInPivot(ctx: PivotActionContext): boolean {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  if (!runtime || !state) return false
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!worksheet || !range) return false
  const selRow = range.getRow()
  const selCol = range.getColumn()
  const selEndRow = selRow + range.getHeight() - 1
  const selEndCol = selCol + range.getWidth() - 1
  return pivotAreas(state, worksheet.getSheetId()).some(
    (pivot) =>
      selRow <= pivot.endRow &&
      selEndRow >= pivot.startRow &&
      selCol <= pivot.endColumn &&
      selEndCol >= pivot.startColumn,
  )
}

/// Data › Refresh All: every pivot table on every sheet, one journaled pass.
export function handleRefreshAllPivots(ctx: PivotActionContext): string | null {
  const state = ctx.lazyWorkbookRef.current
  if (!ctx.univerRef.current || !state) return t('appOpenXlsxFirst')
  const workbook = ctx.univerRef.current.univerAPI.getActiveWorkbook()
  // the file still lists a sheet deleted since
  const pivotSheets = state.file.sheets.filter(
    ({ id }) => workbook?.getSheetBySheetId(id) && sheetPivots(state, id).length > 0,
  )
  if (pivotSheets.length === 0) return t('appWorkbookNoPivot')
  let count = 0
  try {
    // every pivot of the workbook in one undo step
    pivotStep(ctx, () => {
      for (const sheet of pivotSheets) count += refreshSheetPivots(ctx, sheet.id)
    })
  } catch (e) {
    return e instanceof Error ? e.message : t('appRefreshFailed')
  }
  ctx.setMessage(t('appPivotsRefreshed', { count }))
  return null
}

export function handleRefreshPivot(ctx: PivotActionContext): string | null {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  if (!runtime || !state) return t('appOpenXlsxFirst')
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  if (!worksheet) return t('appNoActiveSheet')
  const sheetId = worksheet.getSheetId()
  if (sheetPivots(state, sheetId).length === 0) return t('appCurrentSheetNoPivot')
  try {
    const count = refreshPivotTables(ctx, sheetId)
    ctx.setMessage(t('appPivotsRefreshed', { count }))
    return null
  } catch (e) {
    return e instanceof Error ? e.message : t('appRefreshFailed')
  }
}

/// Slicers and timelines both apply through the pivot's per-field hidden-items
/// state, so a field can carry at most one filter panel: a second one on the
/// same field would silently overwrite (and on removal, wholesale clear) the
/// first one's selection. Both pickers exclude fields already taken.
function fieldsWithFilterPanel(ctx: PivotActionContext, pivotPath: string): Set<number> {
  const taken = new Set<number>()
  for (const slicer of ctx.slicers) {
    if (slicer.pivotPath === pivotPath) taken.add(slicer.field)
  }
  for (const timeline of ctx.timelines) {
    if (timeline.pivotPath === pivotPath) taken.add(timeline.field)
  }
  return taken
}

/** The pivot at the selection for a field picker, or null once the user is told why not. */
function pickerPivot(
  ctx: PivotActionContext,
): { found: FoundPivot; definition: WorkbookPivotDefinition; taken: Set<number> } | null {
  const state = ctx.lazyWorkbookRef.current
  if (!state) {
    ctx.setMessage(t('appSlicerNeedsFile'))
    return null
  }
  const found = findPivotAtSelection(ctx)
  if (!found) {
    ctx.setMessage(t('appCursorNotInPivot'))
    return null
  }
  if (!found.definition) {
    ctx.setMessage(t('appPivotDefNotLoaded'))
    return null
  }
  const { definition, pivot } = found
  return {
    found,
    // what a report filter hides has no place in a new pivot's journal entry
    definition:
      newPivotIndex(state, pivot.path) < 0 ? definition : { ...definition, pageFields: [] },
    taken: fieldsWithFilterPanel(ctx, pivot.path),
  }
}

/** The pivot's row, column and report-filter fields, each once. */
function dimensionFields(definition: WorkbookPivotDefinition): number[] {
  const fields = [
    ...definition.rowFields,
    ...definition.colFields,
    ...definition.pageFields.map((page) => page.field),
  ]
  return [...new Set(fields.filter((field) => field >= 0))]
}

/// Insert slicer: when the cursor hits a pivot, open the field picker
/// (row/column/report-filter dimension fields).
export function handleOpenSlicerPicker(ctx: PivotActionContext): void {
  const picked = pickerPivot(ctx)
  if (!picked) return
  const { found, definition, taken } = picked
  const fields: { field: number; name: string }[] = []
  for (const field of dimensionFields(definition)) {
    fields.push({
      field,
      name: definition.fields[field]?.name ?? t('appFieldN', { n: field + 1 }),
    })
  }
  if (fields.length === 0) {
    ctx.setMessage(t('appPivotNoSlicerFields'))
    return
  }
  const available = fields.filter((entry) => !taken.has(entry.field))
  if (available.length === 0) {
    ctx.setMessage(t('appFieldFilterTaken'))
    return
  }
  ctx.openFieldPicker('slicer', {
    sheetId: found.sheetId,
    pivotPath: found.pivot.path,
    fields: available,
  })
}

/** What a slicer shows of a field: its members and those not hidden; null without any. */
function slicerMembers(
  definition: WorkbookPivotDefinition,
  field: number,
): Pick<SlicerUiState, 'members' | 'selected'> | null {
  const members: SlicerMember[] = []
  const selected: number[] = []
  definition.fieldItems[field]?.forEach((item, member) => {
    if (item.x === null) return
    const shared = definition.fields[field]?.sharedItems[item.x]
    members.push({
      member,
      label:
        shared === null || shared === undefined || shared === '' ? t('appBlank') : String(shared),
    })
    if (!item.hidden) selected.push(member)
  })
  return members.length === 0 ? null : { members, selected }
}

/// Creates the slicer panel after field selection: members come from the pivot
/// cache's sharedItems; initial selection = currently visible (unhidden)
/// members. Returns an error message; null = success.
export function handleCreateSlicer(
  ctx: PivotActionContext,
  picker: PivotFieldPicker,
  field: number,
): string | null {
  const state = ctx.lazyWorkbookRef.current
  if (!state) return t('appSlicerPivotStale')
  const definition = pivotDefinition(state, picker.pivotPath)
  if (!definition) return t('appPivotDefNotLoaded')
  const shown = slicerMembers(definition, field)
  if (!shown) return t('appFieldNoMembers')
  const slicer: SlicerUiState = {
    id: `slicer-${Date.now().toString(36)}-${ctx.slicers.length + 1}`,
    sheetId: picker.sheetId,
    pivotPath: picker.pivotPath,
    field,
    fieldName: definition.fields[field]?.name ?? t('appFieldN', { n: field + 1 }),
    ...shown,
  }
  ctx.setSlicers((current) => [...current, slicer])
  ctx.setMessage(t('appSlicerCreated', { name: slicer.fieldName }))
  return null
}

/// Applies the slicer's selection to the pivot: unselected members become
/// hidden entries, the layout is rebuilt and recomputed, and the output area is
/// rewritten wholesale via the refresh "growth" path (the layout may shrink or
/// recover). Returns an error message; null = success (incl. no-change no-ops).
function applySlicerSelection(
  ctx: PivotActionContext,
  // Both slicers and timelines apply through here (same hidden-items model).
  slicer: { readonly sheetId: string; readonly pivotPath: string; readonly field: number },
  selectedMembers: readonly number[] | null,
): string | null {
  const state = ctx.lazyWorkbookRef.current
  const runtime = ctx.univerRef.current
  if (!state || !runtime) return t('appOpenXlsxFirst')
  if (!state.formulaMode || !state.flags.preloadComplete) {
    return t('appSlicerNeedsFullLoad')
  }
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const sheetMeta = state.file.sheets.find((sheet) => sheet.id === slicer.sheetId)
  const pivot = sheetPivots(state, slicer.sheetId).find(({ path }) => path === slicer.pivotPath)
  if (!workbook || !sheetMeta || !pivot) return t('appSlicerPivotMissing')
  const target = workbook.getSheetBySheetId(slicer.sheetId)
  if (!target) return t('appSlicerSheetMissing')
  const definition = pivotDefinition(state, pivot.path)
  if (!definition) return t('appPivotDefNotLoaded')
  const sourceSheet = workbook.getSheetBySheetId(pivotSourceSheetId(state, pivot.path) ?? '')
  if (!sourceSheet) return t('appPivotSourceSheetMissing', { name: definition.sourceSheet })
  try {
    const { values: sourceValues, cell } = readPivotSourceGrid(
      sourceSheet.getRange(definition.sourceRef),
      ctx.lazyWorkbookRef.current?.file.date1904 === true,
      pivotSourceValueFields(definition),
    )
    const next = applyPivotSlicer(definition, sourceValues, slicer.field, selectedMembers)
    if (next === definition) return null
    const { data } = recomputePivotData(next, sourceValues)
    const bounds = parseRange(definition.outputRef)
    const newOutputRef = applyGrownPivotOutput(target, next, data, bounds, cell)
    adoptPivotOutput(state, sheetMeta, pivot, next, bounds, newOutputRef)
    ctx.setPendingEdits(journalSize(state.editJournal), `${slicer.sheetId} pivot table`)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : t('appSlicerFilterFailed')
  }
}

/** Puts a panel's next state in its place (null: takes it away), with Undo. */
function swapPanel<P extends SlicerUiState | TimelineUiState>(
  ctx: PivotActionContext,
  setPanels: (update: (current: readonly P[]) => readonly P[]) => void,
  panels: readonly P[],
  panel: P,
  next: P | null,
): void {
  // Select all with all of them selected
  if (JSON.stringify(next) === JSON.stringify(panel)) return
  // panels made or taken away since are no part of the step: only this one is put back
  const at = panels.indexOf(panel)
  const put = (to: P | null) => () =>
    setPanels((current) => {
      const others = current.filter((entry) => entry.id !== panel.id)
      return to ? [...others.slice(0, at), to, ...others.slice(at)] : others
    })
  put(next)()
  pushVisualUndo(ctx.univerRef.current!, { undo: put(panel), redo: put(next) })
}

/**
 * After Edit PivotTable its panels show what the new layout shows. One it has nothing for goes,
 * as no command could change or remove it: its field is no longer laid out, or the PivotTable is
 * the file's, whose new definition is read only after a save.
 */
function syncSlicers(ctx: PivotActionContext, path: string, definition: FoundPivot['definition']) {
  const { slicers } = ctx
  for (const slicer of slicers) {
    if (slicer.pivotPath !== path) continue
    const shown = definition ? slicerMembers(definition, slicer.field) : null
    swapPanel(ctx, ctx.setSlicers, slicers, slicer, shown && { ...slicer, ...shown })
  }
}

export function panelsAfterPivotEdit(ctx: PivotActionContext, pivotPath: string): void {
  const definition = pivotDefinition(ctx.lazyWorkbookRef.current!, pivotPath)
  syncSlicers(ctx, pivotPath, definition)
  const { timelines } = ctx
  for (const timeline of timelines) {
    if (timeline.pivotPath !== pivotPath) continue
    const { sharedItems = [], grouping } = definition?.fields[timeline.field] ?? {}
    const domain = grouping
      ? null
      : timelineDomainOf(sharedItems, definition?.fieldItems[timeline.field] ?? [])
    const next = domain && { ...timeline, ...domain, range: null }
    swapPanel(ctx, ctx.setTimelines, timelines, timeline, next)
  }
}

/**
 * A panel's new filter on its pivot, and the panel as it is then (null: taken away), as one
 * undo step. A filter that cannot be applied changes neither; the user is told why.
 */
function filterFromPanel<P extends SlicerUiState | TimelineUiState>(
  ctx: PivotActionContext,
  setPanels: (update: (current: readonly P[]) => readonly P[]) => void,
  panels: readonly P[],
  panel: P,
  selected: readonly number[] | null,
  next: P | null,
): boolean {
  const failure = pivotStep(ctx, () => {
    const refused = applySlicerSelection(ctx, panel, selected)
    if (refused !== null) return refused
    swapPanel(ctx, setPanels, panels, panel, next)
    return null
  })
  if (failure !== null) ctx.setMessage(failure)
  return failure === null
}

export function handleSlicerToggle(
  ctx: PivotActionContext,
  slicerId: string,
  member: number,
): void {
  const slicer = ctx.slicers.find((entry) => entry.id === slicerId)
  if (!slicer) return
  const next = slicer.selected.includes(member)
    ? slicer.selected.filter((entry) => entry !== member)
    : [...slicer.selected, member].sort((a, b) => a - b)
  if (next.length === 0) {
    ctx.setMessage(t('appSlicerKeepOne'))
    return
  }
  const panel = { ...slicer, selected: next }
  if (filterFromPanel(ctx, ctx.setSlicers, ctx.slicers, slicer, next, panel))
    ctx.setMessage(t('appSlicerApplied', { name: slicer.fieldName }))
}

export function handleSlicerSelectAll(ctx: PivotActionContext, slicerId: string): void {
  const slicer = ctx.slicers.find((entry) => entry.id === slicerId)
  if (!slicer) return
  const panel = { ...slicer, selected: slicer.members.map((item) => item.member) }
  if (filterFromPanel(ctx, ctx.setSlicers, ctx.slicers, slicer, null, panel))
    ctx.setMessage(t('appSlicerCleared', { name: slicer.fieldName }))
}

export function handleRemoveSlicer(ctx: PivotActionContext, slicerId: string): void {
  const slicer = ctx.slicers.find((entry) => entry.id === slicerId)
  if (!slicer) return
  if (filterFromPanel(ctx, ctx.setSlicers, ctx.slicers, slicer, null, null))
    ctx.setMessage(t('appSlicerRemoved', { name: slicer.fieldName }))
}

/// Insert timeline: like the slicer picker, but only ungrouped fields whose
/// non-blank cache items all parse as dates qualify.
export function handleOpenTimelinePicker(ctx: PivotActionContext): void {
  const picked = pickerPivot(ctx)
  if (!picked) return
  const { found, definition, taken } = picked
  const fields: { field: number; name: string }[] = []
  for (const field of dimensionFields(definition)) {
    const meta = definition.fields[field]
    if (!meta || meta.grouping !== undefined) continue
    if (timelineDomainOf(meta.sharedItems, definition.fieldItems[field] ?? []) === null) continue
    fields.push({ field, name: meta.name || t('appFieldN', { n: field + 1 }) })
  }
  if (fields.length === 0) {
    ctx.setMessage(t('appTimelineNoDateFields'))
    return
  }
  const available = fields.filter((entry) => !taken.has(entry.field))
  if (available.length === 0) {
    ctx.setMessage(t('appFieldFilterTaken'))
    return
  }
  ctx.openFieldPicker('timeline', {
    sheetId: found.sheetId,
    pivotPath: found.pivot.path,
    fields: available,
  })
}

/// Creates the timeline panel after field selection. Returns an error message;
/// null = success.
export function handleCreateTimeline(
  ctx: PivotActionContext,
  picker: PivotFieldPicker,
  field: number,
): string | null {
  const state = ctx.lazyWorkbookRef.current
  if (!state) return t('appSlicerPivotStale')
  const definition = pivotDefinition(state, picker.pivotPath)
  if (!definition) return t('appPivotDefNotLoaded')
  const meta = definition.fields[field]
  const domain = timelineDomainOf(meta?.sharedItems ?? [], definition.fieldItems[field] ?? [])
  if (!domain) return t('appTimelineNoDateFields')
  const timeline: TimelineUiState = {
    id: `timeline-${Date.now().toString(36)}-${ctx.timelines.length + 1}`,
    sheetId: picker.sheetId,
    pivotPath: picker.pivotPath,
    field,
    fieldName: meta?.name || t('appFieldN', { n: field + 1 }),
    members: domain.members,
    minMonth: domain.minMonth,
    maxMonth: domain.maxMonth,
    range: null,
  }
  ctx.setTimelines((current) => [...current, timeline])
  ctx.setMessage(t('appTimelineCreated', { name: timeline.fieldName }))
  return null
}

/// Applies a month range (null = clear) through the slicer mechanism.
export function handleTimelineRange(
  ctx: PivotActionContext,
  timelineId: string,
  range: { readonly start: MonthKey; readonly end: MonthKey } | null,
): void {
  const timeline = ctx.timelines.find((entry) => entry.id === timelineId)
  if (!timeline) return
  const selected = timelineSelection(
    { members: timeline.members, minMonth: timeline.minMonth, maxMonth: timeline.maxMonth },
    range,
  )
  if (selected !== null && selected.length === 0) {
    ctx.setMessage(t('appTimelineEmptyRange'))
    return
  }
  const panel = { ...timeline, range }
  if (!filterFromPanel(ctx, ctx.setTimelines, ctx.timelines, timeline, selected, panel)) return
  ctx.setMessage(
    range === null
      ? t('appTimelineCleared', { name: timeline.fieldName })
      : t('appTimelineApplied', { name: timeline.fieldName }),
  )
}

export function handleRemoveTimeline(ctx: PivotActionContext, timelineId: string): void {
  const timeline = ctx.timelines.find((entry) => entry.id === timelineId)
  if (!timeline) return
  if (filterFromPanel(ctx, ctx.setTimelines, ctx.timelines, timeline, null, null))
    ctx.setMessage(t('appTimelineRemoved', { name: timeline.fieldName }))
}
