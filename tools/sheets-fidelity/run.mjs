// SPDX-License-Identifier: Apache-2.0
/**
 * Sheets fidelity harness (tools/sheets-fidelity/README.md): how faithfully the Sheets engine
 * reads and computes real Excel files, measured without a browser. For every .xlsx: the
 * engine child (engine.mjs) opens it, recomputes every formula and compares it with Excel's
 * cached value, and lists the text the grid shows; LibreOffice exports the same sheets as CSV
 * with the cells as shown (lo.mjs). One JSON line per file goes to <out>/results.jsonl, and
 * the run ends with summary.md and summary.json (report.mjs).
 *
 *   node tools/sheets-fidelity/run.mjs --sample 500 --seed 1 --out s500
 *   node tools/sheets-fidelity/run.mjs --out full
 *   node tools/sheets-fidelity/run.mjs --out try path/a.xlsx path/b.xlsx
 *
 * Needs the xlsx wasm engine (`bun run build:wasm`, or `packages/xlsx-wasm/generated/`
 * copied from a checkout that has it), soffice on PATH, and the corpus (fixtures/corpus).
 * See `--help` for the options.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, setPriority } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { formatKind } from '@gladoffice/sheets-core/display-text'
import { CorpusTimeout, noteProgress, withTimeout } from '../corpus/corpus.mjs'
import { run } from '../docs-fidelity/lo.mjs'
import { runFolder, TMP } from '../docs-fidelity/paths.mjs'
import { readResults } from '../docs-fidelity/report.mjs'
import { loSheets } from './lo.mjs'
import { writeReport } from './report.mjs'
import { buildEditorBundle } from './univer.mjs'
import { compareTexts } from './score.mjs'
import { parseManifest, sampleRows, xlsxRows } from './select.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ENGINE = join(HERE, 'engine.mjs')
const TOOL = 'sheets-fidelity'
const DEFAULT_MANIFEST = resolve(HERE, '../../fixtures/corpus/MANIFEST.tsv')

const HELP = `usage: node tools/sheets-fidelity/run.mjs [options] [file.xlsx ...]

selection (default: every high-confidence Microsoft Excel .xlsx of the manifest)
  --manifest FILE     corpus manifest (default ${DEFAULT_MANIFEST})
  --confidence C      high (default), medium or any
  --application A     excel (default: Microsoft Excel, Macintosh Excel, Excel Online), any, or a
                      substring of the application name
  --flag NAME         only files with this flag (repeat for all of several)
  --sample N          a stratified sample of N files (every feature flag represented)
  --seed S            the sample's seed (default 1)
  --max-bytes N       only files up to N bytes (default 40000000)
  --limit N           the first N files after selection, sorted by path
output
  --out DIR|NAME      run folder, or a name under ${join(TMP, TOOL)} (default run); resumable
  --retry-errors      run again the files whose last result is an error
  --keep-work         keep each file's engine output and LibreOffice CSVs under <out>/work
  --no-report         do not write summary.md and summary.json at the end
  --worst N           files in each worst list of the report (default 30)
run
  --workers N         files at a time (default 1); each is an engine process and a soffice
  --timeout S         seconds per file (default 180)
  --max-rows N        rows per sheet whose text is compared (default 20000; formulas are all compared)
  --engine E          univer (default) or ironcalc: what recomputes the formulas. univer is the editor's
                      engine with the editor's own patches and number-format fixes (what the grid shows),
                      ironcalc the engine the CLI uses (sheet read, sheet apply)
  --tolerance X       relative tolerance of a number (default 1e-9)
  --no-lo             skip LibreOffice: formulas and load only
  --nice N            niceness for the run and its children (default 10)
`

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    manifest: { type: 'string', default: DEFAULT_MANIFEST },
    confidence: { type: 'string', default: 'high' },
    application: { type: 'string', default: 'excel' },
    flag: { type: 'string', multiple: true },
    sample: { type: 'string' },
    seed: { type: 'string', default: '1' },
    limit: { type: 'string' },
    'max-bytes': { type: 'string', default: '40000000' },
    out: { type: 'string', default: 'run' },
    'retry-errors': { type: 'boolean', default: false },
    'keep-work': { type: 'boolean', default: false },
    'no-report': { type: 'boolean', default: false },
    worst: { type: 'string', default: '30' },
    workers: { type: 'string', default: '1' },
    timeout: { type: 'string', default: '180' },
    'max-rows': { type: 'string', default: '20000' },
    tolerance: { type: 'string', default: '1e-9' },
    engine: { type: 'string', default: 'univer' },
    'no-lo': { type: 'boolean', default: false },
    nice: { type: 'string', default: '10' },
    help: { type: 'boolean', default: false },
  },
})
if (args.help) {
  console.log(HELP)
  process.exit(0)
}

const OUT = runFolder(args.out, TOOL)
const TIMEOUT_MS = Number(args.timeout) * 1000
if (!['univer', 'ironcalc'].includes(args.engine)) {
  console.error(`--engine is univer or ironcalc (got ${args.engine})`)
  process.exit(2)
}
/** the editor's engine and display rules, bundled once per run (univer.mjs) */
const EDITOR_BUNDLE = join(OUT, 'univer-editor.mjs')
const ENGINE_OPTIONS = JSON.stringify({
  engine: args.engine,
  bundle: EDITOR_BUNDLE,
  univerTimeoutMs: Math.min(45_000, Math.max(10_000, TIMEOUT_MS - 20_000)),
  maxRows: Number(args['max-rows']),
  tolerance: Number(args.tolerance),
})

try {
  setPriority(0, Number(args.nice))
} catch {
  // not allowed to change it: carry on
}
// soffice writes to the temp folder; /tmp is a small tmpfs on this box (AGENTS.md)
process.env.TMPDIR ??= join(homedir(), '.cache/gladoffice-e2e-tmp')
mkdirSync(process.env.TMPDIR, { recursive: true })
mkdirSync(OUT, { recursive: true })
process.env.CORPUS_PROGRESS ??= join(OUT, 'progress.txt')

/** The files to run: manifest rows (or bare paths), filtered and sampled. */
function selectFiles() {
  const manifestPath = resolve(args.manifest)
  const root = dirname(manifestPath)
  const byPath = new Map()
  if (existsSync(manifestPath))
    for (const row of parseManifest(readFileSync(manifestPath, 'utf8'))) byPath.set(row.path, row)
  let rows
  if (positionals.length) {
    rows = positionals.map((p) => {
      const file = resolve(p)
      const known = byPath.get(relative(root, file))
      return { ...(known ?? { path: file, flags: [], application: '', source: '' }), abs: file }
    })
  } else {
    rows = xlsxRows([...byPath.values()], {
      confidence: args.confidence,
      application: args.application,
      flags: args.flag ?? [],
    }).map((row) => ({ ...row, abs: join(root, row.path) }))
  }
  rows = rows.filter((row) => !Number(row.size) || Number(row.size) <= Number(args['max-bytes']))
  if (args.sample) rows = sampleRows(rows, Number(args.sample), Number(args.seed))
  rows.sort((a, b) => a.path.localeCompare(b.path))
  if (args.limit) rows = rows.slice(0, Number(args.limit))
  return rows
}

const idOf = (row) =>
  (row.sha256 ? row.sha256.slice(0, 12) : 'file') +
  '-' +
  basename(row.path)
    .replace(/[^\w.-]+/g, '_')
    .slice(0, 60)

const firstLine = (error) =>
  String(error?.message ?? error)
    .split('\n')[0]
    .slice(0, 300)

const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null)

/** The engine child for one file: its engine.json and grid.json, and how the process ended. */
async function runEngine(row, dir, signal) {
  const r = await run(
    process.execPath,
    ['--max-old-space-size=6144', ENGINE, row.abs, dir, ENGINE_OPTIONS],
    // the editor's bundle is 19 MB of JavaScript: Node keeps its compiled code between the children
    {
      timeout: TIMEOUT_MS,
      signal,
      env: { ...process.env, NODE_COMPILE_CACHE: join(OUT, 'compile-cache') },
    },
  )
  let engine = null
  let grid = null
  try {
    engine = readJson(join(dir, 'engine.json'))
    grid = readJson(join(dir, 'grid.json'))
  } catch {
    // cut off by a kill
  }
  const ended =
    r.code === 0
      ? null
      : r.killed
        ? `engine killed after ${TIMEOUT_MS} ms`
        : `engine exited ${r.code}: ${
            r.stderr
              .trim()
              .split('\n')
              .find((l) => /error|trap|unreachable|memory/i.test(l)) ??
            r.stderr.trim().split('\n')[0] ??
            ''
          }`
  return { engine, grid, ended }
}

/** All the work for one file; fills and returns its result. */
async function processFile(row, worker, signal) {
  const id = idOf(row)
  const work = join(OUT, 'work', id)
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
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
    errors: [],
    ms: {},
  }
  const t0 = Date.now()
  try {
    const timed = async (name, job) => {
      const t = Date.now()
      try {
        return await job()
      } finally {
        result.ms[name] = Date.now() - t
      }
    }
    const [ours, lo] = await Promise.allSettled([
      timed('engine', () => runEngine(row, join(work, 'engine'), signal)),
      args['no-lo']
        ? Promise.resolve(null)
        : timed('lo', () =>
            loSheets(row.abs, join(work, 'lo'), {
              profile: worker.profile,
              timeout: Math.min(150_000, TIMEOUT_MS),
              signal,
            }),
          ),
    ])
    if (ours.status === 'fulfilled') {
      const { engine, grid, ended } = ours.value
      if (engine) {
        result.load = engine.load ?? undefined
        result.formulas = engine.formulas ?? undefined
        result.errors.push(...engine.errors)
        Object.assign(
          result.ms,
          Object.fromEntries(Object.entries(engine.ms).map(([k, v]) => [`engine.${k}`, v])),
        )
      }
      if (ended) result.errors.push({ stage: 'engine', message: ended })
      if (lo.status === 'fulfilled' && lo.value && grid) {
        const t = Date.now()
        try {
          result.text = compareTexts(grid.sheets, lo.value, formatKind)
          result.text.loSheets = lo.value.size
          result.text.sheets = grid.sheets.length
        } catch (error) {
          result.errors.push({ stage: 'text', message: firstLine(error) })
        }
        result.ms.compare = Date.now() - t
      }
    } else {
      result.errors.push({ stage: 'engine', message: firstLine(ours.reason) })
    }
    if (lo.status === 'rejected') {
      result.errors.push({ stage: 'lo', message: firstLine(lo.reason) })
      if (/killed|timed out/.test(String(lo.reason?.message))) worker.resetProfile()
    }
  } finally {
    if (!args['keep-work']) rmSync(work, { recursive: true, force: true })
    result.ms.total = Date.now() - t0
  }
  return result
}

/** One worker: its own LibreOffice profile, files taken from the queue. */
async function runWorker(index, queue, controllers, progress) {
  const profile = join(OUT, 'lo-profile', String(index))
  const worker = {
    profile,
    resetProfile() {
      // a killed soffice leaves a profile that may not start again
      rmSync(profile, { recursive: true, force: true })
    },
  }
  for (let row = queue.shift(); row; row = queue.shift()) {
    noteProgress(row.path)
    const controller = new AbortController()
    controllers.add(controller)
    const job = processFile(row, worker, controller.signal)
    let result
    try {
      result = await withTimeout(job, TIMEOUT_MS + 30_000)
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
      if (!args['keep-work']) rmSync(join(OUT, 'work', idOf(row)), { recursive: true, force: true })
    } finally {
      controllers.delete(controller)
    }
    appendFileSync(join(OUT, 'results.jsonl'), JSON.stringify(result) + '\n')
    progress(row, result)
  }
}

async function main() {
  if (args.engine === 'univer') await buildEditorBundle(EDITOR_BUNDLE)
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
  const failed = (r) => r.errors?.length && !r.load?.ok
  const todo = all.filter((row) => {
    const previous = done.get(row.path)
    return !previous || (args['retry-errors'] && failed(previous))
  })
  console.log(
    `${all.length} selected, ${all.length - todo.length} already in ${join(OUT, 'results.jsonl')}, ${todo.length} to run`,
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
    const seconds = ((r.ms?.total ?? 0) / 1000).toFixed(1)
    const eta = Math.round((((Date.now() - t0) / count) * (todo.length - count)) / 1000)
    const f = r.formulas
    console.log(
      `[${count}/${todo.length}] ${row.path} formulas ${f?.compared ?? '-'} ok ${f?.ok ?? '-'} root ${f?.root ?? '-'}; text ${r.text ? `${r.text.exact}/${r.text.cells}` : '-'} ${seconds}s${r.errors.length ? ` ERROR ${r.errors.map((e) => `${e.stage}: ${e.message}`).join(' | ')}` : ''} (eta ${eta}s)`,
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
    const summary = await writeReport(OUT, { worst: Number(args.worst) })
    console.log(`report: ${join(OUT, 'summary.md')} (${summary.overall.files} files)`)
  }
}

await main()
// a file that timed out may still have a child that keeps the process alive
process.exit(0)
