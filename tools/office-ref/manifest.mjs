// SPDX-License-Identifier: Apache-2.0
/**
 * Writes `manifest.tsv` for an Office export set (tools/office-ref/README.md): the `out\` folder
 * of `export-pdf-parallel.ps1`, copied as it is to
 * `fixtures-local/office-corpus/office-pdf/office-<year>-<build>/` (`results.json`, `docs/`,
 * `sheets/`, and `manual-timeouts/` when files were exported by hand). The manifest maps every
 * corpus file to its result and its PDF, so that the fidelity harnesses find Word's and Excel's
 * own PDFs by corpus path (tools/docs-fidelity/word-ref.mjs reads it).
 *
 * Columns: `path` (the corpus path, as in MANIFEST.tsv), `sha256` (of the corpus file), `kind`
 * (docx or xlsx), `status`, `pages` (what Office counted: Word's page count, Excel's sum of
 * PageSetup.Pages.Count, which can differ from the PDF), `pdf` (relative to the set), `note`
 * (Office's message for a failure), `pdfPages` (read from the PDF with `pdfinfo`).
 * `status`: `ok` (the script's PDF), `failed` (Office refused the file, or its export failed),
 * `timeout` (no PDF within the script's 180 s), `manual` (a timeout whose PDF was exported by
 * hand: it may hold only the active sheet, so the harnesses do not use it).
 *
 * Nothing is written when a check fails: an ok result without a whole PDF, a PDF without an ok
 * result (a stray file, an Office temp file), a result that is not in the corpus manifest.
 *
 *   node tools/office-ref/manifest.mjs <set folder> [--corpus MANIFEST.tsv] [--no-pdf-pages]
 */
import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, parse, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { CORPUS_ROOT } from '../corpus/fetch.mjs'
import { pdfPages } from '../docs-fidelity/lo.mjs'
import { parseManifest } from '../docs-fidelity/select.mjs'

export const COLUMNS = ['path', 'sha256', 'kind', 'status', 'pages', 'pdf', 'note', 'pdfPages']
/** the PDF folder of each kind the script exports */
const FOLDERS = { word: 'docs', excel: 'sheets', ppt: 'slides' }
const MANUAL = 'exported by hand (manual-timeouts/README.md), may hold only the active sheet'

/** The script's `results.json` (UTF-8 with a BOM, from Windows PowerShell). */
function readResults(setDir) {
  const file = join(setDir, 'results.json')
  if (!existsSync(file)) throw new Error(`no results.json in ${setDir}`)
  const text = readFileSync(file, 'utf8')
  const { results } = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
  if (!Array.isArray(results)) throw new Error('results.json has no results list')
  return results
}

// the script joins its notes with '; ', and a dialog seen earlier comes before the timeout
const statusOf = (result) =>
  result.ok ? 'ok' : /(^|; )gave up after \d+ s/.test(result.note ?? '') ? 'timeout' : 'failed'

/** Why a file is not a whole PDF (empty, no header, cut off before `%%EOF`), or '' when it is. */
function pdfProblem(file) {
  let fd
  try {
    fd = openSync(file, 'r')
    const size = fstatSync(fd).size
    if (size < 16) return 'empty'
    const head = Buffer.alloc(5)
    readSync(fd, head, 0, 5, 0)
    if (head.toString('latin1') !== '%PDF-') return 'not a PDF'
    const tail = Buffer.alloc(Math.min(size, 1024))
    readSync(fd, tail, 0, tail.length, size - tail.length)
    return tail.toString('latin1').includes('%%EOF') ? '' : 'cut off (no %%EOF)'
  } catch (error) {
    return String(error?.message ?? error)
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/**
 * The manifest rows of the set in `setDir` against the corpus rows (`path`, `sha256`, `kind`),
 * with the problems found. `countPages(pdf)` gives a PDF's page count (default `pdfinfo`;
 * `null` leaves `pdfPages` empty). Returns `{ rows, problems, notRun }`, `notRun` being the
 * corpus files without a result (a run that was not finished).
 */
export async function buildManifest(setDir, corpusRows, { countPages = pdfPages } = {}) {
  const byFile = new Map(corpusRows.map((row) => [basename(row.path), row]))
  const problems = []
  const rows = []
  const seen = new Set()
  const used = new Set()
  for (const result of readResults(setDir)) {
    const corpus = byFile.get(result.file)
    if (!corpus) problems.push(`${result.file}: not in the corpus manifest`)
    else if (seen.has(result.file)) problems.push(`${result.file}: two results`)
    if (!corpus || seen.has(result.file)) continue
    seen.add(result.file)
    const stem = parse(result.file).name
    const row = {
      path: corpus.path,
      sha256: corpus.sha256,
      kind: corpus.kind,
      status: statusOf(result),
      pages: result.pages ?? '',
      pdf: '',
      note: result.note ?? '',
      pdfPages: '',
    }
    if (result.ok) row.pdf = `${FOLDERS[result.kind]}/${stem}.pdf`
    else if (existsSync(join(setDir, 'manual-timeouts', `${stem}.pdf`))) {
      row.status = 'manual'
      row.pdf = `manual-timeouts/${stem}.pdf`
      row.note = [row.note, MANUAL].filter(Boolean).join('; ')
    }
    if (row.pdf) {
      used.add(row.pdf)
      const problem = pdfProblem(join(setDir, row.pdf))
      if (problem) problems.push(`${row.pdf}: ${problem}`)
      else if (countPages)
        row.pdfPages = await countPages(join(setDir, row.pdf)).catch((error) => {
          // Excel writes a PDF without a page for a workbook with nothing to print
          if (/Invalid page count 0\b/.test(error.message)) return 0
          problems.push(`${row.pdf}: ${error.message}`)
          return ''
        })
    }
    rows.push(row)
  }
  // a file in a PDF folder that no ok result owns: a stray PDF, an Office temp file
  for (const folder of Object.values(FOLDERS))
    for (const name of existsSync(join(setDir, folder)) ? readdirSync(join(setDir, folder)) : [])
      if (!used.has(`${folder}/${name}`)) problems.push(`${folder}/${name}: no ok result`)
  const notRun = corpusRows.filter((row) => !seen.has(basename(row.path))).length
  return { rows, problems, notRun }
}

/** The TSV text of `rows` (a tab or a line break in a value becomes a space). */
export const manifestTsv = (rows) =>
  [COLUMNS, ...rows.map((row) => COLUMNS.map((name) => `${row[name]}`.replace(/\s+/g, ' ').trim()))]
    .map((cells) => cells.join('\t'))
    .join('\n') + '\n'

const HELP = `usage: node tools/office-ref/manifest.mjs <set folder> [options]
  --corpus FILE     the corpus manifest (default fixtures/corpus/MANIFEST.tsv)
  --no-pdf-pages    leave pdfPages empty (no pdfinfo; it takes about 5 minutes for 9,700 PDFs)
`

async function main(argv) {
  const { values: args, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      corpus: { type: 'string' },
      'no-pdf-pages': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  })
  if (args.help || positionals.length !== 1) {
    console.log(HELP)
    return args.help ? 0 : 1
  }
  const setDir = resolve(positionals[0])
  const corpus = parseManifest(
    readFileSync(resolve(args.corpus ?? join(CORPUS_ROOT, 'MANIFEST.tsv')), 'utf8').replace(
      /\r/g,
      '',
    ),
  )
  const { rows, problems, notRun } = await buildManifest(setDir, corpus, {
    countPages: args['no-pdf-pages'] ? null : pdfPages,
  })
  const counts = {}
  for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1
  console.log(
    `${setDir}: ${rows.length} result(s) (${Object.entries(counts)
      .map(([status, count]) => `${status} ${count}`)
      .join(', ')}); corpus files without a result: ${notRun}`,
  )
  if (problems.length) {
    console.log(`${problems.length} problem(s), nothing written:`)
    for (const problem of problems.slice(0, 30)) console.log(`  ${problem}`)
    if (problems.length > 30) console.log(`  … ${problems.length - 30} more`)
    return 1
  }
  writeFileSync(join(setDir, 'manifest.tsv'), manifestTsv(rows))
  console.log(`wrote ${join(setDir, 'manifest.tsv')}`)
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2))
