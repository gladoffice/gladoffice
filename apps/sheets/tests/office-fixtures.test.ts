// SPDX-License-Identifier: Apache-2.0
// The Office test corpus (fixtures/sheets, docs/spec/architecture.md → Office test corpora)
// through the browser's own path: the real WebAssembly engine opens each workbook (in a
// Node worker thread, through XlsxWorkerClient) and the bridge builds its metadata; an
// unedited save keeps every part (only a recalculation on load may be asked for); a save
// after one cell changes, with its formula values removed and the Office compatibility
// repair as its last steps, passes the ISO/IEC 29500 Transitional schema check
// (tools/ooxml-validate; skips without xmllint) and holds no formula value; a style-only
// save keeps every formula value as the file stores it.
// The large workbook (28) is generated into a temporary folder once per run.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { repairPackage } from '@gladoffice/ooxml-repair'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { workbookMetadata } from '../src/web/bridge'
import { changesValues, withoutFormulaValues } from '../src/web/formula-results'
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
const text = (bytes: Uint8Array, part: string) => new TextDecoder().decode(parts(bytes)[part])
const worksheetParts = (bytes: Uint8Array) =>
  Object.keys(parts(bytes)).filter((name) => /^xl\/worksheets\/[^/]+\.xml$/i.test(name))
const formulaCells = (xml: string) =>
  (xml.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []).filter((c) => /<f[\s/>]/.test(c))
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

  it('a saved workbook with one value changed holds no formula value, and a style-only save keeps them all', async () => {
    const meta = await open(name, bytes)
    try {
      const sheet = meta.sheets.find((s) => !s.chartSheet) ?? meta.sheets[0]!
      const at = { sheetId: sheet.id, row: sheet.rowCount, column: 0, value: null }
      const changed = saveRequest(meta.sessionId, [{ ...at, writeValue: true, value: 'Edited' }])
      const styled = saveRequest(meta.sessionId, [
        { ...at, writeValue: false, style: { bold: true } },
      ])
      expect([changesValues(changed), changesValues(styled)]).toEqual([true, false])
      const stripped = await withoutFormulaValues(
        client,
        (await save(client, bytes, meta, changed)).saved,
      )
      const kept = (await save(client, bytes, meta, styled)).saved
      for (const part of worksheetParts(bytes)) {
        for (const c of formulaCells(text(stripped, part))) expect(c, part).not.toMatch(/<v[\s/>]/)
        expect(formulaCells(text(kept, part)), part).toEqual(formulaCells(text(bytes, part)))
      }
    } finally {
      await client.close(meta.sessionId)
    }
    // two saves and three full reads of the 50,000-row workbook: about 36 s alone, past
    // 60 s beside the other suites
  }, 120_000)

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
        // with the formula values removed as the save's last step before the repair
        const stripped = await withoutFormulaValues(client, saved)
        expect(await validateOoxml(await repairPackage(stripped, 'xlsx'))).toEqual([])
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
