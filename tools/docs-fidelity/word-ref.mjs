// SPDX-License-Identifier: Apache-2.0
/**
 * Word's own PDFs as the reference (tools/docs-fidelity/README.md, Word reference). Two kinds
 * of folder, both with a `manifest.tsv` that maps a corpus path to a PDF:
 *
 * - a Word kit set (`word-pdf/word-<…>/`, tools/docs-fidelity/word-ref): made on Windows by
 *   Word's ExportAsFixedFormat; the manifest has `id`, `path`, …, `pdf` and `log.tsv` has
 *   `id`, `status`, `seconds`, `pages`, `word_version`, `error`, `method` (the last row of an id
 *   wins), the PDFs and log either beside the manifest or in an `out/` folder. A file Word
 *   printed instead of exporting (`method` print, Microsoft Print to PDF) keeps its layout but
 *   not its text encoding, so its words are not compared;
 * - an Office export set (`office-pdf/office-<…>/`, tools/office-ref): Word's and Excel's PDFs of
 *   the whole corpus; the manifest has `path`, `status`, `pages`, `pdf` (relative to the set)
 *   and no log; only `status` ok counts.
 *
 * With several sets the first that has a PDF of a corpus path wins.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { parseManifest } from './select.mjs'

/** Set folders under `fixtures/corpus`, in order of preference: the full Office set first. */
const SET_FOLDERS = ['office-pdf', 'word-pdf']

/** The newest set of `base` (a folder of set folders with a manifest.tsv), as a list of 0 or 1. */
function newestSet(base) {
  if (!existsSync(base)) return []
  const newest = readdirSync(base)
    .filter((name) => existsSync(join(base, name, 'manifest.tsv')))
    .sort()
    .pop()
  return newest ? [join(base, newest)] : []
}

/**
 * The reference folders: `--word-pdfs` (several, separated by the platform's path delimiter),
 * else DOCS_FIDELITY_WORD_PDFS, else the newest set of `fixtures/corpus/office-pdf` and the
 * newest of `fixtures/corpus/word-pdf` of the checkout (git-ignored, corpus:fetch); `none`
 * turns it off. An empty list means LibreOffice is the only reference.
 */
export function wordReferenceDirs(option, root) {
  const value = option ?? process.env.DOCS_FIDELITY_WORD_PDFS
  if (value === 'none') return []
  if (value) return value.split(delimiter).filter(Boolean)
  return SET_FOLDERS.flatMap((folder) => newestSet(join(root, 'fixtures/corpus', folder)))
}

const tsv = (file) => parseManifest(readFileSync(file, 'utf8').replace(/\r/g, ''))

/** log.tsv as a map of id to its last row (a retry appends a row). */
export function lastLogRows(rows) {
  const last = new Map()
  for (const row of rows) last.set(row.id, row)
  return last
}

/** The usable PDFs of one set: corpus path to `{ pdf, pages, print, version }`. */
function readSet(dir) {
  const byPath = new Map()
  const rows = tsv(join(dir, 'manifest.tsv'))
  if (rows[0] && 'status' in rows[0]) {
    // an Office export set: the manifest holds the result of every file
    for (const row of rows) {
      const pdf = join(dir, row.pdf)
      if (row.status !== 'ok' || !row.pdf || !existsSync(pdf)) continue
      byPath.set(row.path, { pdf, pages: Number(row.pages) || undefined, print: false })
    }
    return byPath
  }
  const outDir = existsSync(join(dir, 'out')) ? join(dir, 'out') : dir
  const log = lastLogRows(tsv(join(outDir, 'log.tsv')))
  for (const row of rows) {
    const entry = log.get(row.id)
    const pdf = join(outDir, row.pdf)
    if (entry?.status !== 'ok' || !existsSync(pdf)) continue
    byPath.set(row.path, {
      pdf,
      pages: Number(entry.pages) || undefined,
      print: entry.method === 'print',
      version: entry.word_version || undefined,
    })
  }
  return byPath
}

/**
 * The Word reference in `dirs` (a folder or a list of folders): `pdfFor(path)` gives
 * `{ pdf, pages, print, version }` for a corpus path (`docx/…`, and `xlsx/…` in an Office export
 * set), or null when no set holds a PDF of it.
 */
export function readWordReference(dirs) {
  const byPath = new Map()
  for (const dir of [dirs].flat())
    for (const [path, entry] of readSet(dir)) if (!byPath.has(path)) byPath.set(path, entry)
  return {
    size: byPath.size,
    pdfFor: (path) => byPath.get(path) ?? null,
  }
}
