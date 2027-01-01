// SPDX-License-Identifier: Apache-2.0
// A workbook opened, edited and saved the way the app does it, without a canvas: the real
// bridge and engine, the opener, the edit journal and the save. Needs jsdom.
import { IUniverInstanceService, LocaleType, LogLevel, Univer } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverDataValidationPlugin } from '@univerjs/data-validation'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/preset-sheets-conditional-formatting'
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation'
import '@univerjs/sheets-data-validation/lib/facade'
import { UniverDrawingPlugin, UniverSheetsDrawingPlugin } from '@univerjs/preset-sheets-drawing'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/lib/facade'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import '@univerjs/sheets-formula/lib/facade'
import { FormulaReorderController } from '@univerjs/sheets-formula-ui'
import { UniverSheetsNotePlugin } from '@univerjs/preset-sheets-note'
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import '@univerjs/sheets-numfmt/facade'
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import { UniverSheetsSortPlugin } from '@univerjs/sheets-sort'
import { UniverSheetsTablePlugin } from '@univerjs/sheets-table'
import '@univerjs/sheets-table/lib/facade'
import { createPlatform } from '@gladoffice/platform'
import { vi } from 'vitest'
import type { ChromeDialog } from '../../src/chrome/types'
import { GRID_CONFIG } from '../../src/renderer/app-constants'
import { lazyWorkbookOpener } from '../../src/renderer/app/open-lazy-workbook'
import {
  installJournalListener,
  installStructuralListener,
} from '../../src/renderer/app/sheet-listeners'
import { installFormulaGates } from '../../src/renderer/app/command-gates'
import { installCellWriteRule } from '../../src/renderer/cell-write-rule'
import { journalCellContentAt, type JournalEntry } from '../../src/renderer/edit-journal'
import { lazySheetScreenExtent, sheetToRead } from '../../src/renderer/file-cells'
import { installCachedValueFallbackInterceptor } from '../../src/renderer/formula-cached-fallback'
import { installFormulaEngine } from '../../src/renderer/formula-engine'
import { installFormatRules } from '../../src/renderer/format-rules'
import { installLineMoves } from '../../src/renderer/line-moves'
import {
  FORMULA_STREAM_HOLD_MS,
  installFormulaStreamHold,
} from '../../src/renderer/formula-stream-hold'
import { installHeldFormulas } from '../../src/renderer/held-formulas'
import { installNumberFormatFix } from '../../src/renderer/numfmt-fix'
import { installStyleReplay } from '../../src/renderer/style-replay-undo'
import { installUntouchedEdit } from '../../src/renderer/untouched-edit'
import { handleSave } from '../../src/renderer/save-actions'
import { disposeUniver } from '../../src/renderer/univer-dispose'
import { onCalculationModeChange, watchEdits } from '../../src/renderer/calc-options'
import { readSheetRangeMapped } from '../../src/renderer/univer-sync'
import {
  installJournalSuppressionUndoFilter,
  type LazyWorkbookState,
  type UniverRuntime,
} from '../../src/renderer/univer-state'
import { createSheetsBridge } from '../../src/web/bridge'
import { installFormatControllers } from './format-grid'
import { InProcessWorker } from './in-process-worker'
import { sheetClipboard } from './sheet-clipboard'

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

const open: (() => void)[] = []
export async function closeWorkbooks() {
  // the calculation held after a load still comes, and needs its workbook
  await pause(FORMULA_STREAM_HOLD_MS + 100)
  open
    .splice(0)
    .reverse()
    .forEach((close) => close())
}

/** `whileLoading` runs when the grid has the first rows only, of a sheet of over 1,000. */
export async function liveWorkbook(
  bytes: Uint8Array,
  name = 'book.xlsx',
  whileLoading?: (runtime: UniverRuntime, state: LazyWorkbookState) => Promise<unknown>,
) {
  vi.stubGlobal('Worker', InProcessWorker)
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
  const messages: string[] = []
  const setMessage = (message: unknown) => messages.push(String(message))
  const bridge = await createSheetsBridge({
    file: { id: name, name, bytes, mimeType: '', lastModified: 0 },
    platform: createPlatform(),
    lang: 'en',
    onDirty: () => {},
    onTitle: () => {},
    exportFile: async () => false,
  })
  installJournalSuppressionUndoFilter()
  installCellWriteRule()
  const univer = new Univer({
    logLevel: LogLevel.SILENT,
    locale: LocaleType.EN_US,
    // without it Univer looks for ever for a name a second copy could have
    locales: { [LocaleType.EN_US]: { sheets: { tabs: { sheetCopy: '(Copy{0})' } } } },
  })
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin, GRID_CONFIG)
  univer.registerPlugin(UniverSheetsFormulaPlugin)
  univer.registerPlugin(UniverSheetsNumfmtPlugin)
  univer.registerPlugin(UniverDrawingPlugin)
  univer.registerPlugin(UniverSheetsDrawingPlugin)
  univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
  univer.registerPlugin(UniverSheetsFilterPlugin)
  univer.registerPlugin(UniverDataValidationPlugin)
  univer.registerPlugin(UniverSheetsDataValidationPlugin)
  univer.registerPlugin(UniverSheetsNotePlugin)
  univer.registerPlugin(UniverSheetsSortPlugin)
  univer.registerPlugin(UniverSheetsTablePlugin)
  const univerAPI = FUniver.newAPI(univer)
  const runtime = { univer, univerAPI } as unknown as UniverRuntime
  const ref = <T>(current: T) => ({ current })
  const lazy = ref<LazyWorkbookState | null>(null)
  const dialogs: ChromeDialog[] = []
  const openDialog = (dialog: ChromeDialog) => void dialogs.push(dialog)
  const chrome = { openDialog, closeDialog() {}, dialog: null }
  const gates = {
    runtime,
    lazyWorkbookRef: lazy,
    setMessage,
    chrome,
  } as unknown as Parameters<typeof installStructuralListener>[0]
  installStructuralListener(gates)
  univerAPI.createWorkbook({
    id: 'new-workbook',
    sheetOrder: ['s1'],
    sheets: { s1: { id: 's1', name: 'Sheet1' } },
  })
  // of the formula UI plugin, which needs a canvas: a sort's formulas take their new rows
  const injector = univer.__getInjector()
  injector.add([FormulaReorderController])
  injector.get(FormulaReorderController)
  const clipboard = sheetClipboard(injector, () =>
    univerAPI.getActiveWorkbook()!.getActiveSheet().getSheet(),
  )
  injector.add([ISheetClipboardService, { useValue: clipboard as never }])
  installFormulaGates(gates)
  watchEdits(runtime)
  onCalculationModeChange(runtime, () => {})
  installFormulaStreamHold(runtime)
  installCachedValueFallbackInterceptor(runtime, lazy)
  installNumberFormatFix(runtime, () => false)
  installFormulaEngine(runtime, lazy, setMessage)
  installFormatRules(runtime)
  installLineMoves(runtime, lazy)
  installHeldFormulas(runtime, lazy)
  installUntouchedEdit(runtime, lazy)
  installStyleReplay(runtime)
  installFormatControllers(runtime)
  installJournalListener({
    runtime,
    editingCellRef: ref(false),
    setNeedsSave() {},
    lazyWorkbookRef: lazy,
    queueChartDataSync() {},
    setMessage,
    setPendingEdits() {},
    pageBreakLayersRef: ref(new Map()),
    installPageBreakLayers() {},
    refreshLazyVisuals() {},
    sparklineDisposablesRef: ref([]),
    // sparklines are drawn over the canvas, which is not there
    sparklineTimerRef: {
      get current() {
        return null
      },
      set current(timer) {
        clearTimeout(timer ?? undefined)
      },
    },
  } as unknown as Parameters<typeof installJournalListener>[0])
  const file = (await window.desktopApi.selectWorkbook())!
  const opener = lazyWorkbookOpener({
    commitActiveEditor: async () => true,
    setWorkbookFile() {},
    univerRef: ref(runtime),
    lazyWorkbookRef: lazy,
    demoVisualInstallTimerRef: ref(null),
    demoVisualDisposablesRef: ref([]),
    pageBreakLayersRef: ref(new Map()),
    disposePageBreakLayers() {},
    setPageBreakPreviewSheets() {},
    readContext: () => ({}),
    planContext: () => ({}),
    setMessage,
    handleRibbonCommand() {},
    setRevision() {},
    lazyPreviewRef: ref(null),
    setPendingEdits() {},
    setSlicers() {},
    setTimelines() {},
    chrome,
    visualDisposablesRef: ref([]),
    visualInstallTimerRef: ref(null),
    chartEditRef: ref(() => {}),
    chartVectorRef: ref(async () => ({})),
    shapeEditRef: ref(() => {}),
  } as unknown as Parameters<typeof lazyWorkbookOpener>[0])
  open.push(() => {
    bridge.dispose()
    disposeUniver(univer)
  })
  const read = window.desktopApi.readWorkbookRange
  let goOn = () => {}
  const held = new Promise<void>((done) => (goOn = done))
  vi.spyOn(window.desktopApi, 'readWorkbookRange').mockImplementation(async (request) => {
    if (whileLoading && request.range.endRow > 1000) await held
    return read(request)
  })
  await new Promise<void>((done) => {
    void opener.openLazyWorkbook(file, { onInitialRangeLoaded: done })
  })
  univer.__getInjector().get(IUniverInstanceService).focusUnit(`file-${file.sha256}`)
  await whileLoading?.(runtime, lazy.current!)
  goOn()
  await vi.waitFor(() => {
    const { formulaMode, flags, closure } = lazy.current!
    // a workbook over 50,000 cells stays in the file: open once its formulas are looked at
    const isOpen = formulaMode
      ? flags.preloadComplete
      : /^(active|unavailable)$/.test(closure.status)
    if (!isOpen) throw new Error('still loading')
  }, 20_000)

  /** Until the engine has been quiet for a moment: past the hold after the load (1 s) too. */
  const settle = async (ms = 700) => {
    let last = Date.now()
    const stop = univerAPI.addEvent(univerAPI.Event.CommandExecuted, ({ id }) => {
      if (id.startsWith('formula.')) last = Date.now()
    })
    while (Date.now() - last < ms) await pause(50)
    stop.dispose()
  }
  await settle(1500)
  const book = univerAPI.getActiveWorkbook()!
  const sheet = (sheetName: string) => book.getSheetByName(sheetName)!
  return {
    runtime,
    messages,
    dialogs,
    clipboard,
    settle,
    sheet,
    state: () => lazy.current!,
    /** A cell as `=formula → value`, or its value alone. */
    cell(sheetName: string, a1: string) {
      const range = sheet(sheetName).getRange(a1)
      const formula = range.getFormula()
      const value = range.getCellData()?.v ?? null
      return formula ? `${formula} → ${value}` : value
    },
    /** Every formula of the grid. */
    formulasShown: () =>
      book.getSheets().flatMap((worksheet) => {
        const sheet = worksheet.getSheetName()
        const found: { sheet: string; row: number; column: number; formula: string }[] = []
        worksheet
          .getSheet()
          .getCellMatrix()
          .forValue((row, column) => {
            const formula = worksheet.getRange(row, column).getFormula()
            if (formula) found.push({ sheet, row, column, formula })
          })
        return found
      }),
    /** Every formula as who asks the file and the journal for it is told. */
    async formulasRead() {
      const state = lazy.current!
      const sheets = book.getSheets().map(async (worksheet) => {
        const id = worksheet.getSheetId()
        const sheet = worksheet.getSheetName()
        const cells = [...(state.editJournal.cells.get(id)?.values() ?? [])]
        const meta = sheetToRead(state, id)!
        const { rows, columns } = lazySheetScreenExtent(state, id, Infinity, meta)!
        const all = { startRow: 0, endRow: rows - 1, startColumn: 0, endColumn: columns - 1 }
        const file = await readSheetRangeMapped(state, id, all, meta)
        return [
          ...cells,
          ...file!.screen.cells.filter(
            ({ row, column }) => !journalCellContentAt(state.editJournal, id, row, column).found,
          ),
        ].flatMap(({ row, column, formula }) => (formula ? [{ sheet, row, column, formula }] : []))
      })
      return (await Promise.all(sheets)).flat()
    },
    run: (id: string, params?: object) => univerAPI.executeCommand(id, params),
    at: (sheetName: string) => ({
      unitId: book.getId(),
      subUnitId: sheet(sheetName).getSheetId(),
    }),
    edits: (): JournalEntry[] =>
      [...lazy.current!.editJournal.cells.values()].flatMap((cells) => [...cells.values()]),
    async save(): Promise<Uint8Array> {
      const shell = (
        window as unknown as {
          gladofficeWeb: {
            runSave(save: () => Promise<string>): Promise<string>
            useOriginalBytes(): void
          }
        }
      ).gladofficeWeb
      const pending = bridge.save({ background: false })
      const result = await shell.runSave(async () => {
        const outcome = await handleSave({
          univerRef: { current: runtime },
          lazyWorkbookRef: lazy,
          setMessage,
        } as unknown as Parameters<typeof handleSave>[0])
        if (outcome === 'unchanged') shell.useOriginalBytes()
        return outcome as string
      })
      if (result === 'failed') {
        pending.catch(() => {})
        window.desktopApi.reportCloseSaveResult(false)
        throw new Error(`The save failed: ${messages.slice(-2).join(' | ')}`)
      }
      window.desktopApi.reportCloseSaveResult(result === 'saved' || result === 'unchanged')
      return (await pending).bytes
    },
  }
}
