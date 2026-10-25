// SPDX-License-Identifier: Apache-2.0
/**
 * One fuzz-smoke case (docs/spec/quality.md, Malformed files): opens one file with the
 * same parser the web app uses for its kind, in this process, and prints one JSON line
 * with the outcome. `tools/fuzz-smoke.mjs` bundles this file with esbuild and runs it
 * once per case in a child process with a time and memory limit.
 *
 *   node open.mjs <kind> <file>      kind: docx xlsx csv pptx pdf md html glad music
 *                                         musicxml midi
 *   node open.mjs seed-glad <out>    writes a small .glad seed (the repo has none)
 *   node open.mjs seed-midi <in.gladmusic> <out>
 *
 * The opener's own rejection (an Error) is the expected way to refuse a broken file and
 * counts as "rejected". Anything thrown outside the awaited call (an uncaught exception or
 * unhandled rejection) is reported as "uncaught": in the app it escapes the open path's
 * error handling.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker as ThreadWorker } from 'node:worker_threads'

const REPO = process.env.FUZZ_REPO ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..')

let uncaught = null
const noteUncaught = (kind) => (error) => {
  uncaught ??= `${kind}: ${describe(error)}`
}
process.on('uncaughtException', noteUncaught('uncaughtException'))
process.on('unhandledRejection', noteUncaught('unhandledRejection'))

function describe(error) {
  if (error instanceof Error) return `${error.name}: ${String(error.message).slice(0, 300)}`
  return `non-Error thrown: ${String(error).slice(0, 300)}`
}

/**
 * The Web Worker the app's Markdown parse runs in, as a worker thread: the bundled
 * `markup-worker-node.js` next to this file stands in for `markup-worker.ts`, so the
 * parse here has the app's time limit and is terminated like it.
 */
class ThreadWebWorker {
  constructor(url) {
    const name = basename(String(url instanceof URL ? url.pathname : url))
    if (name !== 'markup-worker.ts') throw new Error(`no worker thread for ${name}`)
    const here = dirname(fileURLToPath(import.meta.url))
    this.thread = new ThreadWorker(join(here, 'markup-worker-node.js'))
    this.onmessage = null
    this.onerror = null
    this.thread.on('message', (data) => this.onmessage?.({ data }))
    this.thread.on('error', (error) =>
      this.onerror?.({ message: error.message, preventDefault() {} }),
    )
  }
  postMessage(message) {
    this.thread.postMessage(message)
  }
  terminate() {
    void this.thread.terminate()
  }
}
globalThis.Worker ??= ThreadWebWorker

/** Opens `bytes` the way the web app opens a file of `kind`; resolves to a short summary. */
const OPENERS = {
  async docx(bytes) {
    // the Docs mount's XML part limit (validateDocsFamily) before the parse worker
    const { assertXmlPartsWithinLimit } = await import('@gladoffice/platform/zip-parts')
    assertXmlPartsWithinLimit(bytes)
    const { parseDocx } = await import('@gladoffice/docx-engine')
    const parsed = await parseDocx(bytes)
    return `${parsed.blocks?.length ?? 0} blocks`
  },
  async xlsx(bytes, name) {
    const engine = await xlsxEngine()
    const meta = engine.open(bytes, name, 'en', null)
    return readSheets(engine, meta)
  },
  async csv(bytes, name) {
    const { blankXlsxBuffer, decodeCsvBuffer } =
      await import('@gladoffice/xlsx-gateway/gateway/csv-import')
    const engine = await xlsxEngine()
    const text = new TextEncoder().encode(decodeCsvBuffer(bytes, 'windows-1252'))
    const opened = engine.open_csv(text, new Uint8Array(await blankXlsxBuffer()), name, 'en')
    return readSheets(engine, opened.metadata)
  },
  async pptx(bytes) {
    const { importPptx } = await import('@gladoffice/pptx-artboard')
    const { doc } = await importPptx(bytes)
    return `${doc.pages.length} slides`
  },
  async pdf(bytes) {
    const { configurePdfium } = await import('../../apps/pdf/src/engine/pdfium/module')
    const { PdfDocument } = await import('../../apps/pdf/src/engine/pdfium/document')
    const { renderPage, renderThumbnail, deviceScale } =
      await import('../../apps/pdf/src/engine/pdfium/render')
    const { extractPageText } = await import('../../apps/pdf/src/engine/pdfium/text')
    configurePdfium({
      wasmBinary: readFileSync(
        createRequire(join(REPO, 'apps/pdf/package.json')).resolve('@embedpdf/pdfium/pdfium.wasm'),
      ),
    })
    const doc = await PdfDocument.open(bytes)
    const infos = doc.allPageInfos()
    // what the viewer does first: thumbnails, the first pages at screen size, their text
    for (let i = 0; i < Math.min(3, infos.length); i++) {
      renderThumbnail(doc, i, 160)
      renderPage(doc, i, { scale: deviceScale(infos[i], 1, 1) })
      extractPageText(doc, i)
    }
    return `${infos.length} pages`
  },
  async md(bytes) {
    await dom()
    const { importMarkdownFile } = await import('../../apps/docs/src/renderer/markdown-files')
    const result = await importMarkdownFile(bytes)
    return result.ok ? 'imported' : `refused (${result.diagnostics.map((d) => d.code)})`
  },
  async html(bytes) {
    await dom()
    const { decodeText } = await import('@gladoffice/platform')
    const { importHtml } = await import('../../apps/docs/src/renderer/html-import')
    const decoded = decodeText(bytes)
    if (!decoded) return 'refused (not text)'
    const result = await importHtml(decoded.text)
    return result.ok ? 'imported' : `refused (${result.diagnostics.map((d) => d.code)})`
  },
  async glad(bytes) {
    const { parseGladOfficeFile } =
      await import('../../packages/artboard/src/export/gladoffice-file')
    const doc = parseGladOfficeFile(new TextDecoder().decode(bytes))
    return `${doc.pages.length} pages`
  },
  async music(bytes) {
    const { parseMusicFile } = await import('@gladoffice/music-core')
    const doc = parseMusicFile(bytes)
    return `${doc.tracks?.length ?? 0} tracks`
  },
  async musicxml(bytes) {
    const { importMusicXml } = await import('@gladoffice/music-core')
    const { doc } = await importMusicXml(bytes)
    return `${doc.tracks?.length ?? 0} tracks`
  },
  async midi(bytes) {
    const { importMidi } = await import('@gladoffice/music-core')
    const { doc } = importMidi(bytes)
    return `${doc.tracks?.length ?? 0} tracks`
  },
}

let engineReady = null
function xlsxEngine() {
  engineReady ??= (async () => {
    const wasm = await import('../../packages/xlsx-wasm/generated/gladoffice_xlsx_wasm.js')
    const path = join(REPO, 'packages/xlsx-wasm/generated/gladoffice_xlsx_wasm_bg.wasm')
    await wasm.default({ module_or_path: readFileSync(path) })
    return new wasm.XlsxEngine()
  })()
  return engineReady
}

/** The first rows of every sheet, as the grid reads them after opening. */
function readSheets(engine, meta) {
  for (const sheet of meta.sheets ?? []) {
    if (sheet.chartSheet || !(sheet.rowCount > 0) || !(sheet.columnCount > 0)) continue
    engine.read_range(meta.sessionId, sheet.id, {
      startRow: 0,
      endRow: Math.min(199, sheet.rowCount - 1),
      startColumn: 0,
      endColumn: Math.min(49, sheet.columnCount - 1),
    })
  }
  return `${meta.sheets?.length ?? 0} sheets`
}

let domReady = null
const dom = () => (domReady ??= import('../../packages/cli/src/dom').then((m) => m.ensureDom()))

async function seedGlad(out) {
  const { createDocument, createText } = await import('../../packages/artboard/src/utils/factory')
  const { serializeDoc } = await import('../../packages/artboard/src/export/gladoffice-file')
  const doc = createDocument({ width: 1280, height: 720, name: 'Seed' })
  doc.pages[0].elements = [createText({ id: 'title', text: 'A seed design' })]
  writeFileSync(out, serializeDoc(doc))
}

async function seedMidi(input, out) {
  const { parseMusicFile, exportMidi } = await import('@gladoffice/music-core')
  writeFileSync(out, exportMidi(parseMusicFile(readFileSync(input))).bytes)
}

async function main() {
  const [kind, file, out] = process.argv.slice(2)
  if (kind === 'seed-glad') return seedGlad(file)
  if (kind === 'seed-midi') return seedMidi(file, out)
  const open = OPENERS[kind]
  if (!open) throw new Error(`unknown kind ${kind}`)
  const bytes = new Uint8Array(readFileSync(file))
  const started = performance.now()
  let outcome
  let detail
  try {
    detail = await open(bytes, basename(file))
    outcome = 'ok'
  } catch (error) {
    outcome = error instanceof Error ? 'rejected' : 'non-error'
    if (error instanceof RangeError && /call stack/i.test(error.message)) outcome = 'stack'
    detail = describe(error)
  }
  // a late timer or rejection from the open still counts against it
  await new Promise((resolve) => setTimeout(resolve, 50))
  const ms = Math.round(performance.now() - started)
  const rss = process.memoryUsage().rss
  report({ outcome: uncaught ? 'uncaught' : outcome, detail: uncaught ?? detail, ms, rss }, 0)
}

/** One JSON line, then exit once it is written (a pipe is asynchronous; jsdom and wasm
 * keep handles open, so the process would not end by itself). */
function report(result, code) {
  process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(code))
}

main().catch((error) => report({ outcome: 'harness', detail: describe(error) }, 2))
