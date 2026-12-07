// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { readFileSync } from 'node:fs'
import type { Editor } from '@tiptap/core'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import {
  buildBlankDocx,
  parseChartPartXml,
  parseDocx,
  readSections,
  type ChartDisplay,
  type SaveBlock,
} from '@gladoffice/docx-engine'
import { blocksToPmDoc, pmDocOptions, pmDocToSavePlan } from '@gladoffice/docs-core/editor/convert'
import { embedDocxFonts, readDocxFontEmbedding } from '@gladoffice/docs-core/font-embed/docx'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { toBase64 } from '@gladoffice/platform/base64'
import { serveTimedWorker, type WorkerScope } from '@gladoffice/platform/timed-worker'
import { createDocxBuildHandler } from '../src/renderer/docx-build-handler'
import {
  runDocxBuild,
  type DocxBuildRequest,
  type PostedDocxBuild,
} from '../src/renderer/docx-build-jobs'
import { fileActionContext } from './helpers/save-editor'

vi.mock('@gladoffice/docs-core/font-embed/docx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@gladoffice/docs-core/font-embed/docx')>()
  return { ...actual, readDocxFontEmbedding: vi.fn(actual.readDocxFontEmbedding) }
})

const fixture = new Uint8Array(
  readFileSync(new URL('../../../fixtures/docs/01-styles-headings.docx', import.meta.url)),
)

async function requestFor(bytes: Uint8Array = fixture): Promise<DocxBuildRequest> {
  const parsed = await parseDocx(bytes)
  return {
    parsed,
    saveBlocks: parsed.blocks.flatMap(({ docxIndex, hidden }) =>
      hidden || docxIndex === null ? [] : [{ kind: 'original', docxIndex }],
    ),
    options: {},
    // the editor's document as opened: the save's field checks read it
    pmJson: blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)),
    chartPatches: [],
  }
}

class FakeWorker {
  static instances: FakeWorker[] = []
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  readonly requests: PostedDocxBuild[] = []
  readonly transfers: number[] = []
  private readonly scope: WorkerScope = {
    onmessage: null,
    postMessage: (data, transfer) => {
      const copy = structuredClone(data, { transfer })
      if (transfer?.length) this.transfers.push(transfer.length)
      queueMicrotask(() => this.onmessage?.({ data: copy } as MessageEvent))
    },
  }

  constructor() {
    FakeWorker.instances.push(this)
    serveTimedWorker(createDocxBuildHandler(), this.scope)
  }

  postMessage(data: { request: PostedDocxBuild }, transfer: Transferable[]) {
    const copy = structuredClone(data, { transfer })
    this.requests.push(copy.request)
    queueMicrotask(() => this.scope.onmessage?.({ data: copy } as MessageEvent))
  }

  terminate() {
    this.scope.onmessage = null
  }

  crash() {
    this.onerror?.({ preventDefault() {} } as ErrorEvent)
  }
}

async function onPage() {
  vi.resetModules()
  vi.stubGlobal('document', {})
  vi.stubGlobal('Worker', FakeWorker)
  return import('../src/renderer/docx-build-off-thread')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.doUnmock('../src/renderer/docx-build-off-thread')
  vi.doUnmock('../src/renderer/font-embed-save')
  FakeWorker.instances = []
})

it("the Docs save build in a worker writes the page's bytes", async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-29T12:00:00Z'))
  const request = await requestFor()
  // three blocks holding no field written anew (a field lost would refuse the save)
  const { documentXml } = request.parsed.internal
  const plain = request.saveBlocks
    .map((block, i) => ({ block, i }))
    .filter(({ block }) => {
      if (block.kind !== 'original') return false
      const el = request.parsed.extras.elements[block.docxIndex]!
      return !/fldChar|fldSimple/.test(documentXml.slice(el.start, el.end))
    })
    .slice(0, 3)
    .map(({ i }) => i)
  request.saveBlocks = request.saveBlocks.map((block, i) =>
    block.kind === 'original' && plain.includes(i)
      ? new Proxy<SaveBlock>(
          {
            kind: 'generated',
            docxIndex: block.docxIndex,
            block: { type: 'paragraph', runs: [{ text: `Edited paragraph ${i + 1}` }] },
          },
          {},
        )
      : block,
  )
  request.options = new Proxy({ pageColor: 'FFF2CC' }, {})
  request.docInfo = new Proxy({ title: 'Quarterly report' }, {})
  const inline = await runDocxBuild(request)

  const { buildDocxOffThread } = await onPage()
  const { bytes: saved } = await buildDocxOffThread(request)
  expect(saved).toEqual(inline)
  expect(readDocInfo(saved).title).toBe('Quarterly report')
  expect((await parseDocx(saved)).internal.documentXml).toContain('Edited paragraph 3')
})

it('the parsed document goes to the save worker once', async () => {
  const request = await requestFor(await runDocxBuild(await requestFor()))
  expect(await runDocxBuild(request)).toBe(request.parsed.internal.originalBytes)
  const { buildDocxOffThread } = await onPage()
  const first = await buildDocxOffThread(request)
  const second = await buildDocxOffThread(request)
  const worker = FakeWorker.instances[0]!
  expect(worker.requests.map(({ parsed }) => !!parsed)).toEqual([true, false])
  expect(worker.transfers).toEqual([1, 1])
  expect(second).toEqual(first)
  expect(request.parsed.internal.originalBytes).toEqual(first.bytes)

  for (let i = 0; i < 3; i++) await buildDocxOffThread(await requestFor(first.bytes))
  expect(await buildDocxOffThread(request)).toEqual(first)
  expect(worker.requests.slice(-2).map(({ parsed }) => !!parsed)).toEqual([false, true])

  worker.crash()
  expect(await buildDocxOffThread(request)).toEqual(first)
  expect(FakeWorker.instances[1]!.requests.at(-1)?.parsed).toBeDefined()
})

it('the Docs save build on the page only posts to the worker', async () => {
  // the two builds compared are made at one time (a zip entry's time is the save's)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-29T12:00:00Z'))
  const request = await requestFor()
  request.saveBlocks = [{ kind: 'original', docxIndex: -1 }]
  const { buildDocxOffThread } = await onPage()
  const failed = buildDocxOffThread(request)
  expect(FakeWorker.instances[0]!.requests).toHaveLength(1)
  // The handler runs without access to a page.
  vi.stubGlobal('document', undefined)
  await expect(failed).rejects.toMatchObject({ name: 'Error', message: 'invalid docxIndex -1' })
  // every block deleted, in the editor too
  request.saveBlocks = []
  request.pmJson = { type: 'doc', content: [] }
  expect(await buildDocxOffThread(request)).toEqual({ bytes: await runDocxBuild(request) })
  expect(FakeWorker.instances).toHaveLength(1)
  expect(FakeWorker.instances[0]!.requests).toHaveLength(1)
})

it("the save worker patches an edited chart's part and workbook", async () => {
  const fixture = readFileSync(new URL('../../../fixtures/docs/30-charts.docx', import.meta.url))
  const request = await requestFor(new Uint8Array(fixture))
  const { parsed } = request
  const pmJson = blocksToPmDoc(parsed.blocks)
  const node = pmJson.content!.find((node) => node.attrs?.chartDisplay)!
  const attrs = node.attrs!
  const display = attrs.chartDisplay as ChartDisplay
  attrs.chartDisplay = {
    ...display,
    title: 'Updated output',
    categories: ['York', ...display.categories.slice(1)],
    series: display.series.map((series, i) =>
      i === 0 ? { ...series, values: [99.25, ...series.values.slice(1)] } : series,
    ),
  }
  const { saveBlocks, chartPatches } = pmDocToSavePlan(
    pmJson,
    parsed.blocks,
    parsed.extras.elements,
  )
  expect(chartPatches).toHaveLength(1)
  const partPath = display.partPath
  const otherChart = 'word/charts/chart2.xml'
  const workbookPath = 'word/embeddings/Microsoft_Excel_Worksheet1.xlsx'
  const otherWorkbook = 'word/embeddings/Microsoft_Excel_Worksheet2.xlsx'
  const originalWorkbook = unzipSync(parsed.internal.originalBytes)[workbookPath]!
  const otherXml = parsed.extras.chartParts[otherChart]!.replace(
    '</c:chartSpace>',
    '<!-- saved chart option --></c:chartSpace>',
  )
  request.options.partXml = {
    [partPath]: parsed.extras.chartParts[partPath]!,
    [otherChart]: otherXml,
  }
  request.options.partBinary = {
    [workbookPath]: toBase64(originalWorkbook),
    [otherWorkbook]: toBase64(originalWorkbook),
  }
  const { buildDocxOffThread } = await onPage()
  const { bytes } = await buildDocxOffThread({ ...request, pmJson, saveBlocks, chartPatches })
  const worker = FakeWorker.instances[0]!
  expect(worker.requests[0]!.chartPatches).toEqual(chartPatches)
  expect(worker.requests[0]!.pmJson.content).toEqual([])
  const parts = unzipSync(bytes)
  const chart = parseChartPartXml(strFromU8(parts[partPath]!), partPath)!
  expect(chart.title).toBe('Updated output')
  expect(chart.categories[0]).toBe('York')
  expect(chart.series[0]!.values[0]).toBe(99.25)
  const workbook = unzipSync(parts[workbookPath]!)
  const sheet = strFromU8(workbook['xl/worksheets/sheet1.xml']!)
  expect(sheet).toContain('>York</t>')
  expect(sheet).toContain('<c r="B2"><v>99.25</v></c>')
  expect(strFromU8(parts[otherChart]!)).toContain('<!-- saved chart option -->')
  expect(parts[otherWorkbook]).toEqual(originalWorkbook)
})

it("the save worker reads the opened file's font embedding", async () => {
  const font = readFileSync(
    new URL('../../../packages/ui/src/fonts/Carlito-Regular.ttf', import.meta.url),
  )
  const original = await embedDocxFonts(
    await buildBlankDocx(),
    [{ family: 'Carlito', style: 'regular', bytes: new Uint8Array(font), stored: false }],
    { embed: true, scope: 'font', families: ['Carlito'] },
  )
  const request = await requestFor(original)
  const expected = readDocxFontEmbedding(original)
  expect(expected.stored).toHaveLength(1)
  vi.mocked(readDocxFontEmbedding).mockClear()
  const { buildDocxOffThread } = await onPage()
  expect((await buildDocxOffThread(request)).fontEmbedding).toEqual(expected)
  expect((await buildDocxOffThread(request)).fontEmbedding).toEqual(expected)
  expect(readDocxFontEmbedding).toHaveBeenCalledTimes(1)
})

it('a save that embeds no fonts runs no font pass on the page', async () => {
  vi.resetModules()
  const parsed = await parseDocx(fixture)
  const editor = { getJSON: () => blocksToPmDoc(parsed.blocks) } as unknown as Editor
  const { ctx, state } = fileActionContext(editor)
  state.doc = { parsed }
  state.sections = []
  const build = vi.fn()
  vi.doMock('../src/renderer/docx-build-off-thread', () => ({ buildDocxOffThread: build }))
  const fontPassLoaded = vi.fn()
  vi.doMock('../src/renderer/font-embed-save', async (importOriginal) => {
    fontPassLoaded()
    return importOriginal()
  })
  vi.mocked(readDocxFontEmbedding).mockClear()
  const { buildDocBytes } = await import('../src/renderer/file-actions')
  const setting = { embed: false, scope: 'font', families: [] }
  build.mockResolvedValue({ bytes: fixture, fontEmbedding: { setting, stored: [] } })
  expect(await buildDocBytes(ctx)).toBe(fixture)
  expect(fontPassLoaded).not.toHaveBeenCalled()
  build.mockResolvedValue({
    bytes: fixture,
    fontEmbedding: { setting: { ...setting, embed: true }, stored: [] },
  })
  expect(await buildDocBytes(ctx, { embedFonts: false })).toBe(fixture)
  expect(fontPassLoaded).not.toHaveBeenCalled()
  await buildDocBytes(ctx)
  expect(fontPassLoaded).toHaveBeenCalledTimes(1)
  expect(readDocxFontEmbedding).not.toHaveBeenCalled()
})
