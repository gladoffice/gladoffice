// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): an edited save
// through the browser's own path (save plan, archive writer), then the formula-result
// rule, with the real WebAssembly engine in a Node worker thread.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { workbookMetadata } from '../src/web/bridge'
import { SAVE_OPERATIONS } from '@gladoffice/xlsx-gateway/glad/formula-results'
import {
  changesValues,
  REQUEST_OPERATIONS,
  requestBatch,
  saveOperations,
  withoutFormulaValues,
} from '../src/web/formula-results'
import { sheetsTasks } from '../src/web/engine-tasks'
import type { WorkbookFile, WorkbookSaveRequest } from '../src/shared/desktop-api'
import { parts, save, saveRequest } from './helpers/browser-save'
import { nodeWorker } from './helpers/node-worker'
import { loadXlsxEngine } from './xlsx-wasm-engine'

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

/** a parsed request (every field defaulted) with nothing in it */
const emptyRequest = (sessionId: string): WorkbookSaveRequest => ({
  ...saveRequest(sessionId, [
    { sheetId: 's', row: 0, column: 0, writeValue: false, value: null, style: { bold: true } },
  ]),
  edits: [],
})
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

  it('every request field maps to a classified operation', () => {
    const empty = emptyRequest('00000000-0000-4000-8000-000000000000')
    // every field has an entry (a type error otherwise), and an empty request has none
    expect(Object.keys(REQUEST_OPERATIONS).sort()).toEqual(
      [...new Set([...Object.keys(empty), ...Object.keys(REQUEST_OPERATIONS)])].sort(),
    )
    expect(saveOperations(empty)).toEqual([])
    for (const operation of saveOperations({
      ...empty,
      edits: [
        { sheetId: 's', row: 0, column: 0, writeValue: true, value: 1 },
        { sheetId: 's', row: 0, column: 0, writeValue: true, value: null, formula: '=1' },
        { sheetId: 's', row: 0, column: 0, writeValue: false, value: null, style: {} },
      ],
    }))
      expect(Object.keys(SAVE_OPERATIONS)).toContain(operation)
  })

  it('a column resize, a row height and a whole-column format keep every value', async () => {
    const name = '07-multi-sheets-hidden-tabs.xlsx'
    const bytes = fixture(name)
    const meta = await open(name, bytes)
    try {
      const sheetId = meta.sheets.find((s) => s.name === 'January')!.id
      const request: WorkbookSaveRequest = {
        ...emptyRequest(meta.sessionId),
        structuralOps: [
          { sheetId, kind: 'set-col-size', start: 0, end: 0, size: 17 },
          { sheetId, kind: 'set-row-size', start: 3, end: 3, size: 30 },
          { sheetId, kind: 'set-col-style', start: 1, end: 1, style: { bold: true } },
        ],
      }
      expect(changesValues(request)).toBe(false)
      const { saved } = await save(client, bytes, meta, request)
      const summary = worksheets(saved).find((part) =>
        text(saved, part).includes('SUM(January:March!B8)'),
      )!
      expect(/<c r="E8"[^>]*>[\s\S]*?<\/c>/.exec(text(saved, summary))![0]).toContain(
        '<v>251307</v>',
      )
    } finally {
      await client.close(meta.sessionId)
    }
  }, 60_000)

  // a hidden row changes SUBTOTAL and AGGREGATE (Codex review 11)
  it('hiding a row, grouping or a filter changes values', () => {
    for (const structuralOps of [
      [{ sheetId: 's', kind: 'set-rows-hidden' as const, start: 3, end: 3, hidden: true }],
      [{ sheetId: 's', kind: 'set-cols-hidden' as const, start: 3, end: 3, hidden: true }],
      [
        {
          sheetId: 's',
          kind: 'set-rows-outline' as const,
          start: 3,
          end: 4,
          level: 1,
          collapsed: true,
        },
      ],
    ])
      expect(
        changesValues({ ...emptyRequest('00000000-0000-0000-0000-000000000000'), structuralOps }),
      ).toBe(true)
    expect(
      changesValues({
        ...emptyRequest('00000000-0000-0000-0000-000000000000'),
        filterStates: [{ sheetId: 's', filter: null, hiddenRows: [3] } as never],
      }),
    ).toBe(true)
  })

  // Codex review 12: no band pass; such a worksheet is saved as before this feature
  it('a worksheet past the entry limit keeps what the planner wrote; the workbook recalculates', async () => {
    const { saved: edited } = await saveOne('08-formulas-basic-shared.xlsx', 'Budget', {
      row: 3,
      column: 1,
      writeValue: false,
      style: { bold: true },
    })
    // every worksheet counts as too large to read whole
    const large = await withoutFormulaValues(client, edited, { wholePartBytes: 0 })
    let formulas = 0
    for (const part of worksheets(large)) {
      expect(text(large, part), part).toBe(text(edited, part))
      formulas += formulaCells(text(large, part)).length
    }
    expect(formulas).toBeGreaterThan(0)
    expect(text(large, 'xl/workbook.xml')).toMatch(/fullCalcOnLoad="1"/)
  }, 60_000)

  it("the pass in the engine worker writes what it writes from the page, with each archive's own input checks", async () => {
    const cell = { row: 3, column: 1, writeValue: true, value: 999 }
    const name = '08-formulas-basic-shared.xlsx'
    const bytes = fixture(name)
    const meta = await open(name, bytes)
    const sheetId = meta.sheets.find((sheet) => sheet.name === 'Budget')!.id
    const request = saveRequest(meta.sessionId, [{ sheetId, ...cell }])
    const { saved } = await save(client, bytes, meta, request)
    const batch = requestBatch(request, new Map(meta.sheets.map((sheet) => [sheet.id, sheet.name])))
    await client.close(meta.sessionId)
    const rules = { batch, generated: true, originalGenerated: false }

    const engine = (await loadXlsxEngine()) as unknown as Record<
      string,
      (...args: unknown[]) => never
    >
    const checks = new Map<unknown, Set<unknown>>()
    const context = {
      call: (command: string, ...args: unknown[]) => {
        checks.set(args[0], (checks.get(args[0]) ?? new Set()).add(args.at(-1)))
        return engine[command.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)]!(...args)
      },
      progress: () => {},
    }
    const run = (from: Uint8Array) =>
      sheetsTasks.withoutFormulaValues(context as never, from, bytes, rules)
    const inWorker = (await run(saved))!
    expect(inWorker).toEqual(
      await withoutFormulaValues(client, saved, { ...rules, original: bytes }),
    )
    expect(inWorker).not.toEqual(saved)
    expect([checks.get(saved), checks.get(bytes)]).toEqual([new Set([true]), new Set([false])])
    // nothing left to take out: no package crosses back
    expect(await run(inWorker)).toBeNull()
  }, 60_000)

  it('a part the pass cannot find fails the save, naming it', async () => {
    const bytes = fixture('08-formulas-basic-shared.xlsx')
    const missing = await client.saveArchive(bytes, {
      removals: [worksheets(bytes)[0]!],
    })
    await expect(withoutFormulaValues(client, missing)).rejects.toThrow(/is missing/)
  }, 60_000)
})
