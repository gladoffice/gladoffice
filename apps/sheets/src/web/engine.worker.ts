// SPDX-License-Identifier: Apache-2.0
// Sheets' engine worker: the spreadsheet engine with the tasks Sheets runs next to it
// (engine-tasks.ts; docs/spec/editors/spreadsheet.md, Off the page).
// first: the tasks load zod, which must not probe for code from strings
import '@gladoffice/platform/zod-jitless'
import init, { set_text_format, XlsxEngine } from '@gladoffice/xlsx-wasm/engine'
import { serveEngine, type EngineScope } from '@gladoffice/xlsx-wasm/host'
import { sheetsTasks } from './engine-tasks'

serveEngine(
  self as unknown as EngineScope,
  async () => {
    // the module's own URL for its binary: downloaded and compiled in this worker
    await init()
    const engine = new XlsxEngine()
    // TEXT in the save's formula results and the overlay as the grid computes it (spreadsheet.md,
    // TEXT); the formatter loads on the first recalculation, so the worker's start stays light
    const date1904 = new Map<string, boolean>()
    const open = engine.open.bind(engine)
    const close = engine.close.bind(engine)
    const recalc = engine.recalc_cells.bind(engine)
    return Object.assign(engine, {
      open: (...args: Parameters<XlsxEngine['open']>) => {
        const opened = open(...args) as { sessionId: string; date1904?: boolean }
        date1904.set(opened.sessionId, opened.date1904 === true)
        return opened
      },
      close: (sessionId: string) => {
        date1904.delete(sessionId)
        close(sessionId)
      },
      recalc_cells: async (sessionId: string, edits: unknown, reads: unknown) => {
        const { textFunction } = await import('@gladoffice/sheets-core/display-text')
        const dates1904 = date1904.get(sessionId) === true
        set_text_format((value: number | string, code: string) =>
          textFunction(value, code, dates1904),
        )
        return recalc(sessionId, edits, reads)
      },
    })
  },
  sheetsTasks,
)
