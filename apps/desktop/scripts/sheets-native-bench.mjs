// SPDX-License-Identifier: Apache-2.0
// The WASM half of the sheets measurement in docs/spec/native-compute.md (Sheets): the same
// open and recalculations as the Rust `native::sheets::tests::bench`, on the WASM build in
// Node (the CLI's path), three runs, each on a fresh engine.
//   node apps/desktop/scripts/sheets-native-bench.mjs <file.xlsx>
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const generated = path.join(root, 'packages/xlsx-wasm/generated')
const { initSync, XlsxEngine } = await import(path.join(generated, 'gladoffice_xlsx_wasm.js'))
initSync({ module: readFileSync(path.join(generated, 'gladoffice_xlsx_wasm_bg.wasm')) })

const bytes = readFileSync(process.argv[2])
const range = { startRow: 0, endRow: 19, startColumn: 0, endColumn: 9 }
for (let run = 1; run <= 3; run++) {
  const engine = new XlsxEngine()
  let start = performance.now()
  const opened = engine.open(bytes, 'bench.xlsx', 'en', undefined, false)
  const open = performance.now() - start
  const sheet = opened.sheets[0].name
  const reads = [{ sheet, range }]
  start = performance.now()
  engine.recalc_cells(opened.sessionId, [{ sheet, row: 1, column: 1, input: '7' }], reads)
  const first = performance.now() - start
  start = performance.now()
  engine.recalc_cells(opened.sessionId, [{ sheet, row: 1, column: 1, input: '8' }], reads)
  const again = performance.now() - start
  console.log(
    `wasm run ${run}: open ${open.toFixed(0)} ms, first recalc ${first.toFixed(0)} ms, next recalc ${again.toFixed(0)} ms`,
  )
  engine.free()
}
