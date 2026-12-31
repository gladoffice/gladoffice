// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker as NodeWorker } from 'node:worker_threads'
import { afterAll, afterEach, beforeAll, expect, it, onTestFinished, vi } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { createPlatform, type EditorSaveOptions } from '@gladoffice/platform'
import { setToastEmitter, type ToastData } from '@gladoffice/ui/toast-bus'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { createSheetsBridge, workbookMetadata } from '../src/web/bridge'
import type { LoadConverter } from '../src/web/sheets-converter'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { cellEditRefusal } from '../src/renderer/sheet-edit-guard'
import { save, saveRequest } from './helpers/browser-save'
import { InProcessWorker, sentArchives } from './helpers/in-process-worker'
import { loadSheetsStrings } from '../src/renderer/i18n/strings'
import { setModuleLang } from '../src/renderer/i18n/locale'

const testDirectory = dirname(fileURLToPath(import.meta.url))

/** Only the browser worker transport changes; every request runs the real WASM. */
class BrowserWorker {
  private readonly thread = new NodeWorker(join(testDirectory, 'helpers/xlsx-node-worker.mjs'))

  addEventListener(type: string, listener: (event: unknown) => void) {
    if (type === 'message') this.thread.on('message', (data) => listener({ data }))
    else if (type === 'error') this.thread.on('error', (error) => listener(error))
  }

  postMessage(message: unknown) {
    this.thread.postMessage(message)
  }

  terminate() {
    void this.thread.terminate()
  }
}

const client = new XlsxWorkerClient({
  workerFactory: () => new BrowserWorker() as unknown as Worker,
})
const bridges: Awaited<ReturnType<typeof createSheetsBridge>>[] = []
// a bridge starts Sheets' own engine worker (engine.worker.ts), here in process
beforeAll(() => vi.stubGlobal('Worker', InProcessWorker))
afterEach(() => {
  bridges.splice(0).forEach((bridge) => bridge.dispose())
})
afterAll(() => {
  client.dispose()
  vi.unstubAllGlobals()
})

async function fixture(name: string) {
  return new Uint8Array(await readFile(join(testDirectory, 'fixtures', name)))
}

async function open(bytes: Uint8Array, name: string) {
  const raw = await client.open<Record<string, unknown>>(bytes, name, 'en')
  return workbookMetadata(raw, { id: name, name, bytes })
}

it('a chart sheet at a custom package path refuses cell edits and survives saving', async () => {
  const bytes = await fixture('custom-chart.xlsx')
  const metadata = await open(bytes, 'custom-chart.xlsx')
  const [chart, data] = metadata.sheets
  expect(cellEditRefusal(chart!, 0, 0)).toBe('appChartSheetNoEdit')
  expect(cellEditRefusal(data!, 0, 0)).toBeNull()
  expect(metadata.visuals.find((visual) => visual.sheetId === chart!.id)?.kind).toBe('chart')

  const { saved } = await save(
    client,
    bytes,
    metadata,
    saveRequest(metadata.sessionId, [
      { sheetId: data!.id, row: 0, column: 0, writeValue: true, value: 12 },
    ]),
  )
  const before = unzipSync(bytes)
  const after = unzipSync(saved)
  for (const part of [
    'xl/charts/sheet1.xml',
    'xl/charts/_rels/sheet1.xml.rels',
    'xl/drawings/drawing1.xml',
  ])
    expect(after[part], part).toEqual(before[part])
  // the chart's copy says what the edited cell says now (spreadsheet.md, Copies of cells)
  expect(strFromU8(after['xl/charts/chart1.xml']!)).toBe(
    strFromU8(before['xl/charts/chart1.xml']!).replace('<c:v>8</c:v>', '<c:v>12</c:v>'),
  )
  const reopened = await open(saved, 'edited.xlsx')
  const result = await client.readRange<{ cells: { value: unknown }[] }>({
    sessionId: reopened.sessionId,
    sheetId: data!.id,
    range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 },
  })
  expect(result.cells.map((cell) => cell.value)).toEqual([12])
  expect(reopened.sheets[0]!.chartSheet).toBe(true)
  await client.close(metadata.sessionId)
  await client.close(reopened.sessionId)
})

/** Opens `bytes` in a bridge, types 'edited' into A1 of the first sheet, saves and reopens. */
async function editSaveReopen(bytes: Uint8Array, name: string) {
  const bridge = await createSheetsBridge({
    file: { id: name, name, bytes, mimeType: '', lastModified: 0 },
    platform: createPlatform(),
    lang: 'en',
    onDirty: () => {},
    onTitle: () => {},
    exportFile: async () => false,
  })
  bridges.push(bridge)
  const api = window.desktopApi
  const metadata = (await api.selectWorkbook())!
  const sheet = metadata.sheets[0]!
  const pending = bridge.save({ background: false })
  await api.saveWorkbookEdits(
    saveRequest(metadata.sessionId, [
      { sheetId: sheet.id, row: 0, column: 0, writeValue: true, value: 'edited' },
    ]),
  )
  api.reportCloseSaveResult(true)
  const saved = (await pending).bytes
  const reopened = await open(saved, name)
  const a1 = await client.readRange<{ cells: { value: unknown }[] }>({
    sessionId: reopened.sessionId,
    sheetId: reopened.sheets[0]!.id,
    range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 },
  })
  await client.close(reopened.sessionId)
  return { names: Object.keys(unzipSync(saved)), a1: a1.cells.map((cell) => cell.value) }
}

it('a CSV text over 32,767 characters is cut and said once when it becomes an .xlsx', async () => {
  const csv = `a,${'x'.repeat(40_000)}\n`
  const bridge = await createSheetsBridge({
    file: { id: 'c', name: 'c.csv', bytes: strToU8(csv), mimeType: 'text/csv', lastModified: 0 },
    platform: createPlatform(),
    lang: 'en',
    onDirty: () => {},
    onTitle: () => {},
    exportFile: async () => false,
  })
  bridges.push(bridge)
  const metadata = (await window.desktopApi.selectWorkbook())!
  const saveAs = async (value: string, options: EditorSaveOptions = { format: 'xlsx' }) => {
    const pending = bridge.save(options)
    const sheetId = metadata.sheets[0]!.id
    await window.desktopApi.saveWorkbookEdits(
      saveRequest(metadata.sessionId, [{ sheetId, row: 0, column: 0, writeValue: true, value }]),
    )
    window.desktopApi.reportCloseSaveResult(true)
    const { notices, ...file } = await pending
    const texts = strFromU8(unzipSync(file.bytes)['xl/sharedStrings.xml']!).match(/x{100,}/g)
    return { file, lengths: texts?.map((text) => text.length), notices }
  }
  const says = { lengths: [32_767], notices: [expect.stringContaining('32,767')] }
  // its recovery copy says so too, once, as a copy follows every few edits
  const toast = vi.fn<(toast: ToastData) => void>()
  setToastEmitter(toast)
  onTestFinished(() => setToastEmitter(null))
  for (const value of ['typed', 'more'])
    expect(await saveAs(value, { background: true })).toMatchObject({ lengths: [32_767] })
  expect(toast.mock.calls.map(([shown]) => shown.text)).toEqual([
    'The recovery copy keeps only 32,767 characters of a cell. Save the file to keep the whole text.',
  ])
  // Duplicate, or a save that was called off, writes nothing
  expect(await saveAs('one')).toMatchObject(says)
  const written = await saveAs('two')
  expect(written).toMatchObject(says)
  window.dispatchEvent(
    new CustomEvent('gladoffice-save-complete', { detail: { file: written.file } }),
  )
  expect(await saveAs('three')).toMatchObject({ lengths: [32_767], notices: undefined })
})

it('a workbook with mis-cased part names opens, saves an edit and reopens', async () => {
  const misCased = async (renames: Record<string, string>) => {
    const parts = unzipSync(new Uint8Array(await blankXlsxBuffer('Data')))
    for (const [from, to] of Object.entries(renames)) {
      parts[to] = parts[from]!
      delete parts[from]
    }
    return zipSync(parts)
  }
  // the worksheet alone (the reader found it, the save planner did not), then every part
  for (const renames of [
    { 'xl/worksheets/sheet1.xml': 'xl/worksheets/Sheet1.xml' },
    {
      'xl/workbook.xml': 'xl/WorkBook.xml',
      'xl/_rels/workbook.xml.rels': 'xl/_rels/WorkBook.xml.rels',
      'xl/worksheets/sheet1.xml': 'xl/WorkSheets/SHEET1.xml',
      'xl/styles.xml': 'xl/STYLES.XML',
    },
  ]) {
    const { names, a1 } = await editSaveReopen(await misCased(renames), 'case.xlsx')
    expect(a1).toEqual(['edited'])
    for (const [from, to] of Object.entries(renames)) {
      expect(names).toContain(from)
      expect(names).not.toContain(to)
    }
  }
})

/** the corpus master copy beside the main checkout (git-ignored; absent in CI) */
function fixturesLocal(): string {
  try {
    const common = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      {
        cwd: testDirectory,
        encoding: 'utf8',
      },
    ).trim()
    return join(dirname(dirname(common)), 'fixtures-local')
  } catch {
    return join(testDirectory, 'fixtures-local-absent')
  }
}

const corpusCase = join(
  fixturesLocal(),
  'office-corpus/other/xlsx/malformed/8b40d2a95165-Issue301_IgnoreCase.xlsx',
)

it.skipIf(!existsSync(corpusCase))(
  'the corpus file with mis-cased parts opens, saves an edit and reopens',
  async () => {
    const { names, a1 } = await editSaveReopen(
      new Uint8Array(await readFile(corpusCase)),
      'Issue301_IgnoreCase.xlsx',
    )
    expect(a1).toEqual(['edited'])
    expect(names).toEqual(
      expect.arrayContaining([
        'xl/workbook.xml',
        'xl/_rels/workbook.xml.rels',
        'xl/worksheets/sheet1.xml',
        'xl/sharedStrings.xml',
        'xl/styles.xml',
      ]),
    )
  },
)

it('new browser workbooks store the creation language in their XLSX sheet name', async () => {
  await loadSheetsStrings('fr')
  setModuleLang('fr')
  try {
    for (const file of [
      undefined,
      {
        id: 'blank',
        name: 'Blank.xlsx',
        bytes: new Uint8Array(),
        mimeType: '',
        lastModified: 0,
      },
    ]) {
      const bridge = await createSheetsBridge({
        ...(file ? { file } : {}),
        platform: createPlatform(),
        lang: 'fr',
        onDirty: () => {},
        onTitle: () => {},
        exportFile: async () => false,
      })
      bridges.push(bridge)
      const metadata = (await window.desktopApi.selectWorkbook())!
      expect(metadata.sheets.map((sheet) => sheet.name)).toEqual(['Feuil1'])
      bridge.dispose()
      bridges.pop()
    }
  } finally {
    setModuleLang('en')
  }
})

it('editing a large workbook returns recalculated values to the requested sheet', async () => {
  const bytes = await fixture('fallback-60001-rows.xlsx')
  const bridge = await createSheetsBridge({
    file: { id: 'large', name: 'large.xlsx', bytes, mimeType: '', lastModified: 0 },
    platform: createPlatform(),
    lang: 'en',
    onDirty: () => {},
    onTitle: () => {},
    exportFile: async () => false,
  })
  bridges.push(bridge)
  const api = window.desktopApi
  const metadata = (await api.selectWorkbook())!
  const sheet = metadata.sheets[0]!
  expect([sheet.rowCount, sheet.columnCount]).toEqual([60_001, 2])
  const result = await api.recalcWorkbook({
    sessionId: metadata.sessionId,
    edits: [{ sheetId: sheet.id, row: 0, column: 0, input: '5' }],
    reads: [{ sheetId: sheet.id, range: { startRow: 0, endRow: 0, startColumn: 1, endColumn: 1 } }],
  })
  expect(result.cells).toEqual([
    expect.objectContaining({
      sheetId: sheet.id,
      row: 0,
      column: 1,
      formatted: '5',
      number: 5,
      isFormula: true,
    }),
  ])
})

it('AND and OR compare a one-cell range', async () => {
  const { sessionId } = await open(await blankXlsxBuffer('S'), 'logical.xlsx')
  const edits = ['4', '=AND(A1:A1>0,TRUE)', '=OR(0>A1:A1,FALSE)'].map((input, column) => ({
    sheet: 'S',
    row: 0,
    column,
    input,
  }))
  const range = { startRow: 0, endRow: 0, startColumn: 1, endColumn: 2 }
  const { cells } = await client.recalcCells<{ cells: { formatted: string }[] }>({
    sessionId,
    edits,
    reads: [{ sheet: 'S', range }],
  })
  expect(cells.map((cell) => cell.formatted)).toEqual(['TRUE', 'FALSE'])
})

it('an imported ods recalculates formulas after editing a precedent and saves the formula', async () => {
  const bytes = await client.convertWorkbook(await fixture('converted.ods'))
  const metadata = await open(bytes, 'converted.xlsx')
  const sheet = metadata.sheets[0]!
  const reads = [
    { sheet: sheet.name, range: { startRow: 0, endRow: 0, startColumn: 1, endColumn: 1 } },
  ]
  const formula = { sheet: sheet.name, row: 0, column: 1, input: '=A1*3' }
  const initial = await client.recalcCells<{ cells: { number: number }[] }>({
    sessionId: metadata.sessionId,
    edits: [formula],
    reads,
  })
  expect(initial.cells[0]!.number).toBe(6)
  const result = await client.recalcCells<{ cells: { number: number }[] }>({
    sessionId: metadata.sessionId,
    edits: [formula, { sheet: sheet.name, row: 0, column: 0, input: '5' }],
    reads,
  })
  expect(result.cells[0]!.number).toBe(15)
  const request = saveRequest(metadata.sessionId, [
    { sheetId: sheet.id, row: 0, column: 0, writeValue: true, value: 5 },
    { sheetId: sheet.id, row: 0, column: 1, writeValue: true, value: null, formula: 'A1*3' },
  ])
  const { saved } = await save(client, bytes, metadata, request)
  const reopened = await open(saved, 'saved.xlsx')
  const savedValues = await client.readRange<{ cells: { value: unknown; formula?: string }[] }>({
    sessionId: reopened.sessionId,
    sheetId: sheet.id,
    range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 1 },
  })
  // the formula is saved without a value: Excel computes it on open
  expect(savedValues.cells.map((cell) => [cell.value, cell.formula])).toEqual([
    [5, undefined],
    [null, '=A1*3'],
  ])
  await client.close(metadata.sessionId)
  await client.close(reopened.sessionId)
})

/** A one-sheet ODS (A1 = 2, B1 = of:=[.A1]*3, B2 = of:=SUM([.A1:.B1])) built in the test. */
function odsWithFormulas(): Uint8Array {
  const content =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"' +
    ' xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"' +
    ' xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"' +
    ' xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2" office:version="1.2">' +
    '<office:body><office:spreadsheet><table:table table:name="Sheet1">' +
    '<table:table-row>' +
    '<table:table-cell office:value-type="float" office:value="2"><text:p>2</text:p></table:table-cell>' +
    '<table:table-cell table:formula="of:=[.A1]*3" office:value-type="float" office:value="6"><text:p>6</text:p></table:table-cell>' +
    '</table:table-row><table:table-row>' +
    '<table:table-cell/>' +
    '<table:table-cell table:formula="of:=SUM([.A1:.B1])" office:value-type="float" office:value="8"><text:p>8</text:p></table:table-cell>' +
    '</table:table-row></table:table></office:spreadsheet></office:body></office:document-content>'
  return zipSync({
    mimetype: [strToU8('application/vnd.oasis.opendocument.spreadsheet'), { level: 0 }],
    'content.xml': strToU8(content),
    'META-INF/manifest.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">' +
        '<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>' +
        '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>',
    ),
  })
}

it('an imported ods keeps its formulas in Excel syntax, and they recalculate', async () => {
  const bytes = await client.convertWorkbook(odsWithFormulas())
  const metadata = await open(bytes, 'converted.xlsx')
  const sheet = metadata.sheets[0]!
  try {
    const cells = await client.readRange<{ cells: { value: unknown; formula?: string }[] }>({
      sessionId: metadata.sessionId,
      sheetId: sheet.id,
      range: { startRow: 0, endRow: 1, startColumn: 1, endColumn: 1 },
    })
    expect(cells.cells.map((cell) => [cell.value, cell.formula])).toEqual([
      [6, '=A1*3'],
      [8, '=SUM(A1:B1)'],
    ])
    const result = await client.recalcCells<{ cells: { number: number }[] }>({
      sessionId: metadata.sessionId,
      edits: [{ sheet: sheet.name, row: 0, column: 0, input: '5' }],
      reads: [
        { sheet: sheet.name, range: { startRow: 0, endRow: 1, startColumn: 1, endColumn: 1 } },
      ],
    })
    expect(result.cells.map((cell) => cell.number)).toEqual([15, 20])
  } finally {
    await client.close(metadata.sessionId)
  }
})

// calamine 0.39 returns an .xls array formula for every cell of its range; written so,
// {=A1:A3*10} over B5:B7 was an ordinary formula over a range in each cell, #VALUE! once
// computed (src/glad/xls_arrays.rs). A legacy array formula keeps its stored values.
it('an imported xls keeps its array formula over its range and its repeated formulas', async () => {
  const bytes = await client.convertWorkbook(await fixture('legacy-array-formula.xls'))
  const metadata = await open(bytes, 'converted.xlsx')
  const sheet = metadata.sheets[0]!
  try {
    const read = await client.readRange<{ cells: { value: unknown; formula?: string }[] }>({
      sessionId: metadata.sessionId,
      sheetId: sheet.id,
      range: { startRow: 0, endRow: 6, startColumn: 1, endColumn: 1 },
    })
    expect(read.cells.map((cell) => [cell.value, cell.formula])).toEqual([
      [7, undefined],
      [7, '=$B$1'],
      [7, '=$B$1'],
      [10, '=A1:A3*10'],
      [20, undefined],
      [30, undefined],
    ])
  } finally {
    await client.close(metadata.sessionId)
  }
})

it('a save and a recovery capture through the bridge leave a typed formula without a value', async () => {
  const bridge = await createSheetsBridge({
    platform: createPlatform(),
    lang: 'en',
    onDirty: () => {},
    onTitle: () => {},
    exportFile: async () => false,
  })
  bridges.push(bridge)
  const api = window.desktopApi
  const metadata = (await api.selectWorkbook())!
  const sheet = metadata.sheets[0]!
  const capture = async (background: boolean) => {
    const pending = bridge.save({ background })
    await api.saveWorkbookEdits(
      saveRequest(metadata.sessionId, [
        { sheetId: sheet.id, row: 0, column: 0, writeValue: true, value: 4 },
        { sheetId: sheet.id, row: 0, column: 1, writeValue: true, value: null, formula: 'A1*3' },
      ]),
    )
    api.reportCloseSaveResult(true)
    const file = await pending
    return new TextDecoder().decode(unzipSync(file.bytes)['xl/worksheets/sheet1.xml'])
  }
  expect(await capture(false)).toMatch(/<c r="B1"[^>]*><f>A1\*3<\/f><\/c>/)
  expect(await capture(true)).toMatch(/<c r="B1"[^>]*><f>A1\*3<\/f><\/c>/)
})

it("a workbook's archive crosses to the engine worker once per session, not per save", async () => {
  const bytes = await fixture('custom-chart.xlsx')
  const before = sentArchives.length
  const bridge = await createSheetsBridge({
    file: { id: 'chart', name: 'custom-chart.xlsx', bytes, mimeType: '', lastModified: 0 },
    platform: createPlatform(),
    lang: 'en',
    onDirty: () => {},
    onTitle: () => {},
    exportFile: async () => false,
  })
  bridges.push(bridge)
  const api = window.desktopApi
  const metadata = (await api.selectWorkbook())!
  const data = metadata.sheets[1]!
  for (const value of [1, 2]) {
    const pending = bridge.save({ background: true })
    await api.saveWorkbookEdits(
      saveRequest(metadata.sessionId, [
        { sheetId: data.id, row: 0, column: 0, writeValue: true, value },
      ]),
    )
    api.reportCloseSaveResult(true)
    const saved = await pending
    expect(unzipSync(saved.bytes)['[Content_Types].xml']).toBeDefined()
  }
  // opened, hashed, planned, written and repaired twice: the original crossed once
  expect(sentArchives.slice(before)).toEqual([bytes.byteLength])
})

it('Save As and recovery keep edits to a generated CSV workbook', async () => {
  const csv = strToU8('Name,Count\n' + 'Tea,42\n'.repeat(500))
  const bridge = await createSheetsBridge({
    file: { id: 'data', name: 'Data.csv', bytes: csv, mimeType: 'text/csv', lastModified: 0 },
    platform: createPlatform(),
    lang: 'en',
    onDirty: () => {},
    onTitle: () => {},
    exportFile: async () => false,
  })
  bridges.push(bridge)
  const api = window.desktopApi
  const metadata = (await api.selectWorkbook())!
  const { XlsxEngine } = await import('@gladoffice/xlsx-wasm/engine')
  const manifest = vi.spyOn(XlsxEngine.prototype, 'archive_manifest')
  try {
    for (const [value, options] of [
      [43, { background: true }],
      [44, { format: 'xlsx' }],
    ] as const) {
      const edit = saveRequest(metadata.sessionId, [
        { sheetId: metadata.sheets[0]!.id, row: 1, column: 1, writeValue: true, value },
      ])
      const [saved] = await Promise.all([
        bridge.save(options),
        api.saveWorkbookEdits(edit).then(() => api.reportCloseSaveResult(true)),
      ])
      expect(saved.name).toBe('Data.xlsx')
      expect(
        new TextDecoder().decode(unzipSync(saved.bytes)['xl/worksheets/sheet1.xml']),
      ).toContain(`<v>${value}</v>`)
      expect(manifest.mock.calls.some(([, generated]) => generated)).toBe(true)
      manifest.mockClear()
    }
  } finally {
    manifest.mockRestore()
  }
})

it('a split save that changed values in its first phase strips them after its last; a style-only save keeps them', async () => {
  // B20 reads A20 under IFERROR and stores Excel's 1; C20 reads nothing and stores 2
  const name = '31-distributed-alignment.xlsx'
  const files = unzipSync(
    new Uint8Array(await readFile(join(testDirectory, '../../../fixtures/sheets', name))),
  )
  const part = 'xl/worksheets/sheet1.xml'
  const row =
    '<row r="20"><c r="B20"><f>IFERROR(A20,42)</f><v>1</v></c><c r="C20"><f>1+1</f><v>2</v></c></row>'
  files[part] = strToU8(
    new TextDecoder().decode(files[part]).replace('</sheetData>', `${row}</sheetData>`),
  )
  const bytes = zipSync(files)
  const bridge = await createSheetsBridge({
    file: { id: name, name, bytes, mimeType: '', lastModified: 0 },
    platform: createPlatform(),
    lang: 'en',
    onDirty: () => {},
    onTitle: () => {},
    exportFile: async () => false,
  })
  bridges.push(bridge)
  const api = window.desktopApi
  const metadata = (await api.selectWorkbook())!
  const sheet = metadata.sheets[0]!
  const valueEdit = (sheetId: string) => ({
    sheetId,
    row: 19,
    column: 0,
    writeValue: true,
    value: 7,
  })
  const styleEdit = (sheetId: string) => ({
    sheetId,
    row: 29,
    column: 3,
    writeValue: false,
    value: null,
    style: { bold: true },
  })
  const save = async (split: boolean, first: 'value' | 'style', background = false) => {
    const pending = bridge.save({ background })
    const edit = first === 'value' ? valueEdit(sheet.id) : styleEdit(sheet.id)
    const request = saveRequest(metadata.sessionId, [edit])
    if (split) {
      // a split save (held tables, pivots or names): the second phase changes styles only
      const opened = (await api.saveWorkbookEdits({ ...request, reopen: true })).file!
      await api.saveWorkbookEdits(saveRequest(opened.sessionId, [styleEdit(opened.sheets[0]!.id)]))
    } else await api.saveWorkbookEdits(request)
    api.reportCloseSaveResult(true)
    const saved = unzipSync((await pending).bytes)
    const xml = new TextDecoder().decode(saved[part])
    return {
      b20: /<c r="B20"[^>]*>[\s\S]*?<\/c>/.exec(xml)?.[0],
      c20: /<c r="C20"[^>]*>[\s\S]*?<\/c>/.exec(xml)?.[0],
      workbook: new TextDecoder().decode(saved['xl/workbook.xml']),
    }
  }
  const stripped = {
    b20: '<c r="B20"><f>IFERROR(A20,42)</f></c>',
    c20: '<c r="C20"><f>1+1</f></c>',
  }
  for (const [split, background] of [
    [false, false],
    [true, false],
    [false, true],
  ] as const) {
    const changed = await save(split, 'value', background)
    expect(changed, `split ${split}, recovery ${background}`).toMatchObject(stripped)
    expect(changed.workbook).toMatch(/<calcPr\b[^>]*\bfullCalcOnLoad="1"/)
  }
  expect(await save(false, 'style')).toMatchObject({
    b20: '<c r="B20"><f>IFERROR(A20,42)</f><v>1</v></c>',
    c20: '<c r="C20"><f>1+1</f><v>2</v></c>',
  })

  // an interrupted split save (its last phase fails), then the edit undone and a
  // style-only retry: no file ever holds the new A20 beside B20's old value
  const interrupted = bridge.save({ background: false })
  const opened = (
    await api.saveWorkbookEdits({
      ...saveRequest(metadata.sessionId, [valueEdit(sheet.id)]),
      reopen: true,
    })
  ).file!
  await expect(
    api.saveWorkbookEdits(saveRequest(opened.sessionId, [valueEdit('no-such-sheet')])),
  ).rejects.toThrow()
  api.reportCloseSaveResult(false)
  const attempt = await interrupted.catch(() => undefined)
  const consistent = (bytes: Uint8Array | undefined) => {
    if (!bytes) return
    const xml = new TextDecoder().decode(unzipSync(bytes)[part])
    const a20 = /<c r="A20"[^>]*>[\s\S]*?<\/c>/.exec(xml)?.[0] ?? ''
    const b20 = /<c r="B20"[^>]*>[\s\S]*?<\/c>/.exec(xml)?.[0] ?? ''
    if (a20.includes('<v>7</v>')) expect(b20).not.toContain('<v>')
  }
  consistent(attempt?.bytes)
  const retry = await save(false, 'style')
  expect(retry).toMatchObject({ b20: '<c r="B20"><f>IFERROR(A20,42)</f><v>1</v></c>' })
})

it('a workbook opened from another format saves without its converted values', async () => {
  // the ODS stores B1 = 6 and B2 = 8, values no Excel computed
  class Unavailable extends Error {}
  const bridge = await createSheetsBridge(
    {
      file: {
        id: 'ods',
        name: 'book.ods',
        bytes: odsWithFormulas(),
        mimeType: '',
        lastModified: 0,
      },
      platform: createPlatform(),
      lang: 'en',
      onDirty: () => {},
      onTitle: () => {},
      exportFile: async () => false,
    },
    {
      // no office converter here: the engine's own converter opens the ODS
      converter: async () =>
        ({
          convert: async () => Promise.reject(new Unavailable()),
          available: async () => false,
          ConverterUnavailableError: Unavailable,
        }) as unknown as Awaited<ReturnType<LoadConverter>>,
    },
  )
  bridges.push(bridge)
  const api = window.desktopApi
  const metadata = (await api.selectWorkbook())!
  const sheet = metadata.sheets[0]!
  const pending = bridge.save({ background: false })
  await api.saveWorkbookEdits(
    saveRequest(metadata.sessionId, [
      {
        sheetId: sheet.id,
        row: 5,
        column: 5,
        writeValue: false,
        value: null,
        style: { bold: true },
      },
    ]),
  )
  api.reportCloseSaveResult(true)
  const saved = unzipSync((await pending).bytes)
  const sheetPart = Object.keys(saved).find((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name))!
  const xml = new TextDecoder().decode(saved[sheetPart])
  expect(xml).toMatch(/<f>A1\*3<\/f>/)
  expect(/<c r="B1"[^>]*>[\s\S]*?<\/c>/.exec(xml)![0]).not.toContain('<v>')
  expect(new TextDecoder().decode(saved['xl/workbook.xml'])).toMatch(/fullCalcOnLoad="1"/)

  // a Save As with nothing edited (the renderer's empty journal) strips them too
  const shell = window as unknown as { gladofficeWeb: { useOriginalBytes(): void } }
  api.onCloseSaveRequest(() => {
    shell.gladofficeWeb.useOriginalBytes()
    api.reportCloseSaveResult(true)
  })
  const original = unzipSync((await bridge.save({ background: false })).bytes)
  const first = new TextDecoder().decode(original[sheetPart])
  expect(first).toMatch(/<f>A1\*3<\/f>/)
  expect(/<c r="B1"[^>]*>[\s\S]*?<\/c>/.exec(first)![0]).not.toContain('<v>')
})

// Codex review 12: a capture before the editor shows the workbook repairs the stripped bytes
it('a converted workbook captured before the editor shows it saves without its values', async () => {
  class Unavailable extends Error {}
  const bridge = await createSheetsBridge(
    {
      file: {
        id: 'ods',
        name: 'book.ods',
        bytes: odsWithFormulas(),
        mimeType: '',
        lastModified: 0,
      },
      platform: createPlatform(),
      lang: 'en',
      onDirty: () => {},
      onTitle: () => {},
      exportFile: async () => false,
    },
    {
      converter: async () =>
        ({
          convert: async () => Promise.reject(new Unavailable()),
          available: async () => false,
          ConverterUnavailableError: Unavailable,
        }) as unknown as Awaited<ReturnType<LoadConverter>>,
    },
  )
  bridges.push(bridge)
  for (let round = 0; round < 2; round += 1) {
    const saved = unzipSync((await bridge.save({ background: false })).bytes)
    const sheetPart = Object.keys(saved).find((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name))!
    const xml = new TextDecoder().decode(saved[sheetPart])
    expect(xml).toMatch(/<f>A1\*3<\/f>/)
    expect(/<c r="B1"[^>]*>[\s\S]*?<\/c>/.exec(xml)![0]).not.toContain('<v>')
  }
})
