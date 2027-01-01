// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Chart/shape/image insertion (ribbon and AI ops). Extracted from App.tsx;
 * the App component passes a VisualActionContext built fresh per call so
 * refs and state never go stale.
 */
import { pictureFrame } from '@gladoffice/xlsx-gateway/glad/picture-frame'
import { columnLabel, parseAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  hasNumericYearAxis,
  recommendCharts,
  type ChartRecommendations,
} from '@gladoffice/xlsx-gateway/domain/chart-recommend'
import {
  applyChartStateEdit,
  buildChartVisual,
  chartDataFromValues,
  comboSeriesSetDefaults,
  isComboChartTypes,
  type ChartStateEdit,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import { chartColorEdit } from '@gladoffice/xlsx-gateway/glad/chart-colors'
import { withCategoryFormat } from '@gladoffice/xlsx-gateway/glad/chart-values'
import { buildPivotChartData } from '@gladoffice/xlsx-gateway/domain/pivot-chart'
import { plotsPivot } from '@gladoffice/xlsx-gateway/glad/pivot-plot'
import { seriesDataEdit } from '@gladoffice/sheets-core/chart-series'
import type {
  AddChartOperation,
  AddImageOperation,
  AddShapeOperation,
  EditChartOperation,
  EditShapeOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { IRenderManagerService, Vector2 } from '@univerjs/engine-render'
import { SheetSkeletonManagerService } from '@univerjs/preset-sheets-core'
import type { WorkbookVisualObject } from '../shared/desktop-api'
import {
  isSheetRemoved,
  journalSize,
  recordVisualAdd,
  removeVisualAdd,
  updateVisualAdd,
} from './edit-journal'
import { placeInCell } from './cell-picture-actions'
import { isCellPicture } from './workbook-picture'
import { readCellFormats } from './cell-formats'
import { t } from './i18n/locale'
import { findPivotAt, findPivotAtSelection, type PivotActionContext } from './pivot-actions'
import { replotted } from './pivot-chart-replot'
import { pivotCaption, readPivotDefinition, sheetPivots, shownDefinition } from './sheet-pivots'
import {
  PICTURE_MAX_BYTES,
  PICTURE_MEDIA_TYPES,
  pictureFileProblem,
  pictureMediaType,
  pointInRect,
  type PictureAnchor,
} from './picture-paste'
import {
  a1RangeRef,
  a1RowRangeRef,
  absRangeRef,
  measureImage,
  pushVisualUndo,
  queueVisualInstall,
  readChartGridValues,
  readChartRangeVector,
} from './univer-sync'
import { activeSheetTarget, type LazyWorkbookState, type UniverRuntime } from './univer-state'
import type { ChartEditData, ChartVectorRead, ShapeEditChanges } from './WorkbookVisuals'
import { clearVisualSelection } from './visual-state'
import { blobToDataUrl, bytesToDataUrl, dataUrlBytes } from '@gladoffice/platform/base64'

/** The App refs/state the visual-insert actions need; built fresh per call. */
export interface VisualActionContext {
  adapterRef: { readonly current: InMemoryWorkbookAdapter }
  univerRef: { readonly current: UniverRuntime | null }
  lazyWorkbookRef: { current: LazyWorkbookState | null }
  visualDisposablesRef: { current: { dispose(): void }[] }
  visualInstallTimerRef: { current: ReturnType<typeof setTimeout> | null }
  chartEditRef: { current: (chartPath: string, edit: ChartEditData) => void }
  chartVectorRef: { current: (chartPath: string, range: string) => Promise<ChartVectorRead> }
  shapeEditRef: { current: (visualId: string, changes: ShapeEditChanges) => void }
  setMessage: (message: string) => void
  setRevision: (revision: number) => void
  setPendingEdits: (count: number, place: string) => void
  pivotContext: () => PivotActionContext
  queueDemoVisualInstall: (runtime: UniverRuntime) => void
  refreshLazyVisuals: (state: LazyWorkbookState) => void
}

export function queueCtxVisualInstall(ctx: VisualActionContext, runtime: UniverRuntime): void {
  queueVisualInstall(
    runtime,
    ctx.lazyWorkbookRef,
    ctx.visualDisposablesRef,
    ctx.visualInstallTimerRef,
    ctx.chartEditRef,
    ctx.chartVectorRef,
    ctx.shapeEditRef,
  )
}

function pushVisualAddUndo(
  ctx: VisualActionContext,
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  visual: WorkbookVisualObject,
): void {
  if (visual.chart && isComboChartTypes(visual.chart.chartTypes))
    visual.chart.series = comboSeriesSetDefaults(visual.chart.series)
  recordVisualAdd(state.editJournal, visual)
  ctx.setPendingEdits(
    journalSize(state.editJournal),
    `${visual.sheetId} ${visual.kind} ${visual.id}`,
  )
  pushVisualUndo(runtime, {
    undo: () => {
      removeVisualAdd(state.editJournal, visual.id)
      clearVisualSelection(visual.id)
      ctx.refreshLazyVisuals(state)
    },
    redo: () => {
      recordVisualAdd(state.editJournal, visual)
      ctx.refreshLazyVisuals(state)
    },
  })
}

/// Ribbon Insert Chart in demo mode: routes the selection through the same
/// adapter add_chart op as the AI path, so the chart lives in the snapshot
/// (undo/rebuild replay it). Values come from the snapshot — formula cells
/// carry no cached value there and read as empty.
function insertDemoChartFromSelection(
  ctx: VisualActionContext,
  runtime: UniverRuntime,
  chartKind: string,
): void {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!workbook || !worksheet || !range) {
    ctx.setMessage(t('appSelectDataRangeFirst'))
    return
  }
  if (
    chartKind !== 'column' &&
    chartKind !== 'bar' &&
    chartKind !== 'line' &&
    chartKind !== 'area' &&
    chartKind !== 'pie' &&
    chartKind !== 'doughnut' &&
    chartKind !== 'scatter' &&
    chartKind !== 'radar' &&
    chartKind !== 'combo'
  ) {
    ctx.setMessage(t('appUnsupportedChartType', { kind: chartKind }))
    return
  }
  const startRow = range.getRow()
  const startColumn = range.getColumn()
  const dataRange =
    `${columnLabel(startColumn)}${startRow + 1}` +
    `:${columnLabel(startColumn + range.getWidth() - 1)}${startRow + range.getHeight()}`
  try {
    const plan = ctx.adapterRef.current.plan({
      dslVersion: 1,
      transactionId: `ribbon-chart-${crypto.randomUUID()}`,
      baseRevision: ctx.adapterRef.current.getSnapshot().revision,
      summary: `Insert ${chartKind} chart`,
      operations: [
        {
          op: 'add_chart',
          sheetId: worksheet.getSheetId(),
          chartType: chartKind,
          dataRange,
        },
      ],
    })
    const receipt = ctx.adapterRef.current.apply(plan)
    ctx.setRevision(receipt.revision)
    ctx.queueDemoVisualInstall(runtime)
    ctx.setMessage(t('appChartInsertedDemo'))
  } catch (error: unknown) {
    ctx.setMessage(error instanceof Error ? error.message : t('appChartInsertFailed'))
  }
}

const chartTypesOf = (kind: string): { chartTypes: string[]; barDirection?: string } =>
  ['line', 'area', 'pie', 'scatter', 'radar', 'doughnut'].includes(kind)
    ? { chartTypes: [`${kind}Chart`] }
    : {
        chartTypes: kind === 'combo' ? ['barChart', 'lineChart'] : ['barChart'],
        barDirection: kind === 'bar' ? 'bar' : 'col',
      }

export async function handleInsertChart(
  ctx: VisualActionContext,
  chartKind: string,
): Promise<void> {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  if (!runtime) return
  if (!state) {
    insertDemoChartFromSelection(ctx, runtime, chartKind)
    return
  }
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!workbook || !worksheet || !range) {
    ctx.setMessage(t('appSelectDataRangeFirst'))
    return
  }
  const sheetId = worksheet.getSheetId()
  const startRow = range.getRow()
  const startColumn = range.getColumn()
  const endColumn = startColumn + range.getWidth() - 1
  const endRow = startRow + range.getHeight() - 1
  // as Excel: a chart inserted from a cell of a PivotTable is its PivotChart, which is never a
  // scatter chart
  const corner = { startRow, endRow: startRow, startColumn, endColumn: startColumn }
  const pivot = chartKind === 'scatter' ? null : findPivotAt(state, sheetId, corner)
  if (pivot && (await readPivotDefinition(state, pivot.pivot.path)))
    return handleInsertPivotChart(ctx, chartKind)
  // Sidecar-backed read: the Univer grid returns empty for cells outside
  // the streamed window on partially loaded workbooks.
  const dataRange = `${columnLabel(startColumn)}${startRow + 1}:${columnLabel(endColumn)}${endRow + 1}`
  let values: (string | number | boolean | null | undefined)[][]
  let formats: string[][]
  try {
    values = await readChartGridValues(state, runtime, sheetId, dataRange)
    formats = await readCellFormats(state, runtime, sheetId, dataRange)
  } catch (error) {
    ctx.setMessage(error instanceof Error ? error.message : t('appChartNeedsNumericColumn'))
    return
  }
  if (ctx.lazyWorkbookRef.current !== state || isSheetRemoved(state.editJournal, sheetId)) return
  // Scatter reads its X values from the first data vector.
  let parsed = chartDataFromValues(
    values,
    chartKind === 'scatter' ? { numericCategoryColumn: true } : undefined,
  )
  if (!parsed) {
    ctx.setMessage(t('appChartNeedsNumericColumn'))
    return
  }
  // Keep Year/Value selections consistent with the recommendation previews:
  // the year vector is the category axis, not a plotted series.
  if (chartKind !== 'scatter' && hasNumericYearAxis(parsed)) {
    parsed = chartDataFromValues(values, { numericCategoryColumn: true }) ?? parsed
  }
  const sheetName = worksheet.getSheetName()
  const dataStartRow = startRow + (parsed.hasHeaderRow && !parsed.byRow ? 1 : 0)
  // by-row orientation: series names come from the first column, categories
  // from the first row
  const dataStartColumn = startColumn + (parsed.hasHeaderRow && parsed.byRow ? 1 : 0)
  const visual: WorkbookVisualObject = {
    id: `added-chart-${Date.now().toString(36)}-${state.editJournal.visualAdds.length + 1}`,
    sheetId,
    kind: 'chart',
    anchor: {
      fromRow: startRow,
      fromColumn: endColumn + 2,
      fromRowOffset: 0,
      fromColumnOffset: 0,
      toRow: startRow + 15,
      toColumn: endColumn + 9,
      toRowOffset: 0,
      toColumnOffset: 0,
    },
    chart: {
      ...chartTypesOf(chartKind),
      title: parsed.series.length === 1 && parsed.series[0] ? parsed.series[0].name : 'Chart Title',
      series: parsed.series.map((series) => ({
        name: series.name,
        categories: parsed.categories,
        values: series.values,
        ...(series.blanks === undefined ? {} : { blanks: series.blanks }),
        ...(parsed.byRow
          ? {
              valuesRef: a1RowRangeRef(
                sheetName,
                startRow + series.column,
                dataStartColumn,
                endColumn,
              ),
              ...(parsed.hasCategoryColumn
                ? {
                    categoriesRef: a1RowRangeRef(sheetName, startRow, dataStartColumn, endColumn),
                  }
                : {}),
            }
          : {
              valuesRef: a1RangeRef(sheetName, series.column + startColumn, dataStartRow, endRow),
              ...(parsed.hasCategoryColumn
                ? { categoriesRef: a1RangeRef(sheetName, startColumn, dataStartRow, endRow) }
                : {}),
            }),
      })),
    },
  }
  visual.chart!.series = withCategoryFormat(
    visual.chart!.series,
    dataRange,
    values,
    (row, column) => formats[row - startRow]?.[column - startColumn],
  )
  pushVisualAddUndo(ctx, runtime, state, visual)
  queueCtxVisualInstall(ctx, runtime)
  ctx.setMessage(t('appChartInserted'))
}

/// PivotChart: creates a chart from the output area of the pivot under the
/// cursor. series/cat reference output-area cells, so the chart follows the
/// references after refresh write-back (which file chart is a PivotChart:
/// xlsx-gateway/src/glad/pivot-charts.ts).
export async function handleInsertPivotChart(
  ctx: VisualActionContext,
  chartKind: string,
): Promise<void> {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  if (!runtime) return
  if (!state) {
    ctx.setMessage(t('appPivotChartNeedsFile'))
    return
  }
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  if (!workbook || !worksheet) return
  const found = findPivotAtSelection(ctx.pivotContext())
  if (!found) {
    ctx.setMessage(t('appCursorNotInPivot'))
    return
  }
  const definition = await readPivotDefinition(state, found.pivot.path)
  if (ctx.lazyWorkbookRef.current !== state) return
  if (!definition) {
    ctx.setMessage(t('appPivotDefNotLoaded'))
    return
  }
  const bounds = parseRange(found.pivot.outputRef)
  let outputValues: (string | number | boolean | null | undefined)[][]
  try {
    outputValues = await readChartGridValues(state, runtime, found.sheetId, found.pivot.outputRef)
  } catch (error) {
    ctx.setMessage(error instanceof Error ? error.message : t('appPivotNoChartData'))
    return
  }
  if (ctx.lazyWorkbookRef.current !== state || isSheetRemoved(state.editJournal, found.sheetId))
    return
  const chartData = buildPivotChartData(
    definition,
    worksheet.getSheetName(),
    bounds,
    outputValues,
    pivotCaption(state),
  )
  if (chartData.series.length === 0) {
    ctx.setMessage(t('appPivotNoChartData'))
    return
  }
  const visual: WorkbookVisualObject = {
    id: `added-pivotchart-${Date.now().toString(36)}-${state.editJournal.visualAdds.length + 1}`,
    sheetId: found.sheetId,
    kind: 'chart',
    // Anchored in the blank space to the pivot's right (same placement as
    // regular charts landing right of the selection).
    anchor: {
      fromRow: bounds.startRow,
      fromColumn: bounds.endColumn + 2,
      fromRowOffset: 0,
      fromColumnOffset: 0,
      toRow: bounds.startRow + 15,
      toColumn: bounds.endColumn + 9,
      toRowOffset: 0,
      toColumnOffset: 0,
    },
    chart: {
      ...chartTypesOf(chartKind),
      title: chartData.title,
      ...(found.pivot.name === undefined ? {} : { pivotTable: found.pivot.name }),
      series: chartData.series.map((series) => ({
        name: series.name,
        categories: [...series.categories],
        values: [...series.values],
        ...(series.valuesRef === undefined ? {} : { valuesRef: series.valuesRef }),
        ...(series.categoriesRef === undefined ? {} : { categoriesRef: series.categoriesRef }),
      })),
    },
  }
  pushVisualAddUndo(ctx, runtime, state, visual)
  queueCtxVisualInstall(ctx, runtime)
  ctx.setMessage(
    chartData.truncated ? t('appPivotChartInsertedTruncated') : t('appPivotChartInserted'),
  )
}

/**
 * Excel-parity draw mode entry: arm the crosshair over the grid; the drawn
 * rectangle (or single click = default 1in square) becomes the shape's anchor.
 */
export function startShapeDraw(ctx: VisualActionContext, shapeType: string): void {
  const runtime = ctx.univerRef.current
  if (!runtime) return
  if (!ctx.lazyWorkbookRef.current) {
    ctx.setMessage(t('appShapeNeedsFile'))
    return
  }
  // the draw mode and its shape geometry load with the first shape drawn, not at Sheets' opening
  void import('./shape-draw').then(
    ({ startSheetShapeDraw }) =>
      startSheetShapeDraw(runtime, shapeType, (anchor) =>
        insertShapeAtAnchor(ctx, shapeType, anchor),
      ),
    (error: unknown) => ctx.setMessage(error instanceof Error ? error.message : String(error)),
  )
}

/** Insert a gallery shape at an explicit twoCellAnchor (draw-mode commit). */
function insertShapeAtAnchor(
  ctx: VisualActionContext,
  shapeType: string,
  anchor: WorkbookVisualObject['anchor'],
): void {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  if (!runtime || !state) return
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
  if (!worksheet) return
  const sheetId = worksheet.getSheetId()
  if (isSheetRemoved(state.editJournal, sheetId)) return
  const visual: WorkbookVisualObject = {
    id: `added-shape-${Date.now().toString(36)}-${state.editJournal.visualAdds.length + 1}`,
    sheetId,
    kind: 'shape',
    anchor,
    shapeType,
    fillColor: '#DDEBF7',
  }
  pushVisualAddUndo(ctx, runtime, state, visual)
  queueCtxVisualInstall(ctx, runtime)
  ctx.setMessage(t('appShapeInserted'))
}

export function handleInsertShape(
  ctx: VisualActionContext,
  shapeType: string,
  isTextBox: boolean,
): void {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  if (!runtime) return
  if (!state) {
    ctx.setMessage(t('appShapeNeedsFile'))
    return
  }
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!workbook || !worksheet || !range) {
    ctx.setMessage(t('appSelectCellFirst'))
    return
  }
  const sheetId = worksheet.getSheetId()
  if (isSheetRemoved(state.editJournal, sheetId)) return
  const row = range.getRow()
  const column = range.getColumn()
  const visual: WorkbookVisualObject = {
    id: `added-shape-${Date.now().toString(36)}-${state.editJournal.visualAdds.length + 1}`,
    sheetId,
    kind: 'shape',
    anchor: {
      fromRow: row,
      fromColumn: column,
      fromRowOffset: 0,
      fromColumnOffset: 0,
      toRow: row + (isTextBox ? 4 : 6),
      toColumn: column + (isTextBox ? 4 : 3),
      toRowOffset: 0,
      toColumnOffset: 0,
    },
    shapeType,
    ...(isTextBox
      ? { name: 'TextBox', fillColor: '#FFFFFF', text: 'Text' }
      : { fillColor: '#DDEBF7' }),
  }
  pushVisualAddUndo(ctx, runtime, state, visual)
  queueCtxVisualInstall(ctx, runtime)
  ctx.setMessage(isTextBox ? t('appTextBoxInserted') : t('appShapeInserted'))
}

/// AI edit_chart → renderer edit data. Series ranges are read from the
/// sheet here so the file cache and the on-screen render update together.
export async function buildAiChartEdit(
  ctx: VisualActionContext,
  state: LazyWorkbookState,
  workbook: ReturnType<UniverRuntime['univerAPI']['getActiveWorkbook']>,
  op: EditChartOperation,
): Promise<ChartEditData> {
  const { op: _, chartPath, seriesData, switchRowColumn, colors, ...edit } = op
  if (!seriesData && !switchRowColumn && !colors) return edit
  const runtime = ctx.univerRef.current
  const visual = [...state.file.visuals, ...state.editJournal.visualAdds].find(
    (candidate) => candidate.chartPath === chartPath || candidate.id === chartPath,
  )!
  const chart = applyChartStateEdit(visual.chart!, state.editJournal.chartEdits.get(chartPath))
  // renames and repoints, or the whole set when a series is added or removed (sheets-core)
  const seriesEdit: Partial<Awaited<ReturnType<typeof seriesDataEdit>>> =
    seriesData || switchRowColumn
      ? await seriesDataEdit(
          chart.series,
          op,
          (range, sheetId) => {
            const ref =
              sheetId === undefined
                ? range
                : absRangeRef(workbook!.getSheetBySheetId(sheetId)!.getSheetName(), range)
            // Sidecar-backed read: streamed-out cells read as empty from the grid.
            return readChartRangeVector(state, runtime!, chartPath, ref)
          },
          (n) => t('appSeriesN', { n }),
        )
      : {}
  const drawn = 'seriesSet' in seriesEdit ? applyChartStateEdit(chart, seriesEdit) : chart
  return {
    ...edit,
    ...seriesEdit,
    ...(colors && chartColorEdit(drawn, colors, op.chartType)),
  }
}

/// AI add_image: same visual pipeline as the picker-based insert, sized
/// from the measured natural dimensions.
export function insertAiImageVisual(
  ctx: VisualActionContext,
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: AddImageOperation,
  image: { dataUrl: string; mediaType: string; width: number; height: number; name?: string },
): void {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!workbook?.getSheetBySheetId(op.sheetId)) throw new Error(`Unknown sheet: ${op.sheetId}`)
  const base = parseAddress(op.anchorCell)
  if (op.placement === 'inCell') {
    const cell = { sheetId: op.sheetId, ...base }
    if (!isCellPicture(image.dataUrl) || !placeInCell(runtime, state, cell, image.dataUrl))
      throw new Error(t('appPictureBadType'))
    return
  }
  // The picker-based insert's frame (picture-paste.ts).
  const { columns, rows } = pictureFrame(image.width, image.height)
  // a copy of a picture of the workbook says what that one does
  const from = [...state.file.visuals, ...state.editJournal.visualAdds].find(
    ({ id }) => op.path === `visual:${id}`,
  )
  const altText = (from && state.editJournal.visualEdits.get(from.id)?.altText) ?? from?.altText
  const visual: WorkbookVisualObject = {
    id: `added-image-${Date.now().toString(36)}-${state.editJournal.visualAdds.length + 1}`,
    sheetId: op.sheetId,
    kind: 'image',
    anchor: {
      fromRow: base.row,
      fromColumn: base.column,
      fromRowOffset: 0,
      fromColumnOffset: 0,
      toRow: base.row + rows,
      toColumn: base.column + columns,
      toRowOffset: 0,
      toColumnOffset: 0,
    },
    mediaType: image.mediaType,
    mediaDataUrl: image.dataUrl,
    name: image.name ?? op.path.split('/').pop() ?? 'image',
    ...(altText === undefined ? {} : { altText }),
  }
  pushVisualAddUndo(ctx, runtime, state, visual)
  queueCtxVisualInstall(ctx, runtime)
}

/// AI edit_shape: in-place journal update of a session-added shape,
/// preserving the frame size on a move.
export function applyAiShapeEdit(
  ctx: VisualActionContext,
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: EditShapeOperation,
): void {
  const visual = state.editJournal.visualAdds.find((candidate) => candidate.id === op.visualId)
  if (!visual || visual.kind !== 'shape') {
    throw new Error(t('appShapeNotEditable', { id: op.visualId }))
  }
  let anchor: WorkbookVisualObject['anchor'] | undefined
  if (op.anchorCell !== undefined) {
    const base = parseAddress(op.anchorCell)
    anchor = {
      ...visual.anchor,
      fromRow: base.row,
      fromColumn: base.column,
      toRow: base.row + (visual.anchor.toRow - visual.anchor.fromRow),
      toColumn: base.column + (visual.anchor.toColumn - visual.anchor.fromColumn),
    }
  }
  updateVisualAdd(state.editJournal, op.visualId, {
    ...(anchor === undefined ? {} : { anchor }),
    ...(op.text === undefined ? {} : { text: op.text }),
    ...(op.fillColor === undefined ? {} : { fillColor: op.fillColor }),
  })
  // One undo step (sheets-agent.md, Undo): put the shape's entry back as it was.
  const after = state.editJournal.visualAdds.find((candidate) => candidate.id === op.visualId)
  const put = (entry: WorkbookVisualObject | undefined) => () => {
    const index = state.editJournal.visualAdds.findIndex(
      (candidate) => candidate.id === op.visualId,
    )
    if (entry && index >= 0) state.editJournal.visualAdds[index] = entry
    queueCtxVisualInstall(ctx, runtime)
  }
  pushVisualUndo(runtime, { undo: put(visual), redo: put(after) })
  queueCtxVisualInstall(ctx, runtime)
}

/** The PivotTable of the sheet whose PivotChart a chart of these cells is. */
async function plottedPivot(
  state: LazyWorkbookState,
  sheetId: string,
  sheet: string,
  refs: readonly string[],
) {
  for (const { path } of sheetPivots(state, sheetId)) {
    await readPivotDefinition(state, path)
    const definition = shownDefinition(state, path)
    // its name comes with its definition
    const { name, outputRef } = sheetPivots(state, sheetId).find((one) => one.path === path) ?? {}
    if (!definition || !name || !outputRef) continue
    const { firstDataRow, firstDataCol, rowLines, colLines } = definition
    const totals = (lines: typeof rowLines) => lines.filter(({ t }) => t === 'grand').length
    const [totalRows, totalColumns] = [totals(rowLines), totals(colLines)]
    const pivot = { sheet, outputRef, firstDataRow, firstDataCol, totalRows, totalColumns }
    if (plotsPivot(refs, pivot)) return { name, outputRef, definition }
  }
  return undefined
}

/// AI add_chart: same visual-add pipeline as the ribbon's Insert Chart,
/// fed an explicit data range instead of the selection. Values come from
/// the sidecar-mapped read, so ranges outside the streamed viewport work.
export async function insertAiChartVisual(
  ctx: VisualActionContext,
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: AddChartOperation,
  write = (apply: () => void) => apply(),
): Promise<void> {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const target = workbook?.getSheetBySheetId(op.sheetId)
  if (!workbook || !target) throw new Error(`Unknown sheet: ${op.sheetId}`)
  const values = await readChartGridValues(state, runtime, op.sheetId, op.dataRange)
  const formats = await readCellFormats(state, runtime, op.sheetId, op.dataRange)
  const { startRow, startColumn } = parseRange(op.dataRange)
  const visual: WorkbookVisualObject = buildChartVisual({
    id: `added-chart-${Date.now().toString(36)}-${state.editJournal.visualAdds.length + 1}`,
    sheetId: op.sheetId,
    sheetName: target.getSheetName(),
    chartType: op.chartType,
    dataRange: op.dataRange,
    columns: op.columns,
    colors: op.colors,
    title: op.title,
    anchorCell: op.anchorCell,
    values,
    numberFormatAt: (row, column) => formats[row - startRow]?.[column - startColumn],
    columnWidthPx: (column) => target.getColumnWidth(column),
  })
  const { chart } = visual
  if (chart && op.chartType !== 'scatter') {
    const [sheet, refs] = [target.getSheetName(), chart.series.map((one) => one.valuesRef ?? '')]
    const pivot = await plottedPivot(state, op.sheetId, sheet, refs)
    let edit: ChartStateEdit | null = null
    // the names of its series stand in the second header row, which the chart took for values
    if (pivot && pivot.definition.firstDataRow > 1) {
      const { definition, outputRef } = pivot
      const shown = await readChartGridValues(state, runtime, op.sheetId, outputRef)
      const area = parseRange(outputRef)
      edit = replotted(
        chart,
        buildPivotChartData(definition, sheet, area, shown, pivotCaption(state)),
      )
    }
    if (pivot)
      visual.chart = {
        ...(edit ? applyChartStateEdit(chart, edit) : chart),
        pivotTable: pivot.name,
      }
  }
  write(() => pushVisualAddUndo(ctx, runtime, state, visual))
  queueCtxVisualInstall(ctx, runtime)
}

export function insertAiShapeVisual(
  ctx: VisualActionContext,
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: AddShapeOperation,
): void {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!workbook?.getSheetBySheetId(op.sheetId)) throw new Error(`Unknown sheet: ${op.sheetId}`)
  const isTextBox = op.shapeType === 'textbox'
  const base = parseAddress(op.anchorCell)
  const visual: WorkbookVisualObject = {
    id: `added-shape-${Date.now().toString(36)}-${state.editJournal.visualAdds.length + 1}`,
    sheetId: op.sheetId,
    kind: 'shape',
    anchor: {
      fromRow: base.row,
      fromColumn: base.column,
      fromRowOffset: 0,
      fromColumnOffset: 0,
      toRow: base.row + (isTextBox ? 4 : 6),
      toColumn: base.column + (isTextBox ? 4 : 3),
      toRowOffset: 0,
      toColumnOffset: 0,
    },
    shapeType: isTextBox ? 'rect' : op.shapeType,
    ...(isTextBox
      ? { name: 'TextBox', fillColor: op.fillColor ?? '#FFFFFF', text: op.text ?? 'Text' }
      : {
          fillColor: op.fillColor ?? '#DDEBF7',
          ...(op.text === undefined ? {} : { text: op.text }),
        }),
  }
  pushVisualAddUndo(ctx, runtime, state, visual)
  queueCtxVisualInstall(ctx, runtime)
}

function pictureTarget(ctx: VisualActionContext, anchor?: PictureAnchor | null) {
  const state = ctx.lazyWorkbookRef.current
  if (!state) {
    ctx.setMessage(t('appPictureNeedsFile'))
    return
  }
  const { sheet, range } = activeSheetTarget(ctx.univerRef.current)
  if (!sheet || !range) {
    ctx.setMessage(t('appSelectCellFirst'))
    return
  }
  return {
    state,
    sheetId: sheet.getSheetId(),
    ...(anchor ?? { row: range.getRow(), column: range.getColumn() }),
  }
}

/// Shared by the file picker, clipboard paste and drag-and-drop: validates
/// the file, measures it and anchors the picture at the chosen cell.
export function handleInsertPicture(
  ctx: VisualActionContext,
  file?: File,
  anchor?: PictureAnchor | null,
) {
  const target = pictureTarget(ctx, anchor)
  if (!target) return
  if (file) return read(file)
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = [...PICTURE_MEDIA_TYPES].join(',')
  input.onchange = () => {
    if (input.files?.length) read(input.files[0]!)
  }
  input.click()

  function read(file: File) {
    const problem = pictureFileProblem(file)
    if (problem) {
      ctx.setMessage(t(problem === 'too-large' ? 'appPictureTooLarge' : 'appPictureBadType'))
      return
    }
    let mediaType = pictureMediaType(file.type)
    // an unreadable file inserts nothing
    void blobToDataUrl(file).then(
      async (read) => {
        if (mediaType === 'image/webp' || mediaType === 'image/avif') {
          // Excel files hold PNG or JPEG (docs/spec/architecture.md, Office compatibility on save)
          const { officePicture } = await import('@gladoffice/ooxml-repair/pictures')
          const drawn = await officePicture(dataUrlBytes(read), mediaType)
          if (!drawn) return ctx.setMessage(t('appImageNotLoaded', { path: file.name }))
          // a PNG is often many times its AVIF, and the save takes no larger picture
          if (drawn.bytes.length > PICTURE_MAX_BYTES) return ctx.setMessage(t('appPictureTooLarge'))
          mediaType = drawn.mime
          read = bytesToDataUrl(drawn.bytes, mediaType)
        }
        // without its camera data (docs/spec/office-hidden-data.md)
        const { stripPictureUrl } = await import('@gladoffice/ooxml-repair/picture')
        const dataUrl = stripPictureUrl(read)
        const { width, height } = await measureImage(dataUrl)
        insertPictureVisual(ctx, dataUrl, mediaType, file.name, width, height, target)
      },
      () => {},
    )
  }
}

/// Grid cell under a viewport point (drop target), mirroring Univer's own
/// pointer hit-test; null off the sheet canvas.
export function cellAtClientPoint(
  runtime: UniverRuntime,
  clientX: number,
  clientY: number,
): PictureAnchor | null {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!workbook) return null
  const render = runtime.univer
    .__getInjector()
    .get(IRenderManagerService)
    .getRenderById(workbook.getId())
  const skeleton = render?.with(SheetSkeletonManagerService).getCurrentSkeleton()
  if (!render || !skeleton) return null
  const bounds = render.engine.getCanvasElement().getBoundingClientRect()
  if (!pointInRect(clientX, clientY, bounds)) return null
  const scene = render.scene
  const relative = scene.getCoordRelativeToViewport(
    Vector2.FromArray([clientX - bounds.left, clientY - bounds.top]),
  )
  const scrollXY = scene.getScrollXYInfoByViewport(relative)
  const { scaleX, scaleY } = scene.getAncestorScale()
  const { row, column } = skeleton.getCellIndexByOffset(
    relative.x,
    relative.y,
    scaleX,
    scaleY,
    scrollXY,
  )
  return row < 0 || column < 0 ? null : { row, column }
}

/// Reads the selection the same way handleInsertChart does and ranks chart
/// kinds for it; null (with a status message) when there is nothing to chart.
export async function handleRecommendedCharts(
  ctx: VisualActionContext,
): Promise<ChartRecommendations | null> {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  if (!runtime || !state) {
    ctx.setMessage(t('appSelectDataRangeFirst'))
    return null
  }
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!workbook || !worksheet || !range) {
    ctx.setMessage(t('appSelectDataRangeFirst'))
    return null
  }
  const startRow = range.getRow()
  const startColumn = range.getColumn()
  const endColumn = startColumn + range.getWidth() - 1
  const endRow = startRow + range.getHeight() - 1
  let values: (string | number | boolean | null | undefined)[][]
  try {
    values = await readChartGridValues(
      state,
      runtime,
      worksheet.getSheetId(),
      `${columnLabel(startColumn)}${startRow + 1}:${columnLabel(endColumn)}${endRow + 1}`,
    )
  } catch (error) {
    ctx.setMessage(error instanceof Error ? error.message : t('appChartNeedsNumericColumn'))
    return null
  }
  const recommendations = recommendCharts(values)
  if (!recommendations) {
    ctx.setMessage(t('appChartNeedsNumericColumn'))
    return null
  }
  return recommendations
}

/// Insert › Screenshot: the platform's screen picker (the browser's own in the web
/// build); one frame becomes a picture at the active cell. Closing the picker does
/// nothing.
export async function handleInsertScreenshot(ctx: VisualActionContext): Promise<void> {
  const target = pictureTarget(ctx)
  if (!target) return
  try {
    const shot = await window.desktopApi.captureScreenSource({ id: 'screen' })
    if (!shot) return
    insertPictureVisual(
      ctx,
      `data:${shot.mediaType};base64,${shot.base64}`,
      shot.mediaType,
      'Screenshot.png',
      shot.width,
      shot.height,
      target,
    )
  } catch {
    ctx.setMessage(t('dlgScreenshotFailed'))
  }
}

export function handleInsertEquation(
  ctx: VisualActionContext,
  dataUrl: string,
  width: number,
  height: number,
): void {
  insertPictureVisual(ctx, dataUrl, 'image/png', 'Equation.png', width, height)
}

export function handleInsertIcon(
  ctx: VisualActionContext,
  dataUrl: string,
  size: number,
  name: string,
): void {
  insertPictureVisual(ctx, dataUrl, 'image/png', `${name.replace(/\s+/g, '-')}.png`, size, size)
}

/** Measures a picture that leaves its cell; the result lets it float there. */
export const floatPicture =
  (ctx: VisualActionContext) =>
  async (target: NonNullable<ReturnType<typeof pictureTarget>>, url: string) => {
    const { width, height } = await measureImage(url)
    const type = url.slice('data:'.length, url.indexOf(';'))
    return () => insertPictureVisual(ctx, url, type, 'image', width, height, target)
  }

function insertPictureVisual(
  ctx: VisualActionContext,
  dataUrl: string,
  mediaType: string,
  fileName: string,
  naturalWidth: number,
  naturalHeight: number,
  target = pictureTarget(ctx),
): void {
  const runtime = ctx.univerRef.current
  if (!runtime || !target || ctx.lazyWorkbookRef.current !== target.state) return
  const { state, sheetId, row, column } = target
  if (isSheetRemoved(state.editJournal, sheetId)) return
  const { columns, rows } = pictureFrame(naturalWidth, naturalHeight)
  const visual: WorkbookVisualObject = {
    id: `added-image-${Date.now().toString(36)}-${state.editJournal.visualAdds.length + 1}`,
    sheetId,
    kind: 'image',
    anchor: {
      fromRow: row,
      fromColumn: column,
      fromRowOffset: 0,
      fromColumnOffset: 0,
      toRow: row + rows,
      toColumn: column + columns,
      toRowOffset: 0,
      toColumnOffset: 0,
    },
    mediaType,
    mediaDataUrl: dataUrl,
    name: fileName,
  }
  pushVisualAddUndo(ctx, runtime, state, visual)
  queueCtxVisualInstall(ctx, runtime)
  ctx.setMessage(t('appPictureInserted'))
}
