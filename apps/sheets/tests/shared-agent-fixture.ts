// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import {
  ICommandService,
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
  type Workbook,
} from '@univerjs/core'
import { FWorkbook } from '@univerjs/sheets/facade'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import {
  createEditJournal,
  recordSetRangeValues,
  recordSheetRename,
  recordSetNumfmt,
} from '../src/renderer/edit-journal'
import { createSheetsAgentSurface, type SheetsAgentOptions } from '../src/renderer/ai/shared-agent'
import {
  getActiveSheetInfo,
  readCells,
  readFormats,
  readSheetFeatures,
} from '../src/renderer/ai/workbook-readers'
import {
  installJournalSuppressionUndoFilter,
  journalSuppression,
  type LazyWorkbookState,
  type UniverRuntime,
} from '../src/renderer/univer-state'
import univerEnglish from '../src/renderer/univer-core-en'
import { ensureLazyRangeLoaded, VISUAL_UNDO_COMMAND_ID } from '../src/renderer/univer-sync'
import { pendingEditsReporter } from '../src/renderer/app/save-status'
import { documentEdits } from '@gladoffice/platform/document-edits'
import { installCellWriteRule } from '../src/renderer/cell-write-rule'
import type { OpExecutorContext } from '../src/renderer/op-executor'
import type { AgentContext, Reply } from '@gladoffice/platform'
import { disposeUniver } from '../src/renderer/univer-dispose'
export function value<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}
export function workbookFixture(
  full = true,
  realRangeLoading = false,
  beforeJournal?: (commands: ICommandService) => void,
  configure?: (univer: Univer) => void,
  canStart?: () => boolean,
  extra: Partial<SheetsAgentOptions> = {},
  /** the unit id; the App's journal listener only records `file-<sha256>` units */
  sha256?: string,
) {
  const unitId = sha256 ? `file-${sha256}` : 'wb'
  // As in the App: grid writes of lazy loads never enter the undo history.
  installJournalSuppressionUndoFilter()
  installCellWriteRule()
  // the App's texts: without them Univer finds no free name for a sheet's second copy and never ends
  const locales = { [LocaleType.EN_US]: univerEnglish }
  const univer = new Univer({ logLevel: LogLevel.ERROR, locale: LocaleType.EN_US, locales })
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFormulaPlugin)
  configure?.(univer)
  const raw = univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
    id: unitId,
    name: 'Test',
    sheetOrder: ['data', 'total'],
    styles: {},
    sheets: {
      data: {
        id: 'data',
        name: 'Data',
        rowCount: 40,
        columnCount: 10,
        cellData: { 0: { 0: { v: 2 } } },
      },
      total: {
        id: 'total',
        name: 'Total',
        rowCount: 40,
        columnCount: 10,
        cellData: { 0: { 0: { f: '=Data!A1*2' } } },
      },
    },
  })
  const workbook = univer.__getInjector().createInstance(FWorkbook, raw as Workbook)
  // As in the App, the open workbook is the focused unit (undo works on it).
  univer.__getInjector().get(IUniverInstanceService).focusUnit(unitId)
  const formula = { executeCalculation: vi.fn() }
  const runtime = {
    univer,
    univerAPI: {
      getActiveWorkbook: () => workbook,
      undo: () => univer.__getInjector().get(ICommandService).executeCommand('univer.command.undo'),
      redo: () => univer.__getInjector().get(ICommandService).executeCommand('univer.command.redo'),
      syncExecuteCommand: (id: string, params: object) =>
        univer.__getInjector().get(ICommandService).syncExecuteCommand(id, params),
      // records Calculate Now; nothing calculates
      getFormula: () => formula,
    },
  } as unknown as UniverRuntime
  const meta = (id: string, name: string) => ({
    id,
    name,
    rowCount: 40,
    columnCount: 10,
    pivotRanges: [],
    tables: [],
    pivotTables: [],
    columnWidths: [],
    sparklines: [],
    cellImages: [],
  })
  const editJournal = createEditJournal()
  const state = {
    generation: 1,
    file: {
      sessionId: 'file-session',
      name: 'Test.xlsx',
      ...(sha256 ? { sha256 } : {}),
      sheets: [meta('data', 'Data'), meta('total', 'Total')],
      visuals: [],
      definedNames: [],
    },
    formulaMode: full,
    flags: { preloadComplete: full, preloadRunning: false },
    editJournal,
    loadedRanges: new Map(
      ['data', 'total'].map((id) => [
        id,
        { startRow: 0, endRow: 39, startColumn: 0, endColumn: 9 },
      ]),
    ),
    loadingKeys: new Map(),
    retryTimers: new Map(),
    appliedMerges: new Map(),
    appliedRowKeys: new Map(),
    measuredWrapRows: new Map(),
    rowColStyleKeys: new Map(),
    sheetPageBreaks: new Map(),
    sheetFilePageSetups: new Map(),
    uninstalledDefinedNames: new Set(),
    appliedCfSheets: new Map([
      ['data', []],
      ['total', []],
    ]),
    appliedFilterSheets: new Set(['data', 'total']),
    decorationsPendingSheets: new Set(),
    hyperlinkTargets: editJournal.fileLinks,
    frozenStripKeys: new Map(),
    restoredFilterSpans: new Map(),
    showFormulaSheets: new Set(),
    pivotDefinitions: new Map(),
    hiddenFileRows: new Map(),
    hiddenRowsCoveredThrough: new Map(),
    outline: new Map(),
    recalc: {
      timer: null,
      generation: 0,
      failures: 0,
      engineOverBudget: false,
      formulaCells: new Map(),
      overlay: new Map(),
      follow: new Map(),
      running: false,
      lastRunAt: 0,
    },
    appliedDvSheets: new Set(['data', 'total']),
    filterOrigins: new Map(),
    sheetProtections: new Map(
      ['data', 'total'].map((id) => [id, { protected: false, hasPassword: false }]),
    ),
    sheetProtectedRanges: new Map(),
    closure: { status: 'active', pinned: new Map() },
    formulaText: new Map(),
    arrayFormulas: new Map(),
    fixedArrays: new Map(),
    cachedFormulaValues: new Map(),
  } as unknown as LazyWorkbookState
  const refs = {
    univerRef: { current: runtime },
    lazyWorkbookRef: { current: state as LazyWorkbookState | null },
    adapterRef: { current: new InMemoryWorkbookAdapter({ revision: 0, sheets: [] }) },
  }
  let rev = 0
  const edits = documentEdits({ onEdit: (next) => (rev = next), onDirty() {} })
  // the App's own report of a change, to the shell and the AI
  const setPendingEdits = pendingEditsReporter({
    setNeedsSave() {},
    setCount() {},
    tell: (place, nobodys) => (nobodys ? edits.nobody(nobodys) : edits.changed(place)),
  })
  const command = univer.__getInjector().get(ICommandService)
  beforeJournal?.(command)
  const listener = command.onCommandExecuted((event, options) => {
    if (event.id === VISUAL_UNDO_COMMAND_ID) setPendingEdits(1, 'a step beside the cells')
    if (
      event.id === 'sheet.mutation.set.numfmt' &&
      !journalSuppression.active &&
      refs.lazyWorkbookRef.current
    ) {
      const params = event.params as { subUnitId: string }
      recordSetNumfmt(refs.lazyWorkbookRef.current.editJournal, params.subUnitId, params)
      setPendingEdits(1, event.id)
    }
    if (
      event.id === 'sheet.mutation.set-worksheet-name' &&
      !journalSuppression.active &&
      refs.lazyWorkbookRef.current
    ) {
      const params = event.params as { subUnitId: string; name: string }
      const state = refs.lazyWorkbookRef.current
      recordSheetRename(
        state.editJournal,
        params.subUnitId,
        params.name,
        state.file.sheets.find((sheet) => sheet.id === params.subUnitId)?.name,
      )
      setPendingEdits(1, event.id)
    }
    if (
      event.id !== 'sheet.mutation.set-range-values' ||
      options?.fromFormula ||
      journalSuppression.active ||
      !refs.lazyWorkbookRef.current
    )
      return
    const params = event.params as { subUnitId: string; cellValue: unknown }
    recordSetRangeValues(
      refs.lazyWorkbookRef.current.editJournal,
      params.subUnitId,
      params.cellValue,
    )
    setPendingEdits(1, event.id)
  })
  let editable = true
  // One set of timer refs for the fixture's life, as in the App, so dispose can clear
  // them: a visual install keeps polling until the (never mounted) grid renders.
  const visualInstallTimerRef = { current: null as ReturnType<typeof setTimeout> | null }
  const sparklineTimerRef = { current: null as ReturnType<typeof setTimeout> | null }
  const executorContext = () =>
    ({
      runtime,
      workbook,
      state: refs.lazyWorkbookRef.current!,
      lazyWorkbookRef: refs.lazyWorkbookRef,
      setMessage() {},
      setPendingEdits,
      queueChartDataSync() {},
      sparklineDisposablesRef: { current: [] },
      sparklineTimerRef,
      shapeEditRef: { current() {} },
      chartEditRef: { current() {} },
      visualContext: () =>
        ({
          ...refs,
          visualDisposablesRef: { current: [] },
          visualInstallTimerRef,
          chartEditRef: { current() {} },
          chartVectorRef: { current() {} },
          shapeEditRef: { current() {} },
          setMessage() {},
          setRevision() {},
          setPendingEdits,
          refreshLazyVisuals() {},
        }) as never,
      // as App.tsx gives it, with no slicer or timeline open
      pivotContext: () =>
        ({
          ...refs,
          slicers: [],
          timelines: [],
          setMessage() {},
          setPendingEdits,
        }) as never,
    }) as OpExecutorContext
  const surface = createSheetsAgentSurface({
    edits,
    planContext: () => ({
      ...refs,
      lazyPreviewRef: { current: null },
      autoApplySafePlan: async () => ({ ok: false }),
    }),
    executorContext,
    canStart: () => editable && (canStart?.() ?? true),
    selection: () => ({ sheetId: 'data', a1: 'A1' }),
    readers: () => ({
      getActiveSheetInfo: () => getActiveSheetInfo(refs),
      readCells: (addresses, id) => readCells(refs, addresses, id),
      readFormats: (addresses, id) => readFormats(refs, addresses, id),
      readSheetFeatures: (id) => readSheetFeatures(refs, id),
      ensureRangeLoaded: async (range, id = 'data') =>
        realRangeLoading
          ? ensureLazyRangeLoaded(
              runtime,
              refs.lazyWorkbookRef,
              workbook.getSheetBySheetId(id)!,
              range,
              () => {},
              true,
            )
          : true,
      findCells: () => ({ matches: [], truncated: false, incompleteSheets: [] }),
      selectRange: () => ({ ok: true }),
      tracePrecedents: () => ({ refs: [] }),
      traceDependents: () => ({ dependents: [], truncated: false, incompleteSheets: [] }),
      proposeOperations: () => ({ ok: false, error: 'Use the guarded controller' }),
    }),
    ...extra,
  })
  const begin = async (runId = 'run', attachmentIds: string[] = []): Promise<AgentContext> => {
    const context = value(await surface.inspect({}))
    value(await surface.beginRun({ runId, attachmentIds }))
    return context
  }
  const execute = async (input: Record<string, unknown>, runId = 'run') =>
    surface.execute({
      runId,
      call: { id: 'provider-call', name: 'propose_operations', input },
    })
  const end = async (runId = 'run') => value(await surface.endRun({ runId }))
  const undo = async (runId = 'run') => value(await surface.undoRun({ runId }))
  return {
    runtime,
    formula,
    workbook,
    state,
    refs,
    /** records cell edits where the App's own listeners are not installed */
    standInJournal: listener,
    executorContext,
    setPendingEdits,
    edits,
    /** the revision the shell was told last */
    shell: () => rev,
    surface,
    begin,
    execute,
    end,
    undo,
    setEditable: (next: boolean) => {
      editable = next
    },
    dispose() {
      surface.dispose()
      listener.dispose()
      // The App's unmount order: stop queued installs and drop the workbook state
      // before the Univer instance (and its injector) goes away.
      if (visualInstallTimerRef.current) clearTimeout(visualInstallTimerRef.current)
      if (sparklineTimerRef.current) clearTimeout(sparklineTimerRef.current)
      refs.lazyWorkbookRef.current = null
      disposeUniver(univer)
    },
  }
}
