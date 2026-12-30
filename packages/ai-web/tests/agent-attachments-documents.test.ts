// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  ATTACHMENT_LIMITS,
  AgentAttachmentError,
  createAgentAttachmentRegistry,
  createAttachmentSkill,
  type AgentAttachmentOcrSettings,
  type AgentAttachmentRegistryOptions,
  type AttachmentExtractionLimits,
} from '../src/agent-attachments'
import { OCR_LANGUAGE_CODES } from '@gladoffice/i18n/ocr-languages'
import {
  extractAttachmentText,
  ocrRecognizer,
  type AttachmentBackends,
} from '../src/agent-attachments-extract'
import { extractOfficeText } from '../src/agent-attachments-office'
import { attachmentAssetUrls } from '../src/agent-attachments-assets'
import { browserOcrAssets } from '@gladoffice/ocr/browser-assets'
import { initSync, XlsxEngine } from '@gladoffice/xlsx-wasm/engine'

const repo = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url))
const bytesOf = (path: string) => Uint8Array.from(readFileSync(repo(path)))
const fixture = (path: string, name = basename(path), type = '') =>
  new File([bytesOf(path)], name, { type })
const smokePng = () => bytesOf('packages/pdf2docx/ocr-helper/fixtures/smoke-en.png')
const tessdata = repo('apps/pdf/assets/tessdata')

/** A minimal PDF: each entry is one page, a string draws Helvetica text and null leaves it blank. */
function pdfWith(pages: readonly (string | null)[]): Uint8Array<ArrayBuffer> {
  const objects: string[] = []
  const pageIds = pages.map((_, index) => 4 + index * 2)
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objects[2] = `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  pages.forEach((text, index) => {
    const id = pageIds[index]!
    const stream = text === null ? '' : `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`
    objects[id] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R >>`
    objects[id + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
  })
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = out.length
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`
  }
  const xref = out.length
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`
  for (let id = 1; id < objects.length; id++)
    out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Uint8Array.from(new TextEncoder().encode(out))
}

let engine: XlsxEngine
beforeAll(() => {
  initSync({ module: bytesOf('packages/xlsx-wasm/generated/gladoffice_xlsx_wasm_bg.wasm') })
  engine = new XlsxEngine()
})

/** The real parsers, run in-process: Office in-thread, Sheets WASM directly, pdf.js with its in-process worker. */
function nodeBackends(overrides: Partial<AttachmentBackends> = {}): Partial<AttachmentBackends> {
  return {
    office: (kind, bytes) => extractOfficeText(kind, bytes),
    convertWorkbook: async (bytes) => engine.convert_workbook(bytes),
    pdfjs: async () => {
      // @ts-expect-error the worker build has no type declarations; imported for its side effect
      await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
      return { pdfjs: await import('pdfjs-dist/legacy/build/pdf.mjs'), options: {} }
    },
    rasterize: async () => new Blob([smokePng()], { type: 'image/png' }),
    recognizer: (languages) =>
      ocrRecognizer(languages, { langPath: tessdata, cacheMethod: 'none' }),
    ...overrides,
  }
}

function registryWith(options: AgentAttachmentRegistryOptions = {}) {
  return createAgentAttachmentRegistry('session', { backends: nodeBackends(), ...options })
}
async function readAll(files: File[], options: AgentAttachmentRegistryOptions = {}) {
  const registry = registryWith(options)
  const refs = registry.register(files)
  const capture = registry.capture(
    'session',
    refs.map((ref) => ref.id),
  )
  const results = []
  for (const ref of refs) results.push(await capture.read(ref.id, 0))
  capture.dispose()
  registry.dispose()
  return results
}
const codeOf = (work: () => unknown): string | undefined => {
  try {
    work()
  } catch (error) {
    return error instanceof AgentAttachmentError ? error.code : 'not-an-attachment-error'
  }
  return undefined
}
const ocrOn: () => AgentAttachmentOcrSettings = () => ({ languages: ['eng'] })

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('document attachments', () => {
  it('Office, PDF and image attachments register by type without reading bytes', async () => {
    const registry = createAgentAttachmentRegistry('session')
    const files = [
      fixture('fixtures/generated/simple.docx'),
      fixture('fixtures/generated/simple.docx', 'template.dotm'),
      fixture('fixtures/generated/chart-deck.pptx'),
      fixture('fixtures/generated/chart-deck.pptx', 'show.ppsx'),
      fixture('packages/xlsx-wasm/tests/fixture.xlsx'),
      fixture('fixtures/generated/legacy-workbook.xls'),
      fixture('fixtures/generated/legacy-workbook.ods'),
      fixture('e2e/web/fixtures/pdf/sample.pdf'),
      new File([bytesOf('e2e/web/fixtures/pdf/sample.pdf')], 'download', {
        type: 'application/pdf',
      }),
    ]
    const reads = files.map((file) => vi.spyOn(file, 'slice'))
    const fetch = vi.spyOn(globalThis, 'fetch')
    expect(registry.register(files)).toHaveLength(files.length)
    for (const read of reads) expect(read).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()

    const png = new File([smokePng()], 'scan.png', { type: 'image/png' })
    // pictures register with OCR off too: the model sees them as images
    expect(registry.register([png])).toMatchObject([{ name: 'scan.png', picture: true }])
    for (const name of ['old.doc', 'old.ppt', 'notes.odt', 'archive.zip', 'deck.odp'])
      expect(
        codeOf(() => registry.register([new File(['x'], name)])),
        name,
      ).toBe('unsupported')
    expect(
      codeOf(() => registry.register([new File(['x'], 'notes.txt', { type: 'application/pdf' })])),
    ).toBe('unsupported')
    // Windows browsers report CSV as an Excel type; it stays a text attachment.
    const csv = new File(['a,b\n1,2'], 'data.csv', { type: 'application/vnd.ms-excel' })
    const [csvRef] = registry.register([csv])
    const csvRun = registry.capture('session', [csvRef!.id])
    expect(await csvRun.read(csvRef!.id, 0)).toMatchObject({ ok: true, text: 'a,b\n1,2' })
    csvRun.dispose()
    expect(
      codeOf(() =>
        registry.register([
          new File([new Uint8Array(ATTACHMENT_LIMITS.maxDocumentBytes + 1)], 'big.pdf'),
        ]),
      ),
    ).toBe('fileTooLarge')
    expect(
      codeOf(() =>
        registry.register([
          new File([new Uint8Array(ATTACHMENT_LIMITS.maxFileBytes + 1)], 'a.txt'),
        ]),
      ),
    ).toBe('fileTooLarge')
    expect(ATTACHMENT_LIMITS.maxDocumentBytes).toBe(16 * 1024 * 1024)
    registry.dispose()
    expect(codeOf(() => registry.register([new File(['x'], 'a.txt')]))).toBe('unavailable')
  })

  it('docx, pptx and xlsx attachments extract bounded text', async () => {
    const [docx, dotm, pptx, xlsx] = await readAll([
      fixture('fixtures/generated/simple.docx'),
      fixture('fixtures/generated/simple.docx', 'template.dotm'),
      fixture('fixtures/generated/chart-deck.pptx'),
      fixture('packages/xlsx-wasm/tests/fixture.xlsx'),
    ])
    expect(docx).toMatchObject({ ok: true, offset: 0 })
    if (!docx?.ok || !dotm?.ok || !pptx?.ok || !xlsx?.ok) throw new Error('extraction failed')
    expect(docx.text).toContain('标题')
    expect(docx.text).toContain('第一段。')
    expect(docx.text).toContain('第二段。')
    expect(dotm.text).toBe(docx.text)
    expect(pptx.text).toContain('## Slide 1\nQuarterly numbers')
    expect(xlsx.text).toContain('# Sheet1\n1 | 2 | 2\n2 | 2 | 4')
  })

  it('xls and ods attachments convert locally before sheet text extraction', async () => {
    const convert = vi.fn(async (bytes: Uint8Array) => engine.convert_workbook(bytes))
    const results = await readAll(
      [
        fixture('fixtures/generated/legacy-workbook.xls'),
        fixture('fixtures/generated/legacy-workbook.ods'),
      ],
      { backends: nodeBackends({ convertWorkbook: convert }) },
    )
    expect(convert).toHaveBeenCalledTimes(2)
    for (const result of results) {
      if (!result?.ok) throw new Error('conversion failed')
      expect(result.text).toBe('# Sheet1\nOld | 10')
    }
  })

  it('PDF attachments read the text layer page by page', async () => {
    const [pdf] = await readAll([fixture('e2e/web/fixtures/pdf/sample.pdf')])
    expect(pdf).toMatchObject({
      ok: true,
      text: '--- Page 1 ---\nSample page 1\n\n--- Page 2 ---\nSample page 2',
    })
    // The model pages long extracted text exactly like text files.
    const registry = registryWith()
    const refs = registry.register([fixture('e2e/web/fixtures/pdf/sample.pdf')])
    const capture = registry.capture('session', [refs[0]!.id])
    const skill = createAttachmentSkill(refs, capture, () => true)
    const result = await skill.executeTool({
      id: 'read',
      name: 'read_attachment',
      input: { index: 0 },
    })
    expect(result.isError).toBeFalsy()
    expect(result.output).toContain('"sample.pdf"')
    expect(result.output).toContain('(end of file)')
    expect(result.output).toContain('Sample page 2')
  })

  it('PDF pages without a text layer are marked unless OCR was turned on', async () => {
    const recognizer = vi.fn()
    const rasterize = vi.fn()
    const [pdf] = await readAll(
      [new File([pdfWith(['Typed page one', null])], 'scan.pdf', { type: 'application/pdf' })],
      { backends: nodeBackends({ recognizer, rasterize }) },
    )
    expect(pdf).toMatchObject({
      ok: true,
      text: '--- Page 1 ---\nTyped page one\n\n--- Page 2 ---\n[Page 2 has no text layer; text recognition (OCR) is off.]',
    })
    expect(recognizer).not.toHaveBeenCalled()
    expect(rasterize).not.toHaveBeenCalled()
  })

  it('OCR runs only when opted in and only for images and pages without text', async () => {
    const rasterize = vi.fn(async () => new Blob([smokePng()], { type: 'image/png' }))
    let ocr: AgentAttachmentOcrSettings | null = { languages: ['eng', 'not a language', '../x'] }
    const languages: string[][] = []
    const options: AgentAttachmentRegistryOptions = {
      ocr: () => ocr,
      backends: nodeBackends({
        rasterize,
        recognizer: (codes) => {
          languages.push([...codes])
          return ocrRecognizer(codes, { langPath: tessdata, cacheMethod: 'none' })
        },
      }),
    }
    const [pdf, image] = await readAll(
      [
        new File([pdfWith(['Typed page one', null])], 'scan.pdf'),
        new File([smokePng()], 'photo.png', { type: 'image/png' }),
      ],
      options,
    )
    if (!pdf?.ok || !image?.ok) throw new Error('OCR failed')
    expect(pdf.text).toContain('--- Page 1 ---\nTyped page one')
    expect(pdf.text).toMatch(/--- Page 2 ---\n[^]*quick brown fox/)
    expect(rasterize).toHaveBeenCalledTimes(1)
    expect(image.text).toMatch(/quick brown fox/)
    expect(languages).toEqual([['eng'], ['eng']])

    // The setting is sampled at Send: turning OCR off before capture stops recognition.
    const registry = registryWith(options)
    const [ref] = registry.register([new File([smokePng()], 'photo.png', { type: 'image/png' })])
    ocr = null
    const capture = registry.capture('session', [ref!.id])
    expect(await capture.read(ref!.id, 0)).toEqual({
      ok: false,
      error: 'Text recognition (OCR) is off, so this image cannot be read.',
    })
    registry.dispose()
  }, 120_000)

  it('OCR and pdf.js assets come only from the page origin', async () => {
    const urls = attachmentAssetUrls('https://office.example/app/', '6.2.108')
    vi.stubGlobal('document', { baseURI: 'https://office.example/app/' })
    const ocr = browserOcrAssets()
    const all = [
      urls.pdfWorker,
      urls.cMapUrl,
      urls.standardFontDataUrl,
      ocr.workerPath!,
      ocr.corePath!,
      ocr.langPath!,
    ]
    for (const url of all) expect(new URL(url).origin).toBe('https://office.example')
    expect(ocr.langPath).toBe('https://office.example/app/pdf/tessdata')
    expect(urls.cMapUrl).toBe('https://office.example/app/pdfjs/6.2.108/cmaps/')

    // Every accepted OCR language is one the PDF editor serves from pdf/tessdata.
    for (const code of OCR_LANGUAGE_CODES)
      expect(existsSync(join(tessdata, `${code}.traineddata.gz`)), code).toBe(true)
    // tesseract.js falls back to a CDN for any path left out; the shared worker refuses that.
    vi.unstubAllGlobals()
    await expect(ocrRecognizer(['eng'], { langPath: '' })).rejects.toThrow()
  })

  it('the desktop app’s own OCR, which answers words only, gives the same kind of text', async () => {
    const at = { x0: 0, y0: 0, x1: 9, y1: 9 }
    const line = (...words: string[]) => ({
      lines: [{ words: words.map((text) => ({ text, bbox: at, confidence: 90 })) }],
    })
    const blocks = [
      { paragraphs: [line('Total', '42'), line('发', '票')] },
      { paragraphs: [line('Paid')] },
    ]
    const recognizer = await ocrRecognizer(['eng'], { langPath: tessdata, cacheMethod: 'none' })
    await recognizer.terminate()
    const shared = await import('@gladoffice/ocr')
    vi.spyOn(shared, 'createOcrWorker').mockResolvedValue({
      recognize: async () => ({ data: { blocks } }),
      terminate: async () => {},
    } as never)
    const native = await ocrRecognizer(['eng'], { langPath: tessdata })
    expect(await native.recognize(new Uint8Array())).toBe('Total 42\n发票\n\nPaid')
  })

  it('extracted text stops at the character and page limits', async () => {
    const backends = nodeBackends()
    const context = (limits: Partial<AttachmentExtractionLimits>) => ({
      signal: new AbortController().signal,
      ocr: null,
      backends,
      limits: { ...ATTACHMENT_LIMITS, ...limits },
    })
    const five = pdfWith(['One', 'Two', 'Three', 'Four', 'Five'])
    expect(await extractAttachmentText('pdf', five, context({ maxPdfPages: 2 }))).toEqual({
      ok: true,
      text: '--- Page 1 ---\nOne\n\n--- Page 2 ---\nTwo\n\n[Text extraction stopped: only the first 2 of 5 pages are read.]',
    })
    expect(await extractAttachmentText('pdf', five, context({ maxExtractedChars: 20 }))).toEqual({
      ok: true,
      text: '--- Page 1 ---\nOne\n\n[Text extraction stopped: the 20-character limit was reached.]',
    })
    const docx = bytesOf('fixtures/generated/simple.docx')
    const capped = await extractAttachmentText('docx', docx, context({ maxExtractedChars: 3 }))
    expect(capped).toEqual({
      ok: true,
      text: '# 标\n\n[Text extraction stopped: the 3-character limit was reached.]',
    })
    const blank = pdfWith([null, null, null])
    const ocr = await extractAttachmentText('pdf', blank, {
      ...context({ maxOcrPages: 1 }),
      ocr: { languages: ['eng'] },
      backends: nodeBackends({
        recognizer: async () => ({ recognize: async () => 'Recognized', terminate: () => {} }),
      }),
    })
    expect(ocr).toEqual({
      ok: true,
      text:
        '--- Page 1 ---\nRecognized\n\n--- Page 2 ---\n[Page 2 has no text layer; the OCR page limit was reached.]' +
        '\n\n--- Page 3 ---\n[Page 3 has no text layer; the OCR page limit was reached.]',
    })
    expect(ATTACHMENT_LIMITS).toMatchObject({
      maxExtractedChars: 1_000_000,
      maxPdfPages: 1_000,
      maxOcrPages: 20,
      ocrDpi: 150,
      ocrMaxPixels: 4_096,
      extractionMs: 60_000,
      ocrExtractionMs: 300_000,
    })
  })

  it('content that does not match the file type fails explicitly', async () => {
    const zip = new JSZip()
    zip.file('hello.txt', 'hello')
    const plainZip = Uint8Array.from(await zip.generateAsync({ type: 'uint8array' }))
    const results = await readAll(
      [
        new File(['fake'], 'report.pdf'),
        new File([bytesOf('e2e/web/fixtures/pdf/sample.pdf')], 'letter.docx'),
        new File([plainZip], 'empty.pptx'),
        new File([plainZip], 'sheet.xls'),
        new File(['not an image'], 'photo.png'),
      ],
      { ocr: ocrOn },
    )
    expect(results.map((result) => (result.ok ? 'ok' : result.error))).toEqual([
      'The attachment content does not match its file type.',
      'The attachment content does not match its file type.',
      'The attachment content does not match its file type.',
      'The document could not be read.',
      'The attachment content does not match its file type.',
    ])
  })

  it('password-protected documents fail explicitly', async () => {
    const results = await readAll([
      fixture('fixtures/pdf/testPassword4Spaces.pdf'),
      fixture('apps/docs/tests/encrypted-fixtures/office-agile-password.docx'),
    ])
    expect(results).toEqual([
      { ok: false, error: 'The document is password-protected and cannot be read.' },
      {
        ok: false,
        error: 'The document is password-protected or in a legacy format and cannot be read.',
      },
    ])
    for (const result of results) expect(JSON.stringify(result)).not.toMatch(/Exception|stack/)
  })

  it('Stop and the time budget cancel extraction and keep the charge until settled', async () => {
    const pending: { resolve(text: string): void; signal: AbortSignal }[] = []
    const office = vi.fn(
      (_kind: string, _bytes: Uint8Array, signal: AbortSignal) =>
        new Promise<string>((resolve) => pending.push({ resolve, signal })),
    )
    const registry = registryWith({ backends: nodeBackends({ office }) })
    const docx = fixture('fixtures/generated/simple.docx')
    const [ref] = registry.register([docx])
    const capture = registry.capture('session', [ref!.id])
    const reading = capture.read(ref!.id, 0)
    await vi.waitFor(() => expect(office).toHaveBeenCalledTimes(1))
    capture.dispose()
    expect(await reading).toEqual({ ok: false, error: 'The attachment read was canceled.' })
    expect(pending[0]!.signal.aborted).toBe(true)
    // Removed from the draft, but the unsettled extraction keeps its slot.
    registry.remove(ref!.id)
    const filler = () =>
      Array.from({ length: ATTACHMENT_LIMITS.maxFiles - 1 }, () => new File([''], 'x.txt'))
    expect(registry.register(filler())).toHaveLength(ATTACHMENT_LIMITS.maxFiles - 1)
    expect(codeOf(() => registry.register([new File([''], 'y.txt')]))).toBe('tooMany')
    pending[0]!.resolve('late secret')
    await vi.waitFor(() => expect(registry.register([new File([''], 'y.txt')])).toHaveLength(1))
    registry.dispose()

    vi.useFakeTimers()
    const timed = registryWith({ backends: nodeBackends({ office }) })
    const [late] = timed.register([fixture('fixtures/generated/simple.docx')])
    const run = timed.capture('session', [late!.id])
    const slow = run.read(late!.id, 0)
    await vi.waitFor(() => expect(office).toHaveBeenCalledTimes(2))
    await vi.advanceTimersByTimeAsync(ATTACHMENT_LIMITS.extractionMs)
    expect(await slow).toEqual({
      ok: false,
      error: 'Text extraction exceeded its time limit and was stopped.',
    })
    expect(pending[1]!.signal.aborted).toBe(true)
    timed.dispose()
  })

  it('Stop and the time budget settle a recognition whose terminate never rejects it', async () => {
    // tesseract.js: terminate() kills the worker but never settles a recognize() in flight.
    const terminate = vi.fn()
    const recognize = vi.fn(() => new Promise<string>(() => {}))
    const office = vi.fn(async () => 'docx text')
    const registry = registryWith({
      ocr: ocrOn,
      backends: nodeBackends({ office, recognizer: async () => ({ recognize, terminate }) }),
    })
    const image = new File([smokePng()], 'photo.png', { type: 'image/png' })
    const [ref] = registry.register([image])
    const stopped = registry.capture('session', [ref!.id])
    const reading = stopped.read(ref!.id, 0)
    await vi.waitFor(() => expect(recognize).toHaveBeenCalledTimes(1))
    stopped.dispose()
    expect(await reading).toEqual({ ok: false, error: 'The attachment read was canceled.' })
    expect(terminate).toHaveBeenCalled()
    // The extraction settled: the file can be captured again and the queue moves on.
    await vi.waitFor(() => registry.capture('session', [ref!.id]).dispose())
    const [docx] = registry.register([fixture('fixtures/generated/simple.docx')])
    const next = registry.capture('session', [docx!.id])
    expect(await next.read(docx!.id, 0)).toMatchObject({ ok: true, text: 'docx text' })
    next.dispose()

    vi.useFakeTimers()
    const timed = registry.capture('session', [ref!.id])
    const slow = timed.read(ref!.id, 0)
    await vi.waitFor(() => expect(recognize).toHaveBeenCalledTimes(2))
    await vi.advanceTimersByTimeAsync(ATTACHMENT_LIMITS.ocrExtractionMs)
    expect(await slow).toEqual({
      ok: false,
      error: 'Text extraction exceeded its time limit and was stopped.',
    })
    timed.dispose()
    vi.useRealTimers()
    await vi.waitFor(() => registry.capture('session', [ref!.id]).dispose())
    registry.dispose()
  })
})
