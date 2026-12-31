// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { readFileSync } from 'node:fs'
import type { Editor } from '@tiptap/core'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildBlankDocx,
  parseChartPartXml,
  parseDocx,
  type ChartDisplay,
  type SaveBlock,
} from '@gladoffice/docx-engine'
import {
  blocksToPmDoc,
  pmDocToSavePlan,
  type PmNode,
  type SavePlan,
} from '@gladoffice/docs-core/editor/convert'
import { heldFields } from '@gladoffice/docs-core/editor/convert/field-check'
import { embedDocxFonts, readDocxFontEmbedding } from '@gladoffice/docs-core/font-embed/docx'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { toBase64 } from '@gladoffice/platform/base64'
import { serveTimedWorker, type WorkerScope } from '@gladoffice/platform/timed-worker'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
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
    pmJson: { type: 'doc', content: [] },
    heldFields: {},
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
  vi.stubGlobal('document', { documentElement: { dataset: { region: 'FR' } } })
  vi.stubGlobal('Worker', FakeWorker)
  return {
    ...(await import('../src/renderer/docx-build-off-thread')),
    ...(await import('../src/renderer/recovery-stop')),
  }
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
  request.saveBlocks = request.saveBlocks.map((block, i) =>
    block.kind === 'original' && i < 3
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

it('an edited paragraph keeps its original XML through the save worker', async () => {
  const request = await requestFor()
  const { blocks, internal } = request.parsed
  const pmJson = blocksToPmDoc(blocks)
  const edited = pmJson.content!.find((node) => node.content?.[0]?.text)!.content![0]!
  const old = edited.text!
  edited.text = `Typed ${old}`
  const { saveBlocks } = pmDocToSavePlan(pmJson, blocks)
  const { buildDocxOffThread } = await onPage()
  const { bytes } = await buildDocxOffThread({ ...request, pmJson, saveBlocks })
  expect(FakeWorker.instances[0]!.requests).toHaveLength(1)
  // a save gives paragraphs their ids, and the root the namespace of these
  const body = (xml: string) =>
    xml.slice(xml.indexOf('<w:body')).replace(/ w14:paraId="[^"]*"/g, '')
  expect(body((await parseDocx(bytes)).internal.documentXml)).toBe(
    body(internal.documentXml).replace(`>${old}<`, `>Typed ${old}<`),
  )
})

it('an edited cell paragraph and header line keep their original XML through the save worker', async () => {
  const line = (words: string[]) =>
    `<w:p w:rsidR="00AA0001"><w:proofErr w:type="spellStart"/>${words.map((s) => `<w:r w:rsidR="00AA0002"><w:t>${s}</w:t></w:r>`).join('')}</w:p>`
  const table = (words: string[]) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr><w:tc><w:tcPr/>${line(words)}</w:tc></w:tr></w:tbl><w:p/>`
  const request = await requestFor(
    await buildDocx({
      bodyXml: table(['One', 'Two']),
      extraRels:
        '<Relationship Id="rId62" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>',
      sectPrExtra: '<w:headerReference w:type="default" r:id="rId62"/>',
      extraParts: [
        {
          path: 'word/header1.xml',
          xml: `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${line(['Top', 'Line'])}</w:hdr>`,
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
        },
      ],
    }),
  )
  const { blocks, headerParas } = request.parsed
  const pmJson = blocksToPmDoc(blocks)
  const edit = (node: PmNode) => {
    if (node.text) node.text = `X${node.text}`
    node.content?.forEach(edit)
  }
  edit(pmJson)
  const [top] = headerParas!
  const { buildDocxOffThread } = await onPage()
  const { bytes } = await buildDocxOffThread({
    ...request,
    pmJson,
    saveBlocks: pmDocToSavePlan(pmJson, blocks).saveBlocks,
    options: {
      header: { text: 'XTopLine', paras: [{ ...top!, runs: [{ text: 'X' }, ...top!.runs] }] },
    },
  })
  const parts = unzipSync(bytes)
  const xmlOf = (path: string) =>
    strFromU8(parts[path]!).replace(/ w14:(?:paraId|textId)="[^"]*"/g, '')
  expect(xmlOf('word/document.xml')).toContain(table(['XOne', 'Two']))
  expect(xmlOf('word/header1.xml')).toContain(line(['XTop', 'Line']))
})

it('the save worker writes a field formatted in part once', async () => {
  const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const request = await requestFor(
    await buildDocx({
      bodyXml: `<w:p>${mark('begin')}<w:r><w:instrText> REF Total \\h </w:instrText></w:r>${mark('separate')}<w:r><w:t>Result</w:t></w:r>${mark('end')}</w:p>`,
    }),
  )
  const pmJson = blocksToPmDoc(request.parsed.blocks)
  const paragraph = pmJson.content!.find((node) => node.content?.[0]?.text === 'Result')!
  const [result] = paragraph.content!
  paragraph.content = [
    { ...result!, text: 'Res' },
    { ...result!, text: 'ult', marks: [...result!.marks!, { type: 'bold' }] },
  ]
  const { saveBlocks } = pmDocToSavePlan(pmJson, request.parsed.blocks)
  const { buildDocxOffThread } = await onPage()
  const { bytes } = await buildDocxOffThread({
    ...request,
    saveBlocks,
    heldFields: heldFields(pmJson),
  })
  expect(FakeWorker.instances[0]!.requests).toHaveLength(1)
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']!)
  expect(xml.split('REF Total')).toHaveLength(2)
  expect(xml).toMatch(/<w:b\/>.*>ult</)
})

it('the parsed document goes to the save worker once', async () => {
  const request = await requestFor(await runDocxBuild(await requestFor()))
  expect(await runDocxBuild(request)).toBe(request.parsed.internal.originalBytes)
  const { buildDocxOffThread } = await onPage()
  const first = await buildDocxOffThread(request)
  const second = await buildDocxOffThread(request)
  const worker = FakeWorker.instances[0]!
  expect(worker.requests.map(({ parsed }) => !!parsed)).toEqual([true, false])
  // a date in a bound control is read and written in the Region's language
  expect(worker.requests.map(({ region }) => region)).toEqual(['FR', 'FR'])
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
  request.saveBlocks = []
  expect(await buildDocxOffThread(request)).toEqual({ bytes: await runDocxBuild(request) })
  expect(FakeWorker.instances).toHaveLength(1)
  expect(FakeWorker.instances[0]!.requests).toHaveLength(1)
})

it('a save stops the recovery copy being built', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-13T06:00:00Z'))
  const request = await requestFor()
  const recovery = { ...request, recovery: true }
  const { buildDocxOffThread, startRecoveryBuild, stopRecoveryBuild } = await onPage()
  const first = await buildDocxOffThread(recovery, startRecoveryBuild())
  // a copy already built is not stopped: the worker keeps the document
  stopRecoveryBuild()
  expect(await buildDocxOffThread(request)).toEqual(first)
  expect(FakeWorker.instances).toHaveLength(1)

  const building = buildDocxOffThread(recovery, startRecoveryBuild())
  expect(FakeWorker.instances[0]!.requests).toHaveLength(3)
  stopRecoveryBuild()
  await expect(building).rejects.toMatchObject({ name: 'AbortError' })
  expect(await buildDocxOffThread(request)).toEqual(first)
  expect(FakeWorker.instances).toHaveLength(2)
  // the fresh worker asks for the document
  expect(FakeWorker.instances[1]!.requests.map(({ parsed }) => !!parsed)).toEqual([false, true])
})

it('a recovery copy stopped before it posts never reaches the worker', async () => {
  const request = await requestFor()
  const { buildDocxOffThread, startRecoveryBuild, stopRecoveryBuild } = await onPage()
  const signal = startRecoveryBuild()
  stopRecoveryBuild()
  await expect(buildDocxOffThread({ ...request, recovery: true }, signal)).rejects.toMatchObject({
    name: 'AbortError',
  })
  expect(FakeWorker.instances).toHaveLength(0)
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

/** what the save reads of the editor; the documents here have one section */
const editorOf = (json: unknown) =>
  ({ state: { doc: { attrs: {}, toJSON: () => json, children: [] } } }) as unknown as Editor

describe('the fields of a document saved in the worker', () => {
  const run = (inner: string) => `<w:r>${inner}</w:r>`
  const mark = (type: string) => run(`<w:fldChar w:fldCharType="${type}"/>`)
  const paragraph = `<w:p>${run('<w:t xml:space="preserve">Dear </w:t>')}${mark('begin')}${run(
    '<w:instrText xml:space="preserve"> MERGEFIELD Name </w:instrText>',
  )}${mark('separate')}${run('<w:t>Ann</w:t>')}${mark('end')}</w:p>`
  const opened = async () => {
    const parsed = await parseDocx(
      await buildDocx({ bodyXml: `${paragraph}<w:p>${run('<w:t>End</w:t>')}</w:p>` }),
    )
    const pmJson = blocksToPmDoc(parsed.blocks)
    /** saved as the app does; `fault` changes what the writer is given */
    const save = async (fault?: (blocks: SavePlan['saveBlocks']) => SavePlan['saveBlocks']) => {
      vi.stubGlobal('document', { documentElement: { dataset: { region: 'FR' } } })
      vi.stubGlobal('Worker', FakeWorker)
      vi.resetModules()
      const { ctx, state } = fileActionContext(editorOf(pmJson))
      state.doc = { parsed }
      state.sections = []
      if (fault) {
        const convert = await vi.importActual<
          typeof import('@gladoffice/docs-core/editor/convert')
        >('@gladoffice/docs-core/editor/convert')
        vi.doMock('@gladoffice/docs-core/editor/convert', () => ({
          ...convert,
          pmDocToSavePlanInSteps: async (
            ...args: Parameters<typeof convert.pmDocToSavePlanInSteps>
          ) => {
            const plan = await convert.pmDocToSavePlanInSteps(...args)
            return plan && { ...plan, saveBlocks: fault(plan.saveBlocks) }
          },
        }))
      }
      const { buildDocBytes } = await import('../src/renderer/doc-bytes')
      return strFromU8(unzipSync((await buildDocBytes(ctx))!)['word/document.xml']!)
    }
    return { pmJson, save }
  }
  afterEach(() => void vi.doUnmock('@gladoffice/docs-core/editor/convert'))
  it('a copied field saves', async () => {
    const { pmJson, save } = await opened()
    pmJson.content!.push(structuredClone(pmJson.content![0]!))
    expect((await save()).split('MERGEFIELD Name')).toHaveLength(3)
    expect(FakeWorker.instances[0]!.requests).toHaveLength(1)
  })

  it('a field the writer loses refuses', async () => {
    const { save } = await opened()
    await expect(save(([, ...rest]) => rest)).rejects.toMatchObject({
      code: 'paragraph-markup-kept',
    })
  })
})

it("only a kept recovery copy is written without a cell's control", async () => {
  const line = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
  const bodyXml = `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:sdt><w:sdtPr><w:alias w:val="Customer"/></w:sdtPr><w:sdtContent>${line('Alice')}</w:sdtContent></w:sdt>${line('Notes')}</w:tc></w:tr></w:tbl><w:p/>`
  const parsed = await parseDocx(await buildDocx({ bodyXml }))
  const pmJson = blocksToPmDoc(parsed.blocks)
  // what only a row built again can write
  pmJson.content![0]!.content![0]!.content![0]!.content![1]!.attrs!.textDirection = 'tbRl'
  vi.stubGlobal('document', { documentElement: { dataset: { region: 'FR' } } })
  vi.stubGlobal('Worker', FakeWorker)
  vi.resetModules()
  const { ctx, state } = fileActionContext(editorOf(pmJson))
  state.doc = { parsed }
  state.sections = []
  const { buildDocBytes } = await import('../src/renderer/doc-bytes')
  // the strings of the modules loaded anew
  const { t } = await import('@gladoffice/docs-core/i18n/locale')
  // as Translate in place and mail merge build theirs
  await expect(buildDocBytes(ctx, { recovery: true })).rejects.toThrow(t('appDocsCellControlMoved'))
  const bytes = await buildDocBytes(ctx, { recovery: true, dropControls: true })
  expect(strFromU8(unzipSync(bytes!)['word/document.xml']!)).toMatch(/>Alice<.*>Notes</s)
})

it('a save that embeds no fonts runs no font pass on the page', async () => {
  vi.resetModules()
  const parsed = await parseDocx(fixture)
  const editor = editorOf(blocksToPmDoc(parsed.blocks))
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
  const { buildDocBytes } = await import('../src/renderer/doc-bytes')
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
