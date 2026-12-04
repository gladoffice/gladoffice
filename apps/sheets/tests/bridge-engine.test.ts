// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker as NodeWorker } from 'node:worker_threads'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { createPlatform } from '@gladoffice/platform'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { createSheetsBridge, workbookMetadata } from '../src/web/bridge'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/gateway/csv-import'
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
    'xl/charts/chart1.xml',
  ])
    expect(after[part], part).toEqual(before[part])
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

it('an imported ods recalculates formulas after editing a precedent and saves the result', async () => {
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
  request.formulaValues = [{ sheetId: sheet.id, row: 0, column: 1, value: result.cells[0]!.number }]
  const { saved } = await save(client, bytes, metadata, request)
  const reopened = await open(saved, 'saved.xlsx')
  const savedValues = await client.readRange<{ cells: { value: unknown; formula?: string }[] }>({
    sessionId: reopened.sessionId,
    sheetId: sheet.id,
    range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 1 },
  })
  expect(savedValues.cells.map((cell) => [cell.value, cell.formula])).toEqual([
    [5, undefined],
    [15, '=A1*3'],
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

it('a save through the bridge writes the result of a typed formula; a recovery capture does not', async () => {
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
  expect(await capture(false)).toMatch(/<c r="B1"[^>]*><f>A1\*3<\/f><v>12<\/v><\/c>/)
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

it('a save that changes what a formula reads, with an array or the fallback recalculation, leaves it no value', async () => {
  // B20 reads A20 under IFERROR and stores Excel's 1; the person types =SEQUENCE(2) in A20,
  // which the save writes as a dynamic array with no result, and the fallback recalculation
  // (which does not compute SEQUENCE) had shown 42 in B20
  const name = '31-distributed-alignment.xlsx'
  const files = unzipSync(
    new Uint8Array(await readFile(join(testDirectory, '../../../fixtures/sheets', name))),
  )
  const part = 'xl/worksheets/sheet1.xml'
  const row = '<row r="20"><c r="B20"><f>IFERROR(A20,42)</f><v>1</v></c></row>'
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
  const save = async (a20: string, split = false, fallback = true) => {
    const pending = bridge.save({ background: false })
    const request = saveRequest(metadata.sessionId, [
      { sheetId: sheet.id, row: 19, column: 0, writeValue: true, value: null, formula: a20 },
    ])
    if (fallback) request.formulaValues = [{ sheetId: sheet.id, row: 19, column: 1, value: 42 }]
    if (split) {
      // a split save (held tables, pivots or names): the first phase carries the values
      const first = await api.saveWorkbookEdits({ ...request, reopen: true })
      const second = first.file!
      await api.saveWorkbookEdits(
        saveRequest(second.sessionId, [
          { sheetId: second.sheets[0]!.id, row: 29, column: 3, writeValue: true, value: 'x' },
        ]),
      )
    } else await api.saveWorkbookEdits(request)
    api.reportCloseSaveResult(true)
    const saved = unzipSync((await pending).bytes)
    return {
      b20: /<c r="B20"[^>]*>[\s\S]*?<\/c>/.exec(new TextDecoder().decode(saved[part]))?.[0],
      workbook: new TextDecoder().decode(saved['xl/workbook.xml']),
    }
  }
  // B20 reads the edited A20: neither the fallback's 42 nor the stale 1, but no value
  const array = await save('SEQUENCE(2)')
  expect(array.b20).toBe('<c r="B20"><f>IFERROR(A20,42)</f></c>')
  expect(array.workbook).toMatch(/<calcPr\b[^>]*\bfullCalcOnLoad="1"/)
  expect((await save('SEQUENCE(2)', true)).b20).toBe('<c r="B20"><f>IFERROR(A20,42)</f></c>')
  // without an array, but with the fallback recalculation, the same
  expect((await save('SUM(1,1)')).b20).toBe('<c r="B20"><f>IFERROR(A20,42)</f></c>')
  // without either, the save computes B20 again
  expect((await save('SUM(1,1)', false, false)).b20).toMatch(/<v>2<\/v>/)
})

it('a save or recovery capture never writes a recalculated value over an array or data-table formula, nor the fallback value of what reads it', async () => {
  // A20 is a dynamic array (cached as Excel's 1, or saved without a result) and B20 reads
  // it, storing Excel's 1; D20 is a data table. The person edits C20 and the fallback
  // recalculation (which does not compute SEQUENCE) sends 42 for A20 and B20.
  const name = '31-distributed-alignment.xlsx'
  const part = 'xl/worksheets/sheet1.xml'
  const B20 = '<c r="B20"><f>IFERROR(A20,42)</f><v>1</v></c>'
  const cellOf = (xml: string, address: string) =>
    new RegExp(`<c r="${address}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(xml)?.[0]
  for (const [a20, other] of [
    ['<c r="A20"><f t="array" ref="A20">IFERROR(_xlfn.SEQUENCE(2),42)</f><v/></c>', ''],
    ['<c r="A20"><f t="arr&#97;y" ref="A20">IFERROR(_xlfn.SEQUENCE(2),42)</f><v>1</v></c>', ''],
    [
      '<c r="A20"><v>1</v></c>',
      '<c r="D20"><f t="dataTable" ref="D20:D21" dt2D="0" dtr="0" r1="A1"/><v>4</v></c>',
    ],
  ] as const) {
    const files = unzipSync(
      new Uint8Array(await readFile(join(testDirectory, '../../../fixtures/sheets', name))),
    )
    const row = `<row r="20">${a20}${B20}${other}</row>`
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
    for (const background of [false, true]) {
      const pending = bridge.save({ background })
      const request = saveRequest(metadata.sessionId, [
        { sheetId: sheet.id, row: 19, column: 2, writeValue: true, value: 'x' },
      ])
      request.formulaValues = [
        { sheetId: sheet.id, row: 19, column: 0, value: 42 },
        { sheetId: sheet.id, row: 19, column: 1, value: 42 },
      ]
      await api.saveWorkbookEdits(request)
      api.reportCloseSaveResult(true)
      const saved = unzipSync((await pending).bytes)
      const xml = new TextDecoder().decode(saved[part])
      const label = `${a20} ${background ? 'recovery' : 'save'}`
      // the array cell is written as it was, the data table too
      expect(cellOf(xml, 'A20'), label).toBe(a20)
      if (other) expect(cellOf(xml, 'D20'), label).toBe(other)
      // a data table, or a type spelt with a character reference (which could spell one):
      // what reads it cannot be traced, so B20 is left to Excel; otherwise it keeps Excel's 1
      expect(cellOf(xml, 'B20'), label).toBe(
        other || a20.includes('&#') ? '<c r="B20"><f>IFERROR(A20,42)</f></c>' : B20,
      )
      expect(new TextDecoder().decode(saved['xl/workbook.xml'])).toMatch(
        /<calcPr\b[^>]*\bfullCalcOnLoad="1"/,
      )
    }
  }
})
