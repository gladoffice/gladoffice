// SPDX-License-Identifier: Apache-2.0
// The WASM engine's answers that the native engine must match (docs/spec/native-compute.md,
// Sheets): runs the worker protocol's requests on the sheet fixtures through the WASM build
// and writes them, with their results, to native/core/src/native/sheets_golden.json, which
// `cargo test --lib native::sheets` replays natively. Recalculation formats TEXT as the
// Sheets worker does (the editor's formatter, apps/sheets/src/web/engine.worker.ts). It also
// writes sheets_text_cases.json: TEXT by that formatter over a table of codes and values,
// which the native formatter (src/native/sheets_text.rs) must give. Rerun after an engine or
// formatter change, with Bun (it imports the TypeScript formatter):
//   bun run --filter @gladoffice/desktop sheets:golden
// (needs packages/xlsx-wasm/generated: `bun run --filter @gladoffice/xlsx-wasm build`)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const generated = path.join(root, 'packages/xlsx-wasm/generated')
const { initSync, XlsxEngine, set_text_format } = await import(
  path.join(generated, 'gladoffice_xlsx_wasm.js')
)
initSync({ module: readFileSync(path.join(generated, 'gladoffice_xlsx_wasm_bg.wasm')) })
const { textFunction } = await import(path.join(root, 'packages/sheets-core/src/display-text.ts'))

/** The protocol's commands as `XlsxEngine` names them (packages/xlsx-wasm/src/host.ts). */
const METHODS = {
  open: 'open',
  readRange: 'read_range',
  readFormulaCells: 'read_formula_cells',
  recalcCells: 'recalc_cells',
  close: 'close',
  archiveManifest: 'archive_manifest',
  readEntries: 'read_entries',
  readSheetRows: 'read_sheet_rows',
  scanEntries: 'scan_entries',
  arrayRanges: 'array_ranges',
  saveArchive: 'save_archive',
}

/** FNV-1a 64 as hex: what the Rust test computes for a byte result. */
export function fnv(bytes) {
  let hash = 0xcbf29ce484222325n
  for (const byte of bytes) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  return hash.toString(16).padStart(16, '0')
}

/** A result as JSON: byte arrays as their length and hash, the session id as a marker. */
function normalize(value, session) {
  if (ArrayBuffer.isView(value)) return { $hash: fnv(value), length: value.byteLength }
  if (Array.isArray(value)) return value.map((item) => normalize(item, session))
  if (value instanceof Map) return normalize(Object.fromEntries(value), session)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, normalize(item, session)]),
    )
  if (value === session) return '$session'
  return value === undefined ? null : value
}

const fixtures = [
  'packages/xlsx-wasm/tests/fixture.xlsx',
  ...readdirSync(path.join(root, 'fixtures/sheets'))
    .filter((name) => name.endsWith('.xlsx'))
    .sort()
    .map((name) => `fixtures/sheets/${name}`),
]
const ROWS = 16
const COLUMNS = 8
const out = []
for (const file of fixtures) {
  const bytes = readFileSync(path.join(root, file))
  const engine = new XlsxEngine()
  const steps = []
  // `$file` stands for the fixture's bytes, `$session` for the session id
  const run = (command, args) => {
    const real = args.map((arg) => (arg === '$file' ? bytes : arg === '$session' ? session : arg))
    let result
    try {
      const raw = engine[METHODS[command]](...real)
      if (command === 'open') session = raw.sessionId
      result = { ok: true, result: normalize(raw, session) }
    } catch (error) {
      result = { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
    steps.push({ command, args, ...result })
    return result
  }
  let session
  const opened = run('open', ['$file', path.basename(file), 'en', null, false])
  if (!opened.ok) {
    out.push({ file, steps })
    continue
  }
  const date1904 = opened.result.date1904 === true
  set_text_format((value, code) => textFunction(value, code, date1904))
  const sheets = opened.result.sheets.filter((sheet) => !sheet.chartSheet)
  for (const sheet of sheets) {
    const range = {
      startRow: 0,
      endRow: Math.max(0, Math.min(sheet.rowCount, ROWS) - 1),
      startColumn: 0,
      endColumn: Math.max(0, Math.min(sheet.columnCount, COLUMNS) - 1),
    }
    run('readRange', ['$session', sheet.id, range])
    run('readFormulaCells', ['$session', sheet.id])
  }
  if (sheets.length) {
    const sheet = sheets[0]
    const range = { startRow: 0, endRow: ROWS - 1, startColumn: 0, endColumn: COLUMNS - 1 }
    const reads = sheets.slice(0, 2).map((each) => ({ sheet: each.name, range }))
    run('recalcCells', ['$session', [], reads])
    const edits = [{ sheet: sheet.name, row: 0, column: 0, input: '7' }]
    run('recalcCells', ['$session', edits, reads])
  }
  run('archiveManifest', ['$file', false])
  run('readEntries', ['$file', ['[Content_Types].xml', 'xl/workbook.xml'], false])
  run('scanEntries', ['$file', ['xl/workbook.xml'], 'sheet', false])
  run('saveArchive', ['$file', {}, false])
  run('close', ['$session'])
  out.push({ file, steps })
}
const target = path.join(root, 'apps/desktop/native/core/src/native/sheets_golden.json')
writeFileSync(target, `${JSON.stringify(out)}\n`)
console.log(`${out.length} workbooks, ${(JSON.stringify(out).length / 1024).toFixed(0)} KiB`)

// TEXT's case table: the editor's own cases (sheets-core/tests/text-function-cases.json),
// then common codes over a spread of values, each in both date systems for date codes
const editorCases = JSON.parse(
  readFileSync(path.join(root, 'packages/sheets-core/tests/text-function-cases.json'), 'utf8'),
)
const codes = [
  ...[
    ...['0', '0.00', '#,##0', '#,##0.00', '0%', '0.0%', '0.00E+00', '00000', '#.##', '0.0#'],
    ...['$#,##0.00', '£#,##0.00', '€ #,##0.00', '¥#,##0', '#,##0.00 "kg"', '"Total: "0.0'],
    ...['0;-0;"zero"', '0.00;(0.00)', '[Red]0;[Blue]-0', '#,##0,', '#,##0,,"M"', 'General'],
    ...['@', '"x"@', '# ?/?', '# ??/??', '?/?', '0 ?/8'],
    ...['[h]:mm', '[h]:mm:ss', '[mm]:ss', '[s]', 'h:mm', 'h:mm AM/PM', 'hh:mm:ss', 'mm:ss.0'],
    ...['yyyy-mm-dd', 'dd/mm/yyyy', 'm/d/yy', 'mmm d, yyyy', 'mmmm yyyy', 'dddd', 'ddd d mmm'],
    ...[
      'yyyy-mm-dd hh:mm',
      'd-mmm-yy',
      'mmmmm',
      'yy',
      'e',
      'h:mm a/p',
      'h:mm:ss AM/PM',
      '0.00000000%',
    ],
    // as Excel's Format Cells writes them
    ...['m/d/yyyy;@', 'yyyy/m/d;@', '[$-409]h:mm AM/PM;@'],
  ],
]
const values = [
  ...[0, 1, -1, 0.5, 1234.5678, -1234.5678, 45000.75, 0.0123, 1e9, 3.14159],
  // General's 10 significant digits and its exponent form
  ...[1 / 3, 0.1 + 0.2, 1e20, 1e-10, 1.23456789012e17, 123456789012345680],
  // a time rounded up to midnight, a fraction rounded up to a whole number
  ...[0.999999, 45000.999999],
]
const textCases = editorCases.map(({ code, value }) => ({ code, value, date1904: false }))
textCases.push({ code: '0.00000000%', value: -1e-9, date1904: false })
for (const code of codes)
  for (const value of [...values, 'abc'])
    for (const date1904 of /[ymdhse]/i.test(code.replaceAll(/"[^"]*"/g, ''))
      ? [false, true]
      : [false])
      textCases.push({ code, value, date1904 })
for (const textCase of textCases)
  textCase.expected = textFunction(textCase.value, textCase.code, textCase.date1904)
writeFileSync(
  path.join(root, 'apps/desktop/native/core/src/native/sheets_text_cases.json'),
  `${JSON.stringify(textCases)}\n`,
)
console.log(`${textCases.length} TEXT cases`)
