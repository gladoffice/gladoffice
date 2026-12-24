// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { IUndoRedoService, ICommandService, CommandType } from '@univerjs/core'
import { IRenderManagerService } from '@univerjs/engine-render'
import { SheetSkeletonManagerService } from '@univerjs/sheets-ui'
import { parseRange, rangeCellCount } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { type CellBounds, splitSheetRef } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { absRangeRef } from '@gladoffice/sheets-core/chart-series'
import type { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import type { WorkbookVisualObject, WorkbookChartEdit } from '../../shared/desktop-api'
import {
  type ChartGridValue,
  type StreamedChartGrid,
  hasPendingFormulaCells,
  type StreamedCellLike,
  buildStreamedChartGrid,
} from '../chart-sync-pending'
import {
  type VisualEditEntry,
  journalEntriesInRange,
  bulkConstantFillValueAt,
} from '../edit-journal'
import { t } from '../i18n/locale'
import type {
  ChartVectorRead,
  ChartEditData,
  ShapeEditChanges,
  SparklineGroupState,
} from '../WorkbookVisuals'
import { isVisualDragActive, isChartEditorOpen, setInstalledVisualFrames } from '../visual-state'
import { loadedWorkbookVisuals, loadWorkbookVisuals } from '../visuals-loader'
import type { UniverRuntime, LazyWorkbookState } from '../univer-state'
import { lazyRangeEditable } from './lazy-window'
import { readSheetRangeMapped } from './sidecar-read'

/// Reads a single-row/column vector for chart data-range edits. In lazy mode
/// the range may lie outside the loaded window, so values come from the file
/// (screen-mapped, journal edits overlaid) instead of the Univer model.
interface VisualUndoStep {
  undo(): void
  redo(): void
}

/// Mutation id of a visual edit step; its params are registry tokens resolving
/// to closures.
export const VISUAL_UNDO_COMMAND_ID = 'sheets.mutation.visual-edit-step'
const visualUndoRegistry = new Map<number, VisualUndoStep>()
let visualUndoSequence = 0
const visualUndoRuntimes = new WeakSet<object>()

/// How many visual-edit steps stay resolvable, evicted least-recently-used
/// first. A token only matters while its undo entry is still on the stack, and
/// a user can only step back a bounded number of times — Excel's own undo depth
/// is 100 — so a token deeper than that can never be run again. Past the bound
/// the evicted step's ⌘Z goes inert (the command handler returns false); it does
/// not corrupt the stack or the redo side. Without a bound the registry grew for
/// the life of the renderer process, retaining every chart/shape edit's closure
/// pair for the whole session.
export const VISUAL_UNDO_REGISTRY_CAP = 100

/// Registers a step and returns the token its mutation pair carries. Evicts
/// least-recently-used entries past VISUAL_UNDO_REGISTRY_CAP; `Map` iterates in
/// insertion order, so the first key is the coldest entry. Callers re-insert on
/// use (see the command handler) to keep an actively-stepped-through step warm.
function registerVisualUndoStep(step: VisualUndoStep): number {
  const token = ++visualUndoSequence
  visualUndoRegistry.set(token, step)
  while (visualUndoRegistry.size > VISUAL_UNDO_REGISTRY_CAP) {
    const coldest = visualUndoRegistry.keys().next()
    if (coldest.done) break
    visualUndoRegistry.delete(coldest.value)
  }
  return token
}

/// Appends a registry step to the undo entry a Univer command just pushed, so
/// ONE ⌘Z reverts the whole user action (cells + shadow journal op) instead of
/// needing a second, visually-inert undo press. Falls back to a
/// standalone entry when the stack is empty.
/// The current top undo element (opaque identity token): callers snapshot it
/// BEFORE running a Univer command, so attachVisualUndoToLastStep can tell a
/// freshly pushed entry from a stale one (a no-op command pushes nothing, and
/// attaching to whatever was already on top would bind the step to an
/// unrelated edit).
export function topUndoElement(runtime: UniverRuntime): unknown {
  try {
    const injector = (
      runtime.univer as unknown as {
        __getInjector(): { get<T>(token: unknown): T }
      }
    ).__getInjector()
    return injector.get<{ pitchTopUndoElement(): unknown }>(IUndoRedoService).pitchTopUndoElement()
  } catch {
    return null
  }
}

export function attachVisualUndoToLastStep(
  runtime: UniverRuntime,
  step: VisualUndoStep,
  /// topUndoElement() snapshot taken before the command this step shadows;
  /// when the top is unchanged the step gets its own standalone entry instead
  notThisElement?: unknown,
): void {
  const unitId = runtime.univerAPI.getActiveWorkbook()?.getId()
  if (!unitId) return
  const injector = (
    runtime.univer as unknown as {
      __getInjector(): { get<T>(token: unknown): T }
    }
  ).__getInjector()
  ensureVisualUndoCommand(injector, runtime)
  const token = registerVisualUndoStep(step)
  const mutation = (direction: 'undo' | 'redo') => ({
    id: VISUAL_UNDO_COMMAND_ID,
    params: { token, direction },
  })
  const service = injector.get<{
    pitchTopUndoElement(): {
      unitID: string
      undoMutations: { id: string; params: unknown }[]
      redoMutations: { id: string; params: unknown }[]
    } | null
    pushUndoRedo(item: {
      unitID: string
      undoMutations: { id: string; params: unknown }[]
      redoMutations: { id: string; params: unknown }[]
    }): void
  }>(IUndoRedoService)
  const top = service.pitchTopUndoElement()
  if (top && top.unitID === unitId && top !== notThisElement) {
    top.undoMutations.push(mutation('undo'))
    top.redoMutations.push(mutation('redo'))
    return
  }
  service.pushUndoRedo({
    unitID: unitId,
    undoMutations: [mutation('undo')],
    redoMutations: [mutation('redo')],
  })
}

/// Interactive visual ops (chart edits, moves, deletes, inserts) enter
/// Univer's own undo stack as a custom mutation pair, so ⌘Z interleaves
/// them correctly with cell edits.
function ensureVisualUndoCommand(
  injector: { get<T>(token: unknown): T },
  runtime: UniverRuntime,
): void {
  if (visualUndoRuntimes.has(runtime)) return
  visualUndoRuntimes.add(runtime)
  injector
    .get<{
      registerCommand(command: {
        id: string
        type: unknown
        handler: (
          accessor: unknown,
          params?: { token: number; direction: 'undo' | 'redo' },
        ) => boolean
      }): unknown
    }>(ICommandService)
    .registerCommand({
      id: VISUAL_UNDO_COMMAND_ID,
      type: CommandType.MUTATION,
      handler: (_accessor, params) => {
        const entry = params ? visualUndoRegistry.get(params.token) : undefined
        if (!entry || !params) return false
        // Refresh recency so a step the user is stepping through is never the
        // one evicted ahead of untouched entries.
        visualUndoRegistry.delete(params.token)
        visualUndoRegistry.set(params.token, entry)
        if (params.direction === 'undo') entry.undo()
        else entry.redo()
        return true
      },
    })
}

export function pushVisualUndo(runtime: UniverRuntime, step: VisualUndoStep): void {
  const unitId = runtime.univerAPI.getActiveWorkbook()?.getId()
  if (!unitId) return
  const injector = (
    runtime.univer as unknown as {
      __getInjector(): { get<T>(token: unknown): T }
    }
  ).__getInjector()
  ensureVisualUndoCommand(injector, runtime)
  const token = registerVisualUndoStep(step)
  injector
    .get<{
      pushUndoRedo(item: {
        unitID: string
        undoMutations: { id: string; params: { token: number; direction: 'undo' | 'redo' } }[]
        redoMutations: { id: string; params: { token: number; direction: 'undo' | 'redo' } }[]
      }): void
    }>(IUndoRedoService)
    .pushUndoRedo({
      unitID: unitId,
      undoMutations: [{ id: VISUAL_UNDO_COMMAND_ID, params: { token, direction: 'undo' } }],
      redoMutations: [{ id: VISUAL_UNDO_COMMAND_ID, params: { token, direction: 'redo' } }],
    })
}

/// Bounding box of a set-range-values `cellValue` payload ({row: {col: …}}).
export function cellValueBounds(cellValue: unknown): CellBounds | null {
  if (typeof cellValue !== 'object' || cellValue === null) return null
  let bounds: CellBounds | null = null
  for (const [rowKey, rowValue] of Object.entries(cellValue)) {
    const row = Number(rowKey)
    if (!Number.isInteger(row) || row < 0) continue
    if (typeof rowValue !== 'object' || rowValue === null) continue
    for (const columnKey of Object.keys(rowValue as Record<string, unknown>)) {
      const column = Number(columnKey)
      if (!Number.isInteger(column) || column < 0) continue
      bounds =
        bounds === null
          ? { startRow: row, endRow: row, startColumn: column, endColumn: column }
          : {
              startRow: Math.min(bounds.startRow, row),
              endRow: Math.max(bounds.endRow, row),
              startColumn: Math.min(bounds.startColumn, column),
              endColumn: Math.max(bounds.endColumn, column),
            }
    }
  }
  return bounds
}

/// Demo counterpart of readChartRangeVector: the demo grid is fully loaded
/// in Univer, so the range reads straight off the worksheet.
export async function readDemoChartRangeVector(
  runtime: UniverRuntime,
  adapter: InMemoryWorkbookAdapter,
  visualId: string,
  rangeText: string,
): Promise<ChartVectorRead> {
  const visual = adapter.findVisual(visualId)
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const split = splitSheetRef(rangeText)
  const target = split
    ? workbook
        ?.getSheets()
        .find(
          (candidate) => candidate.getSheetName().toLowerCase() === split.sheetName.toLowerCase(),
        )
    : visual
      ? workbook?.getSheetBySheetId(visual.sheetId)
      : null
  if (!target) throw new Error('Unknown sheet for the chart data.')
  const range = (split?.range ?? rangeText).toUpperCase().replace(/\$/g, '')
  const bounds = parseRange(range)
  if (bounds.startRow !== bounds.endRow && bounds.startColumn !== bounds.endColumn) {
    throw new Error(t('appRangeMustBeVector', { range }))
  }
  if (rangeCellCount(bounds) > 1000)
    throw new Error(t('appRangeTooManyCells', { range, max: 1000 }))
  const vector = (
    target.getRange(range).getRawValues() as (string | number | boolean | null | undefined)[][]
  ).flat()
  return { vector, ref: absRangeRef(target.getSheetName(), range) }
}

/// Journal snapshot/restore for one visual, backing the undo closures.
interface VisualJournalSnapshot {
  readonly add: WorkbookVisualObject | undefined
  readonly edit: VisualEditEntry | undefined
  readonly chartEdit: Omit<WorkbookChartEdit, 'chartPath'> | undefined
}

export function captureVisualJournal(
  state: LazyWorkbookState,
  visualId: string,
  chartPath: string | undefined,
): VisualJournalSnapshot {
  return {
    add: state.editJournal.visualAdds.find((candidate) => candidate.id === visualId),
    edit: state.editJournal.visualEdits.get(visualId),
    chartEdit: chartPath === undefined ? undefined : state.editJournal.chartEdits.get(chartPath),
  }
}

export function restoreVisualJournal(
  state: LazyWorkbookState,
  visualId: string,
  chartPath: string | undefined,
  snapshot: VisualJournalSnapshot,
): void {
  const adds = state.editJournal.visualAdds
  const index = adds.findIndex((candidate) => candidate.id === visualId)
  if (snapshot.add === undefined) {
    if (index >= 0) adds.splice(index, 1)
  } else if (index >= 0) {
    adds[index] = snapshot.add
  } else {
    adds.push(snapshot.add)
  }
  if (snapshot.edit === undefined) state.editJournal.visualEdits.delete(visualId)
  else state.editJournal.visualEdits.set(visualId, snapshot.edit)
  if (chartPath !== undefined) {
    if (snapshot.chartEdit === undefined) state.editJournal.chartEdits.delete(chartPath)
    else state.editJournal.chartEdits.set(chartPath, snapshot.chartEdit)
  }
}

/// Values for a chart data range, robust to streaming: journal edits win,
/// then sidecar-mapped screen values; the Univer grid only when the workbook
/// is fully loaded (streamed-out cells read as empty there).
export async function readChartGridValues(
  state: LazyWorkbookState,
  runtime: UniverRuntime,
  sheetId: string,
  rangeText: string,
): Promise<ChartGridValue[][]> {
  return (await readChartGrid(state, runtime, sheetId, rangeText)).values
}

/// Also reports formula cells with no value to read, so the chart sync can
/// keep the series cache rather than bake them as 0.
export async function readChartGrid(
  state: LazyWorkbookState,
  runtime: UniverRuntime,
  sheetId: string,
  rangeText: string,
): Promise<StreamedChartGrid> {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const target = workbook?.getSheetBySheetId(sheetId)
  if (!target) throw new Error(`Unknown sheet: ${sheetId}`)
  const range = rangeText.toUpperCase().replace(/\$/g, '')
  const bounds = parseRange(range)
  if (rangeCellCount(bounds) > 2000)
    throw new Error(t('appRangeTooManyCells', { range, max: 2000 }))
  if (state.formulaMode) {
    // Raw model values: getValues() reads the view model, where numfmt and
    // formula-view interceptors have replaced numbers with display strings
    // ("12.5%", "=B5*C5"), which chartDataFromValues rejects.
    const fRange = target.getRange(range)
    return {
      values: fRange.getRawValues() as ChartGridValue[][],
      pendingFormula: hasPendingFormulaCells(fRange.getCellDatas().flat()),
    }
  }
  let screenCells: StreamedCellLike[] = []
  const sheetMeta = state.file.sheets.find((candidate) => candidate.id === sheetId)
  if (sheetMeta) {
    const mapped = await readSheetRangeMapped(state, sheetId, { ...bounds }, sheetMeta)
    if (
      mapped &&
      !mapped.raw.indexingComplete &&
      (mapped.indexedThroughScreen === null || mapped.indexedThroughScreen < bounds.endRow)
    ) {
      throw new Error(t('appSheetStillIndexing'))
    }
    screenCells = mapped?.screen.cells ?? []
  }
  return buildStreamedChartGrid(
    bounds,
    screenCells,
    journalEntriesInRange(state.editJournal, sheetId, bounds),
    (row, column) => bulkConstantFillValueAt(state.editJournal, sheetId, row, column),
  )
}

export async function readChartRangeVector(
  state: LazyWorkbookState,
  runtime: UniverRuntime,
  chartPath: string,
  rangeText: string,
): Promise<ChartVectorRead> {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  // Chart `c:f` refs carry a sheet qualifier ("Data!$B$2:$B$5"); honor it,
  // falling back to the chart's own sheet for bare ranges.
  const split = splitSheetRef(rangeText)
  let sheetId: string | undefined
  if (split) {
    sheetId = state.file.sheets.find(
      (candidate) => candidate.name.toLowerCase() === split.sheetName.toLowerCase(),
    )?.id
  } else {
    sheetId = [...state.file.visuals, ...state.editJournal.visualAdds].find(
      (candidate) => candidate.chartPath === chartPath || candidate.id === chartPath,
    )?.sheetId
  }
  const target = sheetId === undefined ? null : workbook?.getSheetBySheetId(sheetId)
  if (sheetId === undefined || !target) throw new Error('Unknown sheet for the chart data.')
  const range = (split?.range ?? rangeText).toUpperCase().replace(/\$/g, '')
  const bounds = parseRange(range)
  if (bounds.startRow !== bounds.endRow && bounds.startColumn !== bounds.endColumn) {
    throw new Error(t('appRangeMustBeVector', { range }))
  }
  if (rangeCellCount(bounds) > 1000)
    throw new Error(t('appRangeTooManyCells', { range, max: 1000 }))
  const ref = absRangeRef(target.getSheetName(), range)
  if (state.formulaMode) {
    // Raw values: the view model may hold interceptor display strings.
    const vector = (
      target.getRange(range).getRawValues() as (string | number | boolean | null | undefined)[][]
    ).flat()
    return { vector, ref }
  }
  const cells = new Map<string, string | number | boolean | null | undefined>()
  const sheetMeta = state.file.sheets.find((candidate) => candidate.id === sheetId)
  if (sheetMeta) {
    const mapped = await readSheetRangeMapped(state, sheetId, { ...bounds }, sheetMeta)
    if (
      mapped &&
      !mapped.raw.indexingComplete &&
      (mapped.indexedThroughScreen === null || mapped.indexedThroughScreen < bounds.endRow)
    ) {
      throw new Error(t('appSheetStillIndexing'))
    }
    for (const cell of mapped?.screen.cells ?? []) {
      cells.set(`${cell.row}:${cell.column}`, cell.value)
    }
  }
  for (const entry of journalEntriesInRange(state.editJournal, sheetId, bounds)) {
    if (entry.hasValue) cells.set(`${entry.row}:${entry.column}`, entry.value)
  }
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
      const fill = bulkConstantFillValueAt(state.editJournal, sheetId, row, column)
      if (fill.found) cells.set(`${row}:${column}`, fill.value)
    }
  }
  const vector: (string | number | boolean | null | undefined)[] = []
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
      vector.push(cells.get(`${row}:${column}`))
    }
  }
  return { vector, ref }
}

export function disposeVisuals(disposables: { dispose(): void }[]): void {
  for (const disposable of disposables.splice(0)) disposable.dispose()
}

export function columnLetter(index: number): string {
  let label = ''
  for (let i = index; i >= 0; i = Math.floor(i / 26) - 1) {
    label = String.fromCharCode(65 + (i % 26)) + label
  }
  return label
}

/// Natural dimensions of an image data URL (fallback matches the picker).
export function measureImage(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => resolve({ width: 480, height: 320 })
    image.src = dataUrl
  })
}

/// Absolute A1 ref over one column, rows in 0-based coordinates.
export function a1RangeRef(
  sheetName: string,
  column: number,
  fromRow: number,
  toRow: number,
): string {
  const col = columnLetter(column)
  const name = sheetName.replace(/'/g, "''")
  return `'${name}'!$${col}$${fromRow + 1}:$${col}$${toRow + 1}`
}

/// Absolute A1 ref over one row, columns in 0-based coordinates.
export function a1RowRangeRef(
  sheetName: string,
  row: number,
  fromColumn: number,
  toColumn: number,
): string {
  const name = sheetName.replace(/'/g, "''")
  return `'${name}'!$${columnLetter(fromColumn)}$${row + 1}:$${columnLetter(toColumn)}$${row + 1}`
}

/// The sheet the float installs should target, resolved at timer-fire time —
/// and from the RENDERED sheet (the skeleton the canvas shows), not the
/// workbook model. A tab click during load can leave the model pointing at
/// the file's stored activeTab while the canvas already shows the clicked
/// sheet; trusting the model then installs (and Univer's float-DOM service,
/// which checks the model, keeps painting) the wrong sheet's floats over the
/// visible grid. Re-activating the rendered sheet heals the model so the
/// float service accepts the install; visually it is already there.
export function resolveRenderedSheetId(runtime: UniverRuntime): string | undefined {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!workbook) return undefined
  const renderSheetId = (() => {
    try {
      return runtime.univer
        .__getInjector()
        .get(IRenderManagerService)
        .getRenderById(workbook.getId())
        ?.with(SheetSkeletonManagerService)
        .getCurrentParam()?.sheetId
    } catch {
      // Render modules not registered yet (redi throws): model fallback.
      return undefined
    }
  })()
  const sheetId = renderSheetId ?? workbook.getActiveSheet()?.getSheetId()
  if (!sheetId) return undefined
  if (workbook.getActiveSheet()?.getSheetId() !== sheetId) {
    const rendered = workbook.getSheetBySheetId(sheetId)
    if (rendered) workbook.setActiveSheet(rendered)
  }
  return sheetId
}

/// Whether the lines under an object are loaded and those its anchor was written for: the file's
/// as nobody changed them, or for a move or resize of this session the present ones.
export const linesAreItsOwn =
  (state: LazyWorkbookState, sheetId: string) =>
  ({ id, anchor }: WorkbookVisualObject, startRow: number, endRow: number, at: number): boolean => {
    const { structuralOps, filterDirty, visualEdits } = state.editJournal
    const changed = structuralOps.get(sheetId)?.length || filterDirty.has(sheetId)
    if (changed && visualEdits.get(id)?.anchor !== anchor) return false
    return lazyRangeEditable(state, sheetId, { startRow, endRow, startColumn: at, endColumn: at })
  }

export function queueVisualInstall(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  visualDisposablesRef: { current: { dispose(): void }[] },
  visualInstallTimerRef: { current: ReturnType<typeof setTimeout> | null },
  chartEditRef?: { current: (chartPath: string, edit: ChartEditData) => void },
  chartVectorRef?: { current: (chartPath: string, range: string) => Promise<ChartVectorRead> },
  shapeEditRef?: { current: (visualId: string, changes: ShapeEditChanges) => void },
): void {
  const state = lazyWorkbookRef.current
  if (!state) return
  if (visualInstallTimerRef.current) clearTimeout(visualInstallTimerRef.current)
  visualInstallTimerRef.current = setTimeout(function install() {
    visualInstallTimerRef.current = null
    if (lazyWorkbookRef.current !== state) return
    const workbook = runtime.univerAPI.getActiveWorkbook()
    const workbookId = workbook?.getId()
    const render = workbookId
      ? runtime.univer.__getInjector().get(IRenderManagerService).getRenderById(workbookId)
      : null
    const renderMounted = (() => {
      try {
        return Boolean(render?.mainComponent && render.engine.getCanvasElement().isConnected)
      } catch {
        return false
      }
    })()
    if (!renderMounted) {
      visualInstallTimerRef.current = setTimeout(install, 100)
      return
    }
    const sheetId = resolveRenderedSheetId(runtime)
    if (!sheetId) return
    // Reinstalling mid-drag disposes the dragged node and kills its pointer
    // capture — hold off until the drop. Same for an open inline chart
    // editor, whose typed-in state lives in the float DOM.
    if (isVisualDragActive() || isChartEditorOpen()) {
      visualInstallTimerRef.current = setTimeout(install, 100)
      return
    }
    disposeVisuals(visualDisposablesRef.current)
    const addedVisuals = state.editJournal.visualAdds
    const visualEdits = state.editJournal.visualEdits
    // File visuals reflect pending edits: deleted ones disappear, moved ones
    // render at their journaled anchor.
    const fileVisuals =
      visualEdits.size === 0
        ? state.file.visuals
        : state.file.visuals
            .filter((visual) => !visualEdits.get(visual.id)?.remove)
            .map((visual) => {
              const edit = visualEdits.get(visual.id)
              if (!edit?.anchor && !edit?.frameSize && !edit?.image) return visual
              return {
                ...visual,
                ...(edit.anchor ? { anchor: edit.anchor } : {}),
                ...(edit.image
                  ? {
                      mediaDataUrl: `data:image/png;base64,${edit.image.base64}`,
                      mediaType: 'image/png',
                    }
                  : {}),
                // A resized rotated shape carries its new true frame; the
                // install's AABB re-anchoring must not rebuild the old one.
                ...(edit.frameSize
                  ? { frameWidth: edit.frameSize.width, frameHeight: edit.frameSize.height }
                  : {}),
              }
            })
    const file =
      addedVisuals.length > 0 || fileVisuals !== state.file.visuals
        ? { ...state.file, visuals: [...fileVisuals, ...addedVisuals] }
        : state.file
    visualDisposablesRef.current = []
    // a workbook without visuals never loads their code (editors.md, Sheets chrome, First open)
    if (file.visuals.length === 0) {
      setInstalledVisualFrames(sheetId, [])
      return
    }
    const visuals = loadedWorkbookVisuals()
    if (!visuals) {
      void loadWorkbookVisuals().then(
        () =>
          queueVisualInstall(
            runtime,
            lazyWorkbookRef,
            visualDisposablesRef,
            visualInstallTimerRef,
            chartEditRef,
            chartVectorRef,
            shapeEditRef,
          ),
        (error: unknown) => console.warn('Sheets: the workbook visuals did not load', error),
      )
      return
    }
    visualDisposablesRef.current = visuals.installWorkbookVisuals(
      runtime,
      file,
      sheetId,
      chartEditRef
        ? {
            edits: state.editJournal.chartEdits,
            onEdit: (chartPath, edit) => chartEditRef.current(chartPath, edit),
            ...(chartVectorRef
              ? { readVector: (chartPath, range) => chartVectorRef.current(chartPath, range) }
              : {}),
          }
        : undefined,
      shapeEditRef
        ? { onEdit: (visualId, changes) => shapeEditRef.current(visualId, changes) }
        : undefined,
      linesAreItsOwn(state, sheetId),
    )
  }, 100)
}

/// Sparklines install separately from the floating visuals: dragging a
/// chart re-installs the visual pool, and rebuilding up to 200 sparkline
/// float DOMs with it would make every drag commit crawl.
export function queueSparklineInstall(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  sparklineDisposablesRef: { current: { dispose(): void }[] },
  sparklineTimerRef: { current: ReturnType<typeof setTimeout> | null },
): void {
  const state = lazyWorkbookRef.current
  if (!state) return
  if (sparklineTimerRef.current) clearTimeout(sparklineTimerRef.current)
  sparklineTimerRef.current = setTimeout(() => {
    sparklineTimerRef.current = null
    if (lazyWorkbookRef.current !== state) return
    // Fire-time rendered sheet, for the same stale-float reason as
    // queueVisualInstall above.
    const sheetId = resolveRenderedSheetId(runtime)
    if (!sheetId) return
    disposeVisuals(sparklineDisposablesRef.current)
    const sheetMeta = state.file.sheets.find((sheet) => sheet.id === sheetId)
    const sparklines: SparklineGroupState[] = [
      ...(sheetMeta?.sparklines ?? []),
      ...state.editJournal.sparklineAdds
        .filter((entry) => entry.sheetId === sheetId)
        .map((entry) => ({
          type: entry.type,
          ...(entry.color === undefined ? {} : { color: entry.color }),
          cells: entry.cells,
        })),
    ]
    // In-cell rich-value pictures share the per-cell float DOM lifecycle.
    const cellImages = sheetMeta?.cellImages ?? []
    sparklineDisposablesRef.current = []
    if (sparklines.length === 0 && cellImages.length === 0) return
    // their code loads with the other visuals (editors.md, Sheets chrome, First open)
    const visuals = loadedWorkbookVisuals()
    if (!visuals) {
      void loadWorkbookVisuals().then(
        () =>
          queueSparklineInstall(
            runtime,
            lazyWorkbookRef,
            sparklineDisposablesRef,
            sparklineTimerRef,
          ),
        (error: unknown) => console.warn('Sheets: the workbook visuals did not load', error),
      )
      return
    }
    sparklineDisposablesRef.current = [
      ...(sparklines.length === 0 ? [] : visuals.installSparklines(runtime, sparklines, sheetId)),
      ...(cellImages.length === 0
        ? []
        : visuals.installCellImages(runtime, state.file.sessionId, cellImages, sheetId)),
    ]
  }, 100)
}
