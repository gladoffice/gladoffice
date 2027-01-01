// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Chart/shape edit handlers (the chartEditRef/chartVectorRef/shapeEditRef
 * implementations) and the live chart↔data sync. Extracted from App.tsx;
 * the App component passes a VisualSyncContext built fresh per call so refs
 * and state never go stale.
 */
import { ICommandService } from '@univerjs/core'
import {
  SetFormulaCalculationResultMutation,
  type ISetFormulaCalculationResultMutation,
} from '@univerjs/engine-formula'
import { parseRange, rangeCellCount } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { awaitsResults } from './calc-options'
import { chartCategoryVector, seriesOrientation } from './chart-category-vector'
import {
  applyChartStateEdit,
  refIntersects,
  splitSheetRef,
  type CellBounds,
  type ChartVisualState,
  type SheetVisual,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { blanksOf } from '@gladoffice/xlsx-gateway/glad/chart-values'
import { CHART_GRID_CELLS } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import type { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import type { WorkbookVisualObject } from '../shared/desktop-api'
import {
  cacheLessRefs,
  gridRefs,
  hasPendingFormulaCells,
  unionBounds,
  type ChartGridValue,
} from './chart-sync-pending'
import {
  isSheetRemoved,
  journalSize,
  recordChartEdit,
  recordVisualEdit,
  removeVisualAdd,
  updateVisualAdd,
} from './edit-journal'
import { placeInCell } from './cell-picture-actions'
import { isCellPicture } from './workbook-picture'
import { t } from './i18n/locale'
import {
  captureVisualJournal,
  pushVisualUndo,
  readChartGrid,
  readChartRangeVector,
  readDemoChartRangeVector,
  restoreVisualJournal,
} from './univer-sync'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import type { pendingEditsReporter } from './app/save-status'
import type { ChartEditData, ChartVectorRead, ShapeEditChanges } from './WorkbookVisuals'
import { clearVisualSelection } from './visual-state'

/** The App refs/state the visual edit/sync handlers need; built fresh per call. */
export interface VisualSyncContext {
  adapterRef: { readonly current: InMemoryWorkbookAdapter }
  univerRef: { readonly current: UniverRuntime | null }
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  chartSyncRef: {
    readonly current: {
      timer: ReturnType<typeof setTimeout> | null
      dirty: Map<string, CellBounds>
    }
  }
  setMessage: (message: string) => void
  setPendingEdits: ReturnType<typeof pendingEditsReporter>
  refreshLazyVisuals: (state: LazyWorkbookState) => void
  refreshDemoVisuals: () => void
}

/// Live chart↔data sync: cell edits touching a series' `c:f` reference
/// refresh that series' cache after a debounce. Silent by design — no undo
/// step (undoing the cell edit re-syncs the chart back), no message.
export function queueChartDataSync(
  ctx: VisualSyncContext,
  sheetId: string,
  bounds: CellBounds,
): void {
  const previous = ctx.chartSyncRef.current.dirty.get(sheetId)
  ctx.chartSyncRef.current.dirty.set(sheetId, unionBounds(previous, bounds))
  if (ctx.chartSyncRef.current.timer) clearTimeout(ctx.chartSyncRef.current.timer)
  ctx.chartSyncRef.current.timer = setTimeout(() => {
    ctx.chartSyncRef.current.timer = null
    void runChartDataSync(ctx)
  }, 500)
}

/** The charts over formula cells follow each calculation: those whose ranges it wrote into. */
export function followCalculation(
  runtime: UniverRuntime,
  context: () => VisualSyncContext,
): { dispose(): void } {
  const commands = runtime.univer.__getInjector().get(ICommandService)
  return commands.onCommandExecuted(({ id, params }) => {
    if (id !== SetFormulaCalculationResultMutation.id) return
    const ctx = context()
    const state = ctx.lazyWorkbookRef.current
    const unitId = runtime.univerAPI.getActiveWorkbook()?.getId()
    // cells still to be loaded would read as zeros; the loading ends with a calculation of all
    if (unitId === undefined || state?.flags.preloadRunning) return
    const written = (params as ISetFormulaCalculationResultMutation).unitData[unitId]
    const wrote = (sheetId: string, area: CellBounds) => {
      const rows = written?.[sheetId]
      if (!rows || rangeCellCount(area) > CHART_GRID_CELLS) return false
      for (let row = area.startRow; row <= area.endRow; row += 1)
        for (let column = area.startColumn; column <= area.endColumn; column += 1)
          if (rows[row]?.[column] !== undefined) return true
      return false
    }
    for (const { visualId } of liveCharts(ctx)) queueChartRefResync(ctx, visualId, wrote)
  })
}

/** The longest a save waits for results that it writes as values. */
const SAVE_WAIT_MS = 2000

/** Before a save: the charts and the arrays of the file have the results of the edits made so far.
 *  Those of a fixed area can become values (fixed-arrays.ts), and those of a dynamic one count as
 *  held, so as current, until the first calculation (file-spills.ts). */
export async function settleForSave(ctx: VisualSyncContext): Promise<void> {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  if (!runtime || !state) return
  if (liveCharts(ctx).length === 0 && state.arrayFormulas.size === 0) return
  for (const end = Date.now() + SAVE_WAIT_MS; awaitsResults(runtime, state) && Date.now() < end;)
    await new Promise((resolve) => setTimeout(resolve, 20))
  const sync = ctx.chartSyncRef.current
  if (!sync.timer) return
  clearTimeout(sync.timer)
  sync.timer = null
  await runChartDataSync(ctx)
}

/// Every chart with this session's edits.
function liveCharts(
  ctx: VisualSyncContext,
): { editKey: string; visualId: string; chart: ChartVisualState }[] {
  const state = ctx.lazyWorkbookRef.current
  return state
    ? [...state.file.visuals, ...state.editJournal.visualAdds]
        .filter(
          (visual) =>
            visual.kind === 'chart' &&
            visual.chart &&
            !state.editJournal.visualEdits.get(visual.id)?.remove,
        )
        .map((visual) => ({
          editKey: visual.chartPath ?? visual.id,
          visualId: visual.id,
          chart: applyChartStateEdit(
            visual.chart as ChartVisualState,
            visual.chartPath ? state.editJournal.chartEdits.get(visual.chartPath) : undefined,
          ),
        }))
    : ctx.adapterRef.current.getSnapshot().sheets.flatMap((sheet) =>
        (sheet.visuals ?? []).map((visual) => ({
          editKey: visual.id,
          visualId: visual.id,
          chart: visual.chart,
        })),
      )
}

async function runChartDataSync(ctx: VisualSyncContext): Promise<void> {
  const runtime = ctx.univerRef.current
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!runtime || !workbook) return
  const dirty = new Map(ctx.chartSyncRef.current.dirty)
  ctx.chartSyncRef.current.dirty.clear()
  if (dirty.size === 0) return
  const state = ctx.lazyWorkbookRef.current
  const sheetNames = new Map(
    workbook.getSheets().map((sheet) => [sheet.getSheetId(), sheet.getSheetName()] as const),
  )
  const sheetIdByName = new Map([...sheetNames].map(([id, name]) => [name, id]))
  const touched = (ref: string | undefined): boolean =>
    ref !== undefined &&
    [...dirty].some(([sheetId, bounds]) => {
      const name = sheetNames.get(sheetId)
      return name !== undefined && refIntersects(ref, name, bounds)
    })
  const valuesOrientation = (ref: string | undefined) => {
    const split = ref === undefined ? null : splitSheetRef(ref)
    try {
      return split ? seriesOrientation(parseRange(split.range)) : undefined
    } catch {
      return undefined
    }
  }
  const resolveRef = (ref: string): { sheetId: string; range: string } | null => {
    const split = splitSheetRef(ref)
    const sheetId = split ? sheetIdByName.get(split.sheetName) : undefined
    return split && sheetId !== undefined ? { sheetId, range: split.range } : null
  }
  // Formula cells with no value to read would bake as 0 — a journaled
  // formula on a streamed workbook, or one the engine has not evaluated yet.
  const readValues = async (
    ref: string,
  ): Promise<{ vector: ChartGridValue[]; pendingFormula: boolean } | null> => {
    const resolved = resolveRef(ref)
    if (!resolved) return null
    try {
      if (state) {
        const grid = await readChartGrid(state, runtime, resolved.sheetId, resolved.range)
        return { vector: grid.values.flat(), pendingFormula: grid.pendingFormula }
      }
      const target = workbook.getSheetBySheetId(resolved.sheetId)
      if (!target) return null
      const range = target.getRange(resolved.range)
      return {
        vector: (range.getValues() as ChartGridValue[][]).flat(),
        pendingFormula: hasPendingFormulaCells(range.getCellDatas().flat()),
      }
    } catch {
      return null
    }
  }
  const readGrid = async (ref: string): Promise<ChartGridValue[][] | null> => {
    const resolved = resolveRef(ref)
    if (!resolved) return null
    try {
      if (state)
        return (await readChartGrid(state, runtime, resolved.sheetId, resolved.range)).values
      const target = workbook.getSheetBySheetId(resolved.sheetId)
      return target ? (target.getRange(resolved.range).getValues() as ChartGridValue[][]) : null
    } catch {
      return null
    }
  }
  // a calculation of a workbook nobody changed, as after opening, writes nothing into its charts
  const unchanged = state !== null && journalSize(state.editJournal) === 0
  let changed = false
  for (const { editKey, visualId, chart } of liveCharts(ctx)) {
    const seriesEdits: NonNullable<ChartEditData['series']>[number][] = []
    // A cache-less file vector (no strCache/numCache) reads back as [] —
    // there is nothing to refresh, and "refreshing" it would bake grid
    // values into the XML. The renderer hydrates such charts from the grid
    // instead; a reinstall below re-runs that hydration with the new values.
    let staleHydration = false
    for (const [index, series] of chart.series.entries()) {
      const wantValues = touched(series.valuesRef)
      const wantCategories = touched(series.categoriesRef)
      if (cacheLessRefs(series, touched).length > 0) staleHydration = true
      if (unchanged || (!wantValues && !wantCategories)) continue
      const entry: NonNullable<ChartEditData['series']>[number] = { index }
      if (wantValues && series.valuesRef && series.values.length > 0) {
        const read = await readValues(series.valuesRef)
        // the end of its calculation asks again (followCalculation)
        if (read && !read.pendingFormula) {
          const values = read.vector.map((value) => {
            const numeric = typeof value === 'number' ? value : Number(String(value ?? '').trim())
            return Number.isFinite(numeric) ? numeric : 0
          })
          const { blanks } = blanksOf(read.vector)
          if (JSON.stringify([values, blanks]) !== JSON.stringify([series.values, series.blanks])) {
            entry.values = values
            if (blanks) entry.blanks = blanks
            entry.valuesRef = series.valuesRef
          }
        }
      }
      if (wantCategories && series.categoriesRef && series.categories.length > 0) {
        const grid = await readGrid(series.categoriesRef)
        const vector = grid
          ? chartCategoryVector(grid, series.categories.length, valuesOrientation(series.valuesRef))
          : null
        if (vector) {
          const categories = vector.map((value) => String(value ?? '').slice(0, 255))
          if (JSON.stringify(categories) !== JSON.stringify(series.categories)) {
            entry.categories = categories
            entry.categoriesRef = series.categoriesRef
          }
        }
      }
      if (entry.values !== undefined || entry.categories !== undefined) seriesEdits.push(entry)
    }
    if (seriesEdits.length === 0) {
      if (staleHydration) changed = true
      continue
    }
    changed = true
    const edit: ChartEditData = { series: seriesEdits }
    if (!state) {
      const before = ctx.adapterRef.current.findVisual(visualId)
      if (before) {
        ctx.adapterRef.current.replaceVisual(visualId, {
          ...before,
          chart: applyChartStateEdit(before.chart, edit),
        })
      }
    } else if (editKey.startsWith('xl/')) {
      recordChartEdit(state.editJournal, editKey, edit)
    } else {
      const adds = state.editJournal.visualAdds
      const at = adds.findIndex((candidate) => candidate.id === visualId)
      const current = adds[at]
      if (current?.chart) {
        adds[at] = {
          ...current,
          chart: applyChartStateEdit(current.chart, edit) as WorkbookVisualObject['chart'],
        }
      }
    }
    if (state) ctx.setPendingEdits(journalSize(state.editJournal), '', 'chart data after its cells')
  }
  if (!changed) return
  if (state) ctx.refreshLazyVisuals(state)
  else ctx.refreshDemoVisuals()
}

/// The silent chart↔data sync records no undo step, so an undo/redo that
/// restores a whole journal snapshot may wipe synced series data. Queueing
/// the chart's own references re-converges it onto the live cell values.
function queueChartRefResync(
  ctx: VisualSyncContext,
  key: string,
  wanted: (sheetId: string, area: CellBounds) => boolean = () => true,
): void {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  if (!workbook) return
  const sheetIdByName = new Map(
    workbook.getSheets().map((sheet) => [sheet.getSheetName(), sheet.getSheetId()] as const),
  )
  const found = liveCharts(ctx).find(({ editKey, visualId }) => editKey === key || visualId === key)
  for (const series of found?.chart.series ?? []) {
    for (const ref of [series.valuesRef, series.categoriesRef, ...gridRefs(series)]) {
      if (ref === undefined) continue
      const split = splitSheetRef(ref)
      const sheetId = split ? sheetIdByName.get(split.sheetName) : undefined
      if (!split || sheetId === undefined) continue
      try {
        const area = parseRange(split.range)
        if (wanted(sheetId, area)) queueChartDataSync(ctx, sheetId, area)
      } catch {
        // Unparseable refs never sync, so there is nothing to restore.
      }
    }
  }
}

/// Demo charts bake edits straight into the snapshot visual. Deliberately
/// no adapter history entry: the Univer undo stack owns interactive ops,
/// while adapter history keeps owning AI plan applies.
function applyDemoVisualChange(
  ctx: VisualSyncContext,
  visualId: string,
  mutate: (before: SheetVisual) => SheetVisual | null,
): boolean {
  const runtime = ctx.univerRef.current
  if (!runtime) return false
  const before = ctx.adapterRef.current.findVisual(visualId)
  if (!before) return false
  const after = mutate(before)
  ctx.adapterRef.current.replaceVisual(visualId, after)
  ctx.refreshDemoVisuals()
  pushVisualUndo(runtime, {
    undo: () => {
      ctx.adapterRef.current.replaceVisual(visualId, before)
      ctx.refreshDemoVisuals()
    },
    redo: () => {
      ctx.adapterRef.current.replaceVisual(visualId, after)
      ctx.refreshDemoVisuals()
    },
  })
  return true
}

/** The chartEditRef implementation. */
export function applyChartEdit(ctx: VisualSyncContext, editKey: string, edit: ChartEditData): void {
  const state = ctx.lazyWorkbookRef.current
  const runtime = ctx.univerRef.current
  if (!runtime) return
  if (!state) {
    const applied = applyDemoVisualChange(ctx, editKey, (before) =>
      before.chart
        ? { ...before, chart: applyChartStateEdit(before.chart, edit) as SheetVisual['chart'] }
        : before,
    )
    ctx.setMessage(applied ? t('appChartUpdated') : t('appChartNotEditable'))
    return
  }
  if (editKey.startsWith('xl/')) {
    // File chart: the edit journals against its chart part.
    const before = state.editJournal.chartEdits.get(editKey)
    recordChartEdit(state.editJournal, editKey, edit)
    const after = state.editJournal.chartEdits.get(editKey)
    pushVisualUndo(runtime, {
      undo: () => {
        if (before === undefined) state.editJournal.chartEdits.delete(editKey)
        else state.editJournal.chartEdits.set(editKey, before)
        ctx.refreshLazyVisuals(state)
        queueChartRefResync(ctx, editKey)
      },
      redo: () => {
        if (after === undefined) state.editJournal.chartEdits.delete(editKey)
        else state.editJournal.chartEdits.set(editKey, after)
        ctx.refreshLazyVisuals(state)
        queueChartRefResync(ctx, editKey)
      },
    })
  } else {
    // Session-added chart: bake the edit into the journaled visual, so the
    // save writes the final object (no chart part exists yet).
    const adds = state.editJournal.visualAdds
    const index = adds.findIndex((candidate) => candidate.id === editKey)
    const before = adds[index]
    if (!before?.chart) {
      ctx.setMessage(t('appChartNotEditable'))
      return
    }
    const after = {
      ...before,
      chart: applyChartStateEdit(before.chart, edit) as WorkbookVisualObject['chart'],
    }
    adds[index] = after
    pushVisualUndo(runtime, {
      undo: () => {
        const at = state.editJournal.visualAdds.findIndex((candidate) => candidate.id === editKey)
        if (at >= 0) state.editJournal.visualAdds[at] = before
        ctx.refreshLazyVisuals(state)
        queueChartRefResync(ctx, editKey)
      },
      redo: () => {
        const at = state.editJournal.visualAdds.findIndex((candidate) => candidate.id === editKey)
        if (at >= 0) state.editJournal.visualAdds[at] = after
        ctx.refreshLazyVisuals(state)
        queueChartRefResync(ctx, editKey)
      },
    })
  }
  ctx.setPendingEdits(journalSize(state.editJournal), `chart ${editKey}`)
  ctx.setMessage(t('appChartEditRecorded'))
  ctx.refreshLazyVisuals(state)
}

/** The chartVectorRef implementation. */
export function readChartVector(
  ctx: VisualSyncContext,
  editKey: string,
  rangeText: string,
): Promise<ChartVectorRead> {
  const state = ctx.lazyWorkbookRef.current
  const runtime = ctx.univerRef.current
  if (!runtime) return Promise.reject(new Error('Workbook not ready.'))
  if (!state) return readDemoChartRangeVector(runtime, ctx.adapterRef.current, editKey, rangeText)
  return readChartRangeVector(state, runtime, editKey, rangeText)
}

/**
 * Whether the visual is in the workbook now: added this session, or in the file, not
 * removed and on a sheet that is still there (a linked tab's target, image-editor.md).
 */
export function visualPresent(state: LazyWorkbookState, visualId: string): boolean {
  const journal = state.editJournal
  if (journal.visualAdds.some((visual) => visual.id === visualId)) return true
  const visual = state.file.visuals.find((candidate) => candidate.id === visualId)
  return (
    !!visual &&
    !journal.visualEdits.get(visualId)?.remove &&
    !isSheetRemoved(journal, visual.sheetId)
  )
}

/** Whether alternative text can be written on it: not on a part of a group, which has no place of its own. */
export const visualDescribable = (state: LazyWorkbookState, visualId: string): boolean =>
  visualPresent(state, visualId) &&
  !state.file.visuals.some(({ id, drawingIndex }) => id === visualId && drawingIndex === undefined)

/** The shapeEditRef implementation: true once the change is made (one undo step). */
export function applyShapeEdit(
  ctx: VisualSyncContext,
  visualId: string,
  changes: ShapeEditChanges,
): boolean {
  const state = ctx.lazyWorkbookRef.current
  const runtime = ctx.univerRef.current
  if (!runtime) return false
  // the demo workbook keeps its pictures over the cells
  if (!state && changes.intoCell) return false
  // a picture replaced from a linked tab after the picture was deleted
  if (state && changes.imageDataUrl !== undefined && !visualPresent(state, visualId)) return false
  if (!state) {
    const applied = applyDemoVisualChange(ctx, visualId, (before) =>
      changes.remove
        ? null
        : {
            ...before,
            ...(changes.anchor ? { anchor: changes.anchor } : {}),
            ...(changes.frameSize
              ? { frameWidth: changes.frameSize.width, frameHeight: changes.frameSize.height }
              : {}),
          },
    )
    if (changes.remove) clearVisualSelection(visualId)
    ctx.setMessage(
      applied
        ? changes.remove
          ? t('appChartDeleted')
          : t('appChartMoved')
        : t('appVisualNotEditable'),
    )
    return applied
  }
  if (changes.intoCell) {
    const { url, ...cell } = changes.intoCell
    const readable = isCellPicture(url)
    const placed =
      readable &&
      placeInCell(runtime, state, cell, url, () => applyShapeEdit(ctx, visualId, { remove: true }))
    // leaving its place over the cells has just been reported as a deletion
    if (placed) ctx.setMessage(t('appPictureInserted'))
    else if (!readable) ctx.setMessage(t('appPictureBadType'))
    return placed
  }
  const chartPath = state.file.visuals.find((candidate) => candidate.id === visualId)?.chartPath
  const before = captureVisualJournal(state, visualId, chartPath)
  if (changes.remove) {
    // Session visuals just drop out of the journal; file visuals record a
    // surgical anchor removal against their drawing part.
    if (!removeVisualAdd(state.editJournal, visualId)) {
      const visual = state.file.visuals.find((candidate) => candidate.id === visualId)
      if (!visual || !recordVisualEdit(state.editJournal, visual, { remove: true })) {
        ctx.setMessage(t('appVisualNoDelete'))
        return false
      }
      // Pending edits on a deleted chart would patch a removed part.
      if (visual.chartPath !== undefined) {
        state.editJournal.chartEdits.delete(visual.chartPath)
      }
    }
    clearVisualSelection(visualId)
  } else if (!updateVisualAdd(state.editJournal, visualId, changes)) {
    const visual = state.file.visuals.find((candidate) => candidate.id === visualId)
    if (
      changes.text !== undefined ||
      (changes.anchor === undefined &&
        changes.imageDataUrl === undefined &&
        changes.altText === undefined)
    ) {
      ctx.setMessage(t('appFileVisualMoveDeleteOnly'))
      return false
    }
    if (
      !visual ||
      !recordVisualEdit(state.editJournal, visual, {
        ...(changes.anchor ? { anchor: changes.anchor } : {}),
        ...(changes.imageDataUrl
          ? {
              image: {
                mediaType: 'image/png' as const,
                base64: changes.imageDataUrl.split(',')[1]!,
              },
            }
          : {}),
        ...(changes.frameSize ? { frameSize: changes.frameSize } : {}),
        ...(changes.altText === undefined ? {} : { altText: changes.altText }),
      })
    ) {
      ctx.setMessage(t('appVisualNoMove'))
      return false
    }
  }
  const after = captureVisualJournal(state, visualId, chartPath)
  ctx.setPendingEdits(journalSize(state.editJournal), `visual ${visualId}`)
  pushVisualUndo(runtime, {
    undo: () => {
      restoreVisualJournal(state, visualId, chartPath, before)
      clearVisualSelection(visualId)
      ctx.refreshLazyVisuals(state)
      queueChartRefResync(ctx, visualId)
    },
    redo: () => {
      restoreVisualJournal(state, visualId, chartPath, after)
      clearVisualSelection(visualId)
      ctx.refreshLazyVisuals(state)
      queueChartRefResync(ctx, visualId)
    },
  })
  if (changes.imageDataUrl === undefined && changes.altText === undefined)
    ctx.setMessage(
      changes.remove
        ? t('appVisualDeleted')
        : changes.text !== undefined
          ? t('appShapeTextUpdated')
          : t('appShapeMoved'),
    )
  ctx.refreshLazyVisuals(state)
  return true
}
