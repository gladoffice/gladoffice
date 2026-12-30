// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// .gladsheet in Sheets (docs/spec/gladsheet.md, Sheets editor): it opens as the Excel package
// it holds after the check, saves again with the files it opened or last saved as `previous`,
// and is a Save as type (a file and a folder). The codec is a stand-in here (its own tests are
// in packages/gladsheet); it keeps the xlsx in one entry and the row ids in another.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { createSheetsBridge } from '../src/web/bridge'
import { setModuleLang } from '../src/renderer/i18n/locale'
import type { OfficeFile } from '@gladoffice/platform'
import type { GladsheetIssue } from '@gladoffice/gladsheet'

const MIME = 'application/vnd.gladoffice.spreadsheet+zip'

const worker = vi.hoisted(() => ({
  files: [] as { name: string; bytes: Uint8Array }[],
  /** what the editor's save plan writes */
  planned: new Uint8Array([9, 9]) as Uint8Array,
}))
const codec = vi.hoisted(() => ({
  encoded: [] as {
    xlsx: Uint8Array
    previous: string | undefined
    reviewed: boolean | undefined
    info?: unknown
  }[],
}))

vi.mock('@gladoffice/gladsheet', async (importOriginal) => {
  const real = await importOriginal<typeof import('@gladoffice/gladsheet')>()
  type Files = Map<string, Uint8Array>
  return {
    ...real,
    packGladsheet: (files: Files) =>
      zipSync(
        Object.fromEntries(
          [...files].map(([path, bytes]) => [
            path,
            path === 'mimetype' ? [bytes, { level: 0 }] : bytes,
          ]),
        ),
      ),
    unpackGladsheet: (zip: Uint8Array) => new Map(Object.entries(unzipSync(zip))),
    // a real .gladsheet (its workbook.json) goes through the real codec
    gladsheetToXlsx: (files: Files) =>
      files.has('workbook.json') ? real.gladsheetToXlsx(files) : files.get('book.xlsx')!,
    checkGladsheet: (files: Files): GladsheetIssue[] =>
      files.has('workbook.json')
        ? real.checkGladsheet(files)
        : files.has('issues.json')
          ? JSON.parse(strFromU8(files.get('issues.json')!))
          : [],
    // a stand-in: a first import names its rows "fresh"; a save carries the previous ids
    xlsxToGladsheet: (
      xlsx: Uint8Array,
      options: { previous?: Files; reviewed?: boolean; info?: unknown } = {},
    ): Files => {
      const previous = options.previous && strFromU8(options.previous.get('ids.txt')!)
      codec.encoded.push({ xlsx, previous, reviewed: options.reviewed, info: options.info })
      return new Map([
        ['mimetype', strToU8(MIME)],
        ['ids.txt', strToU8(previous ?? 'fresh')],
        ['book.xlsx', xlsx],
      ])
    },
  }
})
vi.mock('@gladoffice/xlsx-wasm', () => ({
  XlsxWorkerClient: class {
    hold(bytes: Uint8Array) {
      return bytes
    }
    /** the engine worker's tasks (spreadsheet.md, Off the page): a save writes `worker.planned` */
    async run(task: string) {
      if (task === 'digest') return 'digest'
      // the package's part names already match its relationships
      if (task === 'partCase') return null
      if (task === 'planSave') return worker.planned
      if (task === 'repair') return null
      throw new Error(`no fake for ${task}`)
    }
    async open(bytes: Uint8Array, name: string) {
      worker.files.push({ name, bytes })
      return { sessionId: crypto.randomUUID(), name, sheets: [], visuals: [] }
    }
    async close() {}
    dispose() {}
  },
}))
vi.mock('@gladoffice/xlsx-gateway/glad/csv-import', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/xlsx-gateway/glad/csv-import')>()),
  blankXlsxBuffer: async () => new Uint8Array([1]).buffer,
}))
vi.mock('../src/web/archive-source', () => ({
  browserEntrySource: async () => ({ has: async () => false }),
  applyBrowserPlan: async () => worker.planned,
}))
vi.mock('../src/web/save-plan', () => ({
  planWorkbookChanges: async () => ({ touchedEntries: [] }),
}))
// the save requests here are partial: the formula-result rule has its own tests
vi.mock('../src/web/formula-results', () => ({
  changesValues: () => false,
  withoutFormulaValues: async (_client: unknown, bytes: Uint8Array) => bytes,
  requestBatch: () => ({ written: new Map(), structural: new Map(), renames: new Map() }),
}))
vi.mock('../src/web/print-pages', () => ({ removePrintFrame: vi.fn() }))
vi.mock('../src/web/screen-capture', () => ({ captureDisplayFrame: vi.fn() }))
vi.mock('../src/web/lazy-fonts', () => ({ loadValueFonts: vi.fn() }))
vi.mock('../src/shared/desktop-api', () => ({
  workbookFileSchema: { parse: (value: unknown) => value },
}))
vi.mock('../src/shared/desktop-api/save-schema', () => ({
  workbookSaveRequestSchema: { safeParse: (data: unknown) => ({ success: true, data }) },
}))

/** A .gladsheet holding `xlsx`, with row ids `ids` and the check's `issues`. */
function gladsheet(
  name = 'Budget.gladsheet',
  { ids = 'opened', issues }: { ids?: string; issues?: GladsheetIssue[] } = {},
): OfficeFile {
  return {
    id: name,
    name,
    mimeType: MIME,
    lastModified: 1,
    bytes: zipSync({
      mimetype: [strToU8(MIME), { level: 0 }],
      'ids.txt': strToU8(ids),
      'book.xlsx': new Uint8Array([4, 2]),
      ...(issues ? { 'issues.json': strToU8(JSON.stringify(issues)) } : {}),
    }),
  }
}
const book = (name = 'Book.xlsx'): OfficeFile => ({
  id: name,
  name,
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  lastModified: 1,
})
const ids = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['ids.txt']!)

async function mount(
  file: OfficeFile,
  onSaveAsFirst = vi.fn(),
  converter = async () => Promise.reject(new Error('no converter')),
) {
  const bridge = await createSheetsBridge(
    {
      file,
      platform: { autosave: { put: vi.fn() }, files: { open: vi.fn() } } as never,
      lang: 'en',
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      onSaveAsFirst,
      exportFile: vi.fn(),
    } as never,
    { converter },
  )
  const api = (window as any).desktopApi
  const metadata = await api.selectWorkbook()
  // what App.tsx does when the shell asks for the bytes
  api.onCloseSaveRequest(async () => {
    const web = (window as any).gladofficeWeb
    await web.runSave(() =>
      api.saveWorkbookEdits({
        sessionId: metadata.sessionId,
        reopen: false,
        edits: [],
      }),
    )
    api.reportCloseSaveResult(true)
  })
  return { bridge, metadata }
}
/** the shell's receipt after it wrote the file (gladoffice-save-complete) */
const acknowledge = (file: OfficeFile) =>
  window.dispatchEvent(new CustomEvent('gladoffice-save-complete', { detail: { file } }))

beforeEach(() => {
  setModuleLang('en')
  worker.files.length = 0
  worker.planned = new Uint8Array([9, 9])
  codec.encoded.length = 0
})

describe('.gladsheet in Sheets (docs/spec/gladsheet.md)', () => {
  it('a .gladsheet opens in Sheets', async () => {
    const { bridge, metadata } = await mount(gladsheet())
    // the engine opens the Excel package it holds, under the file's own name
    expect(worker.files[0]).toEqual({ name: 'Budget.gladsheet', bytes: new Uint8Array([4, 2]) })
    expect(metadata.reviewCells).toBeUndefined()
    const formats = bridge.saveFormats()
    expect(formats.find((format) => format.id === 'gladsheet')).toEqual({
      id: 'gladsheet',
      extensions: ['gladsheet'],
      mimeType: MIME,
    })
    expect(formats.find((format) => format.id === 'gladsheet_folder')).toEqual({
      id: 'gladsheet_folder',
      extensions: ['gladsheet'],
      mimeType: MIME,
      folder: true,
    })
    bridge.dispose()
    // a misnamed one opens by its stored mimetype and still saves as a .gladsheet
    const misnamed = await mount({ ...gladsheet(), id: 'misnamed', name: 'Budget' })
    expect(worker.files[1]!.bytes).toEqual(new Uint8Array([4, 2]))
    const saved = await misnamed.bridge.save()
    expect(saved).toMatchObject({ name: 'Budget', mimeType: MIME })
    expect(ids(saved.bytes)).toBe('opened')
    misnamed.bridge.dispose()
  })

  it('saving a .gladsheet carries the row ids of the opened file', async () => {
    const { bridge } = await mount(gladsheet())
    const saved = await bridge.save()
    expect(saved).toMatchObject({
      id: 'Budget.gladsheet',
      name: 'Budget.gladsheet',
      mimeType: MIME,
    })
    // the editor's xlsx, encoded against the opened files, marked reviewed by a person's save
    expect(codec.encoded).toEqual([
      { xlsx: new Uint8Array([9, 9]), previous: 'opened', reviewed: true },
    ])
    expect(ids(saved.bytes)).toBe('opened')
    // after the shell's receipt, the next save carries the saved file's ids
    acknowledge({ ...saved, bytes: gladsheet('Budget.gladsheet', { ids: 'saved' }).bytes })
    await bridge.save()
    expect(codec.encoded[1]).toMatchObject({ previous: 'saved', reviewed: true })
    // a recovery copy is a .gladsheet too, but does not mark the review done
    await bridge.save({ background: true })
    expect(codec.encoded[2]).toMatchObject({ previous: 'saved', reviewed: false })
    bridge.dispose()
  })

  it('Save As .gladsheet writes a file that opens and saves with its ids', async () => {
    const { bridge } = await mount(book())
    // a full-fidelity format: not an export format (shell.md, Save as type)
    const entry = bridge.saveFormats().find((format) => format.id === 'gladsheet')!
    expect(entry.export).toBeUndefined()
    expect(entry.notice).toBeUndefined()
    const saved = await bridge.save({ format: 'gladsheet' })
    expect(saved).toMatchObject({ id: 'Book.xlsx', name: 'Book.gladsheet', mimeType: MIME })
    // a first import: no previous files
    expect(codec.encoded).toEqual([
      { xlsx: new Uint8Array([9, 9]), previous: undefined, reviewed: true },
    ])
    expect(ids(saved.bytes)).toBe('fresh')
    // the folder form encodes the same way; the platform writes it as a folder
    const folder = await bridge.save({ format: 'gladsheet_folder' })
    expect(folder).toMatchObject({ name: 'Book.gladsheet', mimeType: MIME })
    bridge.dispose()
    // the saved file opens in a tab and saves again with its ids
    const reopened = await mount({ ...saved, id: 'reopened' })
    expect(worker.files.at(-1)!.bytes).toEqual(new Uint8Array([9, 9]))
    expect(ids((await reopened.bridge.save()).bytes)).toBe('fresh')
    expect(codec.encoded.at(-1)).toMatchObject({ previous: 'fresh' })
    reopened.bridge.dispose()
  })

  it('a .gladsheet the check refuses does not open, named with its file and line', async () => {
    const issues: GladsheetIssue[] = [
      {
        code: 'conflict',
        severity: 'error',
        path: 'sheets/k3f9qa.gst',
        line: 12,
        message: 'a git conflict marker',
      },
    ]
    await expect(mount(gladsheet('Budget.gladsheet', { issues }))).rejects.toThrow(
      'This GladOffice spreadsheet cannot be read: sheets/k3f9qa.gst:12: a git conflict marker',
    )
    expect(worker.files).toEqual([])
  })

  it('opening a merged .gladsheet shows the review notice', async () => {
    const review = (cells: string[], sheet = 'Orders'): GladsheetIssue => ({
      code: 'stale-refs',
      severity: 'review',
      path: 'marks/k3f9qa/ab12cd.txt',
      message: 'written against an older row layout',
      sheet,
      cells,
    })
    const issues = [
      review(['Summary!B2', 'Summary!B3']),
      review(['Orders!7:8', 'Summary!B2']),
      { ...review([], 'Totals'), code: 'rows-moved' as const },
      { ...review([]), severity: 'warning' as const, code: 'duplicate-id' as const },
    ]
    const { bridge, metadata } = await mount(gladsheet('Budget.gladsheet', { issues }))
    // each cell once; an issue without cells names its sheet; warnings are not listed
    expect(metadata.reviewCells).toEqual(['Summary!B2', 'Summary!B3', 'Orders!7:8', 'Totals'])
    expect(metadata.lastingCells).toBeUndefined()
    bridge.dispose()
  })

  it('references to a missing sheet or part are listed apart: no save clears them', async () => {
    const issue = (code: GladsheetIssue['code'], cells: string[]): GladsheetIssue => ({
      code,
      severity: 'review',
      path: 'sheets/k3f9qa.gst',
      message: 'refers to nothing',
      sheet: 'Summary',
      cells,
    })
    const issues = [
      issue('stale-refs', ['Summary!B2']),
      issue('missing-sheet', ['Summary!C4']),
      issue('dangling-ref', ['xl/media/image1.png']),
    ]
    const { bridge, metadata } = await mount(gladsheet('Budget.gladsheet', { issues }))
    expect(metadata.reviewCells).toEqual(['Summary!B2'])
    expect(metadata.lastingCells).toEqual(['Summary!C4', 'xl/media/image1.png'])
    bridge.dispose()
  })

  // docs/spec/shell.md, A file that must not be saved over
  it('a .gladsheet of a newer minor opens read-only until Save As', async () => {
    const real =
      await vi.importActual<typeof import('@gladoffice/gladsheet')>('@gladoffice/gladsheet')
    const xlsx = new Uint8Array(
      readFileSync(join(__dirname, '../fixtures/compatibility-basic.xlsx')),
    )
    const realFile = (newer: boolean): OfficeFile => {
      const files = real.xlsxToGladsheet(xlsx)
      if (newer) {
        // a newer GladOffice's minor, with an envelope field this reader does not know
        const json = strFromU8(files.get('workbook.json')!)
        const changed = json.replace('"minor": 0,', '"minor": 1,\n  "colour": "red",')
        expect(changed).not.toBe(json)
        files.set('workbook.json', strToU8(changed))
      }
      return { ...gladsheet(), bytes: real.packGladsheet(files) }
    }
    const onSaveAsFirst = vi.fn()
    const newer = await mount(realFile(true), onSaveAsFirst)
    expect(newer.metadata.newerMinor).toBe(true)
    expect(onSaveAsFirst).toHaveBeenCalledOnce()
    newer.bridge.dispose()
    const plain = vi.fn()
    const current = await mount(realFile(false), plain)
    expect(current.metadata.newerMinor).toBeUndefined()
    expect(plain).not.toHaveBeenCalled()
    current.bridge.dispose()
  })

  it("a .gladsheet's Info is read in full and the session's choice is saved with it", async () => {
    const real =
      await vi.importActual<typeof import('@gladoffice/gladsheet')>('@gladoffice/gladsheet')
    const xlsx = new Uint8Array(
      readFileSync(join(__dirname, '../fixtures/compatibility-basic.xlsx')),
    )
    const files = real.xlsxToGladsheet(xlsx)
    const json = JSON.parse(strFromU8(files.get('workbook.json')!))
    const info = {
      title: 'Budget',
      authors: [{ name: 'Ann', role: 'editor' }],
      license: 'CC0-1.0',
      language: ['fr', 'en'],
    }
    files.set('workbook.json', strToU8(JSON.stringify({ ...json, info })))
    const { bridge } = await mount({ ...gladsheet(), bytes: real.packGladsheet(files) })
    // File › Document properties gets what Excel cannot hold (docs/spec/gladsheet.md, Info)
    expect(await bridge.docInfo.read()).toMatchObject(info)
    // the Info chosen in the session goes to the encoder with the save
    const chosen = { ...info, title: 'Budget 2027' }
    bridge.docInfo.choose(chosen)
    // the planner's bytes are a real workbook: the chosen Info is written into them
    worker.planned = xlsx
    await bridge.save()
    expect(codec.encoded.at(-1)).toMatchObject({ info: chosen })
    bridge.dispose()
  })
})

describe('macros (docs/spec/gladsheet.md, Macros)', () => {
  const macroBook = () =>
    new Uint8Array(readFileSync(join(__dirname, '../fixtures/compatibility-macro.xlsm')))
  const withMacros = (): OfficeFile => {
    const file = gladsheet('Macros.gladsheet')
    const entries = unzipSync(file.bytes)
    entries['book.xlsx'] = macroBook()
    return { ...file, bytes: zipSync(entries) }
  }

  it('a workbook with macros lists xlsm and xlsx, xlsx with the macros notice', async () => {
    const { bridge } = await mount(withMacros())
    const formats = bridge.saveFormats()
    expect(formats.find((format) => format.id === 'xlsm')?.notice).toBeUndefined()
    expect(formats.find((format) => format.id === 'xlsx')?.notice).toBe('macros')
    bridge.dispose()
    // a workbook without them lists only its own package format, without a notice
    const plain = await mount(gladsheet())
    expect(plain.bridge.saveFormats().map((format) => format.id)).not.toContain('xlsm')
    expect(
      plain.bridge.saveFormats().find((format) => format.id === 'xlsx')?.notice,
    ).toBeUndefined()
    plain.bridge.dispose()
  })

  it('Save As xlsx from a workbook with macros writes no vbaProject', async () => {
    worker.planned = macroBook()
    const { bridge } = await mount(withMacros())
    const xlsx = await bridge.save({ format: 'xlsx' })
    expect(xlsx.name).toBe('Macros.xlsx')
    const parts = unzipSync(xlsx.bytes)
    expect(Object.keys(parts).some((name) => /vbaProject/i.test(name))).toBe(false)
    expect(strFromU8(parts['[Content_Types].xml']!)).not.toMatch(/macroEnabled|vbaProject/)
    // .xlsm keeps them
    const xlsm = await bridge.save({ format: 'xlsm' })
    expect(xlsm.name).toBe('Macros.xlsm')
    expect(Object.keys(unzipSync(xlsm.bytes))).toContain('xl/vbaProject.bin')
    bridge.dispose()
  })

  it('a workbook with macros adds the macros caution to the text and converter types', async () => {
    // docs/spec/conversions.md, 11: their own notice, and the macros dropped too
    const { sheetsSaveFormats } = await import('../src/web/sheets-converter')
    const caution = (macros: boolean) =>
      sheetsSaveFormats('Book.xlsm', ['xls', 'ods'], macros)
        .filter((format) => format.macros)
        .map((format) => format.id)
    expect(caution(true)).toEqual(['json', 'csv', 'tsv', 'xls', 'ods'])
    const formats = sheetsSaveFormats('Book.xlsm', ['xls', 'ods'], true)
    expect(formats.find((format) => format.id === 'csv')?.notice).toBe('lossy')
    expect(formats.find((format) => format.id === 'xls')?.notice).toBe('converter')
    // xlsx says it as its notice; xlsm and .gladsheet keep the macros
    expect(formats.find((format) => format.id === 'xlsx')).not.toHaveProperty('macros')
    expect(caution(false)).toEqual([])
  })

  it('a legacy file with macros never saves over itself without the macros caution', async () => {
    // docs/spec/conversions.md, 11, A legacy file with macros: the converter's xlsx has no
    // VBA project, so Save would write the xls back without it
    const xls = (names: string[]): OfficeFile => ({
      id: 'Book.xls',
      name: 'Book.xls',
      mimeType: 'application/vnd.ms-excel',
      lastModified: 1,
      bytes: new Uint8Array([
        ...[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],
        ...names.flatMap((name) => Array.from(name, (c) => [c.charCodeAt(0), 0]).flat()),
      ]),
    })
    const converter = async () =>
      ({
        available: async () => true,
        convert: async () => ({ bytes: new Uint8Array([1, 2, 3]), format: 'xlsx' }),
        ConverterUnavailableError: class extends Error {},
      }) as never
    const onSaveAsFirst = vi.fn()
    const { bridge } = await mount(
      xls(['Workbook', '_VBA_PROJECT_CUR', 'VBA', '_VBA_PROJECT']),
      onSaveAsFirst,
      converter,
    )
    expect(onSaveAsFirst).toHaveBeenCalledOnce()
    const formats = bridge.saveFormats()
    expect(formats.map((format) => format.id)).toContain('xls')
    expect(formats.every((format) => format.macros)).toBe(true)
    bridge.dispose()
    const plainFirst = vi.fn()
    const plain = await mount(xls(['Workbook']), plainFirst, converter)
    expect(plainFirst).not.toHaveBeenCalled()
    expect(plain.bridge.saveFormats().some((format) => format.macros)).toBe(false)
    plain.bridge.dispose()
  })
})

describe('the review notice', () => {
  it('names at most eight cells, then how many more', async () => {
    const { gladsheetReviewNotice } = await import('../src/renderer/app/inspect-workbook')
    expect(gladsheetReviewNotice(['Summary!B2', 'Orders!7:8'])).toBe(
      'This workbook was merged in git. Check these rows and formulas: Summary!B2, Orders!7:8. Saving the workbook marks them as reviewed.',
    )
    const cells = Array.from({ length: 11 }, (_, index) => `Sheet1!A${index + 1}`)
    expect(gladsheetReviewNotice(cells)).toBe(
      'This workbook was merged in git. Check these rows and formulas: Sheet1!A1, Sheet1!A2, Sheet1!A3, Sheet1!A4, Sheet1!A5, Sheet1!A6, Sheet1!A7, Sheet1!A8 and 3 more. Saving the workbook marks them as reviewed.',
    )
  })

  it('says that references to a missing sheet or file stay until fixed, not cleared by saving', async () => {
    const { gladsheetReviewNotice } = await import('../src/renderer/app/inspect-workbook')
    expect(gladsheetReviewNotice(['Summary!C4'], true)).toBe(
      'These refer to a sheet or file the workbook does not have: Summary!C4. They stay listed until the reference is fixed; saving does not clear them.',
    )
    expect(gladsheetReviewNotice(['Summary!B2'])).toContain('Saving the workbook marks them')
  })

  it('shows when the opened workbook has cells to review', async () => {
    vi.resetModules()
    const showToast = vi.fn()
    vi.doMock('@gladoffice/ui/toast-bus', () => ({ showToast }))
    const { inspectWorkbook } = await import('../src/renderer/app/inspect-workbook')
    ;(await import('../src/renderer/i18n/locale')).setModuleLang('en')
    const setMessage = vi.fn()
    ;(window as any).desktopApi = {
      selectWorkbook: async () => ({ name: 'Budget.gladsheet', reviewCells: ['Summary!B2'] }),
    }
    await inspectWorkbook({
      univerRef: { current: null },
      workbookOpeningRef: { current: false },
      setOpeningWorkbook: vi.fn(),
      setMessage,
      openLazyWorkbook: async () => true,
      setNeedsSave: vi.fn(),
    }).handleInspectWorkbook()
    const notice =
      'This workbook was merged in git. Check these rows and formulas: Summary!B2. Saving the workbook marks them as reviewed.'
    expect(setMessage).toHaveBeenLastCalledWith(notice)
    expect(showToast).toHaveBeenCalledWith(notice, 'info', undefined, { duration: 20_000 })
    vi.doUnmock('@gladoffice/ui/toast-bus')
  })

  it('a newer GladOffice’s workbook opens with its notice, before the review notice', async () => {
    vi.resetModules()
    const showToast = vi.fn()
    vi.doMock('@gladoffice/ui/toast-bus', () => ({ showToast }))
    const { inspectWorkbook } = await import('../src/renderer/app/inspect-workbook')
    ;(await import('../src/renderer/i18n/locale')).setModuleLang('en')
    const newer =
      'This workbook was made by a newer GladOffice. It opens read-only: use Save As to keep a copy.'
    const review =
      'This workbook was merged in git. Check these rows and formulas: Summary!B2. Saving the workbook marks them as reviewed.'
    const opened = async (selected: Record<string, unknown>) => {
      ;(window as any).desktopApi = { selectWorkbook: async () => selected }
      const setMessage = vi.fn()
      showToast.mockClear()
      await inspectWorkbook({
        univerRef: { current: null },
        workbookOpeningRef: { current: false },
        setOpeningWorkbook: vi.fn(),
        setMessage,
        openLazyWorkbook: async () => true,
        setNeedsSave: vi.fn(),
      }).handleInspectWorkbook()
      return { setMessage, toasts: showToast.mock.calls.map((call) => call[0]) }
    }
    const alone = await opened({ name: 'Budget.gladsheet', newerMinor: true })
    expect(alone.setMessage).toHaveBeenLastCalledWith(newer)
    expect(alone.toasts).toEqual([newer])
    const both = await opened({
      name: 'Budget.gladsheet',
      newerMinor: true,
      reviewCells: ['Summary!B2'],
    })
    expect(both.setMessage).toHaveBeenLastCalledWith(`${newer} ${review}`)
    expect(both.toasts).toEqual([newer, review])
    vi.doUnmock('@gladoffice/ui/toast-bus')
  })
})
