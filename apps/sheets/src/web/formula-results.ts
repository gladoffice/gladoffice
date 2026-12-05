// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): a save never writes
// an engine-computed value into <v>; a save that changes what formulas may read leaves
// every formula without its cached value and sets fullCalcOnLoad, through the gateway's
// function the CLI uses too. Style- and metadata-only saves keep every value.
import type { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { formulaResultsRemoved } from '@gladoffice/xlsx-gateway/gateway/formula-results'
import type { WorkbookSaveRequest } from '../shared/desktop-api'

type Client = Pick<XlsxWorkerClient, 'archiveManifest' | 'readEntries' | 'saveArchive'>

/** Whether a save request changes anything formulas may read. */
export function changesValues(request: WorkbookSaveRequest): boolean {
  return (
    request.edits.some((edit) => edit.writeValue) ||
    (request.bulkConstantFills?.length ?? 0) > 0 ||
    request.structuralOps.length > 0 ||
    request.sheetOps.length > 0 ||
    request.sheetOrder.length > 0 ||
    request.definedNamesState !== null ||
    request.tableAdditions.length > 0 ||
    request.pivotAdditions.length > 0 ||
    request.pivotRefreshUpdates.length > 0 ||
    request.pivotCacheRefreshPaths.length > 0 ||
    request.filterStates.length > 0 ||
    request.hyperlinkEdits.length > 0
  )
}

/** The saved bytes with every formula left without its cached value. */
export async function withoutFormulaValues(client: Client, bytes: Uint8Array): Promise<Uint8Array> {
  const names = new Set((await client.archiveManifest(bytes)).map((entry) => entry.name))
  const decoder = new TextDecoder()
  const { replaced, unreadable } = await formulaResultsRemoved({
    has: async (name) => names.has(name),
    readText: async (name) => {
      const [entry] = await client.readEntries(bytes, [name])
      if (!entry) throw new Error(`missing part ${name}`)
      return decoder.decode(entry.bytes)
    },
  })
  if (unreadable.length > 0)
    console.warn('formula values kept in parts that could not be read:', unreadable)
  if (replaced.size === 0) return bytes
  const encoder = new TextEncoder()
  return client.saveArchive(bytes, {
    replacements: [...replaced].map(([name, text]) => ({ name, bytes: encoder.encode(text) })),
  })
}
