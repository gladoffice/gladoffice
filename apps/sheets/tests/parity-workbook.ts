// SPDX-License-Identifier: Apache-2.0
import {
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
  type ICellData,
  type IWorkbookData,
} from '@univerjs/core'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import { UniverDataValidationPlugin } from '@univerjs/data-validation'
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation'
import { FUniver } from '@univerjs/core/lib/facade'
import '@univerjs/sheets/facade'
import '@univerjs/sheets-formula/facade'
import '@univerjs/sheets-numfmt/facade'
import '@univerjs/sheets-data-validation/facade'
import JSZip from 'jszip'
import {
  applyCellEditsToXlsx,
  readBasicWorkbook,
  type SheetStructuralOps,
  type SheetDvState,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import {
  createEditJournal,
  recordDvChange,
  recordSetRangeValues,
  toSaveEdits,
  toSavePageSetupStates,
} from '../src/renderer/edit-journal'
import { collectDvStates } from '../src/renderer/univer-sync'
import type { DataToolsContext } from '../src/renderer/data-tools-actions'
import type { RibbonCommandContext } from '../src/renderer/ribbon-actions'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'
import { buildEditFixture } from './fixture-builder'
import { disposeUniver } from '../src/renderer/univer-dispose'

export function parityWorkbook(
  cells: Record<number, Record<number, ICellData>> = {},
  formulas = false,
  features: { numberFormats?: boolean; validation?: boolean } = {},
) {
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverRenderEnginePlugin)
  if (formulas) univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  if (formulas) univer.registerPlugin(UniverSheetsFormulaPlugin)
  if (features.numberFormats) univer.registerPlugin(UniverSheetsNumfmtPlugin)
  if (features.validation) {
    univer.registerPlugin(UniverDataValidationPlugin)
    univer.registerPlugin(UniverSheetsDataValidationPlugin)
  }
  const univerAPI = FUniver.newAPI(univer)
  const workbook = univerAPI.createWorkbook({
    id: 'parity-workbook',
    name: 'Parity',
    sheetOrder: ['sheet-1'],
    sheets: {
      'sheet-1': { id: 'sheet-1', name: 'Data', rowCount: 100, columnCount: 26, cellData: cells },
    },
  })
  univer.__getInjector().get(IUniverInstanceService).focusUnit(workbook.getId())
  const sheet = workbook.getActiveSheet()!
  const runtime = { univer, univerAPI } as UniverRuntime
  const state = {
    file: { sheets: [] as LazyWorkbookState['file']['sheets'] },
    formulaMode: true,
    editJournal: createEditJournal(),
    outline: new Map(),
    showFormulaSheets: new Set(),
    formulaText: new Map(),
    flags: { preloadComplete: true },
  } as LazyWorkbookState
  const messages: string[] = []
  const data: DataToolsContext = {
    univerRef: { current: runtime },
    lazyWorkbookRef: { current: state },
    setMessage: (message) => messages.push(message),
    setPendingEdits: () => {},
    openAdvancedFilter: () => {
      throw new Error('Unexpected dialog')
    },
    openDialog: () => {
      throw new Error('Unexpected dialog')
    },
  }
  // Null lazy state selects the native facade path for merge and style actions.
  // The imported-file DSL merge branch remains separately covered by DSL tests.
  const unexpected = (): never => {
    throw new Error('Unexpected action outside this workbook test')
  }
  const ribbon: RibbonCommandContext = {
    ...data,
    lazyWorkbookRef: { current: null },
    dataToolsContext: () => data,
    runOps: unexpected,
    traceArrowsRef: { current: { disposables: [], nextId: 0 } },
    sparklineDisposablesRef: { current: [] },
    sparklineTimerRef: { current: null },
    chartEditRef: { current: unexpected },
    shapeEditRef: { current: unexpected },
    refreshSelectionFormatRef: { current: () => {} },
    selectedVisual: null,
    selectedChart: null,
    setChartDialog: unexpected,
    openDialog: unexpected,
    openRecommendedCharts: unexpected,
    openChartVideo: unexpected,
    visualContext: unexpected,
    pivotContext: unexpected,
    handlePageLayoutCommand: unexpected,
    handleExportPdf: unexpected,
    handlePrint: unexpected,
    handleExportCsv: unexpected,
    handleExportHtml: unexpected,
  }
  const select = (address: string) => sheet.setActiveRange(sheet.getRange(address))
  select('A1')
  return {
    univer,
    univerAPI,
    workbook,
    sheet,
    runtime,
    state,
    data,
    ribbon,
    messages,
    select,
    dispose: () => disposeUniver(univer),
    async save() {
      if (features.validation) recordDvChange(state.editJournal, sheet.getSheetId())
      const validations = features.validation
        ? collectDvStates(runtime, state).map((entry) => ({
            sheetName: 'Data',
            rules: entry.rules,
          }))
        : []
      return saveParityWorkbook(workbook.save(), state, validations)
    },
  }
}

/** Serialize the actual final model using production journal/style conversion
 * and XLSX writing. This intentionally does not stand in for the App listener. */
async function saveParityWorkbook(
  snapshot: IWorkbookData,
  state: LazyWorkbookState,
  validations: SheetDvState[],
) {
  const model = snapshot.sheets['sheet-1']!
  const journal = createEditJournal()
  const cells: Record<number, Record<number, ICellData>> = {}
  for (const [row, columns] of Object.entries(model.cellData ?? {})) {
    cells[Number(row)] = {}
    for (const [column, cell] of Object.entries(columns as Record<number, ICellData | null>)) {
      if (!cell) continue
      cells[Number(row)]![Number(column)] = {
        ...cell,
        s: typeof cell.s === 'string' ? snapshot.styles?.[cell.s] : cell.s,
      }
    }
  }
  recordSetRangeValues(journal, 'sheet-1', cells)
  const zip = await JSZip.loadAsync(await buildEditFixture())
  zip.file(
    'xl/worksheets/sheet1.xml',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>',
  )
  const original = await zip.generateAsync({ type: 'nodebuffer' })
  const ops: SheetStructuralOps['ops'][number][] = [
    ...(state.editJournal.structuralOps.get('sheet-1') ?? []),
  ]
  for (const range of model.mergeData ?? []) ops.push({ kind: 'merge-cells', range })
  for (const [row, info] of Object.entries(model.rowData ?? {})) {
    if (info?.hd)
      ops.push({ kind: 'set-rows-hidden', start: Number(row), end: Number(row), hidden: true })
  }
  for (const [column, info] of Object.entries(model.columnData ?? {})) {
    if (info?.hd)
      ops.push({
        kind: 'set-cols-hidden',
        start: Number(column),
        end: Number(column),
        hidden: true,
      })
  }
  const saved = await applyCellEditsToXlsx(
    original,
    toSaveEdits(journal).map((edit) => ({
      sheetName: 'Data',
      row: edit.row,
      column: edit.column,
      writeValue: edit.writeValue,
      cell: { value: edit.value, formula: edit.formula },
      style: edit.style,
      rich: edit.rich,
      styleReset: edit.styleReset,
    })),
    [{ sheetName: 'Data', ops }],
    [],
    undefined,
    [],
    [],
    [],
    validations,
    [],
    null,
    [
      {
        sheetName: 'Data',
        showGridlines: model.showGridlines !== 0,
        ...toSavePageSetupStates(state.editJournal).find((entry) => entry.sheetId === 'sheet-1'),
      },
    ],
  )
  const reopened = await readBasicWorkbook(saved.buffer)
  const output = await JSZip.loadAsync(saved.buffer)
  return {
    cells: reopened.snapshot.sheets[0]!.cells,
    sheetXml: await output.file('xl/worksheets/sheet1.xml')!.async('string'),
    stylesXml: await output.file('xl/styles.xml')!.async('string'),
    marker: await output.file('customXml/item1.xml')!.async('string'),
    bytes: saved.buffer,
  }
}
