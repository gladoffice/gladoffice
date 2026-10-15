// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import init, { XlsxEngine } from '../generated/gladoffice_xlsx_wasm.js'
import type { WorkerRequest, WorkerResponse } from './protocol'

const scope = self as unknown as DedicatedWorkerGlobalScope
let ready: Promise<XlsxEngine> | undefined
let initialized = false
function engine(): Promise<XlsxEngine> {
  return (ready ??= (async () => {
    // wasm-bindgen uses instantiateStreaming when MIME is application/wasm;
    // both download and compilation occur in this dedicated worker.
    await init({
      module_or_path: new URL('../generated/gladoffice_xlsx_wasm_bg.wasm', import.meta.url),
    })
    const instance = new XlsxEngine()
    initialized = true
    return instance
  })())
}
let queue = Promise.resolve()
scope.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  // The await during initialization must not reorder queued open/read/close.
  queue = queue.then(async () => {
    const { id, command, args } = event.data
    try {
      const instance = await engine()
      const methods = {
        open: 'open',
        openCsv: 'open_csv',
        readRange: 'read_range',
        readFormulaCells: 'read_formula_cells',
        readMedia: 'read_media',
        recalcCells: 'recalc_cells',
        close: 'close',
        archiveManifest: 'archive_manifest',
        readEntries: 'read_entries',
        readSheetRows: 'read_sheet_rows',
        scanEntries: 'scan_entries',
        saveArchive: 'save_archive',
        convertWorkbook: 'convert_workbook',
      } as const
      const method = command === 'prewarm' ? undefined : methods[command]
      if (command !== 'prewarm' && !method) throw new Error('Unknown spreadsheet worker command')
      const fn = method ? instance[method] : undefined
      const result = fn
        ? (fn as (...values: unknown[]) => unknown).apply(instance, args)
        : undefined
      const response: WorkerResponse = { id, ok: true, result }
      const transfers: Transferable[] = []
      if (result instanceof Uint8Array) transfers.push(result.buffer)
      else if (command === 'openCsv') transfers.push((result as { bytes: Uint8Array }).bytes.buffer)
      else if (command === 'readEntries' && Array.isArray(result)) {
        for (const entry of result)
          if (entry.bytes instanceof Uint8Array) transfers.push(entry.bytes.buffer)
      }
      scope.postMessage(response, transfers)
    } catch (cause) {
      const fatal = cause instanceof WebAssembly.RuntimeError || !initialized
      const message = cause instanceof Error ? cause.message : String(cause)
      scope.postMessage({ id, ok: false, message, fatal } satisfies WorkerResponse)
      if (fatal) scope.close()
    }
  })
})
