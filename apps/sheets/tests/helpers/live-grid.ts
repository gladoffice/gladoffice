// SPDX-License-Identifier: Apache-2.0
// A live Univer sheet filled by the app's own load (patchWorksheetRange) with the app's own
// rules for writes and line breaks, for tests that open, edit and save. Needs jsdom.
import {
  type IRange,
  IUniverInstanceService,
  LifecycleService,
  LifecycleStages,
  LocaleType,
  Univer,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import '@univerjs/engine-formula/facade'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import {
  SheetsNumfmtCellContentController,
  UniverSheetsNumfmtPlugin,
} from '@univerjs/sheets-numfmt'
import '@univerjs/sheets-numfmt/facade'
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/preset-sheets-conditional-formatting'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'
import { regionCsvReading } from '@gladoffice/sheets-core/csv-amounts'
import type { WorkbookCellStyle, WorkbookRangeResult } from '../../src/shared/desktop-api'
import { watchEdits } from '../../src/renderer/calc-options'
import { watchEntries } from '../../src/renderer/cell-entry'
import { installCellWriteRule } from '../../src/renderer/cell-write-rule'
import { REORDER_RANGE_MUTATION } from '../../src/renderer/app-constants'
import { cellMoveOf, type CellMoveParams } from '../../src/renderer/cell-moves'
import { createEditJournal, recordStructuralOp } from '../../src/renderer/edit-journal'
import { pushOperation, removeStructuralOp } from '../../src/renderer/edit-journal-moves'
import { activeSheetCsvRequest, type DelimitedFormat } from '../../src/renderer/csv-export'
import { csvForm } from '../../src/renderer/csv-source'
import { installMultilineText } from '../../src/renderer/multiline-text'
import { installNumberFormatFix } from '../../src/renderer/numfmt-fix'
import { activeSheetJsonRequest } from '../../src/renderer/table-export'
import { installUntouchedEdit } from '../../src/renderer/untouched-edit'
import { characterWidthToPixels, paddedBaseColumnWidth } from '../../src/renderer/univer-sync/load'
import { patchWorksheetRange } from '../../src/renderer/univer-sync/worksheet-patch'
import type { UniverRuntime } from '../../src/renderer/univer-state'
import { loadXlsxEngine } from '../xlsx-wasm-engine'

const univers: Univer[] = []

export const disposeGrids = () => univers.splice(0).forEach((univer) => univer.dispose())

export interface EngineWorkbook {
  sessionId: string
  styles: WorkbookCellStyle[]
  sheets: { id: string; name: string; rowCount: number; columnCount: number }[]
}

type Engine = Awaited<ReturnType<typeof loadXlsxEngine>>

/** The first sheet of a workbook the engine holds open, loaded; closes the engine's session. */
export function liveGrid(
  engine: Engine,
  workbook: EngineWorkbook,
  width?: number,
  calculates = false,
) {
  const { id, name, rowCount, columnCount } = workbook.sheets[0]!
  const range = { startRow: 0, endRow: rowCount - 1, startColumn: 0, endColumn: columnCount - 1 }
  const { cells } = engine.read_range(workbook.sessionId, id, range) as WorkbookRangeResult
  engine.close(workbook.sessionId)

  const univer = new Univer({ locale: LocaleType.EN_US, locales: { [LocaleType.EN_US]: {} } })
  univers.push(univer)
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  if (calculates) univer.registerPlugin(UniverSheetsFormulaPlugin)
  univer.registerPlugin(UniverSheetsNumfmtPlugin)
  univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
  const univerAPI = FUniver.newAPI(univer)
  univerAPI.createWorkbook({
    id: 'book',
    sheetOrder: [id],
    sheets: {
      [id]: {
        id,
        name,
        rowCount: rowCount + 50,
        columnCount: 20,
        defaultColumnWidth: characterWidthToPixels(width ?? paddedBaseColumnWidth(undefined)),
      },
    },
  })
  // no page draws the grid here, and calculateNowApplied waits for the first draw
  if (calculates) univer.__getInjector().get(LifecycleService).stage = LifecycleStages.Steady
  const runtime = { univer, univerAPI } as unknown as UniverRuntime
  runtime.univer
    .__getInjector()
    .get<{ setNumfmtLocal(locale: string): void }>(SheetsNumfmtCellContentController as never)
    .setNumfmtLocal(regionFormats().locale)
  watchEdits(runtime)
  watchEntries(runtime)
  installCellWriteRule()
  installNumberFormatFix(runtime)
  installMultilineText(runtime)
  installUntouchedEdit(runtime)
  // Undo and Redo act on the focused workbook
  univer.__getInjector().get(IUniverInstanceService).focusUnit('book')
  const sheet = univerAPI.getActiveWorkbook()!.getActiveSheet()!
  patchWorksheetRange(sheet, undefined, range, cells, workbook.styles, [], [], [], null)
  return { runtime, sheet }
}

/**
 * `text` opened by the engine and loaded, at `width` characters a column (else the default);
 * `calculates`: with the formula plugin, as in the app.
 */
export async function openedCsv(
  text: string,
  {
    delimiter,
    width,
    calculates,
    decimal,
  }: {
    delimiter?: string | undefined
    width?: number | undefined
    calculates?: boolean
    decimal?: string
  } = {},
) {
  const reading = regionCsvReading(text, decimal)
  const engine = await loadXlsxEngine()
  const file = engine.open_csv(
    new TextEncoder().encode(text),
    new Uint8Array(await blankXlsxBuffer('Sheet1', reading.formats)),
    'a.csv',
    'en',
    delimiter,
    reading.shortDate,
    reading.marks,
  ) as { delimiter: string; metadata: EngineWorkbook }
  const { runtime, sheet } = liveGrid(engine, file.metadata, width, calculates)

  // as sheet-listeners.ts records it
  const journal = createEditJournal()
  const sheetId = sheet.getSheetId()
  const { Event } = runtime.univerAPI
  let undoing = false
  runtime.univerAPI.addEvent(Event.BeforeUndo, () => void (undoing = true))
  runtime.univerAPI.addEvent(Event.Undo, () => void (undoing = false))
  runtime.univerAPI.addEvent(Event.CommandExecuted, ({ id, params }) => {
    const move = cellMoveOf(id, (params ?? {}) as CellMoveParams)
    if (move) recordStructuralOp(journal, sheetId, move, undefined, undoing)
    if (id !== REORDER_RANGE_MUTATION) return
    const { range: area, order } = params as { range: IRange; order: Record<number, number> }
    const sorts = journal.structuralOps.get(sheetId)?.filter(({ kind }) => kind === 'sort-rows')
    if (undoing) return removeStructuralOp(journal, sheetId, sorts!.at(-1)!)
    const rows = Array.from({ length: area.endRow - area.startRow + 1 }, (_, at) => {
      const row = area.startRow + at
      return order[row] ?? row
    })
    pushOperation(journal, sheetId, { kind: 'sort-rows', area, rows })
  })
  const opened = {
    name: delimiter === '\t' ? 'a.tsv' : 'a.csv',
    textDelimiter: file.delimiter,
    textDecimal: decimal,
  }
  const form = (format: DelimitedFormat) => csvForm(text, opened, format, [journal, sheetId])

  const ctx = { univerRef: { current: runtime }, lazyWorkbookRef: { current: null } }
  const content = (request: unknown) => (request as { content: string }).content
  return {
    runtime,
    sheet,
    ctx,
    save: async (format: DelimitedFormat = 'csv') =>
      content(await activeSheetCsvRequest(ctx, format, form(format))),
    /** the sheet's own text without the file's: Export, or another file's Save As */
    exported: async () => content(await activeSheetCsvRequest(ctx)),
    json: async (source: string) => JSON.parse(content(await activeSheetJsonRequest(ctx, source))),
  }
}
