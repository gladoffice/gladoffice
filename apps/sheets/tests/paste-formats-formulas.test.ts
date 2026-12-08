// SPDX-License-Identifier: Apache-2.0
// Paste Special › Formats keeps the target's formulas on every path (docs/spec/sheets-agent.md,
// Paste Special): Univer's own format paste through its wrapped clipboard hook, and the
// agent's copyRange through a real XLSX save and reopen.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, expect, it, vi } from 'vitest'
import {
  ICommandService,
  IUndoRedoService,
  type IMutationInfo,
  type ITextRun,
} from '@univerjs/core'
import { ISheetClipboardService, type ISheetClipboardHook } from '@univerjs/sheets-ui'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import {
  installFormulaSafeFormatPaste,
  replaceRangeStyles,
} from '../src/renderer/style-replay-undo'
import { toSaveEdits } from '../src/renderer/edit-journal'
import { workbookMetadata } from '../src/web/bridge'
import { changesValues } from '../src/web/formula-results'
import { parts, save, saveRequest } from './helpers/browser-save'
import { nodeWorker } from './helpers/node-worker'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))
const client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
afterAll(() => client.dispose())

const cells = (cell: object) => ({ unitId: 'wb', subUnitId: 'data', cellValue: { 0: { 4: cell } } })

/**
 * A fixture whose clipboard holds sheets-ui's special-paste-format hook for E1, wrapped as
 * at the first paste: its mutations are a style reset, `style`, and Univer's two whole-cell
 * undo snapshots (here a streamed workbook's: the cached value, no formula).
 */
function formatPaste(style: object, cached: object) {
  const hook: ISheetClipboardHook = {
    id: 'special-paste-format',
    onPasteCells: () => ({
      redos: [
        { id: 'sheet.mutation.set-range-values', params: cells({ s: null }) },
        { id: 'sheet.mutation.set-range-values', params: cells({ s: style }) },
      ],
      undos: [
        { id: 'sheet.mutation.set-range-values', params: cells({ ...cached, f: null }) },
        { id: 'sheet.mutation.set-range-values', params: cells({ ...cached, f: null }) },
      ],
    }),
  }
  const hooks: ISheetClipboardHook[] = []
  const service = {
    getClipboardHooks: () => hooks,
    addClipboardHook: (h: ISheetClipboardHook) => (hooks.push(h), { dispose() {} }),
  }
  const f = workbookFixture(true, false, undefined, (univer) =>
    univer
      .__getInjector()
      .add([ISheetClipboardService, { useValue: service as unknown as ISheetClipboardService }]),
  )
  fixtures.push(f)
  installFormulaSafeFormatPaste(f.runtime)
  // sheets-ui adds its hook once the grid has rendered, after the mount
  hooks.push(hook)
  const injector = f.runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  const run = (mutations: IMutationInfo[]) =>
    mutations.every((m) => commands.syncExecuteCommand(m.id, m.params))
  /** Pastes as Univer's paste command does: the hook's redos run, its undos go on the stack. */
  const paste = () => {
    hooks[0]!.onBeforePaste!({ unitId: 'wb', subUnitId: 'data', range: {} as never })
    const { redos, undos } = hook.onPasteCells!(null, {} as never, {} as never, {} as never)
    expect(run(redos)).toBe(true)
    injector
      .get(IUndoRedoService)
      .pushUndoRedo({ unitID: 'wb', undoMutations: undos, redoMutations: redos })
    return undos
  }
  return { f, sheet: f.workbook.getSheetBySheetId('data')!, paste, run }
}

const richText = (text: string, textRuns: ITextRun[]) => ({
  id: 'd',
  documentStyle: {},
  body: { dataStream: `${text}\r\n`, textRuns, paragraphs: [{ startIndex: text.length }] },
})

it("Univer's Paste Special formats keeps the target's formula through the wrapped hook", async () => {
  const { sheet, paste, run } = formatPaste({ bl: 1 }, { v: 3, s: { it: 1 } })
  sheet.getRange('E1').setValue({ f: '=A1+1', s: { it: 1 } })
  await vi.waitFor(() => expect(sheet.getRange('E1').getValue()).toBe(3))
  const undos = paste()
  expect(sheet.getRange('E1').getCellStyleData()).toMatchObject({ bl: 1 })
  expect(sheet.getRange('E1').getCellStyleData()?.it).not.toBe(1)
  expect(sheet.getRange('E1').getFormula()).toBe('=A1+1')
  sheet.getRange('A1').setValue(5)
  await vi.waitFor(() => expect(sheet.getRange('E1').getValue()).toBe(6))
  // the undo puts the styles back and never the cached value over the formula
  expect(run(undos)).toBe(true)
  expect(sheet.getRange('E1').getCellStyleData()?.it).toBe(1)
  expect(sheet.getRange('E1').getCellStyleData()?.bl).not.toBe(1)
  expect(sheet.getRange('E1').getFormula()).toBe('=A1+1')
  sheet.getRange('A1').setValue(7)
  await vi.waitFor(() => expect(sheet.getRange('E1').getValue()).toBe(8))
})

it('Undo, Redo, Undo of a formats paste keeps per-word bold and italic', async () => {
  const { f, sheet, paste } = formatPaste({ cl: { rgb: '#FF0000' } }, {})
  const runs = () => [
    { st: 0, ed: 4, ts: { bl: 1 } },
    { st: 4, ed: 5 },
    { st: 5, ed: 11, ts: { it: 1 } },
  ]
  sheet.getRange('E1').setValue({ p: richText('Bold italic', runs()) })
  const textRuns = () => sheet.getRange('E1').getCellData()?.p?.body?.textRuns
  paste()
  expect(textRuns()?.[0]?.ts).toEqual({ cl: { rgb: '#FF0000' } })
  for (const step of ['undo', 'redo', 'undo'] as const) await f.runtime.univerAPI[step]()
  expect(textRuns()).toEqual(runs())
  expect(sheet.getRange('E1').getCellStyleData()?.cl).toBeUndefined()
})

it('the undo of a formats paste writes no value or formula', async () => {
  // a streamed formula with justified alignment: its cached result loads as rich text
  const { f, sheet, paste } = formatPaste({ bl: 1 }, { v: 'OK!' })
  sheet.getRange('E1').setValue({ p: richText('OK!', []), s: { ht: 4 } })
  f.state.editJournal.cells.clear()
  const undos = paste()
  for (const { params } of undos)
    for (const cell of Object.values((params as ReturnType<typeof cells>).cellValue[0]))
      expect(Object.keys(cell)).toEqual(['s'])
  await f.runtime.univerAPI.undo()
  expect(sheet.getRange('E1').getCellStyleData()).toMatchObject({ ht: 4 })
  expect(sheet.getRange('E1').getCellStyleData()?.bl).toBeUndefined()
  const [edit] = toSaveEdits(f.state.editJournal)
  expect(edit).toMatchObject({ row: 0, column: 4, writeValue: false })
  expect(edit?.formula).toBeUndefined()
})

it("an agent's formats paste closes Univer's paste options, whose Format would undo it", () => {
  const disposePasteOptionsCache = vi.fn()
  const f = workbookFixture(true, false, undefined, (univer) =>
    univer
      .__getInjector()
      .add([
        ISheetClipboardService,
        { useValue: { disposePasteOptionsCache } as unknown as ISheetClipboardService },
      ]),
  )
  fixtures.push(f)
  replaceRangeStyles(f.runtime, f.workbook.getSheetBySheetId('data')!.getRange('H1'), [[{ bl: 1 }]])
  expect(disposePasteOptionsCache).toHaveBeenCalledOnce()
})

it('a pasted number format recalculates the formulas that read it, and so does its undo', async () => {
  const f = workbookFixture()
  fixtures.push(f)
  const sheet = f.workbook.getSheetBySheetId('data')!
  sheet.getRange('A1').setValue(45000)
  sheet.getRange('B1').setValue({ f: '=ISDATE(A1)' })
  // Univer keeps a boolean result as 0 or 1
  const isDate = () => Boolean(sheet.getRange('B1').getValue())
  await vi.waitFor(() => expect(sheet.getRange('B1').getValue()).toBe(0))
  replaceRangeStyles(f.runtime, sheet.getRange('A1'), [[{ n: { pattern: 'yyyy-mm-dd' } }]])
  await vi.waitFor(() => expect(isDate()).toBe(true))
  await f.runtime.univerAPI.undo()
  await vi.waitFor(() => expect(isDate()).toBe(false))
})

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
// J1:J10's colour scale tops out at B1: a rewrite would store B1's number instead
const CF =
  '<conditionalFormatting sqref="J1:J10"><cfRule type="colorScale" priority="1"><colorScale>' +
  '<cfvo type="min"/><cfvo type="num" val="$B$1"/><color rgb="FFF8696B"/><color rgb="FF63BE7B"/>' +
  '</colorScale></cfRule></conditionalFormatting>'
const SHEET = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="B1"><v>100</v></c><c r="E1"><f>B1+1</f><v>101</v></c></row><row r="2"><c r="B2"><v>5</v></c></row></sheetData>${CF}</worksheet>`

it("paste 'formats' saves a file whose target keeps its formula and other conditional formats", async () => {
  const fixture = fs.readFileSync(
    path.join(__dirname, '../../../fixtures/sheets/08-formulas-basic-shared.xlsx'),
  )
  const first = Object.keys(parts(fixture))
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort()[0]!
  const book = await client.saveArchive(new Uint8Array(fixture), {
    replacements: [{ name: first, bytes: new TextEncoder().encode(SHEET) }],
  })
  // the same cells in the app, B2 bold; its format pasted onto E1
  const f = workbookFixture()
  fixtures.push(f)
  const sheet = f.workbook.getSheetBySheetId('data')!
  sheet.getRange('B1:B2').setValues([[{ v: 100 }], [{ v: 5, s: { bl: 1 } }]])
  sheet.getRange('E1').setValue({ f: '=B1+1', v: 101 })
  f.state.editJournal.cells.clear()
  await f.begin()
  value(
    await f.execute({
      summary: 'Formats',
      operations: [
        { op: 'copyRange', sheetId: 'data', source: 'B2', target: 'E1', paste: 'formats' },
      ],
    }),
  )
  await f.end()
  const meta = await workbookMetadata(
    await client.open<Record<string, unknown>>(book, 'b.xlsx', 'en'),
    {
      id: 'b',
      name: 'b.xlsx',
      bytes: book,
    },
  )
  try {
    const id = meta.sheets[0]!.id
    const edits = toSaveEdits(f.state.editJournal).map((edit) => ({ ...edit, sheetId: id }))
    const request = saveRequest(meta.sessionId, edits)
    // a formats-only save changes no value, so the bridge keeps the cached results
    expect(changesValues(request)).toBe(false)
    const { saved: out } = await save(client, book, meta, request)
    const xml = new TextDecoder().decode(parts(out)[first])
    const e1 = /<c r="E1"[^>]*>[\s\S]*?<\/c>/.exec(xml)?.[0] ?? ''
    expect(e1).toMatch(/<f>B1\+1<\/f>/)
    expect(e1).toMatch(/<v>101<\/v>/)
    expect(e1).toMatch(/ s="[1-9]\d*"/)
    expect(xml).toContain(CF)
  } finally {
    await client.close(meta.sessionId)
  }
}, 60_000)
