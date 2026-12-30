// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type {
  AltChunkHtmlConverter,
  BlankDocxOptions,
  DocumentPass,
  ParsedDocFull,
} from '@gladoffice/docx-engine'
import { defaultEastAsiaFontFor } from '@gladoffice/docs-core/font-list'
import { getLang } from '@gladoffice/docs-core/i18n/locale'
import { defaultPaper } from '@gladoffice/platform/region-settings'
import { openPass } from './model3d-open'

type Parsed = ParsedDocFull

/** what to parse: a file, or a new document from the blank template */
export type ParseSource = { bytes: ArrayBuffer } | { blank: BlankDocxOptions }

/**
 * page to worker: a parse, with the default paper for a section without a size (the worker
 * cannot read the setting), or the docx the page made from an altChunk's HTML
 */
export type ParseWorkerRequest =
  | { id: number; source: ParseSource; paper: { w: number; h: number } }
  | { altChunk: number; docx: ArrayBuffer | null }

/** worker to page: a parse result, or an altChunk's HTML for the page to convert */
export type ParseWorkerResponse =
  | { id: number; ok: true; parsed: Parsed }
  | { id: number; ok: false; error: string; source: ParseSource }
  | { altChunk: number; html: string }

type ParseResult = Exclude<ParseWorkerResponse, { altChunk: number }>

/**
 * Parsing a large .docx (unzip, XML, block model) took the UI thread for
 * seconds to tens of seconds with the "Opening…" screen frozen. The parse
 * runs in a module Worker; the bytes are transferred there and the model
 * (structured-cloneable: plain objects, Maps, typed arrays) comes back with
 * its source bytes and font buffers transferred, not copied. Without Worker
 * support, or when the worker fails, the same parse runs inline.
 *
 * HTML altChunks convert through the Docs HTML import, which needs the page's
 * DOM: the worker sends each chunk's HTML here and parses the docx that comes
 * back, so such a document is still parsed once, in the worker
 * (docs/spec/docs-alt-chunks.md).
 */

let altChunkHtml: AltChunkHtmlConverter | null = null

/** The page's altChunk HTML converter, for inline parses and the worker's alike. */
export function setDocsAltChunkHtmlConverter(fn: AltChunkHtmlConverter | null): void {
  altChunkHtml = fn
}

async function convertForWorker(w: Worker, altChunk: number, html: string): Promise<void> {
  let docx: Uint8Array | null = null
  try {
    docx = (await altChunkHtml?.(html)) ?? null
  } catch {
    // a chunk that cannot be converted shows nothing, as inline
  }
  const buffer = docx ? (docx.slice().buffer as ArrayBuffer) : null
  w.postMessage({ altChunk, docx: buffer } satisfies ParseWorkerRequest, buffer ? [buffer] : [])
}

let worker: Worker | null = null
let nextId = 0
const pending = new Map<number, { source: ParseSource; resolve: (r: ParseResult) => void }>()

function getWorker(): Worker | null {
  if (worker) return worker
  if (typeof Worker === 'undefined') return null
  try {
    worker = new Worker(new URL('./parse-worker.ts', import.meta.url), { type: 'module' })
  } catch {
    return null
  }
  const w = worker
  worker.onmessage = (e: MessageEvent<ParseWorkerResponse>) => {
    if ('altChunk' in e.data) return void convertForWorker(w, e.data.altChunk, e.data.html)
    const waiting = pending.get(e.data.id)
    if (!waiting) return
    pending.delete(e.data.id)
    waiting.resolve(e.data)
  }
  // a crashed worker (out of memory on a huge file) fails every waiting parse;
  // they fall back inline and the next parse starts a fresh worker
  worker.onerror = () => {
    const waiting = [...pending.entries()]
    pending.clear()
    worker?.terminate()
    worker = null
    // a file's transferred buffer is empty by now
    for (const [id, { source, resolve }] of waiting)
      resolve({ id, ok: false, error: 'parse worker failed', source })
  }
  return worker
}

/** how parses ran, for probes and troubleshooting */
const parseStats = { worker: 0, inline: 0 }

interface ParseOffThreadOptions {
  /** the caller hands the bytes over: their buffer is transferred to the worker
   *  and the view detaches. Default copies, since a save reparse may pass the
   *  live document's own source bytes (an unchanged save returns them as is) */
  owned?: boolean
}

export async function parseDocxOffThread(
  bytes: Uint8Array,
  options: ParseOffThreadOptions = {},
): Promise<Parsed> {
  // a 3D model is read before the engine parses its picture (docs/spec/docs-model3d.md)
  const pass = await openPass(bytes)
  const parsed = await parseBytes(pass.bytes, pass.bytes === bytes ? options : { owned: true })
  pass.parsed(parsed)
  return parsed
}

// the worker loads the pass with the engine; here, on the UI thread, it loads on use
const documentPass: DocumentPass = async (xml, pkg) =>
  xml.includes('<w:dataBinding')
    ? (await import('@gladoffice/docs-core/docx-data-binding')).refreshDataBindings(xml, pkg)
    : xml

async function parseInline(
  source: ParseSource,
  paper: { w: number; h: number },
  workerError?: string,
): Promise<Parsed> {
  const engine = await import('./engine-on-use').catch((error: unknown) => {
    // without the page's parser (offline) the worker's own error says what is wrong
    throw workerError ? new Error(workerError) : error
  })
  parseStats.inline++
  engine.setAltChunkHtmlConverter(altChunkHtml)
  const bytes =
    'blank' in source ? await engine.buildBlankDocx(source.blank) : new Uint8Array(source.bytes)
  return engine.parseDocx(bytes, { paper, documentPass })
}

async function parseSource(source: ParseSource): Promise<Parsed> {
  const paper = defaultPaper()
  const w = getWorker()
  // a new document does not wait for a large file in the worker
  if (!w || ('blank' in source && pending.size)) return parseInline(source, paper)
  const response = await new Promise<ParseResult>((resolve) => {
    const id = ++nextId
    pending.set(id, { source, resolve })
    w.postMessage(
      { id, source, paper } satisfies ParseWorkerRequest,
      'bytes' in source ? [source.bytes] : [],
    )
  })
  if (response.ok) {
    parseStats.worker++
    return response.parsed
  }
  // a parse error surfaces the same way inline (the caller reports it);
  // a lost buffer (worker crash) is the one case with nothing to retry on
  if ('bytes' in response.source && response.source.bytes.byteLength === 0)
    throw new Error(response.error)
  return parseInline(response.source, paper, response.error)
}

function parseBytes(bytes: Uint8Array, options: ParseOffThreadOptions): Promise<Parsed> {
  const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
  return parseSource({
    bytes: (options.owned && whole ? bytes.buffer : bytes.slice().buffer) as ArrayBuffer,
  })
}

/** A new document, from the blank template: on the default paper, as Word's follows the regional settings. */
export function parseBlankOffThread(): Promise<Parsed> {
  return parseSource({
    blank: {
      eastAsiaFont: defaultEastAsiaFontFor(getLang()),
      paperSize: defaultPaper(),
      wordDefaults: true,
    },
  })
}

if (typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__docsParseStats = parseStats
}
