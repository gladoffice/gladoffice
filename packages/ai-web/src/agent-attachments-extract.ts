// SPDX-License-Identifier: Apache-2.0
/**
 * Document text for local attachments (docs/spec/ai-local-attachments.md). Loaded
 * on the first document read only. Every parser is an existing GladOffice one; this
 * module checks signatures, bounds the output and owns cancellation.
 */
import { joinOcrWords, OCR_LANGUAGE_CODES } from '@gladoffice/i18n/ocr-languages'
import type { OcrAssets, OcrWord } from '@gladoffice/ocr'
import type { AgentAttachmentOcrSettings, AttachmentExtractionLimits } from './agent-attachments'
import type {
  OfficeKind,
  OfficeWorkerRequest,
  OfficeWorkerResponse,
} from './agent-attachments-office-types'
import { attachmentAssetUrls } from './agent-attachments-assets'

export type DocumentKind = OfficeKind | 'workbook' | 'pdf' | 'image'
type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs')
type PdfDocument = Awaited<ReturnType<PdfJs['getDocument']>['promise']>
export type PdfPage = Awaited<ReturnType<PdfDocument['getPage']>>
export interface AttachmentRecognizer {
  recognize(image: Uint8Array): Promise<string>
  terminate(): unknown
}
/** Replaceable extraction backends; the defaults are the browser's own-origin ones. */
export interface AttachmentBackends {
  /** docx/pptx/xlsx bytes to text, at most `maxChars + 1` characters. */
  office(
    kind: OfficeKind,
    bytes: Uint8Array,
    signal: AbortSignal,
    maxChars: number,
  ): Promise<string>
  /** xls/xlsb/ods bytes to xlsx bytes. */
  convertWorkbook(bytes: Uint8Array, signal: AbortSignal): Promise<Uint8Array>
  /** pdf.js with its worker configured, plus getDocument options. */
  pdfjs(): Promise<{ pdfjs: PdfJs; options: Record<string, unknown> }>
  /** Renders one page at `scale` for recognition. */
  rasterize(page: PdfPage, scale: number): Promise<Blob>
  recognizer(languages: readonly string[]): Promise<AttachmentRecognizer>
}
interface ExtractionContext {
  signal: AbortSignal
  ocr: AgentAttachmentOcrSettings | null
  limits: AttachmentExtractionLimits
  backends?: Partial<AttachmentBackends> | undefined
}
type ExtractionResult = { ok: true; text: string } | { ok: false; error: string }

const MISMATCH = 'The attachment content does not match its file type.'
const UNREADABLE = 'The document could not be read.'
const OCR_OFF = 'Text recognition (OCR) is off, so this image cannot be read.'
const PDF_PASSWORD = 'The document is password-protected and cannot be read.'
const OFFICE_ENCRYPTED =
  'The document is password-protected or in a legacy format and cannot be read.'
const CANCELED = 'The attachment read was canceled.'

class Canceled extends Error {}
function check(signal: AbortSignal): void {
  if (signal.aborted) throw new Canceled()
}
/** Rejects on abort: tesseract.js terminate() never settles a recognition in flight. */
function recognizeUntil(
  recognizer: AttachmentRecognizer,
  image: Uint8Array,
  signal: AbortSignal,
): Promise<string> {
  check(signal)
  const work = recognizer.recognize(image)
  work.catch(() => {})
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Canceled())
    signal.addEventListener('abort', abort, { once: true })
    void work.finally(() => signal.removeEventListener('abort', abort)).then(resolve, reject)
  })
}

type Magic = 'zip' | 'ole2' | 'pdf' | 'png' | 'jpeg' | 'webp' | 'bmp' | 'unknown'
function sniff(bytes: Uint8Array): Magic {
  const starts = (...values: number[]) => values.every((value, index) => bytes[index] === value)
  if (starts(0x50, 0x4b, 0x03, 0x04)) return 'zip'
  if (starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return 'ole2'
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png'
  if (starts(0xff, 0xd8, 0xff)) return 'jpeg'
  if (starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP')
    return 'webp'
  if (starts(0x42, 0x4d)) return 'bmp'
  // pdf.js accepts the header anywhere in the first KiB, as real files need.
  const head = String.fromCharCode(...bytes.subarray(0, 1024))
  return head.includes('%PDF-') ? 'pdf' : 'unknown'
}

/** Office Open XML packages always name their content-types part (OPC). */
function isOfficePackage(bytes: Uint8Array): boolean {
  const name = [...'[Content_Types].xml'].map((char) => char.charCodeAt(0))
  outer: for (
    let index = bytes.indexOf(name[0]!);
    index >= 0;
    index = bytes.indexOf(name[0]!, index + 1)
  ) {
    for (let offset = 1; offset < name.length; offset++)
      if (bytes[index + offset] !== name[offset]) continue outer
    return true
  }
  return false
}

/** Cuts at the character limit and says so. */
function bounded(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars).trimEnd()}\n\n[Text extraction stopped: the ${maxChars}-character limit was reached.]`
}

function ocrLanguages(settings: AgentAttachmentOcrSettings): string[] {
  const codes = [...new Set(settings.languages)].filter((code) => OCR_LANGUAGE_CODES.includes(code))
  return codes.length ? codes : ['eng']
}

export async function extractAttachmentText(
  kind: DocumentKind,
  bytes: Uint8Array,
  context: ExtractionContext,
): Promise<ExtractionResult> {
  const backends = { ...defaultBackends, ...context.backends }
  const { limits, signal } = context
  const magic = sniff(bytes)
  let recognizer: AttachmentRecognizer | undefined
  const stopRecognizer = () => void recognizer?.terminate()
  signal.addEventListener('abort', stopRecognizer, { once: true })
  try {
    check(signal)
    switch (kind) {
      case 'docx':
      case 'pptx':
      case 'xlsx': {
        if (magic === 'ole2') return { ok: false, error: OFFICE_ENCRYPTED }
        if (magic !== 'zip' || !isOfficePackage(bytes)) return { ok: false, error: MISMATCH }
        const text = await backends.office(kind, bytes, signal, limits.maxExtractedChars)
        check(signal)
        return { ok: true, text: bounded(text, limits.maxExtractedChars) }
      }
      case 'workbook': {
        if (magic !== 'zip' && magic !== 'ole2') return { ok: false, error: MISMATCH }
        const xlsx = await backends.convertWorkbook(bytes, signal)
        check(signal)
        const text = await backends.office('xlsx', xlsx, signal, limits.maxExtractedChars)
        check(signal)
        return { ok: true, text: bounded(text, limits.maxExtractedChars) }
      }
      case 'image': {
        if (!['png', 'jpeg', 'webp', 'bmp'].includes(magic)) return { ok: false, error: MISMATCH }
        if (!context.ocr) return { ok: false, error: OCR_OFF }
        recognizer = await backends.recognizer(ocrLanguages(context.ocr))
        const text = await recognizeUntil(recognizer, bytes, signal)
        check(signal)
        return { ok: true, text: bounded(text.trim(), limits.maxExtractedChars) }
      }
      case 'pdf': {
        if (magic !== 'pdf') return { ok: false, error: MISMATCH }
        return await pdfText(bytes, context, backends, (created) => (recognizer = created))
      }
    }
    return { ok: false, error: UNREADABLE }
  } catch (error) {
    if (error instanceof Canceled || signal.aborted) return { ok: false, error: CANCELED }
    if ((error as { name?: unknown } | null)?.name === 'PasswordException')
      return { ok: false, error: PDF_PASSWORD }
    return { ok: false, error: UNREADABLE }
  } finally {
    signal.removeEventListener('abort', stopRecognizer)
    await recognizer?.terminate()
  }
}

async function pdfText(
  bytes: Uint8Array,
  { ocr, limits, signal }: ExtractionContext,
  backends: AttachmentBackends,
  started: (recognizer: AttachmentRecognizer) => void,
): Promise<ExtractionResult> {
  const { pdfjs, options } = await backends.pdfjs()
  check(signal)
  const task = pdfjs.getDocument({
    ...options,
    // pdf.js transfers its input; keep the caller's bytes intact.
    data: new Uint8Array(bytes),
    enableXfa: false,
    verbosity: 0,
  })
  const destroy = () => void task.destroy()
  signal.addEventListener('abort', destroy, { once: true })
  try {
    const document = await task.promise
    const sections: string[] = []
    let length = 0
    let ocrPages = 0
    let recognizer: AttachmentRecognizer | undefined
    const pages = Math.min(document.numPages, limits.maxPdfPages)
    for (let number = 1; number <= pages; number++) {
      check(signal)
      const page = await document.getPage(number)
      const content = await page.getTextContent()
      let text = ''
      for (const item of content.items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '')
      }
      text = text.trim()
      if (text.replace(/\s+/g, '').length < 10) {
        if (!ocr) text ||= `[Page ${number} has no text layer; text recognition (OCR) is off.]`
        else if (ocrPages >= limits.maxOcrPages)
          text ||= `[Page ${number} has no text layer; the OCR page limit was reached.]`
        else {
          ocrPages++
          const view = page.getViewport({ scale: 1 })
          const scale = Math.min(
            limits.ocrDpi / 72,
            limits.ocrMaxPixels / Math.max(view.width, view.height, 1),
          )
          const image = new Uint8Array(await (await backends.rasterize(page, scale)).arrayBuffer())
          check(signal)
          if (!recognizer) {
            recognizer = await backends.recognizer(ocrLanguages(ocr))
            started(recognizer)
          }
          const recognized = (await recognizeUntil(recognizer, image, signal)).trim()
          text = [text, recognized].filter(Boolean).join('\n')
        }
      }
      page.cleanup()
      const section = `--- Page ${number} ---\n${text}`
      const separator = sections.length ? 2 : 0
      if (length + separator + section.length > limits.maxExtractedChars) {
        const room = Math.max(0, limits.maxExtractedChars - length - separator)
        if (room) sections.push(section.slice(0, room).trimEnd())
        return {
          ok: true,
          text: `${sections.join('\n\n')}\n\n[Text extraction stopped: the ${limits.maxExtractedChars}-character limit was reached.]`,
        }
      }
      sections.push(section)
      length += separator + section.length
    }
    if (document.numPages > pages)
      sections.push(
        `[Text extraction stopped: only the first ${pages} of ${document.numPages} pages are read.]`,
      )
    return { ok: true, text: sections.join('\n\n') }
  } finally {
    signal.removeEventListener('abort', destroy)
    await task.destroy()
  }
}

/** the words as text: a line each, a blank line between blocks */
function textOfWords(words: readonly OcrWord[]): string {
  const lines: OcrWord[][] = []
  for (const w of words) (lines[w.line] ??= []).push(w)
  return lines
    .filter(Boolean)
    .map((line, i, all) => {
      const text = joinOcrWords(line.map((w) => w.text))
      return i && all[i - 1]![0]!.block !== line[0]!.block ? `\n${text}` : text
    })
    .join('\n')
}

/** The shared OCR worker (`@gladoffice/ocr`), which takes files of the page's own origin only. */
export async function ocrRecognizer(
  languages: readonly string[],
  assets: OcrAssets,
): Promise<AttachmentRecognizer> {
  const { createOcrWorker, wordsOf } = await import('@gladoffice/ocr')
  const worker = await createOcrWorker([...languages], assets)
  let terminated: Promise<unknown> | undefined
  return {
    async recognize(image) {
      const { data } = await worker.recognize(image as never)
      // the desktop app's own Tesseract answers words only
      return data.text ?? textOfWords(wordsOf(data))
    },
    terminate: () => (terminated ??= worker.terminate().catch(() => {})),
  }
}

function pageAssets(version: string) {
  return attachmentAssetUrls(document.baseURI, version)
}

const defaultBackends: AttachmentBackends = {
  office(kind, bytes, signal, maxChars) {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./agent-attachments-office.worker.ts', import.meta.url), {
        type: 'module',
        name: 'gladoffice-attachment',
      })
      const finish = (done: () => void) => {
        signal.removeEventListener('abort', abort)
        worker.terminate()
        done()
      }
      const abort = () => finish(() => reject(new Canceled()))
      signal.addEventListener('abort', abort, { once: true })
      worker.onmessage = (event: MessageEvent<OfficeWorkerResponse>) =>
        finish(() =>
          event.data.ok ? resolve(event.data.text) : reject(new Error('Unreadable document.')),
        )
      // a crash or an answer that cannot be deserialized ends the read at once, not at
      // the time budget
      worker.onerror = worker.onmessageerror = () =>
        finish(() => reject(new Error('Unreadable document.')))
      const copy = bytes.slice()
      worker.postMessage({ kind, bytes: copy, maxChars } satisfies OfficeWorkerRequest, [
        copy.buffer,
      ])
    })
  },
  async convertWorkbook(bytes, signal) {
    const [{ XlsxWorkerClient }, { defaultXlsxWorker }, { nativeSheetsWorker }] = await Promise.all(
      [
        import('@gladoffice/xlsx-wasm'),
        import('@gladoffice/xlsx-wasm/default-worker'),
        import('@gladoffice/platform/native-sheets'),
      ],
    )
    check(signal)
    const client = new XlsxWorkerClient({
      workerFactory: () => nativeSheetsWorker(defaultXlsxWorker),
    })
    const abort = () => client.dispose()
    signal.addEventListener('abort', abort, { once: true })
    try {
      return await client.convertWorkbook(bytes.slice())
    } finally {
      signal.removeEventListener('abort', abort)
      client.dispose()
    }
  },
  async pdfjs() {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const urls = pageAssets(pdfjs.version)
    pdfjs.GlobalWorkerOptions.workerSrc = urls.pdfWorker
    return {
      pdfjs,
      options: {
        cMapUrl: urls.cMapUrl,
        cMapPacked: true,
        standardFontDataUrl: urls.standardFontDataUrl,
        useWasm: false,
      },
    }
  },
  async rasterize(page, scale) {
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))
    await page.render({ canvas, viewport }).promise
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    canvas.width = canvas.height = 0
    if (!blob) throw new Error('The page could not be rendered.')
    return blob
  },
  async recognizer(languages) {
    const { browserOcrAssets } = await import('@gladoffice/ocr/browser-assets')
    return ocrRecognizer(languages, browserOcrAssets())
  },
}
