// SPDX-License-Identifier: Apache-2.0
// The browser's spreadsheet worker (packages/xlsx-wasm/src/worker.ts) as a Node worker
// thread, for tests that run real workbooks through XlsxWorkerClient: same engine, same
// commands, same replies. A hang stays in this thread, so the client's timeout can end it.
import { readFileSync } from 'node:fs'
import { parentPort } from 'node:worker_threads'
import { initSync, XlsxEngine } from '../../../../packages/xlsx-wasm/generated/gladoffice_xlsx_wasm.js'

const wasm = new URL(
  '../../../../packages/xlsx-wasm/generated/gladoffice_xlsx_wasm_bg.wasm',
  import.meta.url,
)
let engine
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
  scanEntries: 'scan_entries',
  saveArchive: 'save_archive',
  convertWorkbook: 'convert_workbook',
}
parentPort.on('message', ({ id, command, args }) => {
  try {
    if (!engine) {
      initSync({ module: readFileSync(wasm) })
      engine = new XlsxEngine()
    }
    const method = methods[command]
    const result = method ? engine[method](...args) : undefined
    parentPort.postMessage({ id, ok: true, result })
  } catch (cause) {
    const fatal = cause instanceof WebAssembly.RuntimeError || !engine
    parentPort.postMessage({ id, ok: false, message: cause?.message ?? String(cause), fatal })
  }
})
