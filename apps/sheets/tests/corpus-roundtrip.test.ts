// SPDX-License-Identifier: Apache-2.0
// Opt-in round trip over local workbooks (skipped unless CORPUS_DIRS is set; see
// tools/corpus/corpus.mjs for CORPUS_LIMIT, CORPUS_REPORT and CORPUS_PROGRESS). Each
// file goes the browser's way (src/web/bridge.ts): xls, xlsb and ods through the
// engine's converter, csv and tsv through the text import, then the real WebAssembly
// engine opens it (in a Node worker thread, through XlsxWorkerClient) and the metadata
// must pass the renderer's schema. Saved with no edit, the package must come back
// byte-identical; saved after one cell changes (planWorkbookChanges, applyBrowserPlan),
// it must reopen with that cell changed, every other value and formula and every sheet
// name kept, no part lost, changed parts well-formed and no dangling relationship.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { describe, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { blankXlsxBuffer, decodeCsvBuffer } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { partPath } from '@gladoffice/platform/part-path'
import {
  workbookFileSchema,
  workbookRangeResultSchema,
  type WorkbookFile,
} from '../src/shared/desktop-api'
import { cleanSaveProblems, partCaseBytes, parts, save, saveRequest } from './helpers/browser-save'
import {
  MARKER,
  compareSnapshots,
  editCell,
  openMeta as openWith,
  snapshot as snapshotOf,
} from './helpers/corpus-compare'
import { nodeWorker } from './helpers/node-worker'
import {
  CorpusTimeout,
  corpusDirs,
  corpusFiles,
  failureClass,
  malformedParts,
  noteProgress,
  stackTop,
  packageProblems,
  tally,
  withTimeout,
  writeReport,
} from '../../../tools/corpus/corpus.mjs'

const snapshot = (client: XlsxWorkerClient, meta: WorkbookFile) =>
  snapshotOf(client, meta, workbookRangeResultSchema)
const openMeta = (client: XlsxWorkerClient, bytes: Uint8Array, name: string) =>
  openWith(client, bytes, name, workbookFileSchema)

const CALC_CHAIN_TYPE =
  /^http:\/\/(?:schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships|purl\.oclc\.org\/ooxml\/officeDocument\/relationships)\/calcChain$/

/** the calculation chain's part names, lowercase: what the workbook's calcChain relationship names */
function calcChainParts(original: Record<string, Uint8Array>): Set<string> {
  const chains = new Set<string>()
  const rels = new TextDecoder()
    .decode(original['xl/_rels/workbook.xml.rels'])
    .replace(/<!--[\s\S]*?-->/g, '')
  for (const [element] of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const type = /\bType\s*=\s*["']([^"']*)["']/.exec(element)?.[1] ?? ''
    const target = /\bTarget\s*=\s*["']([^"']*)["']/.exec(element)?.[1]
    const path = target && CALC_CHAIN_TYPE.test(type) && partPath('xl/workbook.xml', target)
    if (path) chains.add(path.toLowerCase())
  }
  return chains
}

function packageDiff(before: Uint8Array, after: Uint8Array): string[] {
  const original = parts(before)
  const saved = parts(after)
  const problems: string[] = []
  // calcChain is a recalculation-order cache the gateway drops on purpose, wherever it is
  const chains = calcChainParts(original)
  for (const name of Object.keys(original))
    if (!name.endsWith('/') && !(name in saved) && !chains.has(name.toLowerCase()))
      problems.push(`part lost: ${name}`)
  const changed: Record<string, Uint8Array> = {}
  for (const [name, data] of Object.entries(saved)) {
    if (!/\.(xml|rels)$/i.test(name)) continue
    const was = original[name]
    if (was && was.length === data.length && was.every((v, i) => v === data[i])) continue
    changed[name] = data
  }
  for (const name of malformedParts(changed)) problems.push(`malformed: ${name}`)
  const touched = new Set(Object.keys(changed))
  const old = new Set(packageProblems(original, touched))
  for (const p of packageProblems(saved, touched)) if (!old.has(p)) problems.push(p)
  return problems
}

interface Outcome {
  file: string
  kind: string
  unchanged: string[]
  edited: string[]
  truncated: boolean
}

async function roundTrip(client: XlsxWorkerClient, file: string): Promise<Outcome> {
  const raw = new Uint8Array(readFileSync(file))
  const ext = file.split('.').pop()!.toLowerCase()
  let bytes: Uint8Array
  const kind = ext
  if (['xls', 'xlsb', 'ods'].includes(ext)) {
    bytes = await client.convertWorkbook(raw)
  } else if (ext === 'csv' || ext === 'tsv') {
    const sheet =
      basename(file)
        .replace(/\.[^.]+$/, '')
        .replace(/[\\/?*[\]:]/g, ' ')
        .slice(0, 31)
        .trim() || 'Sheet1'
    // as the bridge opens it: the engine builds the sheet and its package from the text
    const opened = await client.openCsv<{ sessionId: string }>(
      new TextEncoder().encode(decodeCsvBuffer(raw)),
      new Uint8Array(await blankXlsxBuffer(sheet)),
      'book.xlsx',
      { delimiter: ext === 'tsv' ? '\t' : undefined },
    )
    await client.close(opened.metadata.sessionId)
    bytes = opened.bytes
  } else {
    // as the bridge opens it: entries spelled as their relationships spell them
    bytes = await partCaseBytes(client, raw).catch(() => raw)
  }
  const meta = await openMeta(client, bytes, 'book.xlsx')
  const before = await snapshot(client, meta)
  const unchanged: string[] = []
  // the renderer never sends an empty save (the schema refuses one); an unedited
  // package still goes through the same planner and archive writer
  const probe = { sheetId: meta.sheets[0]!.id, row: 0, column: 0, writeValue: true, value: 'x' }
  const empty = { ...saveRequest(meta.sessionId, [probe]), edits: [] }
  const clean = await save(client, bytes, meta, empty)
  unchanged.push(...cleanSaveProblems(bytes, clean.saved))
  // the edit: the first constant cell of the first worksheet, or A1 when it has none; a
  // workbook of chart sheets alone has no cell to edit
  const first = meta.sheets.find((sheet) => !sheet.chartSheet)
  if (!first) {
    await client.close(meta.sessionId)
    return { file, kind, unchanged, edited: [], truncated: before.truncated }
  }
  const { key, row, column } = editCell(before.cells.get(first.name)!)
  const request = saveRequest(meta.sessionId, [
    { sheetId: first.id, row, column, writeValue: true, value: MARKER },
  ])
  const { saved } = await save(client, bytes, meta, request)
  const edited = packageDiff(bytes, saved)
  const reopened = await openMeta(client, saved, 'book.xlsx')
  const after = await snapshot(client, reopened)
  edited.push(...compareSnapshots(before, after, { sheet: first.name, key }))
  await client.close(reopened.sessionId)
  await client.close(meta.sessionId)
  return { file, kind, unchanged, edited, truncated: before.truncated }
}

const files = corpusDirs.length ? corpusFiles(/\.(xlsx|xlsm|xltx|xls|xlsb|ods|csv|tsv)$/i) : []

describe.skipIf(!corpusDirs.length)('xlsx corpus', () => {
  it('workbook corpus round-trips', { timeout: 0 }, async () => {
    let client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
    const outcomes: Outcome[] = []
    const crashes: Array<{ file: string; error: string; at?: string }> = []
    const hangs: string[] = []
    for (const file of files) {
      noteProgress(file)
      try {
        outcomes.push(await withTimeout(roundTrip(client, file), 180_000))
      } catch (error) {
        const message = (error as Error).message ?? String(error)
        if (error instanceof CorpusTimeout || /timed out/.test(message)) hangs.push(file)
        else crashes.push({ file, error: message, at: stackTop(error) })
        // a fatal engine error or a timeout ends the worker: start a fresh one
        client.dispose()
        client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
      }
    }
    client.dispose()
    const byKind = (kind: string) => {
      const mine = outcomes.filter((o) => o.kind === kind)
      const all = files.filter((f) => (f.split('.').pop() ?? '').toLowerCase() === kind)
      return {
        files: all.length,
        opened: mine.length,
        unchangedOk: mine.filter((o) => !o.unchanged.length).length,
        editedOk: mine.filter((o) => !o.edited.length).length,
        crashes: crashes.filter((c) => c.file.toLowerCase().endsWith(`.${kind}`)).length,
        hangs: hangs.filter((f) => f.toLowerCase().endsWith(`.${kind}`)).length,
      }
    }
    writeReport({
      format: 'workbook',
      files: files.length,
      kinds: Object.fromEntries(
        ['xlsx', 'xlsm', 'xltx', 'xls', 'xlsb', 'ods', 'csv', 'tsv'].map((k) => [k, byKind(k)]),
      ),
      truncated: outcomes.filter((o) => o.truncated).length,
      malformed: outcomes.filter((o) => o.edited.some((p) => p.startsWith('malformed'))).length,
      danglingRels: outcomes.filter((o) =>
        o.edited.some((p) => /^(missing target|unknown r:id|no content type)/.test(p)),
      ).length,
      hangs,
      crashClasses: tally(crashes.map((c) => failureClass(c.error))),
      unchangedProblems: tally(outcomes.flatMap((o) => o.unchanged.map(failureClass))),
      editedProblems: tally(outcomes.flatMap((o) => o.edited.map(failureClass))),
      crashFiles: crashes,
      problemFiles: outcomes
        .filter((o) => o.unchanged.length || o.edited.length)
        .map((o) => ({ file: o.file, unchanged: o.unchanged, edited: o.edited })),
    })
    expect(outcomes.length + crashes.length + hangs.length).toBe(files.length)
    expect.soft(crashes, 'Files that could not complete the round trip').toEqual([])
    expect.soft(hangs, 'Files that timed out').toEqual([])
    expect
      .soft(
        outcomes.filter((o) => o.unchanged.length || o.edited.length),
        'Files with unedited or edited round-trip differences',
      )
      .toEqual([])
  })
})
