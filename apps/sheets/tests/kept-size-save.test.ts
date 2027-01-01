// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A picture that does not size with the cells, through the whole way of a save: the reader,
// the App's journal, handleSave, the archive writer and the reader again
// (docs/spec/editors/spreadsheet.md, Hidden rows and columns).
import { IUniverInstanceService } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import { sheetPrintPayload } from '../src/renderer/page-layout-actions'
import { handleSave } from '../src/renderer/save-actions'
import { loadWorkbookSkeleton } from '../src/renderer/univer-sync'
import { applyRowProperties } from '../src/renderer/univer-sync/row-properties'
import { linesAreItsOwn } from '../src/renderer/univer-sync/visuals'
import { EMU_PER_PIXEL, installedVisualFrames } from '../src/renderer/visual-state'
import { loadWorkbookVisuals } from '../src/renderer/visuals-loader'
import { workbookSaveRequestSchema } from '../src/shared/desktop-api/save-schema'
import {
  workbookFileSchema,
  type WorkbookFile,
  type WorkbookRangeResult,
} from '../src/shared/desktop-api'
import { parts, save } from './helpers/browser-save'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'
import { loadXlsxEngine, XlsxTestEngine } from './xlsx-wasm-engine'

const DRAWING = 'xl/drawings/drawing1.xml'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rels = (id: string, type: string, target: string) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/></Relationships>`
const ROWS = [1, 2, 3, 4, 5, 6, 7, 8]
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

/** Rows of 20px with a picture over rows 2 to 5: 80px, 60pt. */
function workbook(editAs: string, hiddenRow = 0, offset = 0): Uint8Array {
  const marker = (column: number, row: number) =>
    `<xdr:col>${column}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${offset * EMU_PER_PIXEL}</xdr:rowOff>`
  const xml: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/${DRAWING}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`,
    '_rels/.rels': rels('rId1', 'officeDocument', 'xl/workbook.xml'),
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels('rId1', 'worksheet', 'worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><dimension ref="A1:A8"/><sheetFormatPr defaultRowHeight="15"/><sheetData>${ROWS.map(
      (row) =>
        `<row r="${row}" ht="15" customHeight="1"${row === hiddenRow ? ' hidden="1"' : ''}><c r="A${row}"><v>${row}</v></c></row>`,
    ).join('')}</sheetData><drawing r:id="rId1"/></worksheet>`,
    'xl/worksheets/_rels/sheet1.xml.rels': rels('rId1', 'drawing', '../drawings/drawing1.xml'),
    [DRAWING]: `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:twoCellAnchor editAs="${editAs}"><xdr:from>${marker(1, 1)}</xdr:from><xdr:to>${marker(3, hiddenRow ? 6 : 5)}</xdr:to><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Picture 1"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="${REL}" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`,
    'xl/drawings/_rels/drawing1.xml.rels': rels('rId1', 'image', '../media/image1.png'),
  }
  const files = Object.entries(xml).map(([name, text]) => [name, strToU8(text)] as const)
  const png = Uint8Array.from(atob(PNG), (char) => char.charCodeAt(0))
  return zipSync({ ...Object.fromEntries(files), 'xl/media/image1.png': png })
}

const saveWorkbookEdits = vi.fn()
const opened: { dispose(): void }[] = []
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1 } as DOMRect)
  saveWorkbookEdits.mockReset().mockResolvedValue({})
  Object.assign(window, { desktopApi: { saveWorkbookEdits } })
})
afterEach(() => {
  opened.splice(0).forEach((one) => one.dispose())
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function open(bytes: Uint8Array) {
  const engine = await loadXlsxEngine()
  const file = workbookFileSchema.parse({
    ...(engine.open(bytes, 'book.xlsx', 'en', undefined) as object),
    sha256: '0'.repeat(64),
    readOnly: false,
  }) as WorkbookFile
  const meta = file.sheets[0]!
  const f = ribbonOpsFixture(true, (univer) => {
    univer.registerPlugin(UniverSheetsNumfmtPlugin)
    univer.registerPlugin(UniverSheetsFilterPlugin)
  })
  opened.push(f)
  const { runtime, state } = f
  Object.assign(runtime, { univerAPI: FUniver.newAPI(runtime.univer) })
  loadWorkbookSkeleton(runtime, file)
  await settle()
  Object.assign(state, { file })
  const book = runtime.univerAPI.getActiveWorkbook()!
  runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit(book.getId())
  const sheet = book.getSheetBySheetId(meta.id)!
  const range = { startRow: 0, endRow: 7, startColumn: 0, endColumn: 0 }
  const read = engine.read_range(file.sessionId, meta.id, range) as WorkbookRangeResult
  for (const { row } of read.rows) sheet.getRange(row, 0).setValue(row + 1)
  applyRowProperties(runtime, sheet, state, meta.id, read.rows)
  await settle()
  state.editJournal.cells.clear()
  // first, as its facade puts the real addFloatDomToRange on the prototype
  const { installWorkbookVisuals } = await loadWorkbookVisuals()
  Object.assign(sheet.constructor.prototype, { addFloatDomToRange: () => null })
  Object.assign(runtime.univerAPI, { registerComponent: () => ({ dispose() {} }) })
  const id = file.visuals[0]!.id
  document.body.innerHTML = `<div data-print-visual="${id}"><i>picture</i></div>`
  state.flags.preloadComplete = true
  const measurable = linesAreItsOwn(state, meta.id)
  const undo = async () => {
    await FUniver.newAPI(runtime.univer).undo()
    await settle()
  }
  /** Its height on screen in px and on paper. */
  const height = async () => {
    const requestVisualInstall = () =>
      void installWorkbookVisuals(runtime, file, meta.id, undefined, undefined, measurable)
    const { html } = await sheetPrintPayload({ requestVisualInstall }, sheet as never, state)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const paper = doc.querySelector<HTMLElement>('.pv')?.style.height
    return [installedVisualFrames(meta.id)[0]!.height, paper]
  }
  /** The file Save writes; the bytes themselves when there is nothing to write. */
  const saved = async (): Promise<Uint8Array> => {
    const ctx = { univerRef: { current: runtime }, setMessage: () => {} }
    const result = await handleSave({ ...ctx, lazyWorkbookRef: { current: state } })
    if (result === 'unchanged') return bytes
    expect(result).toBe('saved')
    const request = workbookSaveRequestSchema.parse(saveWorkbookEdits.mock.lastCall![0])
    const client = await new XlsxTestEngine().archive()
    return (await save(client as never, bytes, file, request)).saved
  }
  return { sheet, height, saved, undo, context: { ...f.executorContext(), workbook: book } }
}

const KEPT = [80, '60pt']

it('a picture over rows hidden, shown again or filtered has its size again when the file is opened', async () => {
  const f = await open(workbook('oneCell'))
  expect(await f.height()).toEqual(KEPT)
  f.sheet.hideRows(2, 2)
  await settle()
  const hidden = await open(await f.saved())
  expect(hidden.sheet.getSheet().getRowVisible(2)).toBe(false)
  expect(await hidden.height()).toEqual(KEPT)

  hidden.sheet.showRows(2, 2)
  await settle()
  const shown = await open(await hidden.saved())
  expect(shown.sheet.getSheet().getRowVisible(2)).toBe(true)
  expect(await shown.height()).toEqual(KEPT)

  const filter = shown.sheet.getRange('A1:A8').createFilter()!
  filter.setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['2', '8'] } })
  await settle()
  expect(shown.sheet.getSheet().getRowVisible(3)).toBe(false)
  const filtered = await open(await shown.saved())
  expect(await filtered.height()).toEqual(KEPT)
}, 60_000)

it('a group and a slicer keep their end markers at the same height after hiding rows', async () => {
  const files = unzipSync(workbook('oneCell'))
  const xml = strFromU8(files[DRAWING]!)
  const frame = '<a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="762000"/></a:xfrm>'
  const group = `<xdr:grpSp><xdr:grpSpPr>${frame}</xdr:grpSpPr><xdr:sp><xdr:spPr>${frame}</xdr:spPr></xdr:sp></xdr:grpSp>`
  const slicer =
    '<xdr:graphicFrame><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/drawing/2010/slicer"><slicer name="Years"/></a:graphicData></a:graphic></xdr:graphicFrame>'
  files[DRAWING] = strToU8(
    xml.replace(/<xdr:twoCellAnchor.*<\/xdr:twoCellAnchor>/, (anchor) =>
      [group, slicer].map((body) => anchor.replace(/<xdr:pic>.*<\/xdr:pic>/, body)).join(''),
    ),
  )
  const f = await open(zipSync(files))
  await f.height()
  f.sheet.hideRows(2, 2)
  await settle()
  const saved = strFromU8(drawing(await f.saved())!)
  expect(saved.match(/<xdr:row>7<\/xdr:row>/g)).toHaveLength(2)
  expect(saved).toContain(group)
  expect(saved).toContain(slicer)
}, 60_000)

it('a row the file hides, shown and saved, leaves the size', async () => {
  const f = await open(workbook('absolute', 3))
  expect(await f.height()).toEqual(KEPT)
  f.sheet.showRows(2, 1)
  await settle()
  expect(await (await open(await f.saved())).height()).toEqual(KEPT)
}, 60_000)

it('a picture set neither to move nor to size is where it was in the saved file too', async () => {
  const f = await open(workbook('absolute'))
  await f.height()
  f.sheet.insertRowsBefore(0, 3)
  f.sheet.hideRows(0, 1)
  await settle()
  expect(await f.height()).toEqual(KEPT)
  const bytes = await f.saved()
  // 20px from the top: below the hidden row and one of 20px
  expect(strFromU8(drawing(bytes)!)).toMatch(
    /<xdr:row>2<\/xdr:row><xdr:rowOff>0<\/xdr:rowOff><\/xdr:from>.*<xdr:row>6<\/xdr:row><xdr:rowOff>0<\/xdr:rowOff><\/xdr:to>/s,
  )
  expect(await (await open(bytes)).height()).toEqual(KEPT)
}, 60_000)

const drawing = (bytes: Uint8Array) => parts(bytes)[DRAWING]

it('a picture keeps its size when the assistant hides rows before first display', async () => {
  const bytes = workbook('oneCell', 3)
  const f = await open(bytes)
  const plan = planFromOps(
    [{ op: 'set_rows_hidden', sheetId: f.sheet.getSheetId(), row: 4, count: 2, hidden: true }],
    f.context.workbook,
    'Hide rows',
  )
  expect(await applyChangePlan(plan, f.context)).toMatchObject({ ok: true })
  expect(f.sheet.getSheet().getRowVisible(3)).toBe(false)
  expect(await f.height()).toEqual(KEPT)
  const saved = await f.saved()
  await f.undo()
  expect(f.sheet.getSheet().getRowVisible(3)).toBe(true)
  expect(await f.height()).toEqual(KEPT)
  f.sheet.getRange('A8').setValue(9)
  expect(drawing(await f.saved())).toEqual(drawing(bytes))
  expect(await (await open(saved)).height()).toEqual(KEPT)
}, 60_000)

it('a picture that starts in a hidden row starts at its edge in the file, as in those of Excel', async () => {
  const f = await open(workbook('oneCell', 0, 5))
  expect(await f.height()).toEqual(KEPT)
  f.sheet.hideRows(1, 1)
  await settle()
  const bytes = await f.saved()
  const xml = strFromU8(drawing(bytes)!)
  const marker = (name: string) =>
    new RegExp(`<xdr:row>(\\d+)</xdr:row><xdr:rowOff>(\\d+)</xdr:rowOff></xdr:${name}>`)
      .exec(xml)!
      .slice(1)
      .map(Number)
  expect(marker('from')).toEqual([1, 0])
  // rows 3 to 6, and nothing of the hidden row 2
  expect(marker('to')).toEqual([6, 0])
  expect(await (await open(bytes)).height()).toEqual(KEPT)
}, 60_000)

it('a save leaves the drawing of a picture whose lines nobody changed as it is', async () => {
  const touched = async (editAs: string, change: (f: Awaited<ReturnType<typeof open>>) => void) => {
    const bytes = workbook(editAs)
    const f = await open(bytes)
    await f.height()
    change(f)
    await settle()
    const after = await f.saved()
    expect(drawing(after)).toEqual(drawing(bytes))
    return after !== bytes
  }
  expect(await touched('oneCell', () => {})).toBe(false)
  // another cell, a row below the picture, and a picture that sizes with its cells
  expect(await touched('oneCell', (f) => f.sheet.getRange('A8').setValue(9))).toBe(true)
  expect(await touched('oneCell', (f) => f.sheet.hideRows(6, 1))).toBe(true)
  expect(await touched('twoCell', (f) => f.sheet.hideRows(2, 2))).toBe(true)
}, 60_000)
