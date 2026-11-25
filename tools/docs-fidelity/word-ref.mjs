// SPDX-License-Identifier: Apache-2.0
/**
 * Word's own PDFs as the reference (tools/docs-fidelity/README.md, Word reference): a folder
 * made on Windows by Word's ExportAsFixedFormat, with `manifest.tsv` (id, path, …, pdf), the PDFs
 * and `log.tsv` (id, status, seconds, pages, word_version, error, method; the last row of an id
 * wins), the PDFs and log either beside the manifest or in an `out/` folder. A file Word printed instead of
 * exporting (`method` print, Microsoft Print to PDF) keeps its layout but not its text
 * encoding, so its words are not compared.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseManifest } from './select.mjs'

/**
 * The Word reference folder: `--word-pdfs`, else DOCS_FIDELITY_WORD_PDFS, else the newest
 * `fixtures/corpus/word-pdf/<word-…>` of the checkout (git-ignored, corpus:fetch); `none`
 * turns it off. Null when there is none: LibreOffice is then the only reference.
 */
export function wordReferenceDir(option, root) {
  const value = option ?? process.env.DOCS_FIDELITY_WORD_PDFS
  if (value === 'none') return null
  if (value) return value
  const base = join(root, 'fixtures/corpus/word-pdf')
  if (!existsSync(base)) return null
  const newest = readdirSync(base)
    .filter((name) => existsSync(join(base, name, 'manifest.tsv')))
    .sort()
    .pop()
  return newest ? join(base, newest) : null
}

const tsv = (file) => parseManifest(readFileSync(file, 'utf8').replace(/\r/g, ''))

/** log.tsv as a map of id to its last row (a retry appends a row). */
export function lastLogRows(rows) {
  const last = new Map()
  for (const row of rows) last.set(row.id, row)
  return last
}

/**
 * The Word reference in `dir`: `pdfFor(path)` gives `{ pdf, pages, print, version }` for a
 * corpus path (`docx/…`), or null when Word made no PDF of it.
 */
export function readWordReference(dir) {
  const outDir = existsSync(join(dir, 'out')) ? join(dir, 'out') : dir
  const log = lastLogRows(tsv(join(outDir, 'log.tsv')))
  const byPath = new Map()
  for (const row of tsv(join(dir, 'manifest.tsv'))) {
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
  return {
    size: byPath.size,
    pdfFor: (path) => byPath.get(path) ?? null,
  }
}
