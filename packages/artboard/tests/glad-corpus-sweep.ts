// SPDX-License-Identifier: Apache-2.0
/**
 * The opt-in design corpus sweep's shared pieces (glad-corpus.test.ts, glad-corpus-pptx.test.ts;
 * docs/spec/architecture.md, Corpus round trips): CORPUS_DIRS lists directories, separated by the
 * platform's path delimiter. Each .glad opens as saved; each .pptx opens as Slides imports it;
 * each .svg or picture is placed on a page, as an upload places it. The summary (counts, times
 * and problems, never content) goes to CORPUS_REPORT (or CORPUS_PPTX_REPORT) when set.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, delimiter, extname, join } from 'node:path'
import { importPptx } from '@gladoffice/pptx-artboard'
import type { ArtboardDocument, CanvasElement } from '../src/types'
import { createDocument, createImage } from '../src/utils/factory'
import { forEachElement } from '../src/utils/pages'
import { parseGladOfficeFile, serializeDoc } from '../src/export/gladoffice-file'
import { readGlad } from '../src/export/glad-package'

export const corpusDirs = (process.env.CORPUS_DIRS ?? '').split(delimiter).filter(Boolean)

function files(dir: string, pattern: RegExp): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const stat = statSync(path, { throwIfNoEntry: false })
    if (stat?.isDirectory()) out.push(...files(path, pattern))
    else if (stat && stat.size > 0 && pattern.test(name)) out.push(path)
  }
  return out.sort()
}

/** the words a reader must find again: each visible text box's first word of three letters or more */
export function words(doc: ArtboardDocument): string[] {
  const out = new Set<string>()
  for (const page of doc.pages)
    forEachElement(page, (el: CanvasElement) => {
      if (el.type !== 'text' || el.hidden || el.field) return
      const word = el.text.split(/\s+/).find((w) => [...w].length >= 3)
      if (word) out.add(word)
    })
  return [...out].filter(Boolean)
}

/** a word as any export may write it: an upper-case transform, escaped or curly quotes */
const fold = (text: string) => text.toLocaleLowerCase('en').replace(/[<>&"'\u2018\u2019]/g, '')

/** the words not found in `hay` */
export function missing(needles: string[], hay: string): string[] {
  const folded = fold(hay)
  return needles.filter((w) => !folded.includes(fold(w)))
}

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
}

export interface Row {
  file: string
  ms: Record<string, number>
  pages?: number
  elements?: number
  problems: string[]
}

/** run one step, timing it; a throw becomes a problem on the row */
export async function timed<T>(
  row: Row,
  step: string,
  run: () => Promise<T> | T,
): Promise<T | null> {
  const start = performance.now()
  try {
    return await run()
  } catch (error) {
    row.problems.push(`${step}: ${(error as Error).message.slice(0, 200)}`)
    return null
  } finally {
    row.ms[step] = Math.round(performance.now() - start)
  }
}

interface Opened {
  row: Row
  doc: ArtboardDocument
  /** a .glad's `document.json` as it saves, for the save checks */
  text?: string
}

/** every corpus file opened as a design, in path order; a file that does not open has only its row */
export async function* openCorpus(rows: Row[]): AsyncGenerator<Opened> {
  for (const file of corpusDirs.flatMap((d) =>
    files(d, /\.(glad|pptx|png|jpe?g|webp|gif|avif|svg)$/i),
  )) {
    const row: Row = { file: basename(file), ms: {}, problems: [] }
    rows.push(row)
    const ext = extname(file).toLowerCase()
    let doc: ArtboardDocument | null
    let text: string | undefined
    if (ext === '.glad') {
      const bytes = new Uint8Array(readFileSync(file))
      doc = await timed(row, 'open', () => readGlad(bytes))
      if (doc) text = serializeDoc(doc)
    } else if (ext === '.pptx') {
      doc = await timed(row, 'open', async () =>
        parseGladOfficeFile(
          serializeDoc((await importPptx(new Uint8Array(readFileSync(file)))).doc),
        ),
      )
    } else {
      const src = `data:${MIME[ext]};base64,${readFileSync(file).toString('base64')}`
      const placed = createDocument({ width: 1080, height: 1080 })
      placed.pages[0]!.elements = [createImage({ src, x: 40, y: 40, width: 1000, height: 1000 })]
      doc = await timed(row, 'open', () => parseGladOfficeFile(serializeDoc(placed)))
      const image = doc?.pages[0]?.elements[0]
      if (!image || image.type !== 'image' || image.src !== src)
        row.problems.push('open: the picture did not survive a save')
    }
    if (!doc) continue
    row.pages = doc.pages.length
    let count = 0
    for (const page of doc.pages) forEachElement(page, () => void count++)
    row.elements = count
    yield { row, doc, ...(text !== undefined ? { text } : {}) }
  }
}

/** write the summary when asked, print each failing file, and name the failures */
export function finish(rows: Row[], reportVar: string): string[] {
  const report = process.env[reportVar]
  if (report) writeFileSync(report, JSON.stringify(rows, null, 1))
  const failed = rows.filter((r) => r.problems.length)
  for (const r of failed) console.log(`${r.file}: ${r.problems.join('; ')}`)
  return failed.map((r) => r.file)
}
