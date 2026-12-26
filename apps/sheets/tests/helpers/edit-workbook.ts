// SPDX-License-Identifier: Apache-2.0
// A workbook's sheet in the editor's own grid (headless): the engine reads it, the App's
// installers put its rules, notes, filter and names there, the App's listeners record what
// is done, and the App's handleSave writes it through the browser's save plan.
import { BooleanNumber, ICommandService, type Univer } from '@univerjs/core'
import '@univerjs/sheets-conditional-formatting/facade'
import '@univerjs/sheets-data-validation/facade'
import '@univerjs/sheets-filter/facade'
import '@univerjs/sheets-table/facade'
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/preset-sheets-conditional-formatting'
import { UniverDataValidationPlugin } from '@univerjs/data-validation'
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation'
import { UniverSheetsNotePlugin } from '@univerjs/preset-sheets-note'
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import '@univerjs/sheets-numfmt/facade'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import { UniverSheetsTablePlugin } from '@univerjs/sheets-table'
import type { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { strFromU8, strToU8, zipSync } from 'fflate'
import { vi } from 'vitest'
import { handleSave } from '../../src/renderer/save-actions'
import { applyDefinedNames, applyWorkbookNotes } from '../../src/renderer/univer-sync'
import { installDecorations } from '../../src/renderer/univer-sync/decorations'
import { applyRowProperties } from '../../src/renderer/univer-sync/row-properties'
import { journalSuppression } from '../../src/renderer/univer-state'
import { workbookSaveRequestSchema } from '../../src/shared/desktop-api/save-schema'
import type { WorkbookFile, WorkbookRangeResult } from '../../src/shared/desktop-api'
import { ribbonOpsFixture, settle } from '../ribbon-ops-harness'
import { loadXlsxEngine } from '../xlsx-wasm-engine'
import { parts, save } from './browser-save'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'

/** A workbook of two sheets, Data with numbers in A1:D10 and Other; `after` follows Data's cells. */
export function madeWorkbook(after = '', other = ''): Uint8Array {
  const rels = (...targets: [type: string, target: string][]) =>
    `<Relationships xmlns="${PACKAGE}/relationships">` +
    targets
      .map(
        ([type, to], n) =>
          `<Relationship Id="rId${n + 1}" Type="${OFFICE}/${type}" Target="${to}"/>`,
      )
      .join('') +
    '</Relationships>'
  const part = (name: string, type: string) =>
    `<Override PartName="/xl/${name}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`
  const row = (n: number) =>
    `<row r="${n}">${['A', 'B', 'C', 'D'].map((c, at) => `<c r="${c}${n}"><v>${n * 10 + at}</v></c>`).join('')}</row>`
  const sheet = (rows: string, tail: string) =>
    `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><sheetData>${rows}</sheetData>${tail}</worksheet>`
  const files: Record<string, string> = {
    '[Content_Types].xml':
      `<Types xmlns="${PACKAGE}/content-types"><Default Extension="xml" ContentType="application/xml"/>` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      part('workbook.xml', 'sheet.main') +
      part('worksheets/sheet1.xml', 'worksheet') +
      part('worksheets/sheet2.xml', 'worksheet') +
      `${part('styles.xml', 'styles')}</Types>`,
    '_rels/.rels': rels(['officeDocument', 'xl/workbook.xml']),
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(
      ['worksheet', 'worksheets/sheet1.xml'],
      ['worksheet', 'worksheets/sheet2.xml'],
      ['styles', 'styles.xml'],
    ),
    'xl/styles.xml':
      `<styleSheet xmlns="${MAIN}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '<dxfs count="1"><dxf><font><b/></font></dxf></dxfs></styleSheet>',
    'xl/worksheets/sheet1.xml': sheet(
      Array.from({ length: 10 }, (_, n) => row(n + 1)).join(''),
      after,
    ),
    'xl/worksheets/sheet2.xml': sheet(row(1), other),
  }
  return zipSync(
    Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)])),
  )
}

/** The workbook with these rows (as Excel counts them) hidden. */
export const hiding = (bytes: Uint8Array, ...rows: number[]) => {
  const sheet = 'xl/worksheets/sheet1.xml'
  const files = parts(bytes)
  const xml = strFromU8(files[sheet]!).replace(/<row r="(\d+)"/g, (tag, row: string) =>
    rows.includes(Number(row)) ? `${tag} hidden="1"` : tag,
  )
  return zipSync({ ...files, [sheet]: strToU8(xml) })
}

export const textParts = (bytes: Uint8Array): Record<string, string> =>
  Object.fromEntries(Object.entries(parts(bytes)).map(([name, data]) => [name, strFromU8(data)]))

/** `rows` puts the file's row heights and its hidden rows and columns into the grid too. */
export async function editWorkbook(
  client: XlsxWorkerClient,
  bytes: Uint8Array,
  at = 0,
  { rows = false } = {},
) {
  const engine = await loadXlsxEngine()
  const meta = engine.open(bytes, 'test.xlsx', 'en', undefined) as WorkbookFile
  const sheet = meta.sheets[at]!
  const range = {
    startRow: 0,
    endRow: sheet.rowCount - 1,
    startColumn: 0,
    endColumn: sheet.columnCount - 1,
  }
  const read = engine.read_range(meta.sessionId, sheet.id, range) as WorkbookRangeResult
  const f = ribbonOpsFixture(true, (univer: Univer) => {
    univer.registerPlugin(UniverSheetsNumfmtPlugin)
    univer.registerPlugin(UniverSheetsNotePlugin)
    univer.registerPlugin(UniverSheetsFilterPlugin)
    univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
    univer.registerPlugin(UniverDataValidationPlugin)
    univer.registerPlugin(UniverSheetsDataValidationPlugin)
    univer.registerPlugin(UniverSheetsTablePlugin)
  })
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  Object.assign(f.runtime.univerAPI, {
    syncExecuteCommand: (id: string, params: object) => commands.syncExecuteCommand(id, params),
    // the test grid draws no element over a cell, which a late install of sparklines asks for
    registerComponent: () => ({ dispose() {} }),
  })
  Object.assign(f.sheet().constructor.prototype, { addFloatDomToRange: () => null })
  // the open sheet is the fixture's "data"; every other name and id is the file's own
  const { state } = f
  Object.assign(state.file, {
    sessionId: '11111111-1111-4111-8111-111111111111',
    dxfStyles: meta.dxfStyles,
    date1904: meta.date1904,
    definedNames: meta.definedNames ?? [],
  })
  Object.assign(state.file.sheets[0]!, sheet, { id: 'data' })
  // the names of the file read its other sheets: the grid's second one stands for the next
  const [next, ...rest] = meta.sheets.filter((one) => one !== sheet)
  ;(state.file.sheets as unknown[]).splice(1, 1)
  if (next) Object.assign(f.sheet('total').getSheet().getConfig(), { name: next.name })
  for (const [i, { id, name }] of rest.entries())
    f.workbook.getWorkbook().addWorksheet(id, i + 2, { id, name })
  const worksheet = f.sheet()
  Object.assign(worksheet.getSheet().getConfig(), {
    name: sheet.name,
    rowCount: Math.max(200, sheet.rowCount),
    columnCount: Math.max(26, sheet.columnCount),
  })
  Object.assign(state.loadedRanges.get('data')!, {
    endRow: sheet.rowCount - 1,
    endColumn: sheet.columnCount - 1,
  })
  journalSuppression.active = true
  for (const cell of read.cells)
    if (cell.value !== null && cell.value !== undefined)
      worksheet
        .getRange(cell.row, cell.column)
        .setValue(cell.formula ? { f: cell.formula, v: cell.value } : cell.value)
  // the harness's second sheet reads the first; this workbook's does not
  f.sheet('total').getRange('A1').clear()
  journalSuppression.active = false
  await settle()
  state.editJournal.cells.clear()
  for (const applied of [state.appliedCfSheets, state.appliedDvSheets, state.appliedFilterSheets])
    applied.delete('data')
  if (rows) {
    applyRowProperties(f.runtime, worksheet, state, 'data', read.rows)
    for (const { hidden, startColumn, endColumn } of sheet.columnWidths)
      for (let column = startColumn; hidden && column <= endColumn; column += 1)
        worksheet.getSheet().getColumnManager().getColumnOrCreate(column).hd = BooleanNumber.TRUE
  }
  await installDecorations(f.runtime, worksheet, state, 'data', read)
  applyDefinedNames(f.runtime, state.file, state)
  applyWorkbookNotes(f.runtime, state.file)
  for (const [index, table] of sheet.tables.entries()) {
    const columns = table.columns?.map((name, at) => ({ id: `${index}-${at}`, displayName: name }))
    const id = `file-table-${index}`
    await worksheet.addTable(`Table${index + 1}`, table.range, id, { columns } as never)
  }
  await settle()

  /** Runs a command on the sheet as the ribbon does. */
  const command = async (id: string, params: object = {}) => {
    const ids = { unitId: f.workbook.getId(), subUnitId: 'data' }
    const result = await f.runtime.univerAPI.executeCommand(id, { ...ids, ...params })
    await settle()
    return result
  }
  /** Saves as Ctrl+S does; each save starts from the file as it was opened. */
  const saved = async () => {
    let current = bytes
    let why = ''
    let names = {
      sessionId: '22222222-2222-4222-8222-222222222222',
      sheets: [
        { id: 'data', name: sheet.name },
        ...(next ? [{ id: 'total', name: next.name }] : []),
        ...rest,
      ],
    } as WorkbookFile
    vi.stubGlobal('window', {
      desktopApi: {
        saveWorkbookEdits: async (raw: unknown) => {
          const request = workbookSaveRequestSchema.parse(raw)
          current = (await save(client, current, names, request)).saved
          if (!request.reopen) return {}
          if (request.sheetOrder.length)
            names = engine.open(current, 'saved.xlsx', 'en', undefined) as WorkbookFile
          return { file: names }
        },
      },
    })
    const result = await handleSave(
      {
        univerRef: { current: f.runtime },
        lazyWorkbookRef: { current: state },
        setMessage: () => {},
      },
      true,
      (message) => (why = message),
    )
    vi.unstubAllGlobals()
    if (result === 'failed') throw new Error(why)
    return { result, bytes: current, parts: textParts(current) }
  }
  return {
    ...f,
    name: sheet.name,
    worksheet,
    command,
    saved,
  }
}
