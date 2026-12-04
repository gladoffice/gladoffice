// SPDX-License-Identifier: Apache-2.0
// The Office test corpus (fixtures/sheets, docs/spec/architecture.md → Office test corpora)
// through the browser's own path: the real WebAssembly engine opens each workbook (in a
// Node worker thread, through XlsxWorkerClient) and the bridge builds its metadata; an
// unedited save keeps every part (only a recalculation on load may be asked for); a save
// after one cell changes, with its formula results and the Office compatibility repair as
// its last steps, passes the ISO/IEC 29500 Transitional schema check (tools/ooxml-validate;
// skips without xmllint); the local engine's formula results match Excel's cached values.
// The large workbook (28) is generated into a temporary folder once per run.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { repairPackage } from '@gladoffice/ooxml-repair'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { workbookMetadata } from '../src/web/bridge'
import { cacheFormulaResults, computeFormulaResults } from '../src/web/formula-cache'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { cleanSaveProblems, parts, save, saveRequest } from './helpers/browser-save'
import { LARGE_SHEET_NAME, buildLargeSheet } from './helpers/large-sheet'
import { nodeWorker } from './helpers/node-worker'

const FIXTURES = path.join(__dirname, '../../../fixtures/sheets')
const generated = fs.mkdtempSync(path.join(os.tmpdir(), 'gladoffice-sheets-'))
fs.writeFileSync(path.join(generated, LARGE_SHEET_NAME), await buildLargeSheet())
const files = [FIXTURES, generated]
  .flatMap((dir) =>
    fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.xlsx'))
      .map((f) => [f, path.join(dir, f)]),
  )
  .sort(([a], [b]) => a!.localeCompare(b!))

const client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
/** Formula cells whose result from the local engine (IronCalc) differs from Excel's own
 * cached value in the unedited workbook (editors.md, Formula results in the saved file). */
const ENGINE_DIFFERENCES: Record<string, string[]> = {
  // a 3-D reference, SUM(January:March!B8): #VALUE! in the engine
  '07-multi-sheets-hidden-tabs.xlsx': ['Q1 Summary!R8C5'],
  // TODAY() is volatile
  '10-text-date-functions.xlsx': ['Dates!R14C3'],
}
afterAll(() => {
  client.dispose()
  fs.rmSync(generated, { recursive: true, force: true })
})

async function open(name: string, bytes: Uint8Array): Promise<WorkbookFile> {
  const raw = await client.open<Record<string, unknown>>(bytes, name, 'en')
  return workbookMetadata(raw, { id: name, name, bytes })
}

describe.each(files)('%s', (name, file) => {
  const bytes = new Uint8Array(fs.readFileSync(file))

  it('opens through the Sheets bridge and saves unedited with every part kept', async () => {
    const meta = await open(name, bytes)
    try {
      expect(meta.sheets.length).toBeGreaterThan(0)
      // the renderer never sends an empty save; an unedited package still goes through
      // the same planner and archive writer
      const probe = { sheetId: meta.sheets[0]!.id, row: 0, column: 0, writeValue: true, value: 'x' }
      const request = { ...saveRequest(meta.sessionId, [probe]), edits: [] }
      const { saved } = await save(client, bytes, meta, request)
      expect(cleanSaveProblems(bytes, saved)).toEqual([])
    } finally {
      await client.close(meta.sessionId)
    }
  }, 60_000)

  it("computed formula results match Excel's cached values", async () => {
    const meta = await open(name, bytes)
    await client.close(meta.sessionId)
    // every formula counted as changed: the engine's results that differ from Excel's (a
    // workbook with array formulas gets none: its formulas only lose their stored values)
    const differing = async (changed: 'all' | []) =>
      (
        await computeFormulaResults(client, bytes, { name, date1904: meta.date1904, changed })
      ).flatMap((sheet) =>
        sheet.cells
          .filter((cell) => cell.value !== null)
          .map((cell) => `${sheet.sheetName}!R${cell.row + 1}C${cell.column + 1}`),
      )
    expect(await differing('all')).toEqual(ENGINE_DIFFERENCES[name] ?? [])
    // saved unchanged, no stored value is replaced
    expect(await differing([])).toEqual([])
  }, 60_000)

  it.skipIf(!xmllintAvailable())(
    'a saved workbook with one cell changed passes the Office schema check',
    async () => {
      const meta = await open(name, bytes)
      try {
        // a new value one row below the first worksheet's used range
        const sheet = meta.sheets.find((s) => !s.chartSheet) ?? meta.sheets[0]!
        const request = saveRequest(meta.sessionId, [
          { sheetId: sheet.id, row: sheet.rowCount, column: 0, writeValue: true, value: 'Edited' },
        ])
        const { saved } = await save(client, bytes, meta, request)
        // with the formula results the save writes as its last step before the repair
        // every formula counted as changed, so the pass writes (or removes) every value
        const cached = await cacheFormulaResults(client, saved, {
          name,
          date1904: meta.date1904,
          changed: 'all',
        })
        expect(await validateOoxml(await repairPackage(cached, 'xlsx'))).toEqual([])
      } finally {
        await client.close(meta.sessionId)
      }
    },
    60_000,
  )
})

describe.each(['12-dynamic-arrays-errors.xlsx', '17-tables.xlsx'])('%s', (name) => {
  const bytes = new Uint8Array(fs.readFileSync(path.join(FIXTURES, name)))

  it.skipIf(!xmllintAvailable())(
    "a typed spill reference, LET and @ save in Excel's file form and pass the Office schema check",
    async () => {
      const meta = await open(name, bytes)
      try {
        const sheet = meta.sheets.find((s) => !s.chartSheet) ?? meta.sheets[0]!
        const typed = ['ROWS(A2#)', 'LET(avg,AVERAGE(A2:A3),ROUND(avg,1))', 'SUM(@A2:A3)', 'A2#']
        const request = saveRequest(
          meta.sessionId,
          typed.map((formula, column) => ({
            sheetId: sheet.id,
            row: sheet.rowCount,
            column,
            writeValue: true,
            value: null,
            formula,
          })),
        )
        const { saved } = await save(client, bytes, meta, request)
        const repaired = await repairPackage(saved, 'xlsx')
        const xml = Object.entries(parts(repaired))
          .filter(([part]) => part.startsWith('xl/worksheets/'))
          .map(([, data]) => new TextDecoder().decode(data))
          .join('')
        expect(xml).toContain('<f>ROWS(_xlfn.ANCHORARRAY(A2))</f>')
        expect(xml).toContain('<f>_xlfn.LET(_xlpm.avg,AVERAGE(A2:A3),ROUND(_xlpm.avg,1))</f>')
        expect(xml).toContain('<f>SUM(_xlfn.SINGLE(A2:A3))</f>')
        // a spill reference alone spills, so it is stored as a dynamic array
        expect(xml).toMatch(
          /<c r="D\d+"[^>]*\bcm="1"[^>]*><f t="array" ref="D\d+">_xlfn\.ANCHORARRAY\(A2\)<\/f>/,
        )
        expect(await validateOoxml(repaired)).toEqual([])
      } finally {
        await client.close(meta.sessionId)
      }
    },
    60_000,
  )
})
