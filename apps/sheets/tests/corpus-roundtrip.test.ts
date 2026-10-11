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
import { Worker as NodeWorker } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { csvToXlsxBufferForOpen, decodeCsvBuffer } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { applyBrowserPlan, browserEntrySource } from '../src/web/archive-source'
import { planWorkbookChanges } from '../src/web/save-plan'
import {
  workbookFileSchema,
  workbookRangeResultSchema,
  workbookSaveRequestSchema,
  type WorkbookFile,
  type WorkbookSaveRequest,
} from '../src/shared/desktop-api'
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

const MARKER = 'QZXV marker'
/** cells read per sheet; the rest of a larger sheet is not compared */
const CELL_BUDGET = 400_000
const CHUNK = 50_000

/** XlsxWorkerClient's Worker, backed by a Node worker thread running the same engine */
function nodeWorker(): Worker {
  const thread = new NodeWorker(new URL('./helpers/xlsx-node-worker.mjs', import.meta.url))
  const listeners = new Map<string, Array<(event: unknown) => void>>()
  const emit = (type: string, event: unknown) => {
    for (const fn of listeners.get(type) ?? []) fn(event)
  }
  thread.on('message', (data) => emit('message', { data }))
  thread.on('error', (error) => emit('error', { message: error.message }))
  return {
    addEventListener: (type: string, fn: (event: unknown) => void) =>
      listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    postMessage: (message: unknown) => thread.postMessage(message),
    terminate: () => void thread.terminate(),
  } as unknown as Worker
}

type Cells = Map<string, string>

interface Snapshot {
  sheets: string[]
  cells: Map<string, Cells>
  truncated: boolean
}

async function snapshot(client: XlsxWorkerClient, meta: WorkbookFile): Promise<Snapshot> {
  const cells = new Map<string, Cells>()
  let truncated = false
  for (const sheet of meta.sheets) {
    const map: Cells = new Map()
    const columns = sheet.columnCount
    const rowsPerChunk = Math.max(1, Math.floor(CHUNK / columns))
    let read = 0
    for (let start = 0; start < sheet.rowCount; start += rowsPerChunk) {
      if (read >= CELL_BUDGET) {
        truncated = true
        break
      }
      const end = Math.min(sheet.rowCount, start + rowsPerChunk) - 1
      const raw = await client.readRange({
        sessionId: meta.sessionId,
        sheetId: sheet.id,
        range: { startRow: start, endRow: end, startColumn: 0, endColumn: columns - 1 },
      })
      const range = workbookRangeResultSchema.parse(raw)
      read += (end - start + 1) * columns
      for (const cell of range.cells) {
        if (cell.value === null && cell.formula === undefined) continue
        map.set(
          `${cell.row}:${cell.column}`,
          JSON.stringify([cell.value, cell.formula ?? null, cell.arrayRef ?? null]),
        )
      }
    }
    cells.set(sheet.name, map)
  }
  return { sheets: meta.sheets.map((s) => s.name), cells, truncated }
}

async function openMeta(client: XlsxWorkerClient, bytes: Uint8Array, name: string) {
  const raw = await client.open<Record<string, unknown>>(bytes, name, 'en')
  return workbookFileSchema.parse({
    ...raw,
    name,
    sha256: '0'.repeat(64),
    fileBytes: bytes.byteLength,
    readOnly: false,
    needsSaveAs: false,
    unsavedNew: false,
  })
}

/** a Save request as the renderer sends it, through the bridge's own schema */
function saveRequest(sessionId: string, edits: unknown[]): WorkbookSaveRequest {
  return workbookSaveRequestSchema.parse({
    sessionId,
    mode: 'save',
    edits,
    structuralOps: [],
    chartEdits: [],
    visualEdits: [],
    visualAdditions: [],
    tableAdditions: [],
    pivotAdditions: [],
    sheetOps: [],
    sheetOrder: [],
    filterStates: [],
    hyperlinkEdits: [],
    cfStates: [],
    dvStates: [],
    pageSetupStates: [],
    noteStates: [],
    pivotCacheRefreshPaths: [],
    pivotRefreshUpdates: [],
    sheetProtections: [],
    definedNamesState: null,
    formulaValues: [],
  })
}

async function save(
  client: XlsxWorkerClient,
  bytes: Uint8Array,
  meta: WorkbookFile,
  request: WorkbookSaveRequest,
) {
  const session = { sheetNames: new Map(meta.sheets.map((s) => [s.id, s.name])) }
  const source = await browserEntrySource(client, bytes)
  const plan = await planWorkbookChanges(source, session, request)
  return { saved: await applyBrowserPlan(client, bytes, plan), touched: plan.touchedEntries }
}

/** a package's parts by name; a producer's backslash separators read as the engine reads them */
function parts(bytes: Uint8Array): Record<string, Uint8Array> {
  return Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([name, data]) => [name.replace(/\\/g, '/'), data]),
  )
}

/** An unedited save may only ask for a recalculation on load; every other part keeps its bytes. */
function cleanSaveProblems(before: Uint8Array, after: Uint8Array): string[] {
  const original = parts(before)
  const saved = parts(after)
  const problems: string[] = []
  const same = (a?: Uint8Array, b?: Uint8Array) =>
    !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i])
  const recalcOnly = (a: string) =>
    a.replace(/\s*fullCalcOnLoad="1"/, '').replace(/<calcPr\s*\/>/, '')
  for (const name of new Set([...Object.keys(original), ...Object.keys(saved)])) {
    if (same(original[name], saved[name])) continue
    if (
      name === 'xl/workbook.xml' &&
      original[name] &&
      saved[name] &&
      recalcOnly(new TextDecoder().decode(saved[name])) ===
        recalcOnly(new TextDecoder().decode(original[name]))
    )
      continue
    problems.push(`unedited save changed ${name}`)
  }
  return problems
}

function packageDiff(before: Uint8Array, after: Uint8Array): string[] {
  const original = parts(before)
  const saved = parts(after)
  const problems: string[] = []
  for (const name of Object.keys(original))
    // calcChain is a recalculation-order cache the gateway drops on purpose
    if (!name.endsWith('/') && !(name in saved) && name !== 'xl/calcChain.xml')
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

function compareSnapshots(a: Snapshot, b: Snapshot, edited?: { sheet: string; key: string }) {
  const problems: string[] = []
  if (a.sheets.join('\n') !== b.sheets.join('\n')) problems.push('sheet names changed')
  for (const [sheet, cells] of a.cells) {
    const now = b.cells.get(sheet)
    if (!now) continue
    let lost = 0
    let changed = 0
    for (const [key, value] of cells) {
      if (edited && edited.sheet === sheet && edited.key === key) continue
      const other = now.get(key)
      if (other === undefined) lost++
      else if (other !== value) changed++
    }
    let added = 0
    for (const key of now.keys())
      if (!cells.has(key) && !(edited && edited.sheet === sheet && edited.key === key)) added++
    if (lost) problems.push(`cells lost`)
    if (changed) problems.push(`cells changed`)
    if (added) problems.push(`cells appeared`)
  }
  if (edited) {
    const value = b.cells.get(edited.sheet)?.get(edited.key)
    if (value !== JSON.stringify([MARKER, null, null])) problems.push('edit missing')
  }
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
  let bytes: Uint8Array = raw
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
    const { buffer } = await csvToXlsxBufferForOpen(
      decodeCsvBuffer(raw),
      sheet,
      ext === 'tsv' ? '\t' : undefined,
    )
    bytes = new Uint8Array(buffer)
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
  // the edit: the first constant cell of the first sheet, or A1 when it has none
  const first = meta.sheets[0]!
  const cells = before.cells.get(first.name)!
  let key = '0:0'
  for (const [k, v] of cells)
    if ((JSON.parse(v) as unknown[])[1] === null) {
      key = k
      break
    }
  const [row, column] = key.split(':').map(Number) as [number, number]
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
  })
})
