// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The browser bridge between the Sheets controller and the shell: saves go through
// the shell's EditorHandle.save, and worker sessions are opened only when needed.
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import JSZip from 'jszip'
import { setToastEmitter, type ToastData } from '@gladoffice/ui/toast-bus'
import { createSheetsBridge } from '../src/web/bridge'
import { setModuleLang } from '../src/renderer/i18n/locale'
import { pagesToPdf } from '../src/web/print-pages'
import type { OfficeFile } from '@gladoffice/platform'
import { setRegionMark } from '@gladoffice/platform/region'
import { regionFormats, useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { encodeText } from '@gladoffice/platform/text-legacy'
import { ConvertRefusedError } from '@gladoffice/office-convert'
import type { SheetsConvertApi } from '../src/web/sheets-converter'
import { repairPackage } from '@gladoffice/ooxml-repair'

import { loadXlsxEngine, XlsxTestEngine } from './xlsx-wasm-engine'
import { editDuringSave } from '../../../tools/testing/edit-during-save.mjs'

const archive = new XlsxTestEngine()
const checkedEntries = vi.fn(async (bytes: Uint8Array, names: string[]) =>
  (await archive.archive()).readEntries(bytes, names),
)

const worker = vi.hoisted(() => ({
  opened: [] as string[],
  closed: [] as string[],
  failOpen: new Set<string>(),
  files: [] as { name: string; bytes: Uint8Array }[],
  calamine: [] as Uint8Array[],
  csvWorkbook: new Uint8Array([7, 7]) as Uint8Array,
  csv: [] as {
    text: string
    skeleton: Uint8Array
    name: string
    delimiter?: string | undefined
    marks?: string | undefined
  }[],
  /** what the engine's delimiter rule answers: the file has comma decimals */
  csvCommaDecimals: false,
  csvCutRows: 0,
  /** what the editor's save plan writes */
  planned: new Uint8Array([9, 9]) as Uint8Array,
  /** takes the values out of a converted workbook, in place of its bytes as they are */
  strip: undefined as (() => Promise<Uint8Array>) | undefined,
  /** archives the save plans wrote */
  writes: 0,
  /** a worker task is running (`run`): what it calls runs in the engine worker */
  inTask: false,
  /** heavy work that ran on the page instead */
  onPage: [] as string[],
  tasks: [] as string[],
  /** tasks whose code did not load in the bridge's own worker; another worker loads it */
  unloaded: new Set<string>(),
  /** engine clients made, the bridge's first, and ended */
  clients: 0,
  disposed: 0,
  /** the generated flag of each archive read in a worker task */
  generated: [] as boolean[],
  /** Records `name` as page work unless a worker task is running. */
  offPage(name: string) {
    if (!this.inTask) this.onPage.push(name)
  },
}))

/** the final bytes each save checked against a fresh open's limits, and whether to refuse */
const reopen = vi.hoisted(() => ({ refuse: false, checked: [] as Uint8Array[] }))
vi.mock('../src/web/reopen-check', () => ({
  assertReopens(bytes: Uint8Array) {
    reopen.checked.push(bytes)
    if (reopen.refuse) throw new Error('refused: could not be opened again')
  },
}))

vi.mock('@gladoffice/xlsx-wasm', () => ({
  XlsxWorkerClient: class {
    readonly ofBridge = worker.clients++ === 0
    hold(bytes: Uint8Array) {
      return bytes
    }
    /** Sheets' worker tasks, run here over a fake engine */
    async run(task: string, args: unknown[], options: { onProgress?: () => void } = {}) {
      if (this.ofBridge && worker.unloaded.has(task))
        throw new TypeError('Failed to fetch dynamically imported module: /assets/short-date-a.js')
      const { sheetsTasks } = await import('../src/web/engine-tasks')
      const context = {
        call: (command: string, ...values: unknown[]) => {
          // the archive reads (the part-name check's relationships too), with the session's
          // generated flag recorded
          if (command === 'archiveManifest' || command === 'readEntries') {
            worker.generated.push(values.at(-1) === true)
            const [bytes, names] = values as [Uint8Array, string[]]
            return command === 'readEntries'
              ? checkedEntries(bytes, names)
              : archive.archive().then((engine) => engine.archiveManifest(bytes))
          }
          if (command !== 'openCsv') throw new Error(`no fake for ${command}`)
          const [text, skeleton, name, , delimiter, , marks] = values as [
            Uint8Array,
            Uint8Array,
            string,
            string,
            string | undefined,
            string,
            string | undefined,
          ]
          return this.openCsvNow(text, skeleton, name, { delimiter, marks })
        },
        progress: () => options.onProgress?.(),
      }
      worker.tasks.push(task)
      worker.inTask = true
      try {
        return await (sheetsTasks as Record<string, (...values: unknown[]) => unknown>)[task]!(
          context,
          ...args,
        )
      } finally {
        worker.inTask = false
      }
    }
    readEntries = checkedEntries
    async archiveManifest(bytes: Uint8Array) {
      return (await archive.archive()).archiveManifest(bytes)
    }
    async open(bytes: Uint8Array, name: string) {
      if (worker.failOpen.has(name)) throw new Error(`cannot open ${name}`)
      worker.files.push({ name, bytes })
      const sessionId = crypto.randomUUID()
      worker.opened.push(sessionId)
      return { sessionId, name, sheets: [], visuals: [] }
    }
    openCsvNow(
      text: Uint8Array,
      skeleton: Uint8Array,
      name: string,
      options: { delimiter?: string | undefined; marks?: string | undefined },
    ) {
      worker.csv.push({ text: new TextDecoder().decode(text), skeleton, name, ...options })
      const sessionId = crypto.randomUUID()
      worker.opened.push(sessionId)
      return {
        metadata: { sessionId, name, sheets: [], visuals: [] },
        bytes: worker.csvWorkbook,
        truncatedRows: worker.csvCutRows,
        truncatedColumns: false,
        ...(worker.csvCommaDecimals ? { delimiter: ';', commaDecimals: true } : {}),
      }
    }
    async close(sessionId: string) {
      worker.closed.push(sessionId)
    }
    async convertWorkbook(bytes: Uint8Array) {
      worker.calamine.push(bytes)
      return new Uint8Array([5, 5])
    }
    dispose() {
      worker.disposed++
    }
  },
}))
vi.mock('@gladoffice/xlsx-gateway/glad/csv-import', async (importOriginal) => {
  const csv = await importOriginal<typeof import('@gladoffice/xlsx-gateway/glad/csv-import')>()
  return {
    ...csv,
    decodeCsvBuffer: (...args: Parameters<typeof csv.decodeCsvBuffer>) => {
      worker.offPage('decode')
      return csv.decodeCsvBuffer(...args)
    },
    blankXlsxBuffer: async () => new Uint8Array([1]).buffer,
    csvToXlsxBufferForOpen: vi.fn(),
  }
})
// the bytes of these tests are no workbook; what it does: table-headers.test.ts (gateway)
vi.mock('@gladoffice/xlsx-gateway/glad/tables-as-cells', () => ({
  tablesAsCells: async (bytes: Uint8Array) => bytes,
}))
vi.mock('../src/web/archive-source', () => ({
  browserEntrySource: async () => ({ has: async () => false }),
  applyBrowserPlan: async () => {
    worker.offPage('write')
    worker.writes += 1
    return worker.planned
  },
}))
vi.mock('@gladoffice/ooxml-repair', async (importOriginal) => {
  const repair = await importOriginal<typeof import('@gladoffice/ooxml-repair')>()
  return {
    ...repair,
    repairPackage: vi.fn((...args: Parameters<typeof repair.repairPackage>) => {
      worker.offPage('repair')
      return repair.repairPackage(...args)
    }),
  }
})
vi.mock('../src/web/save-plan', () => ({
  planWorkbookChanges: async () => {
    worker.offPage('plan')
    return { touchedEntries: [] }
  },
}))
// the save requests here are partial: the formula-result rule has its own tests
// (formula-results-save.test.ts, bridge-engine.test.ts)
vi.mock('../src/web/formula-results', () => ({
  changesValues: () => false,
  withoutFormulaValues: async (_client: unknown, bytes: Uint8Array) =>
    worker.strip ? worker.strip() : bytes,
  requestBatch: () => ({ written: new Map(), structural: new Map(), renames: new Map() }),
}))
vi.mock('../src/web/print-pages', () => ({
  pagesToPdf: vi.fn(),
  printPages: vi.fn(),
  removePrintFrame: vi.fn(),
}))
vi.mock('../src/web/screen-capture', () => ({ captureDisplayFrame: vi.fn() }))
vi.mock('../src/web/lazy-fonts', () => ({ loadValueFonts: vi.fn() }))
vi.mock('../src/shared/desktop-api', () => ({
  workbookFileSchema: { parse: (value: unknown) => value },
}))
vi.mock('../src/shared/desktop-api/save-schema', () => ({
  workbookSaveRequestSchema: { safeParse: (data: unknown) => ({ success: true, data }) },
}))

type Converter = SheetsConvertApi
class Unavailable extends Error {}
/** A fake office converter: it writes `[from, to]` markers and can be told what to do. */
function fakeConverter({
  writes = ['xls', 'ods'],
  run,
}: {
  writes?: string[]
  run?: (options: Parameters<Converter['convert']>[3]) => Promise<void>
} = {}) {
  const convert = vi.fn(async (_bytes: Uint8Array, from: string, to: string, options = {}) => {
    await run?.(options)
    return { bytes: new TextEncoder().encode(`${from}>${to}`), format: to }
  })
  return {
    convert,
    available: vi.fn(async (_from: string, to: string) => writes.includes(to)),
    ConverterUnavailableError: Unavailable,
  } as unknown as Converter & { convert: typeof convert }
}
const noConverter = () =>
  fakeConverter({ writes: [], run: () => Promise.reject(new Unavailable()) })
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

const officeInput = await new JSZip()
  .file('[Content_Types].xml', '<Types/>')
  .file('xl/workbook.xml', '<workbook/>')
  .generateAsync({ type: 'uint8array' })
const book = (name = 'Book.xlsx') => ({
  id: name,
  name,
  bytes: /\.xl[st][xm]$/i.test(name) ? officeInput : new Uint8Array([1, 2, 3]),
  mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  lastModified: 1,
})

async function mount({
  file = book(),
  converter = noConverter(),
  container,
  onOpeningProgress = vi.fn(),
  onOpenedAsCopy = vi.fn(),
  delimited,
  unchanged = false,
  fails,
}: {
  file?: OfficeFile
  unchanged?: boolean
  /** the editor's save fails with this reason */
  fails?: string | null
  delimited?: import('../src/web/bridge').SheetsBridgeOptions['delimited']
  converter?: Converter
  container?: HTMLElement
  onOpeningProgress?: (shown: boolean) => void
  onOpenedAsCopy?: () => void
} = {}) {
  const put = vi.fn(async () => {})
  const onDirty = vi.fn()
  const onEdit = vi.fn()
  const onReverted = vi.fn()
  const onSaveAsFirst = vi.fn()
  const onBusy = vi.fn()
  const exportFile = vi.fn()
  const open = vi.fn(async () => [book('A.xlsx'), book('B.xlsx')])
  const confirm = vi.fn(async () => false)
  const bridge = await createSheetsBridge(
    {
      file,
      platform: { autosave: { put }, files: { open }, dialogs: { confirm } } as never,
      lang: 'en',
      onDirty,
      onEdit,
      onReverted,
      onTitle: vi.fn(),
      onOpeningProgress,
      onOpenedAsCopy,
      onSaveAsFirst,
      onBusy,
      exportFile,
    } as never,
    {
      converter: async () => converter,
      ...(delimited ? { delimited } : {}),
      ...(container ? { container } : {}),
    },
  )
  const api = (window as any).desktopApi
  const metadata = await api.selectWorkbook()
  // what App.tsx does when the shell asks for the bytes
  const requests: { background?: boolean }[] = []
  let reopen = false
  // the journal: each edit changes the save request
  let edits = 0
  api.onCloseSaveRequest(async (request: { background?: boolean }) => {
    requests.push(request)
    if (fails !== undefined) return api.reportCloseSaveResult(false, fails)
    const web = (window as any).gladofficeWeb
    if (unchanged) web.useOriginalBytes()
    else
      await web.runSave(() =>
        api.saveWorkbookEdits({ sessionId: metadata.sessionId, reopen, edits: [edits] }),
      )
    api.reportCloseSaveResult(true)
  })
  return {
    bridge,
    api,
    metadata,
    put,
    onEdit,
    onDirty,
    onReverted,
    onSaveAsFirst,
    onBusy,
    exportFile,
    confirm,
    requests,
    splitSave: () => {
      reopen = true
    },
    edit: () => {
      edits += 1
    },
  }
}

beforeEach(() => {
  setModuleLang('en')
  worker.opened.length = 0
  worker.closed.length = 0
  worker.files.length = 0
  worker.calamine.length = 0
  worker.csv.length = 0
  worker.csvWorkbook = new Uint8Array([7, 7])
  worker.csvCommaDecimals = false
  worker.csvCutRows = 0
  worker.generated.length = 0
  reopen.refuse = false
  reopen.checked.length = 0
  worker.failOpen.clear()
  worker.planned = new Uint8Array([9, 9])
  worker.writes = 0
  worker.onPage.length = 0
  worker.tasks.length = 0
  worker.clients = worker.disposed = 0
  vi.mocked(repairPackage).mockClear()
})

describe('saving through the shell', () => {
  it("reads workbook properties from the engine's checked parts", async () => {
    // a workbook package whose core.xml names a title (docs/spec/document-info.md)
    const zip = new JSZip()
    zip.file(
      '_rels/.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
    )
    zip.file(
      'docProps/core.xml',
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Budget</dc:title></cp:coreProperties>',
    )
    zip.file(
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>',
    )
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    worker.planned = bytes
    const { bridge, onEdit } = await mount({ file: { ...book(), bytes } })
    const { readDocInfo } = await import('@gladoffice/ooxml-repair/doc-info')
    expect(await bridge.docInfo.read()).toEqual({ title: 'Budget' })
    expect(checkedEntries).toHaveBeenCalledWith(bytes, ['docProps/core.xml'])
    // no choice: the save is as before
    const plain = (await bridge.save()).bytes
    expect(readDocInfo(plain)).toEqual({ title: 'Budget' })
    onEdit.mockClear()
    const chosen = {
      title: 'Budget 2027',
      keywords: ['plan', 'q3'],
      authors: [{ name: 'Ann' }],
      company: 'Acme',
    }
    bridge.docInfo.choose(chosen)
    expect(onEdit).toHaveBeenCalledWith(1)
    expect(await bridge.docInfo.read()).toEqual(chosen)
    const saved = (await bridge.save()).bytes
    expect(readDocInfo(saved)).toEqual(chosen)
    bridge.dispose()
  })

  it('an ordinary workbook Save keeps the original file name', async () => {
    const { bridge } = await mount({ file: book('Template.xltx') })
    expect((await bridge.save()).name).toBe('Template.xltx')
    bridge.dispose()
  })

  it('a saved workbook gets the Office compatibility repair as its last step', async () => {
    const zip = new JSZip()
    zip.file(
      'xl/worksheets/sheet1.xml',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/><cols><col min="1" max="1" width="9"/></cols></worksheet>',
    )
    worker.planned = await zip.generateAsync({ type: 'uint8array' })
    const { bridge } = await mount()
    const saved = await JSZip.loadAsync((await bridge.save()).bytes)
    expect(await saved.file('xl/worksheets/sheet1.xml')!.async('string')).toContain(
      '<cols><col min="1" max="1" width="9"/></cols><sheetData/>',
    )
    bridge.dispose()
  })

  it('Save As and recovery repair a generated CSV workbook above the Office input limit', async () => {
    const { DEFAULT_ZIP_LIMITS } = await import('@gladoffice/zip-gate')
    const csv = new TextEncoder().encode('Name,Count\nTea,42')
    const { blankXlsxBuffer } = await vi.importActual<
      typeof import('@gladoffice/xlsx-gateway/glad/csv-import')
    >('@gladoffice/xlsx-gateway/glad/csv-import')
    const engine = await loadXlsxEngine()
    try {
      worker.csvWorkbook = engine.open_csv(
        csv,
        await blankXlsxBuffer('Data'),
        'Data.csv',
        'en',
      ).bytes
    } finally {
      engine.free()
    }
    const { bridge } = await mount({ file: { ...book('Data.csv'), bytes: csv }, unchanged: true })
    const before = DEFAULT_ZIP_LIMITS.maxPartBytes
    Object.assign(DEFAULT_ZIP_LIMITS, { maxPartBytes: 1 })
    try {
      await expect(repairPackage(worker.csvWorkbook, 'xlsx')).rejects.toThrow(/limit/)
      for (const options of [{ background: true }, { format: 'xlsx' }]) {
        const saved = await bridge.save(options)
        const out = await JSZip.loadAsync(saved.bytes)
        expect(saved.name).toBe('Data.xlsx')
        expect(await out.file('xl/worksheets/sheet1.xml')!.async('string')).toContain('<v>42</v>')
      }
    } finally {
      Object.assign(DEFAULT_ZIP_LIMITS, { maxPartBytes: before })
      bridge.dispose()
    }
  })

  it('every save checks its final workbook against a fresh open, recovery copies included', async () => {
    const { bridge } = await mount({
      file: { ...book('Data.csv'), bytes: new Uint8Array([1]) },
      unchanged: true,
    })
    for (const options of [{ background: true }, { format: 'xlsx' }]) {
      reopen.checked.length = 0
      const saved = await bridge.save(options)
      // the bytes checked are the ones returned, after every step that can change them
      expect(reopen.checked.at(-1)).toBe(saved.bytes)
    }
    reopen.refuse = true
    await expect(bridge.save({ background: true })).rejects.toThrow(/could not be opened again/)
    bridge.dispose()
  })

  it("a refused capture carries the editor's reason to the shell", async () => {
    const reason = "The saved workbook would exceed the browser's 256 MiB expanded limit."
    const { bridge } = await mount({ fails: reason })
    await expect(bridge.save({ background: true })).rejects.toThrow(reason)
    bridge.dispose()
  })

  it('a save the editor called off, its reason already shown, ends as cancelled', async () => {
    const { bridge } = await mount({ fails: null })
    await expect(bridge.save()).rejects.toMatchObject({
      name: 'AbortError',
      message: expect.stringMatching(/./),
    })
    bridge.dispose()
  })

  it("Document Properties reads a generated workbook's parts without the Office input limits", async () => {
    const { bridge } = await mount({ file: { ...book('Data.csv'), bytes: new Uint8Array([1]) } })
    worker.generated.length = 0
    await bridge.docInfo.read().catch(() => undefined)
    expect(worker.generated.length).toBeGreaterThan(0)
    expect(worker.generated.every(Boolean)).toBe(true)
    bridge.dispose()
  })

  it('a save opens no worker session unless it is the first phase of a split save', async () => {
    const { bridge, splitSave } = await mount()
    const before = worker.opened.length
    expect((await bridge.save()).bytes).toEqual(new Uint8Array([9, 9]))
    expect(worker.opened.length).toBe(before)
    splitSave()
    await bridge.save()
    expect(worker.opened.length).toBe(before + 1)
    // the split save's snapshot session is released afterwards
    await vi.waitFor(() => expect(worker.closed).toContain(worker.opened.at(-1)))
  })

  it('saving never marks the tab unsaved and writes no recovery copy of its own', async () => {
    const { bridge, onEdit, put } = await mount()
    await bridge.save()
    await bridge.save({ background: true })
    expect(onEdit).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
  })

  it('a background capture reaches the editor as a background save request', async () => {
    const { bridge, requests } = await mount()
    await bridge.save()
    await bridge.save({ background: true })
    expect(requests).toEqual([{ background: false }, { background: true }])
  })

  it('the save plan and the repair run in the engine worker', async () => {
    const { bridge } = await mount()
    await bridge.save()
    await bridge.save({ background: true })
    expect(worker.tasks.filter((task) => task !== 'digest' && task !== 'partCase')).toEqual([
      'planSave',
      'repair',
    ])
    expect(worker.writes).toBe(1)
    expect(repairPackage).toHaveBeenCalledTimes(1)
    expect(worker.onPage).toEqual([])
    bridge.dispose()
  })

  // the engine worker keeps the failed import() for its whole life, with the open workbooks in it
  it('a save whose code could not load in the engine worker is written in a worker of its own', async () => {
    const { bridge } = await mount()
    worker.unloaded.add('planSave').add('repair')
    onTestFinished(() => worker.unloaded.clear())
    const saved = await bridge.save()
    expect(saved.bytes).toEqual(worker.planned)
    expect(worker.disposed).toBe(2)
    expect(worker.closed).toEqual([])
    bridge.dispose()
  })

  it('each finished save step restarts the shell capture timeout', async () => {
    const { bridge } = await mount()
    const onProgress = vi.fn()
    await bridge.save({ onProgress })
    // started, then source read, plan built and archive written
    expect(onProgress).toHaveBeenCalledTimes(4)
  })

  it('a Save right after the recovery capture of the same edits writes and repairs once', async () => {
    const { bridge } = await mount()
    const recovery = await bridge.save({ background: true })
    const saved = await bridge.save()
    expect(worker.writes).toBe(1)
    expect(repairPackage).toHaveBeenCalledTimes(1)
    expect(saved.bytes).toEqual(recovery.bytes)
    // each capture hands out bytes of its own
    expect(saved.bytes).not.toBe(recovery.bytes)
    bridge.dispose()
  })

  it('an edit after the recovery capture is written again', async () => {
    const { bridge, edit } = await mount()
    await bridge.save({ background: true })
    edit()
    worker.planned = new Uint8Array([8, 8])
    expect((await bridge.save()).bytes).toEqual(new Uint8Array([8, 8]))
    expect(worker.writes).toBe(2)
    expect(repairPackage).toHaveBeenCalledTimes(2)
    bridge.dispose()
  })

  it('merge sources keep the open workbook’s Region', async () => {
    setRegionMark('region', 'DE')
    onTestFinished(() => {
      setRegionMark('region', undefined)
      useRegionFormats(undefined)
    })
    const { api } = await mount()
    setRegionMark('region', 'US')
    await api.selectWorkbooksForMerge()
    expect(regionFormats().shortDate).toBe('d.m.yyyy')
    await api.openWorkbookFilesForMerge([
      { name: 'Prices.csv', bytes: new TextEncoder().encode('Price;Date\n1,5;09.03.2016') },
    ])
    expect(worker.csv.at(-1)?.marks).toBe(',.')
  })

  it('a failing merge source closes the sessions already opened', async () => {
    const { api } = await mount()
    worker.failOpen.add('B.xlsx')
    const before = worker.opened.length
    await expect(api.selectWorkbooksForMerge()).rejects.toThrow('cannot open B.xlsx')
    const opened = worker.opened.slice(before)
    expect(opened).toHaveLength(1)
    expect(worker.closed).toEqual(opened)
    await expect(
      api.openWorkbookFilesForMerge([
        { name: 'A.xlsx', bytes: new Uint8Array([1]) },
        { name: 'B.xlsx', bytes: new Uint8Array([1]) },
      ]),
    ).rejects.toThrow('cannot open B.xlsx')
    expect(worker.closed).toEqual(worker.opened.slice(before))
  })

  it('a committed edit marks the tab unsaved', async () => {
    const { api, onEdit } = await mount()
    api.notifyPendingEdits('Data A1 one')
    api.notifyPendingEdits('Data A1 one')
    expect(onEdit.mock.calls).toEqual([[1], [2]])
  })

  it('an edit made while a save writes keeps the tab unsaved', async () => {
    // a capture holds the revision of the journal the renderer wrote (shell.md, Save state)
    const { bridge, api, onEdit, edit } = await mount()
    const { capture, next } = await editDuringSave({
      save: () => bridge.save(),
      edit: () => {
        edit()
        api.notifyPendingEdits('Data A1 one')
      },
      reported: () => onEdit.mock.lastCall?.[0] ?? 0,
      saved: (file) =>
        window.dispatchEvent(
          new CustomEvent('gladoffice-save-complete', { detail: { file, clean: false } }),
        ),
    })
    // the journal is written after the edit made while the capture was asked for
    expect([capture.rev, next.rev]).toEqual([2, 3])
    bridge.dispose()
  })

  it('a converted workbook still losing its values after its save timed out never answers the next save', async () => {
    const stripped: ((bytes: Uint8Array) => void)[] = []
    worker.strip = () => new Promise((done) => stripped.push(done))
    onTestFinished(() => void (worker.strip = undefined))
    const { bridge } = await mount({ file: book('Old.xls'), unchanged: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => void vi.useRealTimers())
    const timedOut = expect(bridge.save()).rejects.toThrow(/did not finish saving/)
    await vi.waitFor(() => expect(stripped).toHaveLength(1))
    vi.advanceTimersByTime(60_000)
    await timedOut
    vi.useRealTimers()
    const second = bridge.save()
    await vi.waitFor(() => expect(stripped).toHaveLength(2))
    stripped[0]!(new Uint8Array([1, 1]))
    await new Promise((done) => setTimeout(done))
    stripped[1]!(new Uint8Array([2, 2]))
    expect((await second).bytes).toEqual(new Uint8Array([2, 2]))
    bridge.dispose()
  })

  it('a save after one that timed out waits for the old run and never takes its bytes', async () => {
    const { bridge, api, edit } = await mount()
    const write = api.saveWorkbookEdits
    let release!: () => void
    const held = new Promise<void>((done) => (release = done))
    let writes = 0
    api.saveWorkbookEdits = async (request: unknown) => {
      const run = ++writes
      if (run === 1) await held
      worker.planned = new Uint8Array([run, run])
      return write(request)
    }
    api.notifyPendingEdits('Data A1 one')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => void vi.useRealTimers())
    const first = bridge.save()
    const timedOut = expect(first).rejects.toThrow(/did not finish saving/)
    await vi.waitFor(() => expect(writes).toBe(1))
    vi.advanceTimersByTime(60_000)
    await timedOut
    vi.useRealTimers()
    edit()
    api.notifyPendingEdits('Data A2 two')
    const second = bridge.save()
    release()
    expect(await second).toMatchObject({ bytes: new Uint8Array([2, 2]), rev: 2 })
    bridge.dispose()
  })
})

it('the tab is busy until a PDF is saved, also when it fails', async () => {
  const { bridge, api, onBusy, exportFile } = await mount()
  let fail = (_: Error) => {}
  vi.mocked(pagesToPdf).mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
  const exporting = api.exportPdf({ fileName: 'Book.pdf', html: '' })
  // the question about replaced fonts comes before the work
  await vi.waitFor(() => expect(onBusy.mock.calls).toEqual([['Rendering the PDF…']]))
  // the PDF code has loaded once the pages are asked for
  await vi.waitFor(() => expect(pagesToPdf).toHaveBeenCalled())
  fail(new Error('no fonts'))
  await expect(exporting).rejects.toThrow('no fonts')
  expect(onBusy).toHaveBeenLastCalledWith(null)
  vi.mocked(pagesToPdf).mockResolvedValueOnce({
    bytes: new Uint8Array([1]),
    substituted: [],
    pictureTexts: [],
    layer: '',
  })
  let save = (_: boolean) => {}
  exportFile.mockReturnValueOnce(new Promise((done) => (save = done)))
  const saving = api.exportPdf({ fileName: 'Book.pdf', html: '' })
  await vi.waitFor(() => expect(exportFile).toHaveBeenCalledOnce())
  expect(onBusy).toHaveBeenLastCalledWith('Rendering the PDF…')
  save(true)
  await expect(saving).resolves.toMatchObject({ canceled: false })
  expect(onBusy).toHaveBeenLastCalledWith(null)
  bridge.dispose()
})

describe('the office converter', () => {
  beforeEach(() => setModuleLang('en'))

  it('xls opens through the converter as itself with its progress', async () => {
    const container = document.createElement('div')
    const onOpeningProgress = vi.fn()
    const seen: string[] = []
    const converter = fakeConverter({
      run: async (options) => {
        options?.onProgress?.('download', 0.42)
        seen.push(container.querySelector('[role="status"]')!.textContent!)
        options?.onProgress?.('convert')
        seen.push(container.querySelector('[role="status"] p')!.textContent!)
      },
    })
    const onOpenedAsCopy = vi.fn()
    const { bridge } = await mount({
      file: book('Old.xls'),
      converter,
      container,
      onOpeningProgress,
      onOpenedAsCopy,
    })
    expect(onOpenedAsCopy).not.toHaveBeenCalled()
    expect(converter.convert).toHaveBeenCalledWith(
      new Uint8Array([1, 2, 3]),
      'xls',
      'xlsx',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
    expect(seen[0]).toMatch(/Downloading the spreadsheet converter… 42\s?%/)
    expect(seen[0]).toContain('Cancel')
    expect(seen[1]).toBe('Converting the workbook…')
    expect(onOpeningProgress.mock.calls).toEqual([[true], [false]])
    expect(container.querySelector('[role="status"]')).toBeNull()
    expect(worker.calamine).toEqual([])
    // the workbook is the file itself, holding the converter's xlsx
    expect(worker.files[0]!.name).toBe('Old.xls')
    expect(text(worker.files[0]!.bytes)).toBe('xls>xlsx')
    expect(bridge.saveFormats().map((format) => format.id)).toEqual([
      'xlsx',
      'gladsheet',
      'gladsheet_folder',
      'json',
      'csv',
      'tsv',
      'xls',
      'ods',
    ])
    // Save writes it back as xls, in place
    const saved = await bridge.save()
    expect(saved).toMatchObject({ id: 'Old.xls', name: 'Old.xls' })
    expect(saved.mimeType).toBe('application/vnd.ms-excel')
    expect(text(saved.bytes)).toBe('xlsx>xls')
  })

  it('an xls the converter cannot write back opens as a new xlsx copy', async () => {
    const { bridge } = await mount({
      file: book('Old.xls'),
      converter: fakeConverter({ writes: [] }),
    })
    expect(worker.calamine).toEqual([])
    expect(worker.files[0]!.name).toBe('Old.xlsx')
    expect(text(worker.files[0]!.bytes)).toBe('xls>xlsx')
    const saved = await bridge.save()
    expect(saved.name).toBe('Old.xlsx')
    expect(saved.id).not.toBe('Old.xls')
    expect(bridge.saveFormats().map((format) => format.id)).toEqual([
      'xlsx',
      'gladsheet',
      'gladsheet_folder',
      'json',
      'csv',
      'tsv',
    ])
  })

  it('a cancelled conversion fails the opening in the interface language', async () => {
    const container = document.createElement('div')
    const onOpeningProgress = vi.fn()
    const converter = fakeConverter({
      run: (options) =>
        new Promise((_resolve, reject) => {
          options!.signal!.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          )
          queueMicrotask(() => container.querySelector('button')!.click())
        }),
    })
    await expect(
      mount({ file: book('Old.ods'), converter, container, onOpeningProgress }),
    ).rejects.toThrow('The workbook conversion was cancelled.')
    expect(onOpeningProgress.mock.calls).toEqual([[true], [false]])
    expect(container.querySelector('[role="status"]')).toBeNull()
    expect(worker.files).toEqual([])
  })

  it('without the converter xls opens through calamine as a new copy', async () => {
    for (const name of ['Old.xls', 'Old.ods']) {
      worker.files.length = 0
      worker.calamine.length = 0
      const { bridge } = await mount({ file: book(name), converter: noConverter() })
      expect(worker.calamine).toEqual([new Uint8Array([1, 2, 3])])
      expect(worker.files[0]).toEqual({ name: 'Old.xlsx', bytes: new Uint8Array([5, 5]) })
      // a new copy, saved only as xlsx
      const saved = await bridge.save()
      expect(saved.name).toBe('Old.xlsx')
      expect(saved.id).not.toBe(name)
      expect(bridge.saveFormats().map((format) => format.id)).toEqual([
        'xlsx',
        'gladsheet',
        'gladsheet_folder',
        'json',
        'csv',
        'tsv',
      ])
      bridge.dispose()
    }
  })

  it('csv and tsv open through the engine text import and reopen from their text', async () => {
    const csv = { ...book('Data [2026].csv'), bytes: new TextEncoder().encode('a;b\n1;2\n') }
    worker.csvCutRows = 3
    const { bridge, metadata } = await mount({ file: csv })
    // the engine builds the sheet from the text on the blank package
    expect(worker.csv).toEqual([
      {
        text: 'a;b\n1;2\n',
        skeleton: new Uint8Array([1]),
        name: 'Data [2026].csv',
        delimiter: undefined,
        marks: '.,',
      },
    ])
    expect(worker.files).toEqual([])
    expect(metadata.truncatedRows).toBe(3)
    expect(metadata.truncatedColumns).toBeUndefined()
    bridge.dispose()
    const tsv = { ...book('Genes.tsv'), bytes: new TextEncoder().encode('a\tb\n') }
    const second = await mount({ file: tsv })
    expect(worker.csv.at(-1)).toMatchObject({ name: 'Genes.tsv', delimiter: '\t' })
    // crash recovery reopens from the text: the package's sheet may exceed the part limit
    const id = tsv.id
    const opens = worker.csv.length
    expect(await second.api.reopenWorkbook(id)).not.toBeNull()
    expect(worker.csv.length).toBe(opens + 1)
    expect(worker.files).toEqual([])
  })

  // spreadsheet.md, CSV delimiter
  it('a reopen after an edit asks first', async () => {
    const csv = { ...book('Prices.csv'), bytes: new TextEncoder().encode('1,5\n2,25\n') }
    const { api, metadata, confirm } = await mount({ file: csv })
    // an unedited tab reopens at once, split where asked
    const reopened = await api.reopenText({ delimiter: ',' })
    expect(confirm).not.toHaveBeenCalled()
    expect(worker.csv.at(-1)).toMatchObject({ name: 'Prices.csv', delimiter: ',' })
    expect(reopened.sessionId).not.toBe(metadata.sessionId)
    // after an edit it asks; No keeps the tab as it is
    api.notifyPendingEdits('Data A1 one')
    const opens = worker.csv.length
    expect(await api.reopenText({ delimiter: ';' })).toBeNull()
    expect(confirm).toHaveBeenCalledOnce()
    expect(worker.csv.length).toBe(opens)
    confirm.mockResolvedValueOnce(true)
    expect(await api.reopenText({ delimiter: undefined })).not.toBeNull()
    expect(worker.csv.at(-1)).toMatchObject({ delimiter: undefined })
    // a workbook that did not open from text has nothing to reopen
    const xlsx = await mount()
    expect(await xlsx.api.reopenText({ delimiter: ',' })).toBeNull()
  })

  it('a reopen that discards the edits leaves the tab saved', async () => {
    const csv = { ...book('Prices.csv'), bytes: new TextEncoder().encode('1,5\n2,25\n') }
    const { api, bridge, confirm, onReverted } = await mount({ file: csv })
    // Document properties chosen are an edit its question asks about
    bridge.docInfo!.choose({})
    expect(await api.reopenText({ delimiter: ';' })).toBeNull()
    expect(confirm).toHaveBeenCalledOnce()
    confirm.mockResolvedValueOnce(true)
    await api.reopenText({ delimiter: ';' })
    expect(onReverted).toHaveBeenCalledOnce()
    // after a save the file holds the edits, so a reopen leaves the tab unsaved
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-complete', {
        detail: { file: { ...csv, bytes: undefined } },
      }),
    )
    api.notifyPendingEdits('Data A1 one')
    confirm.mockResolvedValueOnce(true)
    await api.reopenText({ delimiter: ',' })
    expect(onReverted).toHaveBeenCalledOnce()
  })

  // spreadsheet.md, CSV decimal separator
  it('a reopen with comma decimals reads them, and only Automatic offers them', async () => {
    worker.csvCommaDecimals = true
    const csv = { ...book('Prices.csv'), bytes: new TextEncoder().encode('1,5;2,25\n') }
    const { api, metadata } = await mount({ file: csv })
    expect(metadata).toMatchObject({ textDelimiter: ';', commaDecimals: true })
    const reopened = await api.reopenText({ delimiter: ';', decimal: ',' })
    expect(worker.csv.at(-1)).toMatchObject({ delimiter: ';', marks: ',.' })
    expect(reopened.commaDecimals).toBeUndefined()
    // Reopen as… starts at it (spreadsheet.md, CSV decimal separator)
    expect(reopened.textDecimal).toBe(',')
    // a delimiter chosen later keeps the decimal
    const later = await api.reopenText({ delimiter: ',' })
    expect(worker.csv.at(-1)).toMatchObject({ delimiter: ',', marks: ',.' })
    expect(later.textDecimal).toBe(',')
  })

  it('a CSV reaches the engine worker as its raw bytes and the page decodes nothing', async () => {
    const bytes = new Uint8Array(Buffer.from('b3c7cad02cc8cbbfda0ab1b1bea92c33370a', 'hex'))
    setModuleLang('zh')
    const { bridge, metadata } = await mount({ file: { ...book('Places.csv'), bytes } })
    expect(worker.tasks).toEqual(['openText'])
    expect(worker.csv.at(-1)?.text).toBe('城市,人口\n北京,37\n')
    expect(worker.onPage).toEqual([])
    // the package's hash comes from the worker
    expect(metadata.sha256).toMatch(/^[0-9a-f]{64}$/)
    bridge.dispose()
  })

  it('CSV opening uses the current UI language to break charset ties', async () => {
    for (const [lang, hex, expected] of [
      ['ja', '93738e732c906c8cfb0a938c8b9e2c33370a', '都市,人口\n東京,37\n'],
      ['zh', 'b3c7cad02cc8cbbfda0ab1b1bea92c33370a', '城市,人口\n北京,37\n'],
      ['zh-TW', 'b8eaaec62ca448a4660abb4fa55f2c33370a', '資料,人口\n臺北,37\n'],
    ] as const) {
      setModuleLang(lang)
      const { bridge } = await mount({
        file: { ...book('Places.csv'), bytes: new Uint8Array(Buffer.from(hex, 'hex')) },
      })
      expect(worker.csv.at(-1)?.text).toBe(expected)
      bridge.dispose()
    }
  })

  it('CSV opening keeps Unicode and stronger charset matches across UI languages', async () => {
    setModuleLang('ja')
    for (const bytes of [
      new TextEncoder().encode('城市,人口\n北京,37\n'),
      new Uint8Array(Buffer.from('\uFEFF城市,人口\n北京,37\n', 'utf16le')),
      new Uint8Array(Buffer.from('b3c7cad02cc8cbbfda0ab1b1bea92c33370a', 'hex')),
    ]) {
      const { bridge } = await mount({ file: { ...book('Places.csv'), bytes } })
      expect(worker.csv.at(-1)?.text).toBe('城市,人口\n北京,37\n')
      bridge.dispose()
    }
  })

  it('a Numbers workbook opens through the converter as a new xlsx copy', async () => {
    const converter = fakeConverter()
    const { bridge } = await mount({ file: book('Budget.numbers'), converter })
    expect(converter.convert).toHaveBeenCalledWith(
      new Uint8Array([1, 2, 3]),
      'numbers',
      'xlsx',
      expect.anything(),
    )
    expect(worker.calamine).toEqual([])
    expect(worker.files[0]!.name).toBe('Budget.xlsx')
    expect(text(worker.files[0]!.bytes)).toBe('numbers>xlsx')
    // never written back as Numbers: a new file, saved as xlsx
    const saved = await bridge.save()
    expect(saved.name).toBe('Budget.xlsx')
    expect(saved.id).not.toBe('Budget.numbers')
    expect(bridge.saveFormats().map((format) => format.id)).not.toContain('numbers')
  })

  it('without the converter a Numbers workbook fails to open with its message', async () => {
    await expect(
      mount({ file: book('Budget.numbers'), converter: noConverter() }),
    ).rejects.toBeInstanceOf(Unavailable)
    expect(worker.calamine).toEqual([])
    expect(worker.files).toEqual([])
  })

  it('xlsb never goes through the converter', async () => {
    const converter = fakeConverter()
    const onOpenedAsCopy = vi.fn()
    await mount({ file: book('Old.xlsb'), converter, onOpenedAsCopy })
    expect(converter.convert).not.toHaveBeenCalled()
    expect(worker.calamine).toHaveLength(1)
    expect(worker.files[0]!.name).toBe('Old.xlsx')
    // the .xlsb is not the tab's own file (shell.md, Save as type)
    expect(onOpenedAsCopy).toHaveBeenCalledOnce()
  })

  it('Save as type lists xls and ods only when the converter can write them', async () => {
    const ids = async (converter: Converter) =>
      (await mount({ converter })).bridge.saveFormats().map((format) => format.id)
    const glad = ['gladsheet', 'gladsheet_folder']
    expect(await ids(fakeConverter())).toEqual([
      'xlsx',
      ...glad,
      'json',
      'csv',
      'tsv',
      'xls',
      'ods',
    ])
    expect(await ids(fakeConverter({ writes: ['ods'] }))).toEqual([
      'xlsx',
      ...glad,
      'json',
      'csv',
      'tsv',
      'ods',
    ])
    expect(await ids(noConverter())).toEqual(['xlsx', ...glad, 'json', 'csv', 'tsv'])
    const [, , , json, csv, tsv, xls] = (
      await mount({ converter: fakeConverter() })
    ).bridge.saveFormats()
    // the text types name what they lose in the chooser; Save still asks before writing,
    // and the workbook keeps its sheets: they are written as copies (shell.md, Save as type)
    for (const [entry, mimeType] of [
      [json, 'application/json'],
      [csv, 'text/csv'],
      [tsv, 'text/tab-separated-values'],
    ] as const)
      expect(entry).toEqual({
        id: entry!.id,
        extensions: [entry!.id],
        mimeType,
        notice: 'lossy',
        export: true,
      })
    expect(xls).toEqual({
      id: 'xls',
      extensions: ['xls'],
      mimeType: 'application/vnd.ms-excel',
      notice: 'converter',
    })
  })

  it('the text types are copies unless they are the workbook’s own format', async () => {
    const copies = async (file = book()) =>
      (await mount({ file, converter: fakeConverter() })).bridge
        .saveFormats()
        .filter((format) => format.export)
        .map((format) => format.id)
    const textFile = (name: string, content: string) => ({
      ...book(name),
      bytes: new TextEncoder().encode(content),
    })
    expect(await copies()).toEqual(['json', 'csv', 'tsv'])
    // a CSV saves as itself in place; the other text types are copies of it
    expect(await copies(textFile('Data.csv', 'a,b\n1,2\n'))).toEqual(['json', 'tsv'])
    expect(await copies(textFile('People.json', '[{"a":1}]'))).toEqual(['csv', 'tsv'])
  })

  it('the first format is the workbook’s own', async () => {
    const { bridge } = await mount({ file: book('Macros.xlsm'), converter: fakeConverter() })
    expect(bridge.saveFormats()[0]).toEqual({
      id: 'xlsm',
      extensions: ['xlsm'],
      mimeType: 'application/vnd.ms-excel.sheet.macroEnabled.12',
    })
  })

  it('Save As ods checks the converted bytes', async () => {
    const { bridge } = await mount({ converter: fakeConverter() })
    const saved = await bridge.save({ format: 'ods' })
    // the converter's own output is what a fresh open would read
    expect(text(saved.bytes)).toBe('xlsx>ods')
    expect(reopen.checked.at(-1)).toBe(saved.bytes)
    reopen.refuse = true
    await expect(bridge.save({ format: 'ods' })).rejects.toThrow(/could not be opened again/)
    bridge.dispose()
  })

  it('saving as xls converts the workbook and later saves keep xls', async () => {
    const converter = fakeConverter({
      run: async (options) => options?.onProgress?.('start'),
    })
    const { bridge } = await mount({ converter })
    const onProgress = vi.fn()
    const saved = await bridge.save({ format: 'xls', onProgress })
    expect(converter.convert).toHaveBeenLastCalledWith(
      new Uint8Array([9, 9]),
      'xlsx',
      'xls',
      expect.anything(),
    )
    expect(saved).toMatchObject({ name: 'Book.xls', mimeType: 'application/vnd.ms-excel' })
    expect(text(saved.bytes)).toBe('xlsx>xls')
    // started, three save steps, then the converter's step
    expect(onProgress).toHaveBeenCalledTimes(5)
    // the shell wrote it: the workbook is now Book.xls
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-complete', { detail: { file: { ...saved, id: 'saved' } } }),
    )
    expect(text((await bridge.save()).bytes)).toBe('xlsx>xls')
    expect((await bridge.save({ background: true })).name).toBe('Book.xls')
    expect(converter.convert).toHaveBeenCalledTimes(3)
    // and Save As back to xlsx writes the engine's bytes again
    const back = await bridge.save({ format: 'xlsx' })
    expect(back).toMatchObject({
      name: 'Book.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    expect(back.bytes).toEqual(new Uint8Array([9, 9]))
    expect(converter.convert).toHaveBeenCalledTimes(3)
  })

  it('an opened ods saved as xlsx keeps saving xlsx', async () => {
    const converter = fakeConverter()
    const { bridge } = await mount({ file: book('Old.ods'), converter })
    const asXlsx = await bridge.save({ format: 'xlsx' })
    expect(asXlsx).toMatchObject({
      id: 'Old.ods',
      name: 'Old.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    expect(asXlsx.bytes).toEqual(new Uint8Array([9, 9]))
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-complete', { detail: { file: { ...asXlsx, id: 'saved' } } }),
    )
    const next = await bridge.save()
    expect(next).toMatchObject({
      id: 'saved',
      name: 'Old.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    expect(next.bytes).toEqual(new Uint8Array([9, 9]))
    // only the opening went through the converter
    expect(converter.convert).toHaveBeenCalledTimes(1)
  })

  it('an xls whose converter cannot download says so and never opens as bare values', async () => {
    const converter = fakeConverter({
      run: () => Promise.reject(new ConvertRefusedError('converterOffline')),
    })
    await expect(mount({ file: book('Old.xls'), converter })).rejects.toThrow(
      /Connect to the internet once/,
    )
    expect(worker.calamine).toEqual([])
  })

  it('a recovery capture of an xls is an xls that reopens as itself', async () => {
    // a round trip that keeps the bytes: the converter writes them behind a marker
    const convert = vi.fn(async (bytes: Uint8Array, from: string, to: string) => {
      if (from === 'xlsx')
        return {
          bytes: new Uint8Array([...new TextEncoder().encode(`${to}:`), ...bytes]),
          format: to,
        }
      expect(text(bytes.subarray(0, from.length + 1))).toBe(`${from}:`)
      return { bytes: bytes.slice(from.length + 1), format: to }
    })
    const converter = {
      convert,
      available: vi.fn(async () => true),
      ConverterUnavailableError: Unavailable,
    } as unknown as Converter
    const original = { ...book('Old.xls'), bytes: new TextEncoder().encode('xls:old') }
    const container = document.createElement('div')
    const first = await mount({ file: original, converter, container })
    let shown = false
    convert.mockImplementationOnce(async (bytes: Uint8Array, _from: string, to: string) => {
      shown = !!container.querySelector('[role="status"]')
      return {
        bytes: new Uint8Array([...new TextEncoder().encode(`${to}:`), ...bytes]),
        format: to,
      }
    })
    // the editor's edited workbook is [9, 9]
    const recovery = await first.bridge.save({ background: true })
    expect(shown).toBe(false)
    expect(recovery).toMatchObject({
      id: 'Old.xls',
      name: 'Old.xls',
      mimeType: 'application/vnd.ms-excel',
    })
    expect([...recovery.bytes]).toEqual([...new TextEncoder().encode('xls:'), 9, 9])
    first.bridge.dispose()
    // the shell restores the tab from the copy: the workbook opens as the file itself
    worker.files.length = 0
    const again = await mount({ file: recovery, converter })
    expect(worker.files[0]).toEqual({ name: 'Old.xls', bytes: new Uint8Array([9, 9]) })
    expect(await again.bridge.save()).toMatchObject({ id: 'Old.xls', name: 'Old.xls' })
  })
})

describe('delimited saves', () => {
  function delimited(loss = false, choice: 'keep' | 'xlsx' | 'cancel' = 'keep') {
    return {
      prepare: vi.fn(async () => loss),
      choose: vi.fn(async () => choice),
      request: vi.fn((format: 'csv' | 'tsv') => ({
        fileName: `Data.${format}`,
        content: format === 'csv' ? 'edited,value\r\n' : 'edited\tvalue\r\n',
      })),
    }
  }

  it('CSV and TSV saves keep their identity and use the text exporter', async () => {
    for (const format of ['csv', 'tsv'] as const) {
      const source = {
        ...book(`Data.${format.toUpperCase()}`),
        bytes: new TextEncoder().encode('old'),
      }
      const hooks = delimited()
      const { bridge, metadata, requests } = await mount({ file: source, delimited: hooks })
      expect(metadata.name).toBe(source.name)
      const saved = await bridge.save()
      expect(saved.id).toBe(source.id)
      expect(saved.name).toBe(source.name)
      expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(saved.bytes)).toBe(
        hooks.request.mock.results[0]!.value.content,
      )
      // with the file's own text, which the cells nobody edited keep (csv-source.ts)
      expect(hooks.request).toHaveBeenCalledWith(format, 'old')
      expect(hooks.choose).not.toHaveBeenCalled()
      expect(requests).toEqual([])
      expect(bridge.saveFormats().map((entry) => entry.id)).toEqual([
        format,
        'xlsx',
        'gladsheet',
        'gladsheet_folder',
        'json',
        format === 'csv' ? 'tsv' : 'csv',
      ])
      bridge.dispose()
    }
  })

  it('a saved CSV keeps its encoding and byte-order mark, and says when it cannot', async () => {
    const chinese = '姓名,城市\n张三,北京市海淀区\n李四,上海市浦东新区\n'
    for (const [encoding, bom, was] of [
      ['utf-8', true, 'a,b\n'],
      ['utf-8', false, 'a,é\n'],
      ['utf-16le', true, 'a\tb\n'],
      ['utf-16be', true, 'a;b\n'],
      ['gb18030', false, chinese],
      ['windows-1252', false, 'Stadt;Straße\nKöln;Große Straße\nMünchen;Türkenstraße\n'],
    ] as const) {
      const file = { ...book('Data.csv'), bytes: encodeText(was, encoding, bom)! }
      let content = `${was}é1\n`
      const request = vi.fn(async (format: string) => ({ fileName: `Data.${format}`, content }))
      const { bridge } = await mount({ file, delimited: { ...delimited(), request } })
      for (const agent of [false, true]) {
        const saved = await bridge.save({ agent })
        expect([...saved.bytes], encoding).toEqual([...encodeText(content, encoding, bom)!])
        expect(saved.notices).toBeUndefined()
      }
      // another format, or a character the encoding has not: the UTF-8 that Excel knows
      expect((await bridge.save({ format: 'tsv' })).bytes.slice(0, 3)).toEqual(
        new Uint8Array([239, 187, 191]),
      )
      if (encoding === 'windows-1252') {
        content = '東京;1\n'
        const saved = await bridge.save()
        expect(saved.bytes).toEqual(encodeText(content, 'utf-8', true))
        expect(saved.notices).toEqual([
          'Saved as UTF-8, as some characters do not exist in Western (Windows-1252).',
        ])
      }
      bridge.dispose()
    }
  })

  it('a CSV of plain ASCII gets a byte-order mark with its first other character', async () => {
    const file = { ...book('Data.csv'), bytes: encodeText('a,b\n', 'utf-8', false) }
    let content = 'a,c\n'
    const request = vi.fn(async () => ({ fileName: 'Data.csv', content }))
    const { bridge } = await mount({ file, delimited: { ...delimited(), request } })
    expect((await bridge.save()).bytes).toEqual(encodeText(content, 'utf-8', false))
    content = 'a,é\n'
    const saved = await bridge.save()
    expect(saved.bytes).toEqual(encodeText(content, 'utf-8', true))
    expect(saved.notices).toBeUndefined()
    bridge.dispose()
  })

  it('a CSV restored from its workbook recovery copy saves as the CSV the shell names, then keeps it', async () => {
    // the shell names the tab's own format on a plain Save (docs/spec/shell.md, Restore)
    const hooks = delimited()
    const { bridge } = await mount({ file: book('Data.xlsx'), delimited: hooks })
    const saved = await bridge.save({ format: 'csv' })
    expect([saved.name, text(saved.bytes)]).toEqual([
      'Data.csv',
      hooks.request.mock.results[0]!.value.content,
    ])
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-complete', { detail: { file: saved, clean: true } }),
    )
    expect((await bridge.save()).name).toBe('Data.csv')
    expect(hooks.request).toHaveBeenCalledTimes(2)
    bridge.dispose()
  })

  it('an edit made while a CSV save writes keeps the tab unsaved', async () => {
    // the text is requested after the loss check: its revision is read just before
    const hooks = delimited()
    const { bridge, api, onEdit } = await mount({ file: book('Data.csv'), delimited: hooks })
    const { capture } = await editDuringSave({
      save: () => bridge.save(),
      edit: () => api.notifyPendingEdits('Data A1 one'),
      reported: () => onEdit.mock.lastCall?.[0] ?? 0,
      saved: (file) =>
        window.dispatchEvent(
          new CustomEvent('gladoffice-save-complete', { detail: { file, clean: false } }),
        ),
    })
    expect(capture.name).toBe('Data.csv')
    bridge.dispose()
  })

  it('choosing xlsx captures a workbook and cancelling writes nothing', async () => {
    const hooks = delimited(true, 'xlsx')
    const { bridge } = await mount({ file: book('Data.csv'), delimited: hooks })
    expect(await bridge.save()).toMatchObject({ name: 'Data.xlsx', saveAsFormat: 'xlsx' })
    expect(hooks.request).not.toHaveBeenCalled()
    expect(hooks.choose).toHaveBeenCalledWith('csv')
    hooks.choose.mockResolvedValueOnce('cancel')
    await expect(bridge.save()).rejects.toMatchObject({ name: 'AbortError' })
    hooks.choose.mockResolvedValueOnce('keep')
    expect((await bridge.save()).name).toBe('Data.csv')
    bridge.dispose()
  })

  it('the question of a CSV save may stay open for as long as the person likes', async () => {
    let answer = (_: 'keep') => {}
    const choose = vi.fn(() => new Promise<'keep'>((resolve) => (answer = resolve)))
    const { bridge } = await mount({
      file: book('Data.xlsx'),
      delimited: { ...delimited(true), choose },
    })
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    onTestFinished(() => void vi.useRealTimers())
    const onProgress = vi.fn()
    const saving = bridge.save({ format: 'csv', onProgress })
    await vi.waitFor(() => expect(choose).toHaveBeenCalled())
    vi.advanceTimersByTime(300_000)
    // the shell gives up after two minutes without a word (save.ts, armCaptureTimeout)
    expect(onProgress.mock.calls.length).toBeGreaterThan(5)
    answer('keep')
    expect((await saving).name).toBe('Data.csv')
    bridge.dispose()
  })

  it('Save As CSV with agent asks nothing', async () => {
    const order: string[] = []
    const hooks = {
      ...delimited(true, 'cancel'),
      // an agent's save waits for the full load first
      fullLoad: vi.fn(async () => void order.push('full load')),
    }
    hooks.request.mockImplementation((format: 'csv' | 'tsv') => {
      order.push(`request ${format}`)
      return { fileName: `Data.${format}`, content: 'a,b\r\n' }
    })
    const { bridge } = await mount({ file: book('Data.xlsx'), delimited: hooks })
    for (const format of ['csv', 'tsv'] as const) {
      const saved = await bridge.save({ format, agent: true })
      expect(saved.name).toBe(`Data.${format}`)
      expect(hooks.request).toHaveBeenLastCalledWith(format)
    }
    expect(hooks.choose).not.toHaveBeenCalled()
    expect(order).toEqual(['full load', 'request csv', 'full load', 'request tsv'])
    // a user's Save As starts no full load
    await bridge.save({ format: 'csv' }).catch(() => {})
    expect(hooks.fullLoad).toHaveBeenCalledTimes(2)
    bridge.dispose()
  })

  it('Save As CSV while the workbook is still opening answers not ready', async () => {
    // before the controller connects, its idle actions answer nothing; once it has
    // connected but the sheet has not started, the text request is null
    const hooks = {
      prepare: vi.fn(async () => undefined as unknown as boolean),
      choose: vi.fn(async () => 'keep' as const),
      request: vi.fn(() => null),
      fullLoad: vi.fn(async () => {}),
    }
    const { bridge } = await mount({ file: book('Data.xlsx'), delimited: hooks })
    for (const agent of [true, false])
      await expect(bridge.save({ format: 'csv', agent })).rejects.toMatchObject({
        name: 'EditorNotReadyError',
      })
    // the sheet is there: the same save goes through
    hooks.request.mockReturnValue({ fileName: 'Data.csv', content: 'a,b\r\n' } as never)
    expect((await bridge.save({ format: 'csv', agent: true })).name).toBe('Data.csv')
    bridge.dispose()
  })

  it('delimited recovery captures preserve workbook features as xlsx', async () => {
    const hooks = delimited(true)
    const { bridge } = await mount({ file: book('Data.tsv'), delimited: hooks })
    const recovery = await bridge.save({ background: true })
    expect(recovery.name).toBe('Data.xlsx')
    expect(recovery.bytes).toEqual(new Uint8Array([9, 9]))
    expect(hooks.choose).not.toHaveBeenCalled()
    expect(hooks.request).not.toHaveBeenCalled()
    expect((await bridge.save({ format: 'xlsx' })).name).toBe('Data.xlsx')
    bridge.dispose()
  })
  it('a JSON list opens through the CSV import and saves back as JSON', async () => {
    const source = {
      ...book('People.json'),
      bytes: new TextEncoder().encode('[{"name":"Ada","born":1815},{"name":"Grace"}]'),
    }
    const hooks = {
      ...delimited(),
      request: vi.fn(async () => ({ fileName: 'People.json', content: '[]\n' })),
    }
    const { bridge, metadata } = await mount({ file: source, delimited: hooks })
    expect(metadata.name).toBe('People.json')
    expect(worker.csv.at(-1)).toMatchObject({
      text: 'name,born\r\nAda,1815\r\nGrace,\r\n',
      name: 'People.json',
      delimiter: ',',
    })
    expect(bridge.saveFormats().map((entry) => entry.id)).toEqual([
      'json',
      'xlsx',
      'gladsheet',
      'gladsheet_folder',
      'csv',
      'tsv',
    ])
    const saved = await bridge.save()
    // the opened JSON, whose values the cells nobody edited keep (sheetRecordsJson)
    expect(hooks.request).toHaveBeenCalledWith(
      'json',
      '[{"name":"Ada","born":1815},{"name":"Grace"}]',
    )
    expect(saved).toMatchObject({
      id: source.id,
      name: 'People.json',
      mimeType: 'application/json',
    })
    // JSON has no byte-order mark
    expect(text(saved.bytes)).toBe('[]\n')
    bridge.dispose()
  })

  it('a JSON file with more in it than its table is never saved over unasked', async () => {
    const json = (text: string) => ({
      ...book('Page.json'),
      bytes: new TextEncoder().encode(text),
    })
    const hooks = {
      ...delimited(),
      request: vi.fn(async () => ({ fileName: 'Page.json', content: '[{"id":1}]\n' })),
    }
    const toast = vi.fn<(toast: ToastData) => void>()
    setToastEmitter(toast)
    onTestFinished(() => setToastEmitter(null))
    const whole = await mount({ file: json('[{"id":1}]'), delimited: hooks })
    expect(whole.onSaveAsFirst).not.toHaveBeenCalled()
    whole.bridge.dispose()
    const file = json('{"version":3,"items":[{"id":1}]}')
    const { bridge, onSaveAsFirst } = await mount({ file, delimited: hooks })
    expect(onSaveAsFirst).toHaveBeenCalledOnce()
    // an outside agent's bytes for the file itself are refused, a chosen format's are not
    await expect(bridge.save({ agent: true, copy: true })).rejects.toThrow('holds more than')
    const copy = await bridge.save({ agent: true, copy: true, format: 'json' })
    expect(text(copy.bytes)).toBe('[{"id":1}]\n')
    // the shell's own save asks where, so the editor writes
    await expect(bridge.save({ agent: true })).resolves.toMatchObject({ name: 'Page.json' })
    // a format somebody chose needs no reason; a plain Save does, also once the shell names the
    // tab's own format
    await bridge.save({ format: 'json' })
    expect(toast).not.toHaveBeenCalled()
    await bridge.save()
    await bridge.save({ format: 'json', ownFormat: true })
    expect(toast.mock.calls.map(([shown]) => shown.text)).toEqual([
      'This file holds more than the sheet shows, so Save asks for a new file.',
      'This file holds more than the sheet shows, so Save asks for a new file.',
    ])
    // the file it was saved to holds the table alone
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-complete', { detail: { file: { ...copy } } }),
    )
    await expect(bridge.save({ agent: true, copy: true })).resolves.toBeDefined()
    await bridge.save()
    expect(toast).toHaveBeenCalledTimes(2)
    bridge.dispose()
  })

  it('a CSV with more rows than a sheet holds is never saved over unasked', async () => {
    const whole = await mount({ file: book('Data.csv'), delimited: delimited() })
    expect(whole.onSaveAsFirst).not.toHaveBeenCalled()
    whole.bridge.dispose()
    worker.csvCutRows = 3
    const hooks = delimited()
    const { bridge, onSaveAsFirst } = await mount({ file: book('Data.csv'), delimited: hooks })
    expect(onSaveAsFirst).toHaveBeenCalledOnce()
    await expect(bridge.save({ agent: true, copy: true })).rejects.toThrow('format "csv"')
    // the table goes to the file the shell asks for, without a second read of the long text
    await expect(bridge.save()).resolves.toMatchObject({ name: 'Data.csv' })
    expect(hooks.request).toHaveBeenCalledWith('csv')
    bridge.dispose()
  })

  it('a CSV with bytes that are no text says so and is never saved over unasked', async () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('a,b\n1,?\n')])
    const file = { ...book('Data.csv'), bytes }
    const whole = await mount({ file, delimited: delimited() })
    expect(whole.metadata.invalidBytes).toBeUndefined()
    expect(whole.onSaveAsFirst).not.toHaveBeenCalled()
    whole.bridge.dispose()
    bytes[bytes.indexOf(0x3f)] = 0xff
    const { bridge, metadata, onSaveAsFirst } = await mount({ file, delimited: delimited() })
    expect(metadata.invalidBytes).toBe('UTF-8')
    expect(onSaveAsFirst).toHaveBeenCalledOnce()
    await expect(bridge.save({ agent: true, copy: true })).rejects.toThrow('format "csv"')
    await expect(bridge.save()).resolves.toMatchObject({ name: 'Data.csv' })
    bridge.dispose()
  })

  it('a workbook saves as CSV and TSV through Save As, asking first what the format loses', async () => {
    for (const format of ['csv', 'tsv'] as const) {
      const hooks = delimited(true)
      const { bridge } = await mount({ delimited: hooks })
      const saved = await bridge.save({ format })
      expect(hooks.choose).toHaveBeenCalledWith(format)
      expect(hooks.request).toHaveBeenCalledWith(format)
      expect(saved).toMatchObject({ name: `Book.${format}` })
      expect([...saved.bytes.slice(0, 3)]).toEqual([239, 187, 191])
      expect(text(saved.bytes)).toBe(hooks.request.mock.results[0]!.value.content)
      bridge.dispose()
    }
  })

  it('a workbook saves as JSON through Save As; JSON that is not a table fails to open', async () => {
    const hooks = {
      ...delimited(),
      request: vi.fn(async () => ({ fileName: 'Book.json', content: '[]\n' })),
    }
    const { bridge } = await mount({ delimited: hooks })
    const saved = await bridge.save({ format: 'json' })
    expect(saved).toMatchObject({ name: 'Book.json', mimeType: 'application/json' })
    bridge.dispose()
    const object = { ...book('Settings.json'), bytes: new TextEncoder().encode('{"a":1}') }
    await expect(mount({ file: object })).rejects.toThrow('This JSON is not a table.')
  })
})
