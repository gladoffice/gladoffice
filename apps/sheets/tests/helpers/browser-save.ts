// SPDX-License-Identifier: Apache-2.0
// The browser's save path for tests that run real workbooks through the WebAssembly
// engine: a Save request as the renderer sends it, then the save plan and the archive
// writer (src/web/save-plan.ts, src/web/archive-source.ts).
import type { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { applyBrowserPlan, browserEntrySource } from '../../src/web/archive-source'
import { planWorkbookChanges } from '../../src/web/save-plan'
import {
  workbookSaveRequestSchema,
  type WorkbookFile,
  type WorkbookSaveRequest,
} from '../../src/shared/desktop-api'

/** a Save request as the renderer sends it, through the bridge's own schema */
export function saveRequest(sessionId: string, edits: unknown[]): WorkbookSaveRequest {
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
