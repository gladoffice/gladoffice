// SPDX-License-Identifier: Apache-2.0
/**
 * Docs fidelity harness (tools/docs-fidelity/README.md): how faithfully the Docs editor shows
 * real Word files, measured against LibreOffice. For every .docx: LibreOffice → PDF → PNGs
 * and words (the reference), the editor in headless Chromium → PNG per page and words
 * (ours), then page count, per-page similarity and word positions. One JSON line per file
 * goes to <out>/results.jsonl, and the run ends with summary.md, summary.json and
 * worst.html (report.mjs).
 *
 *   node tools/docs-fidelity/run.mjs --sample 500 --seed 1 --out s500
 *   node tools/docs-fidelity/run.mjs --out full
 *   node tools/docs-fidelity/run.mjs --out try path/a.docx path/b.docx
 *
 * Needs a running build of the web app (default http://127.0.0.1:4179/), soffice, pdftoppm,
 * pdftotext and pdfinfo. See `--help` for the options.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, setPriority } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { corpusFiles, CorpusTimeout, noteProgress, withTimeout } from '../corpus/corpus.mjs'
import { readDocx } from './docx.mjs'
import { checkFontconfig, writeFontconfig } from './fonts.mjs'
import { convertToPdf, pdfFonts, pdfPages, pdfWords, renderPages, run } from './lo.mjs'
import { readWordReference, wordReferenceDir } from './word-ref.mjs'
import { captureDocument, openInEditor, waitSettled } from './ours.mjs'
import { readResults, writeReport } from './report.mjs'
import { runFolder, TMP } from './paths.mjs'
import { docxRows, fileId as idOf, parseManifest, stratifiedSample } from './select.mjs'
import { fileScores, readPngGray, scorePage, textScores } from './score.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')

const HELP = `usage: node tools/docs-fidelity/run.mjs [options] [file.docx ...]

selection (default: every high-confidence .docx of the manifest)
  --manifest FILE     corpus manifest (default ${join(TMP, 'office-corpus/MANIFEST.tsv')})
  --dir DIR           walk DIR for .docx instead of reading the manifest (CORPUS_DIRS also works)
  --confidence C      high (default), medium or any
  --flag NAME         only files with this flag (repeat for all of several)
  --sample N          a stratified sample of N files (every flag represented)
  --seed S            the sample's seed (default 1)
  --max-bytes N       only files up to N bytes (manifest size)
  --limit N           the first N files after selection, sorted by path
output
  --out DIR|NAME      run folder, or a name under ${join(TMP, 'docs-fidelity')} (default run); resumable
  --images MODE       worst (default: the worst page of each file), all, none
  --retry-errors      run again the files whose last result is an error
  --keep-work         keep each file's PDF and PNGs under <out>/work
  --no-report         do not write summary.md and worst.html at the end
  --worst N           files in worst.html (default 40)
run
  --word-pdfs DIR     Word's own PDFs (manifest.tsv, log.tsv, word-ref.mjs): the reference for
                      every file Word converted, LibreOffice for the others (default
                      DOCS_FIDELITY_WORD_PDFS, else the newest fixtures/corpus/word-pdf/*; none: off)
  --url URL           the web app (default http://127.0.0.1:4179/)
  --workers N         files at a time, each with its own browser (default 1)
  --timeout S         seconds per file (default 240)
  --dpi N             page pictures at N dpi (default 96, the editor's own scale)
  --max-pages N       pages compared per file; more are counted only (default 30)
  --nice N            niceness for the run and its children (default 10)
`

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    manifest: { type: 'string', default: join(TMP, 'office-corpus/MANIFEST.tsv') },
    dir: { type: 'string', multiple: true },
    confidence: { type: 'string', default: 'high' },
    flag: { type: 'string', multiple: true },
    sample: { type: 'string' },
    seed: { type: 'string', default: '1' },
    limit: { type: 'string' },
    'max-bytes': { type: 'string' },
    out: { type: 'string', default: join(TMP, 'docs-fidelity/run') },
    images: { type: 'string', default: 'worst' },
    'retry-errors': { type: 'boolean', default: false },
    'keep-work': { type: 'boolean', default: false },
    'no-report': { type: 'boolean', default: false },
    worst: { type: 'string', default: '40' },
    url: { type: 'string', default: 'http://127.0.0.1:4179/' },
    'word-pdfs': { type: 'string' },
    workers: { type: 'string', default: '1' },
    timeout: { type: 'string', default: '240' },
    dpi: { type: 'string', default: '96' },
    'max-pages': { type: 'string', default: '30' },
    nice: { type: 'string', default: '10' },
    help: { type: 'boolean', default: false },
  },
})
if (args.help) {
  console.log(HELP)
  process.exit(0)
}

const OUT = runFolder(args.out)
const DPI = Number(args.dpi)
const MAX_PAGES = Number(args['max-pages'])
const TIMEOUT_MS = Number(args.timeout) * 1000
const WORD_LIMIT = 60_000
/** a file whose score is at least this has no picture to look at */
const IMAGE_ABOVE = 0.995
const IMAGE_PANEL_WIDTH = 480

try {
  setPriority(0, Number(args.nice))
} catch {
  // not allowed to change it: carry on
}
// Chromium and soffice write to the temp folder; /tmp is a small tmpfs on this box (AGENTS.md)
process.env.TMPDIR ??= join(homedir(), '.cache/gladoffice-e2e-tmp')
mkdirSync(process.env.TMPDIR, { recursive: true })
mkdirSync(join(OUT, 'images'), { recursive: true })
process.env.CORPUS_PROGRESS ??= join(OUT, 'progress.txt')

/** Word's PDFs, when the run compares against Word (--word-pdfs) */
const WORD_DIR = wordReferenceDir(args['word-pdfs'], ROOT)
const wordRef = WORD_DIR ? readWordReference(resolve(WORD_DIR)) : null

/** the fontconfig file soffice runs with (fonts.mjs), written by main() */
let fontconfig = null
/** this many files in a row failing on a broken Home page end the run: the rest would fail the same */
const HOME_FAILURES_STOP = 5
let homeFailures = 0
// a stray rejection from a browser call must cost at most its file, never the run
process.on('unhandledRejection', (error) => {
  console.error(`unhandled rejection (ignored): ${firstLine(error)}`)
})

/** The Word page counts of the pagination corpus (apps/docs/tests/pagination-corpus), by file name. */
function wordBaselines() {
  const dir = join(ROOT, 'apps/docs/tests/pagination-corpus')
  const read = (name) =>
    existsSync(join(dir, name)) ? JSON.parse(readFileSync(join(dir, name), 'utf8')) : {}
  return { word: read('baseline-word.json'), lo: read('baseline-lo.json') }
}

/** The files to run: manifest rows (or bare paths), filtered and sampled. */
function selectFiles() {
  const manifestPath = resolve(args.manifest)
  const root = dirname(manifestPath)
  const byPath = new Map()
  if (existsSync(manifestPath))
    for (const row of parseManifest(readFileSync(manifestPath, 'utf8'))) byPath.set(row.path, row)
  const bare = (file) => ({
    path: file,
    flags: [],
    kind: 'docx',
    confidence: '',
    source: '',
    application: '',
    appVersion: '',
  })
  let rows
  if (positionals.length || args.dir?.length || process.env.CORPUS_DIRS) {
    const found = positionals.length
      ? positionals.map((p) => resolve(p))
      : corpusFiles(
          /\.docx$/i,
          args.dir?.map((d) => resolve(d)),
        )
    rows = found.map((file) => {
      const rel = relative(root, file)
      return { ...(byPath.get(rel) ?? bare(file)), abs: file }
    })
  } else {
    rows = docxRows([...byPath.values()], {
      confidence: args.confidence,
      flags: args.flag ?? [],
    }).map((row) => ({
      ...row,
      abs: join(root, row.path),
    }))
  }
  if (args['max-bytes'])
    rows = rows.filter((row) => !Number(row.size) || Number(row.size) <= Number(args['max-bytes']))
  if (args.flag?.length) rows = rows.filter((row) => args.flag.every((f) => row.flags.includes(f)))
  if (args.sample) rows = stratifiedSample(rows, Number(args.sample), Number(args.seed))
  rows.sort((a, b) => a.path.localeCompare(b.path))
  if (args.limit) rows = rows.slice(0, Number(args.limit))
  return rows
}

const firstLine = (error) =>
  String(error?.message ?? error)
    .split('\n')[0]
    .slice(0, 300)

/** One side by side picture: LibreOffice, ours and their difference, panels `IMAGE_PANEL_WIDTH` wide. */
async function composite(loPng, ourPng, [width, height], target, signal) {
  const h = Math.max(2, Math.round((IMAGE_PANEL_WIDTH * height) / width / 2) * 2)
  const scale = `scale=${IMAGE_PANEL_WIDTH}:${h}:flags=bilinear`
  const r = await run(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-i',
      loPng,
      '-i',
      ourPng,
      '-filter_complex',
      `[0:v]${scale},format=gray[a];[1:v]${scale},format=gray[b];[a]split[a1][a2];[b]split[b1][b2];` +
        `[a2][b2]blend=all_mode=difference,negate[d];[a1][b1][d]hstack=inputs=3,format=yuvj420p`,
      '-frames:v',
      '1',
      '-q:v',
      '5',
      target,
    ],
    { timeout: 60_000, signal },
  )
  if (r.code !== 0) throw new Error(`ffmpeg: ${r.stderr.trim().split('\n').pop()}`)
}

/** All the work for one file; fills and returns its result. */
async function processFile(row, worker, signal) {
  const id = idOf(row)
  const work = join(OUT, 'work', id)
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  const baselines = worker.baselines
  const stem = basename(row.path).replace(/\.docx$/i, '')
  const result = {
    id,
    path: row.path,
    sha256: row.sha256 || undefined,
    source: row.source || undefined,
    application: row.application || undefined,
    appVersion: row.appVersion || undefined,
    size: Number(row.size) || undefined,
    flags: row.flags,
    confidence: row.confidence || undefined,
    wordPages: baselines.word[stem]?.pages,
    wordSource: baselines.word[stem]?.pages ? 'baseline' : undefined,
    loBaselinePages: baselines.lo[stem]?.pages,
    errors: [],
    ms: {},
  }
  const t0 = Date.now()
  const lap = (name, since) => (result.ms[name] = Date.now() - since)
  const fail = (stage, error) =>
    result.errors.push({
      stage,
      message: firstLine(error),
      ...(error?.home ? { home: true } : {}),
    })
  let reference = null
  let ours = null
  try {
    // the reference
    let t = Date.now()
    // Word's page count from the file's own page-turn markers, and a copy that hides tracked deletions
    const docx = await readDocx(row.abs, join(work, 'src')).catch(() => ({}))
    if (!result.wordPages && docx.wordPages) {
      result.wordPages = docx.wordPages
      result.wordSource = 'markers'
    }
    const word = wordRef?.pdfFor(row.path) ?? null
    if (word) {
      // Word's own PDF is the reference: loPages, loFonts and the pictures are Word's then
      result.ref = 'word'
      if (word.print) result.refPrinted = true
    } else if (docx.copy) result.loDeletionsHidden = true
    try {
      const pdf =
        word?.pdf ??
        (await convertToPdf(docx.copy ?? row.abs, join(work, 'lo'), {
          profile: worker.profile,
          timeout: Math.min(150_000, TIMEOUT_MS),
          signal,
          fontconfig,
        }))
      result.loFonts = await pdfFonts(pdf, signal).catch(() => undefined)
      result.loPages = await pdfPages(pdf, signal)
      if (word) {
        result.wordPages = result.loPages
        result.wordSource = 'pdf'
      }
      const last = Math.min(result.loPages, MAX_PAGES)
      reference = {
        pngs: await renderPages(pdf, join(work, 'lo'), { dpi: DPI, last, signal }),
        pages: await pdfWords(pdf, { dpi: DPI, last, signal }),
      }
    } catch (error) {
      fail('lo', error)
      if (/killed|timed out/.test(String(error?.message))) worker.resetProfile()
    }
    lap('lo', t)

    // ours
    t = Date.now()
    const context = await worker.newContext(signal)
    const blocked = []
    context.on('requestfailed', (request) => {
      if (request.failure()?.errorText === 'net::ERR_BLOCKED_BY_CLIENT') blocked.push(request.url())
    })
    try {
      const session = await openInEditor(context, row.abs, {
        url: args.url,
        signal,
        timeout: 90_000,
      })
      result.ms.open = session.openMs
      // a long streamed open may settle late; half the file's budget leaves the other half to
      // capture a file that never settles (it is then captured unsettled, not timed out)
      const settle = await waitSettled(session.frame, {
        timeout: Math.max(60_000, TIMEOUT_MS / 2),
        signal,
      })
      result.settled = settle.settled
      result.ms.settle = settle.ms
      t = Date.now()
      ours = await captureDocument(session, join(work, 'ours'), {
        maxPages: MAX_PAGES,
        wordLimit: WORD_LIMIT,
        signal,
      })
      lap('capture', t)
      // the words per page and the pagination pass (window.__pageDebug), to find where
      // a long file first parts from Word's pages
      if (args['keep-work']) {
        writeFileSync(join(work, 'ours-words.json'), JSON.stringify(ours.words))
        const debug = await session.frame
          .evaluate(() => JSON.stringify(window.__pageDebug ?? null))
          .catch(() => 'null')
        writeFileSync(join(work, 'page-debug.json'), debug)
      }
      result.ourPages = ours.statusPages ?? ours.pages
      if (ours.statusPages !== null && ours.statusPages !== ours.pages)
        result.pageFrames = ours.pages
      result.zoom = ours.zoom
      if (ours.wordsTruncated) result.wordsTruncated = true
      if (blocked.length) result.blockedRequests = blocked.length
    } catch (error) {
      fail('ours', error)
    } finally {
      await context.close().catch(() => {})
    }

    // the scores
    if (reference && ours) {
      t = Date.now()
      try {
        const compared = Math.min(MAX_PAGES, Math.max(result.loPages, result.ourPages))
        const pages = []
        for (let n = 1; n <= compared; n++) {
          const lo = reference.pngs[n - 1]
          const our = ours.files[n - 1]
          pages.push(
            lo && our
              ? { n, ...scorePage(readPngGray(readFileSync(lo)), readPngGray(readFileSync(our))) }
              : null,
          )
        }
        result.compared = compared
        Object.assign(result, fileScores(pages))
        result.pages = pages.map((page, i) =>
          page
            ? {
                n: page.n,
                ssim: +page.ssim.toFixed(4),
                layout: +page.layout.toFixed(4),
                inkF1: +page.inkF1.toFixed(4),
                ...(page.resized ? { resized: true } : {}),
                ...(page.paper ? { paper: page.paper } : {}),
                ...(page.size.join() !== page.ourSize.join()
                  ? { size: page.size, ourSize: page.ourSize }
                  : {}),
              }
            : { n: i + 1, missing: reference.pngs[i] ? 'ours' : 'LibreOffice' },
        )
        // a printed Word PDF keeps the layout but not the text encoding: no word comparison
        if (!result.refPrinted) {
          const refWords = reference.pages.flatMap((p, page) =>
            p.words.map((w) => ({ ...w, page })),
          )
          result.text = textScores(
            refWords,
            ours.words.filter((w) => w.page < compared),
          )
        }
        const both = pages.filter(Boolean)
        const worst = both.length ? both.reduce((a, b) => (b.layout < a.layout ? b : a)) : null
        if (
          worst &&
          args.images !== 'none' &&
          (args.images === 'all' || result.score < IMAGE_ABOVE)
        ) {
          const target = join(OUT, 'images', `${id}.jpg`)
          await composite(
            reference.pngs[worst.n - 1],
            ours.files[worst.n - 1],
            worst.size,
            target,
            signal,
          )
          result.image = `images/${id}.jpg`
          result.imagePage = worst.n
        }
      } catch (error) {
        fail('score', error)
      }
      lap('score', t)
    }
  } finally {
    if (!args['keep-work']) rmSync(work, { recursive: true, force: true })
    result.ms.total = Date.now() - t0
  }
  return result
}

/** One worker: its own browser, its own LibreOffice profile, files taken from the queue. */
async function runWorker(index, queue, controllers, progress) {
  const baselines = wordBaselines()
  const profile = join(OUT, 'lo-profile', String(index))
  let browser = null
  const worker = {
    baselines,
    profile,
    resetProfile() {
      // a killed soffice leaves a profile that may not start again
      rmSync(profile, { recursive: true, force: true })
    },
    async newContext(signal) {
      // a file that timed out is still running in the background: it must not start a browser
      if (signal.aborted) throw new Error('aborted')
      if (!browser?.isConnected()) browser = await chromium.launch({ headless: true })
      if (signal.aborted) throw new Error('aborted')
      const context = await browser.newContext({
        viewport: { width: 1600, height: 1400 },
        deviceScaleFactor: DPI / 96,
        serviceWorkers: 'block',
        acceptDownloads: false,
      })
      // only the app's own origin: a corpus file must never make the editor fetch elsewhere
      const origin = new URL(args.url).origin
      await context.route('**/*', (route) => {
        const url = route.request().url()
        return url.startsWith(origin) || url.startsWith('blob:') || url.startsWith('data:')
          ? route.continue()
          : route.abort('blockedbyclient')
      })
      return context
    },
  }
  try {
    for (let row = queue.shift(); row; row = queue.shift()) {
      noteProgress(row.path)
      const controller = new AbortController()
      controllers.add(controller)
      const job = processFile(row, worker, controller.signal)
      let result
      try {
        result = await withTimeout(job, TIMEOUT_MS)
      } catch (error) {
        controller.abort()
        job.catch(() => {})
        result = {
          id: idOf(row),
          path: row.path,
          flags: row.flags,
          errors: [
            {
              stage: error instanceof CorpusTimeout ? 'timeout' : 'run',
              message: firstLine(error),
            },
          ],
          ms: { total: TIMEOUT_MS },
        }
        worker.resetProfile()
        await browser?.close().catch(() => {})
        browser = null
        if (!args['keep-work'])
          rmSync(join(OUT, 'work', idOf(row)), { recursive: true, force: true })
      } finally {
        controllers.delete(controller)
      }
      appendFileSync(join(OUT, 'results.jsonl'), JSON.stringify(result) + '\n')
      progress(row, result)
    }
  } finally {
    await browser?.close().catch(() => {})
  }
}

async function main() {
  fontconfig = writeFontconfig(join(OUT, 'fontconfig'))
  const wrong = checkFontconfig(fontconfig)
  if (wrong.length) {
    console.error(
      `the reference's fontconfig (${fontconfig}) gives the wrong face:\n` +
        wrong.map((w) => `  ${w.name}: ${w.got}, wanted ${w.want}`).join('\n'),
    )
    process.exit(2)
  }
  const all = selectFiles()
  writeFileSync(
    join(OUT, 'selection.json'),
    JSON.stringify(
      all.map((row) => row.path),
      null,
      1,
    ),
  )
  const done = new Map()
  if (existsSync(join(OUT, 'results.jsonl'))) for (const r of readResults(OUT)) done.set(r.path, r)
  const todo = all.filter((row) => {
    const previous = done.get(row.path)
    return (
      !previous ||
      (args['retry-errors'] && previous.errors?.length && typeof previous.score !== 'number')
    )
  })
  console.log(
    `${all.length} selected, ${all.length - todo.length} already in ${join(OUT, 'results.jsonl')}, ${todo.length} to run`,
  )
  console.log(
    wordRef
      ? `reference: Word's PDFs from ${WORD_DIR} (${wordRef.size} files), LibreOffice for the rest`
      : 'reference: LibreOffice (no Word PDFs)',
  )
  const controllers = new Set()
  const stop = () => {
    for (const controller of controllers) controller.abort()
    setTimeout(() => process.exit(130), 500)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  let count = 0
  const t0 = Date.now()
  const progress = (row, r) => {
    count++
    homeFailures = r.errors.some((e) => e.home) ? homeFailures + 1 : 0
    if (homeFailures === HOME_FAILURES_STOP) {
      queue.length = 0
      console.error(
        `${HOME_FAILURES_STOP} files in a row failed on the Home page of ${args.url} (${r.errors.find((e) => e.home).message}); stopping. Fix the build, then run the same command again with --retry-errors.`,
      )
    }
    const seconds = ((r.ms?.total ?? 0) / 1000).toFixed(1)
    const eta = Math.round((((Date.now() - t0) / count) * (todo.length - count)) / 1000)
    console.log(
      `[${count}/${todo.length}] ${row.path} score=${r.score ?? '-'} pages LO ${r.loPages ?? '-'} / ours ${r.ourPages ?? '-'} ${seconds}s${r.errors.length ? ` ERROR ${r.errors.map((e) => `${e.stage}: ${e.message}`).join(' | ')}` : ''} (eta ${eta}s)`,
    )
  }
  const queue = [...todo]
  await Promise.all(
    Array.from({ length: Math.max(1, Number(args.workers)) }, (_, i) =>
      runWorker(i, queue, controllers, progress),
    ),
  )
  if (!args['keep-work']) rmSync(join(OUT, 'work'), { recursive: true, force: true })
  if (!args['no-report']) {
    const summary = writeReport(OUT, { worst: Number(args.worst) })
    console.log(
      `report: ${join(OUT, 'summary.md')} (${summary.overall.files} files, score ${summary.overall.scoreMean})`,
    )
  }
}

await main()
// a file that timed out may still have a child that keeps the process alive
process.exit(0)
