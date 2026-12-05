// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): an edited save
// through the browser's own path (save plan, archive writer), then the formula-result
// rule, with the real WebAssembly engine in a Node worker thread.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { workbookMetadata } from '../src/web/bridge'
import { changesValues, withoutFormulaValues } from '../src/web/formula-results'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { parts, save, saveRequest } from './helpers/browser-save'
import { nodeWorker } from './helpers/node-worker'

const FIXTURES = path.join(__dirname, '../../../fixtures/sheets')
const client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
afterAll(() => client.dispose())

const fixture = (name: string) => new Uint8Array(fs.readFileSync(path.join(FIXTURES, name)))

async function open(name: string, bytes: Uint8Array): Promise<WorkbookFile> {
  const raw = await client.open<Record<string, unknown>>(bytes, name, 'en')
  return workbookMetadata(raw, { id: name, name, bytes })
}

/** The fixture saved with one edit through the bridge's steps: plan, then the rule. */
async function saveOne(
  name: string,
  sheet: string,
  edit: { row: number; column: number; writeValue: boolean; value?: unknown; style?: unknown },
) {
  const bytes = fixture(name)
  const meta = await open(name, bytes)
  try {
    const sheetId = meta.sheets.find((s) => s.name === sheet)!.id
    const request = saveRequest(meta.sessionId, [{ sheetId, value: null, ...edit }])
    let { saved } = await save(client, bytes, meta, request)
    if (changesValues(request)) saved = await withoutFormulaValues(client, saved)
    return { bytes, saved, request }
  } finally {
    await client.close(meta.sessionId)
  }
}

const text = (bytes: Uint8Array, part: string) => new TextDecoder().decode(parts(bytes)[part])
const worksheets = (bytes: Uint8Array) =>
  Object.keys(parts(bytes)).filter((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name))
const formulaCells = (xml: string) =>
  (xml.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []).filter((c) => /<f[\s/>]/.test(c))

describe('formula results in the saved file', () => {
  it('an edited save leaves every formula in every sheet without a value', async () => {
    const { saved, request } = await saveOne('08-formulas-basic-shared.xlsx', 'Budget', {
      row: 3,
      column: 1,
      writeValue: true,
      value: 999,
    })
    expect(changesValues(request)).toBe(true)
    let formulas = 0
    for (const part of worksheets(saved))
      for (const c of formulaCells(text(saved, part))) {
        formulas += 1
        expect(c, part).not.toMatch(/<v[\s/>]/)
        expect(c, part).not.toMatch(/^<c\b[^>]*\st=/)
      }
    expect(formulas).toBeGreaterThan(0)
    expect(text(saved, 'xl/workbook.xml')).toMatch(/<calcPr\b[^>]*\bfullCalcOnLoad="1"/)
  }, 60_000)

  it('a style-only save keeps every stored value byte for byte', async () => {
    const { bytes, saved, request } = await saveOne('08-formulas-basic-shared.xlsx', 'Budget', {
      row: 3,
      column: 1,
      writeValue: false,
      style: { bold: true },
    })
    expect(changesValues(request)).toBe(false)
    for (const part of worksheets(bytes))
      expect(formulaCells(text(saved, part)), part).toEqual(formulaCells(text(bytes, part)))
  }, 60_000)

  it("an unrelated edit never turns Excel's total into an engine value", async () => {
    // E8 is SUM(January:March!B8), 251307 in Excel; the engine gives #VALUE!
    const { saved } = await saveOne('07-multi-sheets-hidden-tabs.xlsx', 'Q1 Summary', {
      row: 98,
      column: 8,
      writeValue: true,
      value: 'note',
    })
    const all = parts(saved)
    const summary = Object.keys(all).find(
      (name) =>
        /^xl\/worksheets\//.test(name) && text(saved, name).includes('SUM(January:March!B8)'),
    )!
    const e8 = /<c r="E8"[^>]*>[\s\S]*?<\/c>/.exec(text(saved, summary))![0]
    expect(e8).toContain('SUM(January:March!B8)')
    expect(e8).not.toContain('<v>')
    expect(e8).not.toContain('#VALUE!')
  }, 60_000)
})
