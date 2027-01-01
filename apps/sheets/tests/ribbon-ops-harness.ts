// SPDX-License-Identifier: Apache-2.0
// A ribbon dispatcher over a real opened workbook (shared-agent-fixture.ts): the
// commands that edit an imported file go through `runOps`, which here is the App's
// runUiOps (app/apply-handlers.ts): planFromOps + applyChangePlan with userFacing, the
// same executor (op-executor/execute-op.ts) the AI dock uses. Page Layout commands go
// through the real handlePageLayoutCommand with the same runOps.
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import { handleRibbonCommand, type RibbonCommandContext } from '../src/renderer/ribbon-actions'
import {
  handlePageLayoutCommand,
  type PageLayoutContext,
} from '../src/renderer/page-layout-actions'
import type { DataToolsContext } from '../src/renderer/data-tools-actions'
import type { ChromeDialog } from '../src/chrome/types'
import type { Univer } from '@univerjs/core'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { FUniver } from '@univerjs/core/lib/facade'
import {
  installJournalListener,
  installStructuralListener,
} from '../src/renderer/app/sheet-listeners'
import { ConditionalFormattingRuleModel } from '@univerjs/preset-sheets-conditional-formatting'
import { installFormatRules } from '../src/renderer/format-rules'
import { installLineMoves } from '../src/renderer/line-moves'
import { installStyleReplay } from '../src/renderer/style-replay-undo'
import { installTakenFormats } from '../src/renderer/taken-format'
import type { SheetsChrome } from '../src/chrome/store.svelte'
import type { SheetsAgentOptions } from '../src/renderer/ai/shared-agent'
import {
  applyChartEdit,
  applyShapeEdit,
  followCalculation,
  queueChartDataSync,
  type VisualSyncContext,
} from '../src/renderer/visual-edit-sync'
import { workbookFixture } from './shared-agent-fixture'

/** Waits until the executor's queue and the commands' promises have settled. */
export const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** The engine's part of a Goal Seek: a moment after each guess in I6, I7 is twice that. */
export function doublesLater(f: ReturnType<typeof ribbonOpsFixture>): void {
  f.sheet().getRange('I6').setValue(1)
  f.sheet().getRange('I7').setFormula('=I6*2')
  const calculationEnd = (done: () => void) => {
    const timer = setTimeout(() => {
      const cells = f.workbook.getWorkbook().getSheetBySheetId('data')?.getCellMatrix()
      if (cells) cells.getValue(6, 8)!.v = Number(cells.getValue(5, 8)!.v) * 2
      done()
    }, 8)
    return { dispose: () => clearTimeout(timer) }
  }
  Object.assign(f.formula, { calculationEnd })
}

/** `configure` registers more Univer plugins (filter, notes, conditional formats, …). */
export function ribbonOpsFixture(
  full = true,
  configure?: (univer: Univer) => void,
  extra: Partial<SheetsAgentOptions> = {},
) {
  // the AI's operations on charts and shapes go the App's way too
  const appContext = () => {
    const ctx = f.executorContext()
    ctx.shapeEditRef = { current: (id, changes) => applyShapeEdit(visuals, id, changes) }
    ctx.chartEditRef = { current: (path, edit) => applyChartEdit(visuals, path, edit) }
    ctx.visualContext = () =>
      ({ ...f.executorContext().visualContext(), ...visuals }) as ReturnType<
        typeof ctx.visualContext
      >
    return ctx
  }
  // the facade's events need the render engine, as in the App
  const f = workbookFixture(
    full,
    false,
    undefined,
    (univer) => {
      univer.registerPlugin(UniverRenderEnginePlugin)
      configure?.(univer)
    },
    undefined,
    { executorContext: appContext, ...extra },
    'ribbon-ops',
  )
  /** the number of unsaved edits that the status bar shows */
  const pending = { count: 0 }
  const setPendingEdits: typeof f.setPendingEdits = (count, ...change) => {
    pending.count = count
    f.setPendingEdits(count, ...change)
  }
  // charts and shapes as in the App, which also draws them
  const visuals: VisualSyncContext = {
    ...f.refs,
    chartSyncRef: { current: { timer: null, dirty: new Map() } },
    setMessage: (message) => messages.push(message),
    setPendingEdits,
    refreshLazyVisuals() {},
    refreshDemoVisuals() {},
  }
  // the App's own listeners below record everything
  f.standInJournal.dispose()
  const messages: string[] = []
  const dialogs: ChromeDialog[] = []
  const chrome = {
    openDialog: (dialog: ChromeDialog) => dialogs.push(dialog),
    confirm: async () => false,
  } as unknown as SheetsChrome
  // The App's own journal and structural listeners (app/sheet-listeners.ts), so the
  // journal the save writes from is the App's, not a test stand-in.
  const api = FUniver.newAPI(f.runtime.univer)
  Object.assign(f.runtime.univerAPI, {
    addEvent: api.addEvent.bind(api),
    Event: api.Event,
    executeCommand: api.executeCommand.bind(api),
  })
  /** the Page Break Preview as the listener sees it: a sheet in `layers` is drawn again */
  const pageBreaks = {
    layers: { current: new Map<string, { dispose(): void }[]>() },
    draw: (_sheetId: string) => {},
  }
  if (f.runtime.univer.__getInjector().has(ConditionalFormattingRuleModel))
    installFormatRules(f.runtime)
  installStyleReplay(f.runtime)
  const listeners = [
    installLineMoves(f.runtime, f.refs.lazyWorkbookRef),
    followCalculation(f.runtime, () => visuals),
    installTakenFormats(f.runtime, f.refs.lazyWorkbookRef, setPendingEdits),
    installJournalListener({
      runtime: f.runtime,
      editingCellRef: { current: false },
      setNeedsSave: () => {},
      lazyWorkbookRef: f.refs.lazyWorkbookRef,
      queueChartDataSync: (sheetId, bounds) => queueChartDataSync(visuals, sheetId, bounds),
      setMessage: (message) => messages.push(String(message)),
      setPendingEdits,
      pageBreakLayersRef: pageBreaks.layers,
      installPageBreakLayers: (sheetId) => pageBreaks.draw(sheetId),
      refreshLazyVisuals: visuals.refreshLazyVisuals,
      sparklineDisposablesRef: { current: [] },
      sparklineTimerRef: { current: null },
    }),
    installStructuralListener({
      runtime: f.runtime,
      lazyWorkbookRef: f.refs.lazyWorkbookRef,
      setMessage: (message) => messages.push(String(message)),
      chrome,
      pivotContext: () => ribbon.pivotContext(),
    }),
  ]
  const applied: (readonly WorkbookOperation[])[] = []
  const setMessage = (message: string) => messages.push(message)
  const runOps = (
    ops: readonly WorkbookOperation[],
    successMessage?: string | null,
    userFacing = true,
  ) => {
    applied.push(ops)
    const context = { ...f.executorContext(), setPendingEdits }
    return applyChangePlan(planFromOps(ops, f.workbook, 'ribbon'), context, {
      userFacing,
      ...(successMessage === undefined ? {} : { successMessage }),
    })
  }
  const data: DataToolsContext = {
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    setMessage,
    setPendingEdits,
    openAdvancedFilter: () => {
      throw new Error('Unexpected dialog')
    },
    openDialog: (dialog) => dialogs.push(dialog),
  }
  const pageLayout: PageLayoutContext = {
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    setMessage,
    setPendingEdits,
    requestVisualInstall: () => {},
    runOps,
  }
  const unexpected = (): never => {
    throw new Error('Unexpected action outside this workbook test')
  }
  const ribbon: RibbonCommandContext = {
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    runOps,
    traceArrowsRef: { current: { disposables: [], nextId: 0 } },
    sparklineDisposablesRef: { current: [] },
    sparklineTimerRef: { current: null },
    chartEditRef: { current: unexpected },
    shapeEditRef: { current: unexpected },
    refreshSelectionFormatRef: { current: () => {} },
    selectedVisual: null,
    selectedChart: null,
    setMessage,
    setChartDialog: unexpected,
    openDialog: (dialog) => dialogs.push(dialog),
    openRecommendedCharts: unexpected,
    openChartVideo: unexpected,
    setPendingEdits,
    visualContext: () => f.executorContext().visualContext(),
    dataToolsContext: () => data,
    pivotContext: unexpected,
    handlePageLayoutCommand: (rest) => handlePageLayoutCommand(pageLayout, rest),
    handleExportPdf: unexpected,
    handlePrint: unexpected,
    handleExportCsv: unexpected,
    handleExportHtml: unexpected,
  }
  const sheet = (id = 'data') => f.workbook.getSheetBySheetId(id)!
  /** Selects `address` on the Data sheet (or `id`), as a click on the grid does. */
  const select = (address: string, id = 'data') => {
    f.workbook.setActiveSheet(sheet(id))
    sheet(id).setActiveRange(sheet(id).getRange(address))
  }
  /** Runs a ribbon command as a click does and waits for its ops to apply. */
  const run = async (command: string) => {
    handleRibbonCommand(ribbon, command)
    await settle()
  }
  const dispose = () => {
    listeners.forEach((listener) => listener.dispose())
    clearTimeout(visuals.chartSyncRef.current.timer ?? undefined)
    f.dispose()
  }
  return {
    ...f,
    dispose,
    appContext,
    pageBreaks,
    visuals,
    ribbon,
    pageLayout,
    data,
    messages,
    pending,
    dialogs,
    chrome,
    applied,
    runOps,
    sheet,
    select,
    run,
  }
}
