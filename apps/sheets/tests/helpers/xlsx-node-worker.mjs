// SPDX-License-Identifier: Apache-2.0
// The browser's spreadsheet worker (packages/xlsx-wasm/src/worker.ts) as a Node worker
// thread, for tests that run real workbooks through XlsxWorkerClient: the same engine and
// the same host (held archives, replies), loaded as it is by Node. A hang stays in this
// thread, so the client's timeout can end it. Each reply carries the engine's memory size.
import { readFileSync } from 'node:fs'
import { parentPort } from 'node:worker_threads'
import { sheetsTasks } from '../../src/web/engine-tasks.ts'
import { serveEngine } from '@gladoffice/xlsx-wasm/host'
// The optional module URL lets the same regression measure a preserved pre-change
// build. Normal tests always use the generated engine from this worktree.
const moduleUrl = new URL(
  process.env.GLADOFFICE_TEST_XLSX_MODULE ??
    '../../../../packages/xlsx-wasm/generated/gladoffice_xlsx_wasm.js',
  import.meta.url,
)
const { initSync, XlsxEngine } = await import(moduleUrl.href)
const wasm = new URL('./gladoffice_xlsx_wasm_bg.wasm', moduleUrl)

let memory
serveEngine(
  {
    addEventListener: (_type, listener) => parentPort.on('message', (data) => listener({ data })),
    postMessage: (message, transfer) =>
      parentPort.postMessage({ ...message, wasmBytes: memory?.buffer.byteLength ?? 0 }, transfer),
    close: () => parentPort.close(),
  },
  async () => {
    memory = initSync({ module: readFileSync(wasm) }).memory
    return new XlsxEngine()
  },
  { open: sheetsTasks.open },
)
