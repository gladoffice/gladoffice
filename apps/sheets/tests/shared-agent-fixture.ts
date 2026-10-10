// SPDX-License-Identifier: Apache-2.0
import {
  ICommandService,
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
import { sheetsJournalPermit } from '../src/renderer/ai/shared-agent-mutation-authority'
import {
  createSheetsAgentHost,
  type SheetsAgentHostOptions,
} from '../src/renderer/ai/shared-agent-host'
import { createSheetsAgentSurface } from '../src/renderer/ai/shared-agent'
import {
  getActiveSheetInfo,
  readCells,
  readFormats,
  readSheetFeatures,
} from '../src/renderer/ai/workbook-readers'
import {
  journalSuppression,
  type LazyWorkbookState,
  type UniverRuntime,
} from '../src/renderer/univer-state'
import { ensureLazyRangeLoaded } from '../src/renderer/univer-sync'
import type { OpExecutorContext } from '../src/renderer/op-executor'
import type { AgentContext, AgentHostPort, Reply } from '@gladoffice/platform'
export function value<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}
export function workbookFixture(
  full = true,
  realRangeLoading = false,
  beforeJournal?: (commands: ICommandService) => void,
  configure?: (univer: Univer) => void,
  outputs?: AgentHostPort,
  canStart?: () => boolean,
  hostOptions: Partial<SheetsAgentHostOptions> = {},
) {
  const univer = new Univer({ logLevel: LogLevel.ERROR, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFormulaPlugin)
  configure?.(univer)
  const raw = univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
    id: 'wb',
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
  const runtime = {
    univer,
    univerAPI: {
      getActiveWorkbook: () => workbook,
      undo: () => univer.__getInjector().get(ICommandService).executeCommand('univer.command.undo'),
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
  })
  const state = {
    generation: 1,
    file: {
      sessionId: 'file-session',
      name: 'Test.xlsx',
      sheets: [meta('data', 'Data'), meta('total', 'Total')],
      visuals: [],
      definedNames: [],
    },
    formulaMode: full,
    flags: { preloadComplete: full, preloadRunning: false },
    editJournal: createEditJournal(),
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
    appliedCfSheets: new Set(['data', 'total']),
    appliedFilterSheets: new Set(['data', 'total']),
    decorationsPendingSheets: new Set(),
    hyperlinkTargets: new Map(),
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
    streamAliases: new Map(),
    sheetProtections: new Map(
      ['data', 'total'].map((id) => [id, { protected: false, hasPassword: false }]),
    ),
    sheetProtectedRanges: new Map(),
    closure: { status: 'active', pinned: new Map() },
    formulaText: new Map(),
    cachedFormulaValues: new Map(),
  } as unknown as LazyWorkbookState
  const refs = {
    univerRef: { current: runtime },
    lazyWorkbookRef: { current: state as LazyWorkbookState | null },
    adapterRef: { current: new InMemoryWorkbookAdapter({ revision: 0, sheets: [] }) },
  }
  const command = univer.__getInjector().get(ICommandService)
  beforeJournal?.(command)
  const listener = command.onCommandExecuted((event, options) => {
    if (
      event.id === 'sheet.mutation.set.numfmt' &&
      !journalSuppression.active &&
      refs.lazyWorkbookRef.current
    ) {
      const params = event.params as { subUnitId: string }
      recordSetNumfmt(
        refs.lazyWorkbookRef.current.editJournal,
        params.subUnitId,
        params,
        sheetsJournalPermit(options),
      )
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
        sheetsJournalPermit(options),
      )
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
      undefined,
      sheetsJournalPermit(options),
    )
  })
  let editable = true
  const host = createSheetsAgentHost({
    sessionId: 'tab',
    planContext: () => ({
      ...refs,
      lazyPreviewRef: { current: null },
      autoApplySafePlan: async () => ({ ok: false }),
    }),
    executorContext: () =>
      ({
        runtime,
        workbook,
        state: refs.lazyWorkbookRef.current!,
        lazyWorkbookRef: refs.lazyWorkbookRef,
        setMessage() {},
        setPendingEdits() {},
        queueChartDataSync() {},
        sparklineDisposablesRef: { current: [] },
        sparklineTimerRef: { current: null },
        shapeEditRef: { current() {} },
        chartEditRef: { current() {} },
        visualContext: () =>
          ({
            ...refs,
            visualDisposablesRef: { current: [] },
            visualInstallTimerRef: { current: null },
            chartEditRef: { current() {} },
            chartVectorRef: { current() {} },
            shapeEditRef: { current() {} },
            setMessage() {},
            setRevision() {},
            setPendingEdits() {},
            refreshLazyVisuals() {},
          }) as never,
        pivotContext: () => {
          throw new Error('Pivot context is not installed in this fixture')
        },
      }) as OpExecutorContext,
    permissions: () => ({ read: true, edit: editable }),
    ...(canStart ? { canStart } : {}),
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
    ...hostOptions,
  })
  const surface = createSheetsAgentSurface({
    sessionId: 'tab',
    host,
    ...(outputs ? { outputs } : {}),
  })
  let n = 0
  const request = () => ({ sessionId: 'tab', requestId: `req-${++n}` })
  const begin = async (runId = 'run'): Promise<AgentContext> => {
    value(await surface.setAccess({ generation: 1, available: true }))
    const context = value(await surface.inspect(request()))
    value(
      await surface.beginRun({
        ...request(),
        runId,
        contextId: context.contextId,
        expected: context.stamp,
        policyRevision: context.manifest.policyRevision,
        accessGeneration: 1,
        attachmentIds: [],
      }),
    )
    return context
  }
  const execute = async (
    input: Record<string, unknown>,
    runId = 'run',
    operationId = `op-${++n}`,
  ) =>
    surface.execute({
      ...request(),
      runId,
      operationId,
      expected: host.current()!,
      call: { id: 'provider-call', name: 'propose_operations', input },
    })
  return {
    runtime,
    workbook,
    state,
    refs,
    host,
    surface,
    request,
    begin,
    execute,
    setEditable: (next: boolean) => {
      editable = next
    },
    dispose() {
      surface.dispose()
      host.dispose()
      listener.dispose()
      univer.dispose()
    },
  }
}
