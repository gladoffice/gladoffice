// SPDX-License-Identifier: Apache-2.0
// The browser's spreadsheet worker (packages/xlsx-wasm/src/worker.ts) as a Node worker
// thread, for tests that run real workbooks through XlsxWorkerClient: same engine, same
// commands, same replies. A hang stays in this thread, so the client's timeout can end it.
import { readFileSync } from 'node:fs'
import { parentPort } from 'node:worker_threads'
// The optional module URL lets the same regression measure a preserved pre-change
// build. Normal tests always use the generated engine from this worktree.
const moduleUrl = new URL(
  process.env.GLADOFFICE_TEST_XLSX_MODULE ??
    '../../../../packages/xlsx-wasm/generated/gladoffice_xlsx_wasm.js',
  import.meta.url,
)
const { initSync, XlsxEngine } = await import(moduleUrl.href)
const wasm = new URL('./gladoffice_xlsx_wasm_bg.wasm', moduleUrl)

let engine
let memory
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
}
parentPort.on('message', ({ id, command, args }) => {
  try {
    if (!engine) {
      memory = initSync({ module: readFileSync(wasm) }).memory
      engine = new XlsxEngine()
    }
    const method = methods[command]
    const result = method ? engine[method](...args) : undefined
    parentPort.postMessage({ id, ok: true, result, wasmBytes: memory.buffer.byteLength })
  } catch (cause) {
    const fatal = cause instanceof WebAssembly.RuntimeError || !engine
    parentPort.postMessage({ id, ok: false, message: cause?.message ?? String(cause), fatal })
  }
})
