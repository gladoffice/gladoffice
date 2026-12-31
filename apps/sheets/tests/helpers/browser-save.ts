// SPDX-License-Identifier: Apache-2.0
// The browser's save path for tests that run real workbooks through the WebAssembly
// engine: a Save request as the renderer sends it, then the save plan and the archive
// writer (src/web/save-plan.ts, src/web/archive-source.ts).
import { unzipSync } from 'fflate'
import { partCaseFixed } from '@gladoffice/xlsx-gateway/glad/part-case-check'
import type { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { applyBrowserPlan, browserEntrySource } from '../../src/web/archive-source'
import { planWorkbookChanges } from '../../src/web/save-plan'
import { workbookSaveRequestSchema } from '../../src/shared/desktop-api/save-schema'
import type { WorkbookFile, WorkbookSaveRequest } from '../../src/shared/desktop-api'

/** a Save request as the renderer sends it, through the bridge's own schema */
export function saveRequest(
  sessionId: string,
  edits: unknown[],
  structuralOps: unknown[] = [],
): WorkbookSaveRequest {
  return workbookSaveRequestSchema.parse({
    sessionId,
    mode: 'save',
    edits,
    structuralOps,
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
  })
}

export async function save(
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

/**
 * The package as the bridge opens it (the `partCase` engine task): entries spelled as the
 * reader opens them, read through the engine so its size limits apply.
 */
export async function partCaseBytes(
  client: XlsxWorkerClient,
  bytes: Uint8Array,
): Promise<Uint8Array> {
  return (await partCaseFixed(bytes, (b, names) => client.readEntries(b, names))) ?? bytes
}

/** a package's parts by name; a producer's backslash separators read as the engine reads them */
export function parts(bytes: Uint8Array): Record<string, Uint8Array> {
  return Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([name, data]) => [name.replace(/\\/g, '/'), data]),
  )
}

/** An empty edit journal preserves each package part, including the workbook's XML spelling. */
export function cleanSaveProblems(before: Uint8Array, after: Uint8Array): string[] {
  const original = parts(before)
  const saved = parts(after)
  const problems: string[] = []
  for (const name of new Set([...Object.keys(original), ...Object.keys(saved)])) {
    const a = original[name]
    const b = saved[name]
    if (!a || !b || a.length !== b.length || !a.every((byte, i) => byte === b[i])) {
      problems.push(`unedited save changed ${name}`)
    }
  }
  return problems
}
