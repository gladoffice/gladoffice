// SPDX-License-Identifier: Apache-2.0
/**
 * The Word reference kit (tools/docs-fidelity/word-ref/README.md): real Microsoft Word turns
 * corpus .docx files into PDFs on a Windows machine, and those PDFs are the layout reference
 * of the Docs fidelity harness.
 *
 *   build   a kit folder from fixtures/corpus: docs/, manifest.tsv, convert.ps1, README.md.
 *           Default selection: the harness's own sample (--sample 500 --seed 1 of the
 *           high-confidence .docx files); or the corpus paths of a --list file.
 *   import  a finished kit (its folder, or its out/ folder) into
 *           fixtures/corpus/word-pdf/word-<office>-<build>/: the PDFs, manifest.tsv, log.tsv,
 *           env.txt, fonts lists and report.md. Checks that every PDF of the manifest is there
 *           and says which ones Word printed instead of exporting.
 *
 *   node tools/docs-fidelity/word-ref/make-kit.mjs build [--sample N] [--seed S]
 *        [--confidence high|medium|any] [--list FILE] [--out DIR] [--corpus DIR] [--force]
 *   node tools/docs-fidelity/word-ref/make-kit.mjs import <kit or kit/out> [--name NAME]
 *        [--dest DIR] [--allow-missing] [--force]
 */
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { CORPUS_ROOT, matches } from '../../corpus/fetch.mjs'
import { TMP } from '../paths.mjs'
import { docxRows, fileId, parseManifest, stratifiedSample } from '../select.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
export const KIT_COLUMNS = ['id', 'path', 'sha256', 'bytes', 'file', 'pdf']
/** a bare file name: it may not lead out of docs/ or out/ */
const BARE_NAME = /^(?!\.+$)[^\\/:*?"<>|]+$/
/** what an import takes from the kit's out/ folder besides the PDFs of the manifest */
const EXTRAS = ['log.tsv', 'env.txt', 'fonts.txt', 'fonts-families.txt', 'report.md']

/** A TSV file as objects by header name (LF or CRLF). */
const tsv = (text) => parseManifest(text.replace(/\r/g, ''))

/** The corpus rows to convert: the paths of `list`, else a seeded sample of the docx rows. */
export function selectKitRows(rows, { list, sample = 500, seed = 1, confidence = 'high' } = {}) {
  if (!list) return stratifiedSample(docxRows(rows, { confidence }), sample, seed)
  const byPath = new Map(rows.filter((row) => row.kind === 'docx').map((row) => [row.path, row]))
  const unknown = list.filter((path) => !byPath.has(path))
  if (unknown.length)
    throw new Error(
      `not a .docx row of the corpus manifest: ${unknown.slice(0, 5).join(', ')}${unknown.length > 5 ? ` (+${unknown.length - 5} more)` : ''}`,
    )
  return [...new Set(list)].sort().map((path) => byPath.get(path))
}

/** The kit's manifest rows: id and file names are the harness's file ids, with `.docx` kept. */
export function kitEntries(rows) {
  return rows.map((row) => {
    const id = fileId(row)
    return {
      id,
      path: row.path,
      sha256: row.sha256,
      bytes: row.size,
      file: /\.docx$/i.test(id) ? id : `${id}.docx`,
      pdf: `${id}.pdf`,
    }
  })
}

export const manifestTsv = (entries) =>
  [KIT_COLUMNS.join('\t'), ...entries.map((e) => KIT_COLUMNS.map((c) => e[c]).join('\t'))].join(
    '\n',
  ) + '\n'

/** The file list of a `--list` file: one corpus path per line, blank lines and `#` comments skipped. */
export const listFile = (text) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*/, '').trim())
    .filter(Boolean)

/**
 * Writes the kit into `outDir`: each document copied (and checked against the manifest's
 * size and SHA-256) into docs/, manifest.tsv, convert.ps1 and README.md. Never touches out/.
 */
export function buildKit(rows, { corpusDir, outDir, force = false }) {
  if (existsSync(join(outDir, 'manifest.tsv')) && !force)
    throw new Error(`${outDir} is already a kit (--force rewrites its files, never its out/)`)
  const entries = kitEntries(rows)
  if (new Set(entries.map((e) => e.id)).size !== entries.length)
    throw new Error('two documents have the same id')
  const missing = rows.filter(
    (row) => !matches(join(corpusDir, row.path), { size: Number(row.size), sha256: row.sha256 }),
  )
  if (missing.length)
    throw new Error(
      `${missing.length} corpus file(s) missing or changed, e.g. ${missing[0].path}: run bun run corpus:fetch --kind docx`,
    )
  mkdirSync(join(outDir, 'docs'), { recursive: true })
  rows.forEach((row, i) =>
    copyFileSync(join(corpusDir, row.path), join(outDir, 'docs', entries[i].file)),
  )
  writeFileSync(join(outDir, 'manifest.tsv'), manifestTsv(entries))
  for (const name of ['convert.ps1', 'README.md'])
    copyFileSync(join(HERE, name), join(outDir, name))
  return entries
}

/** log.tsv as a map of id to its last row (a retry appends a row). */
export function lastLogRows(text) {
  const last = new Map()
  for (const row of tsv(text)) last.set(row.id, row)
  return last
}

/**
 * The reference folder's name from env.txt: `word-<Office product year>-<Word build>`,
 * e.g. `word-2024-16.0.17932`; a Microsoft 365 install is `word-365-<build>`.
 */
export function referenceName(envText) {
  const build = /^Word:.*\|\s*Build\s+(\S+)/m.exec(envText)?.[1]
  const products = /^Office Click-to-Run: products\s+([^|]*)/m.exec(envText)?.[1] ?? ''
  const office = /(20\d\d)/.exec(products)?.[1] ?? (/365/.test(products) ? '365' : '')
  if (!build || !office)
    throw new Error('env.txt does not say the Office product and the Word build')
  return `word-${office}-${build}`
}

const isPdf = (path) => {
  try {
    if (statSync(path).size <= 0) return false
    const fd = openSync(path, 'r')
    try {
      const head = Buffer.alloc(5)
      readSync(fd, head, 0, 5, 0)
      return head.toString('latin1') === '%PDF-'
    } finally {
      closeSync(fd)
    }
  } catch {
    return false
  }
}

/**
 * Brings a finished kit (`kitDir`: the kit folder, its out/ folder, or a folder that already
 * holds manifest, PDFs and log together) into `<dest>/<name>`. Nothing is copied when a PDF of
 * the manifest is missing, unless `allowMissing`. Returns what the report needs.
 */
export function importKit(kitDir, { dest, name, allowMissing = false, force = false }) {
  const outDir = existsSync(join(kitDir, 'out')) ? join(kitDir, 'out') : kitDir
  const rootDir = existsSync(join(kitDir, 'manifest.tsv')) ? kitDir : dirname(kitDir)
  const manifestFile = join(rootDir, 'manifest.tsv')
  if (!existsSync(manifestFile)) throw new Error(`no manifest.tsv in or beside ${kitDir}`)
  const entries = tsv(readFileSync(manifestFile, 'utf8'))
  for (const entry of entries)
    if (!BARE_NAME.test(entry.pdf)) throw new Error(`manifest.tsv: bad pdf name ${entry.pdf}`)
  const log = existsSync(join(outDir, 'log.tsv'))
    ? lastLogRows(readFileSync(join(outDir, 'log.tsv'), 'utf8'))
    : new Map()
  const envFile = join(outDir, 'env.txt')
  const folder =
    name ?? (existsSync(envFile) ? referenceName(readFileSync(envFile, 'utf8')) : undefined)
  if (!folder) throw new Error('no out/env.txt to name the folder from: pass --name')
  const target = join(dest, folder)

  const missing = entries.filter((e) => !isPdf(join(outDir, e.pdf)))
  const have = entries.filter((e) => !missing.includes(e))
  const byMethod = {}
  const printed = []
  for (const e of have) {
    const row = log.get(e.id)
    const method = row ? row.method || 'export' : 'export (no log row)'
    byMethod[method] = (byMethod[method] ?? 0) + 1
    if (method === 'print') printed.push(e)
  }
  const report = { folder, target, total: entries.length, imported: 0, missing, byMethod, printed }
  const failed = missing.map((e) => ({ ...e, status: log.get(e.id)?.status ?? 'not run' }))
  if (missing.length && !allowMissing) return { ...report, failed }
  if (existsSync(target) && readdirSync(target).length && !force)
    throw new Error(`${target} already holds a set (--force replaces its files)`)

  mkdirSync(target, { recursive: true })
  const put = (from, file) => {
    copyFileSync(from, join(target, file))
    chmodSync(join(target, file), 0o644)
  }
  put(manifestFile, 'manifest.tsv')
  for (const extra of EXTRAS) if (existsSync(join(outDir, extra))) put(join(outDir, extra), extra)
  for (const e of have) put(join(outDir, e.pdf), e.pdf)
  return { ...report, imported: have.length, failed }
}

const HELP = `usage:
  node tools/docs-fidelity/word-ref/make-kit.mjs build [options]
    --sample N          documents in the kit (default 500; a number above the corpus takes all)
    --seed S            the sample's seed (default 1)
    --confidence C      high (default), medium or any
    --list FILE         corpus paths (docx/...), one per line, instead of a sample
    --out DIR           the kit folder (default <tmp>/word-pdf-kit/<date>/gladoffice-word-pdf)
    --corpus DIR        the corpus folder (default fixtures/corpus)
    --force             rewrite the files of an existing kit (its out/ is never touched)
  node tools/docs-fidelity/word-ref/make-kit.mjs import <kit or kit/out> [options]
    --name NAME         the folder under word-pdf/ (default from out/env.txt: word-2024-16.0.17932)
    --dest DIR          the word-pdf folder (default fixtures/corpus/word-pdf)
    --allow-missing     import although some PDFs of the manifest are missing
    --force             replace the files of a set that exists
`

function main(argv) {
  const { values: args, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      sample: { type: 'string', default: '500' },
      seed: { type: 'string', default: '1' },
      confidence: { type: 'string', default: 'high' },
      list: { type: 'string' },
      out: { type: 'string' },
      corpus: { type: 'string' },
      name: { type: 'string' },
      dest: { type: 'string' },
      'allow-missing': { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  })
  const [mode = 'build', kitDir] = positionals
  if (args.help || !['build', 'import'].includes(mode)) {
    console.log(HELP)
    return args.help ? 0 : 1
  }
  if (mode === 'build') {
    const corpusDir = resolve(args.corpus ?? CORPUS_ROOT)
    const outDir = resolve(
      args.out ??
        join(TMP, 'word-pdf-kit', new Date().toISOString().slice(0, 10), 'gladoffice-word-pdf'),
    )
    const rows = selectKitRows(tsv(readFileSync(join(corpusDir, 'MANIFEST.tsv'), 'utf8')), {
      list: args.list ? listFile(readFileSync(args.list, 'utf8')) : undefined,
      sample: Number(args.sample),
      seed: Number(args.seed),
      confidence: args.confidence,
    })
    const entries = buildKit(rows, { corpusDir, outDir, force: args.force })
    console.log(`kit: ${entries.length} document(s) in ${outDir}`)
    console.log('Copy the folder to Windows (C:\\gladoffice-word-pdf) and follow its README.md.')
    return 0
  }
  if (!kitDir) {
    console.log(HELP)
    return 1
  }
  const result = importKit(resolve(kitDir), {
    dest: resolve(args.dest ?? join(CORPUS_ROOT, 'word-pdf')),
    name: args.name,
    allowMissing: args['allow-missing'],
    force: args.force,
  })
  const methods = Object.entries(result.byMethod)
    .map(([method, count]) => `${method} ${count}`)
    .join(', ')
  console.log(
    `${result.folder}: ${result.total} document(s) in the manifest, ${result.total - result.missing.length} PDF(s) found (${methods || 'none'})`,
  )
  if (result.printed.length) {
    console.log(
      `Printed by Word, not exported (layout only: no links, bookmarks or tags; leave them out of text, link and structure comparisons): ${result.printed.length}`,
    )
    for (const e of result.printed) console.log(`  ${e.path}`)
  }
  if (result.missing.length) {
    console.log(`No PDF for ${result.missing.length} document(s):`)
    for (const e of result.failed.slice(0, 20)) console.log(`  ${e.path} (${e.status})`)
    if (result.failed.length > 20) console.log(`  … ${result.failed.length - 20} more`)
  }
  if (!result.imported && result.missing.length) {
    console.log(
      'Nothing imported: run the converter again on Windows (it resumes), or --allow-missing.',
    )
    return 1
  }
  console.log(`imported ${result.imported} PDF(s) into ${result.target}`)
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`make-kit: ${error?.message ?? error}`)
    process.exitCode = 1
  }
}
