// SPDX-License-Identifier: Apache-2.0
// Sheets' engine worker: the spreadsheet engine with the tasks Sheets runs next to it
// (engine-tasks.ts; docs/spec/editors/spreadsheet.md, Off the page).
import init, { XlsxEngine } from '@gladoffice/xlsx-wasm/engine'
import { serveEngine, type EngineScope } from '@gladoffice/xlsx-wasm/host'
import { sheetsTasks } from './engine-tasks'

serveEngine(
  self as unknown as EngineScope,
  async () => {
    // the module's own URL for its binary: downloaded and compiled in this worker
    await init()
    return new XlsxEngine()
  },
  sheetsTasks,
)
