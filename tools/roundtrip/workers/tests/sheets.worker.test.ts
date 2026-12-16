// SPDX-License-Identifier: Apache-2.0
// The workbook worker of the round-trip harness (tools/roundtrip/README.md). run.mjs starts
// it under the checked checkout's own apps/sheets Vitest config; the engine, the bridge's
// schemas and the browser's save path (tests/helpers/browser-save.ts: planWorkbookChanges,
// applyBrowserPlan, then src/web/formula-results.ts) are that checkout's. The real WebAssembly engine runs in a Node worker
// thread as in the corpus sweep. Skipped unless RT_LIST names the files to run.
import { readFileSync } from 'node:fs'
import { describe, it } from 'vitest'
import { unzipSync } from 'fflate'
import {
  MARKER,
  compareSnapshots,
  editCell,
  openMeta,
  snapshot,
} from '../../../../apps/sheets/tests/helpers/corpus-compare'
import {
  normalizeParts,
  packageCheck,
  withoutFormulaResults,
  xlsxCalcChainPart,
  xlsxSheetPart,
} from '../../checks.mjs'
import { keepSaved, passwordProtected, runList, timed, timeoutOf } from '../worker-loop.mjs'

const repo = process.env.RT_REPO ?? ''

/* eslint-disable @typescript-eslint/no-explicit-any -- the checked checkout's modules are loaded by path */
type Any = any

async function load() {
  const wasm: Any = await import(/* @vite-ignore */ `${repo}/packages/xlsx-wasm/src/index.ts`)
  const api: Any = await import(/* @vite-ignore */ `${repo}/apps/sheets/src/shared/desktop-api.ts`)
  const browser: Any = await import(
    /* @vite-ignore */ `${repo}/apps/sheets/tests/helpers/browser-save.ts`
  )
  const worker: Any = await import(
    /* @vite-ignore */ `${repo}/apps/sheets/tests/helpers/node-worker.ts`
  )
  const results: Any = await import(
    /* @vite-ignore */ `${repo}/apps/sheets/src/web/formula-results.ts`
  )
  const client = () =>
    new wasm.XlsxWorkerClient({ workerFactory: worker.nodeWorker, timeoutMs: 60_000 })
  return { api, browser, results, client }
}

type Mods = Awaited<ReturnType<typeof load>>

/** Excel's calculation chain is a cache the gateway drops on purpose, under any spelling. */
function calcChainLostOk(original: Record<string, Uint8Array>) {
  const part = xlsxCalcChainPart(original)?.toLowerCase()
  if (!part) return () => false
  const rels = part.replace(/([^/]*)$/, '_rels/$1.rels')
  return (name: string) => [part, rels].includes(name.toLowerCase())
}

/** A time limit ends the file as `timeout`; any other error is the caller's to record. */
function rethrowTimeout(error: unknown) {
  if (timeoutOf(error)) throw error
}

async function roundTrip(mods: Mods, state: { client: Any }, file: string) {
  const { api, browser, results } = mods
  const client = state.client
  const raw = new Uint8Array(readFileSync(file))
  if (passwordProtected(raw)) return { status: 'refused', reason: 'password-protected' }
  let bytes: Uint8Array
  let meta: Any
  try {
    // as the bridge opens it: entries spelled as their relationships spell them (a failure
    // fails the open there too)
    bytes = await timed(browser.partCaseBytes(client, raw))
    meta = await timed(openMeta(client, bytes, 'book.xlsx', api.workbookFileSchema))
  } catch (error) {
    rethrowTimeout(error)
    return { status: 'refused', reason: String((error as Error)?.message ?? error) }
  }
  const original = normalizeParts(unzipSync(bytes))
  const before = await timed(snapshot(client, meta, api.workbookRangeResultSchema))
  // the renderer never sends an empty save (the schema refuses one); an unedited
  // package still goes through the same planner and archive writer
  const probe = { sheetId: meta.sheets[0].id, row: 0, column: 0, writeValue: true, value: 'x' }
  const empty = { ...browser.saveRequest(meta.sessionId, [probe]), edits: [] }
  let unchanged: string[]
  try {
    const clean = await timed(browser.save(client, bytes, meta, empty))
    unchanged = packageCheck('xlsx', original, normalizeParts(unzipSync(clean.saved)), {})
    keepSaved(file, 'unedited', clean.saved, unchanged)
  } catch (error) {
    rethrowTimeout(error)
    unchanged = [`save failed: ${String((error as Error)?.message ?? error)}`]
  }
  // the edit: the first constant cell of the first worksheet, or A1 when it has none; a
  // workbook of chart sheets alone has no cell to edit
  const first = meta.sheets.find((sheet: Any) => !sheet.chartSheet)
  let edited: string[] | null = null
  if (first) {
    const { key, row, column } = editCell(before.cells.get(first.name)!)
    const request = browser.saveRequest(meta.sessionId, [
      { sheetId: first.id, row, column, writeValue: true, value: MARKER },
    ])
    let planned: Uint8Array | undefined
    let saved: Uint8Array | undefined
    const stripped = results.changesValues(request)
    try {
      planned = (await timed(browser.save(client, bytes, meta, request))).saved
      // the bridge's last step after the planner (apps/sheets/src/web/bridge.ts)
      saved = stripped
        ? await timed(
            results.withoutFormulaValues(client, planned, {
              original: bytes,
              batch: results.requestBatch(
                request,
                new Map(meta.sheets.map((s: Any) => [s.id, s.name])),
              ),
              generated: true,
            }),
          )
        : planned
    } catch (error) {
      rethrowTimeout(error)
      edited = [`save failed: ${String((error as Error)?.message ?? error)}`]
    }
    if (planned && saved) {
      const part = xlsxSheetPart(original, first.name)
      const lostOk = calcChainLostOk(original)
      const plannedParts = normalizeParts(unzipSync(planned))
      const savedParts = normalizeParts(unzipSync(saved))
      // the planner may change the edited part, the last pass the worksheets (and the
      // bookkeeping parts), and neither may lose a part or break a count
      const sheets = meta.sheets.map((s: Any) => xlsxSheetPart(original, s.name)).filter(Boolean)
      edited = [
        ...new Set([
          ...packageCheck('xlsx', original, plannedParts, {
            edited: new Set(part ? [part] : []),
            lostOk,
          }),
          ...packageCheck('xlsx', plannedParts, savedParts, { edited: new Set(sheets), lostOk }),
        ]),
      ]
      try {
        const reopened = await timed(openMeta(client, saved, 'book.xlsx', api.workbookFileSchema))
        let after = await timed(snapshot(client, reopened, api.workbookRangeResultSchema))
        let from = before
        if (stripped) {
          const [a, b] = withoutFormulaResults(before.cells, after.cells)
          from = { ...before, cells: a }
          after = { ...after, cells: b }
        }
        edited.push(...compareSnapshots(from, after, { sheet: first.name, key }))
        await client.close(reopened.sessionId)
      } catch (error) {
        rethrowTimeout(error)
        edited.push(`does not reopen: ${String((error as Error)?.message ?? error)}`)
      }
      keepSaved(file, 'cell', saved, edited)
    }
  }
  await client.close(meta.sessionId)
  return {
    status: 'opened',
    truncated: before.truncated,
    unchanged,
    edits: { cell: edited },
  }
}

describe.skipIf(!process.env.RT_LIST)('round-trip harness', () => {
  it('xlsx files round-trip', { timeout: 0 }, async () => {
    const mods = await load()
    const state = { client: mods.client() }
    await runList('xlsx', async (file) => {
      try {
        return await roundTrip(mods, state, file)
      } catch (error) {
        // a fatal engine error or a timeout ends the worker: start a fresh one
        state.client.dispose()
        state.client = mods.client()
        throw error
      }
    })
    state.client.dispose()
  })
})
