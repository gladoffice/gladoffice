// SPDX-License-Identifier: Apache-2.0
/**
 * One fuzz-smoke case (docs/spec/quality.md, Malformed files): opens one file with the
 * same parser the web app uses for its kind, in this process, and prints one JSON line
 * with the outcome. `tools/fuzz-smoke.mjs` bundles this file with esbuild and runs it
 * once per case in a child process with a time and memory limit.
 *
 *   node open.mjs <kind> <file>      kind: docx xlsx csv pptx pdf md html glad music
 *                                         musicxml midi abc archive epub fbz font eml msg
 *                                         ics vcf ipynb psd tiff heic tga raw
 *   node open.mjs seed-glad <out>    writes a small .glad seed (the repo has none)
 *   node open.mjs seed-midi <in.gladmusic> <out>
 *
 * The opener's own rejection (an Error) is the expected way to refuse a broken file and
 * counts as "rejected". Anything thrown outside the awaited call (an uncaught exception or
 * unhandled rejection) is reported as "uncaught": in the app it escapes the open path's
 * error handling.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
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
      await import('@gladoffice/xlsx-gateway/glad/csv-import')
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
    const { renderPage, deviceScale } = await import('../../apps/pdf/src/engine/pdfium/render')
    const { extractPageText } = await import('../../apps/pdf/src/engine/pdfium/text')
    configurePdfium({
      wasmBinary: readFileSync(
        createRequire(join(REPO, 'apps/pdf/package.json')).resolve('@embedpdf/pdfium/pdfium.wasm'),
      ),
    })
    const doc = await PdfDocument.open(bytes)
    const infos = doc.allPageInfos()
    // what the viewer does first: the first pages at screen size, their text
    for (let i = 0; i < Math.min(3, infos.length); i++) {
      renderPage(doc, i, { scale: deviceScale(infos[i], 1, 1) })
      extractPageText(doc, i)
    }
    doc.dispose()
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
    const { readGlad } = await import('../../packages/artboard/src/export/glad-package')
    const doc = await readGlad(bytes)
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
  async abc(bytes) {
    const { importAbc } = await import('@gladoffice/music-core')
    const { doc } = importAbc(new TextDecoder().decode(bytes))
    return `${doc.tracks?.length ?? 0} tracks`
  },
  // the viewers (docs/spec/viewers.md): the packages' own readers, as the viewer and the CLI
  async archive(bytes, name) {
    const { readArchive } = await import('@gladoffice/viewer-archive/archive')
    const archive = await readArchive(name, bytes)
    // what the viewer unpacks: an entry the user opens (the first few here)
    let unpacked = 0
    for (const entry of archive.entries.filter((e) => !e.dir && !e.blocked).slice(0, 8))
      unpacked += (await entry.read()).length
    return `${archive.entries.length} entries, ${unpacked} bytes unpacked`
  },
  async epub(bytes) {
    const { openEpub } = await import('../../packages/cli/src/formats/epub')
    const book = await openEpub(bytes)
    return `${book.chapters.length} chapters`
  },
  async fbz(bytes) {
    const { unpackFbz } = await import('@gladoffice/ebook/fbz')
    const { openFb2 } = await import('../../packages/cli/src/formats/epub')
    const book = openFb2(new TextDecoder().decode(unpackFbz(bytes)))
    return `${book.chapters.length} chapters`
  },
  async font(bytes) {
    const { fontFile } = await import('@gladoffice/viewer-font/load')
    const { readFont } = await import('@gladoffice/viewer-font/sfnt')
    const { groupByBlock } = await import('@gladoffice/viewer-font/blocks')
    const font = readFont((await fontFile(bytes)).sfnt)
    return `${groupByBlock(font.chars ?? []).length} blocks`
  },
  async eml(bytes) {
    const { parseEml } = await import('@gladoffice/viewer-email/mime')
    const message = parseEml(bytes)
    return `${message.attachments?.length ?? 0} attachments`
  },
  async msg(bytes) {
    const { parseMsg } = await import('@gladoffice/viewer-email/msg')
    const message = await parseMsg(bytes)
    return `${message.attachments?.length ?? 0} attachments`
  },
  async ics(bytes) {
    const { fileText } = await import('@gladoffice/viewer-calendar/lines')
    const { parseIcs, expand } = await import('@gladoffice/viewer-calendar/ics')
    const { events } = parseIcs(await fileText(bytes))
    // the month the viewer shows first, around the first event, and a year of months
    const start = events[0]?.start ?? new Date(Date.UTC(2026, 0, 1))
    let shown = 0
    for (let m = 0; m < 12; m++) {
      const from = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m, -7))
      shown += expand(events, from, new Date(from.getTime() + 45 * 86400000)).length
    }
    return `${events.length} events, ${shown} shown`
  },
  async vcf(bytes) {
    const { fileText } = await import('@gladoffice/viewer-calendar/lines')
    const { parseVcf } = await import('@gladoffice/viewer-calendar/vcard')
    return `${parseVcf(await fileText(bytes)).length} contacts`
  },
  async ipynb(bytes) {
    const { parseNotebook } = await import('@gladoffice/viewer-notebook/nbformat')
    const notebook = parseNotebook(new TextDecoder().decode(bytes))
    return `${notebook.cells?.length ?? 0} cells`
  },
  // the Image editor's decoders (image-editor formats.worker.ts and the open path)
  async psd(bytes) {
    const { decodePsd } = await import('../../packages/image-editor/src/formats/psd')
    const { width, height, layers } = decodePsd(bytes)
    return `${width}x${height}, ${layers.length} layers`
  },
  async tiff(bytes) {
    const { decodeTiff } = await import('../../packages/image-editor/src/formats/tiff')
    const p = decodeTiff(bytes)
    return `${p.width}x${p.height}`
  },
  async heic(bytes) {
    // the container parse (the decode itself needs a canvas)
    const { readHeif } = await import('../../packages/image-editor/src/formats/heic')
    const image = readHeif(bytes)
    return `${image.width ?? '?'}x${image.height ?? '?'}`
  },
  async tga(bytes) {
    const { decodeTga } = await import('../../packages/image-editor/src/formats/tga')
    const p = decodeTga(bytes)
    return `${p.width}x${p.height}`
  },
  // the Beta editors: 3D models (core's reader, as the 3D editor and viewer open them)
  async model3d(bytes, name) {
    await dom()
    const { SceneDoc } = await import('../../packages/scene3d-core/src/doc/index')
    const doc = await SceneDoc.open(bytes, name)
    const nodes = doc.describe().length
    doc.dispose()
    return `${nodes} nodes`
  },
  // the SVG editor's import: SVG, Lottie JSON, dotLottie
  async svg(bytes) {
    await dom()
    const { readSvgFile } = await import('../../apps/svg/src/io/svg-file')
    const { project } = readSvgFile(new TextDecoder().decode(bytes), 'drawing.svg')
    return `${project.layers?.length ?? 0} layers`
  },
  async lottie(bytes, name) {
    await dom()
    const { importLottie } = await import('../../apps/svg/src/io/lottie-import')
    const json = name.endsWith('.lottie')
      ? (await import('../../apps/svg/src/dotlottie')).dotLottieAnimation(bytes)
      : JSON.parse(new TextDecoder().decode(bytes))
    const { project } = importLottie(json)
    return `${project.layers?.length ?? 0} layers`
  },
  // the Video kind's HyperFrames import: the composition read and cleaned (the measuring
  // frame needs a browser)
  async hyperframes(bytes) {
    await dom()
    const { compositionFiles } = await import('../../packages/artboard/src/export/hyperframes/read')
    const { cleanComposition } =
      await import('../../packages/artboard/src/export/hyperframes/import')
    const found = compositionFiles(bytes)
    if (!found) throw new Error('no composition')
    const clean = cleanComposition(found.html, found.files)
    return `${clean.html.length} chars, ${found.files.size} files`
  },
  async raw(bytes) {
    const { rawPreview } = await import('../../packages/image-editor/src/formats/raw-preview')
    const preview = rawPreview(bytes)
    return preview ? `${preview.jpeg.length} bytes preview` : 'no preview'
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
  const { writeGlad } = await import('../../packages/artboard/src/export/glad-package')
  const doc = createDocument({ width: 1280, height: 720, name: 'Seed' })
  doc.pages[0].elements = [createText({ id: 'title', text: 'A seed design' })]
  writeFileSync(out, await writeGlad(doc))
}

async function seedMidi(input, out) {
  const { parseMusicFile, exportMidi } = await import('@gladoffice/music-core')
  writeFileSync(out, exportMidi(parseMusicFile(readFileSync(input))).bytes)
}

/** Where two values first differ as JSON, or nothing. */
function difference(a, b, at = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const found = difference(a[key], b[key], `${at}.${key}`)
      if (found) return found
    }
    return
  }
  return `${at}: ${String(JSON.stringify(a)).slice(0, 80)}, saved ${String(JSON.stringify(b)).slice(0, 80)}`
}

/**
 * What the campaign asks of a file that opened: saved and opened again it is the same.
 * Resolves to what differs, or nothing. Word, Excel and PowerPoint files go through
 * tools/roundtrip instead, which compares them after edits.
 */
const AGAIN = {
  async glad(bytes) {
    const { readGlad, writeGlad } = await import('../../packages/artboard/src/export/glad-package')
    const doc = await readGlad(bytes)
    const back = await readGlad(await writeGlad(doc))
    return difference(contentOf(doc), contentOf(back))
  },
  music: (bytes) => scoreAgain((core) => core.parseMusicFile(bytes)),
  musicxml: (bytes) => scoreAgain(async (core) => (await core.importMusicXml(bytes)).doc),
  midi: (bytes) => scoreAgain((core) => core.importMidi(bytes).doc),
  async pdf(bytes) {
    const { PdfDocument } = await import('../../apps/pdf/src/engine/pdfium/document')
    const { extractPageText } = await import('../../apps/pdf/src/engine/pdfium/text')
    const read = async (file) => {
      const doc = await PdfDocument.open(file)
      const pages = doc.allPageInfos()
      return { doc, pages, text: pages.slice(0, 3).map((_, i) => extractPageText(doc, i)) }
    }
    const first = await read(bytes)
    const back = await read(first.doc.save())
    // the process goes on to the next file: what stays open fills PDFium's memory
    for (const { doc } of [first, back]) doc.dispose()
    return difference([first.pages.length, first.text], [back.pages.length, back.text])
  },
  async svg(bytes) {
    const { readSvgFile, savedArtwork } = await import('../../apps/svg/src/io/svg-file')
    const { project } = readSvgFile(new TextDecoder().decode(bytes), 'drawing.svg')
    // the drawing without GladOffice's own data, as another program and the import read it
    const back = readSvgFile(savedArtwork(project), 'drawing.svg').project
    const types = (p) =>
      Object.values(p.nodes)
        .map((node) => node.type)
        .sort()
    return difference(types(project), types(back))
  },
  // the CLI's extraction: nothing lands beside the folder it was given
  async archive(bytes, name) {
    const { readArchive } = await import('@gladoffice/viewer-archive/archive')
    const { extractEntries } = await import('../../packages/cli/src/formats/viewer-save')
    const { entries } = await readArchive(name, bytes)
    const around = mkdtempSync(join(tmpdir(), 'fuzz-archive-'))
    try {
      const ctx = { cwd: around, env: process.env, warn() {} }
      await extractEntries(entries, join(around, 'a/b/out'), join(around, name), ctx, false)
      const beside = [around, join(around, 'a'), join(around, 'a/b')].flatMap((dir) =>
        readdirSync(dir),
      )
      if (beside.join() !== 'a,b,out') return { outcome: 'outside', detail: beside.join() }
    } finally {
      rmSync(around, { recursive: true, force: true })
    }
  },
}

/** a design without what each save writes anew */
const contentOf = ({ updatedAt: _, ...doc }) => doc

async function scoreAgain(read) {
  const core = await import('@gladoffice/music-core')
  const doc = await read(core)
  const back = core.parseMusicFile(core.serialize(doc))
  return difference(core.serializeText(doc).split('\n'), core.serializeText(back).split('\n'))
}

async function openAndSave({ kind, file }) {
  uncaught = null
  const bytes = new Uint8Array(readFileSync(file))
  let outcome = 'ok'
  let detail
  try {
    detail = await OPENERS[kind](bytes, basename(file))
  } catch (error) {
    outcome = refusal(error)
    detail = describe(error)
  }
  if (outcome === 'ok' && AGAIN[kind])
    try {
      const differs = await AGAIN[kind](bytes, basename(file))
      if (differs) ({ outcome, detail } = { outcome: 'differs', detail: differs, ...differs })
    } catch (error) {
      outcome = 'differs'
      detail = `opens, but its save does not: ${describe(error)}`
    }
  await new Promise((resolve) => setTimeout(resolve, 5))
  return uncaught ? { outcome: 'uncaught', detail: uncaught } : { outcome, detail }
}

/** One answer a line for each case the campaign writes to the input. */
async function serve() {
  for await (const line of createInterface({ input: process.stdin }))
    process.stdout.write(`${JSON.stringify(await openAndSave(JSON.parse(line)))}\n`)
}

function refusal(error) {
  if (error instanceof RangeError && /call stack/i.test(error.message)) return 'stack'
  return error instanceof Error ? 'rejected' : 'non-error'
}

async function main() {
  const [kind, file, out] = process.argv.slice(2)
  if (kind === 'serve') return serve()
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
    outcome = refusal(error)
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
