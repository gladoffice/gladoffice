// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Undo of deleted rows and columns: after the Undo the
// save writes the file as if nothing had been deleted. Real workbooks go through the
// App's journal listeners, then the browser's own save path.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverDataValidationPlugin } from '@univerjs/data-validation'
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation'
import '@univerjs/sheets-data-validation/facade'
import { FRange } from '@univerjs/sheets/facade'
import { UniverSheetsNotePlugin } from '@univerjs/preset-sheets-note'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { workbookMetadata } from '../src/web/bridge'
import {
  recordChartEdit,
  recordHyperlinkEdit,
  recordPageSetup,
  toSaveChartEdits,
  toSaveEdits,
  toSaveHyperlinkEdits,
  toSavePageSetupStates,
  toSaveStructuralOps,
} from '../src/renderer/edit-journal'
import { AI_UNDO_CELL_BUDGET, aiBulkUndoGate } from '../src/renderer/univer-state'
import { recordCellsMoved } from '../src/renderer/range-move'
import { cellImagesNow } from '../src/renderer/workbook-visuals/cell-images-now'
import { parseAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { cleanSaveProblems, parts, save, saveRequest } from './helpers/browser-save'
import { InProcessWorker } from './helpers/in-process-worker'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'
import { value } from './shared-agent-fixture'

const FIXTURES = path.join(__dirname, '../../../fixtures/sheets')
const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

type Grid = ReturnType<typeof ribbonOpsFixture>
let f: Grid
beforeEach(() => {
  f = ribbonOpsFixture()
  // its formula on Data!A1 would become #REF! with that row or column
  f.sheet('total').getRange('A1').clear()
  f.state.editJournal.cells.clear()
})
afterEach(() => f.dispose())

const remove = async (axis: 'row' | 'col', start: number, end: number) => {
  const range =
    axis === 'row'
      ? { startRow: start, endRow: end, startColumn: 0, endColumn: 9, rangeType: 1 }
      : { startRow: 0, endRow: 39, startColumn: start, endColumn: end, rangeType: 2 }
  await f.runtime.univerAPI.executeCommand(`sheet.command.remove-${axis}`, { range })
  await settle()
}
const insert = async (startRow: number, endRow: number) => {
  await f.runtime.univerAPI.executeCommand('sheet.command.insert-row-by-range', {
    unitId: f.workbook.getId(),
    subUnitId: 'data',
    range: { startRow, endRow, startColumn: 0, endColumn: 9 },
    direction: 0,
  })
  await settle()
}
const undo = async () => {
  await f.runtime.univerAPI.undo()
  await settle()
}
const journal = () => {
  const { editJournal } = f.state
  return {
    edits: toSaveEdits(editJournal).sort((a, b) => a.row - b.row),
    structuralOps: toSaveStructuralOps(editJournal),
    chartEdits: toSaveChartEdits(editJournal),
    hyperlinkEdits: toSaveHyperlinkEdits(editJournal),
    pageSetupStates: toSavePageSetupStates(editJournal),
  }
}

/** what the save of `name` writes for the grid's journal, its Data sheet as the first one */
async function saved(name: string, file?: Uint8Array) {
  const bytes = file ?? new Uint8Array(fs.readFileSync(path.join(FIXTURES, name)))
  const meta = await workbookMetadata(
    await client.open<Record<string, unknown>>(bytes, name, 'en'),
    { id: 'b', name, bytes },
  )
  try {
    const onSheet = JSON.parse(
      JSON.stringify(journal())
        .replaceAll('"total"', `"${meta.sheets[1]?.id}"`)
        .replaceAll('"sheetId":"data"', `"sheetId":"${meta.sheets[0]!.id}"`),
    ) as ReturnType<typeof journal>
    const request = { ...saveRequest(meta.sessionId, onSheet.edits), ...onSheet }
    return (await save(client, bytes, meta, request)).saved
  } finally {
    await client.close(meta.sessionId)
  }
}

it.each([
  ['05-sizes-hidden-rows-cols.xlsx', 'row', 1, 4],
  ['05-sizes-hidden-rows-cols.xlsx', 'col', 1, 3],
  ['17-tables.xlsx', 'row', 0, 3],
  ['19-charts-column-bar.xlsx', 'row', 1, 2],
  ['22-images-shapes.xlsx', 'row', 0, 5],
  ['22-images-shapes.xlsx', 'col', 0, 2],
  ['23-comments-hyperlinks.xlsx', 'row', 1, 3],
] as const)(
  '%s: a delete (%s %i to %i) that was undone leaves every part of the saved file as it was',
  async (name, axis, start, end) => {
    // a save needs an edit: one far from the deleted lines
    f.sheet().getRange('J30').setValue('kept')
    const expected = await saved(name)
    await remove(axis, start, end)
    expect(journal().structuralOps).not.toEqual([])
    // a save in between, also one refused for a table's header, changes nothing: each one
    // writes the whole journal on the opened file
    const between = await saved(name).then((file) => cleanSaveProblems(expected, file), String)
    expect(between).not.toEqual([])
    await undo()
    expect(cleanSaveProblems(expected, await saved(name))).toEqual([])
  },
  60_000,
)

it.each([
  ['15-cf-formula-rules.xlsx', 'cfRule', 0],
  // the rule on N2 alone goes with its row
  ['16-data-validation.xlsx', 'dataValidation', 1],
])(
  '%s: a delete of the first row a rule covers is saved, and every rule with cells left stays',
  async (name, rule, gone) => {
    const rules = (bytes: Uint8Array) =>
      new TextDecoder()
        .decode(parts(bytes)['xl/worksheets/sheet1.xml'])
        .match(new RegExp(`<${rule}\\b`, 'g'))?.length
    f.sheet().getRange('J30').setValue('kept')
    const before = rules(await saved(name)) ?? 0
    expect(before).toBeGreaterThan(1)
    await remove('row', 1, 1)
    expect(rules(await saved(name))).toBe(before - gone)
  },
  60_000,
)

it('a formula whose cells are deleted shows and saves #REF!, and Undo brings it back', async () => {
  f.sheet().getRange('C9').setFormula('=A4*2')
  await settle()
  const formula = () => journal().edits.find((edit) => edit.formula)?.formula
  expect(formula()).toBe('=A4*2')
  await remove('row', 3, 3)
  expect(f.sheet().getRange('C8').getFormula()).toBe('=#REF!*2')
  expect(formula()).toBe('=#REF!*2')
  await undo()
  expect(f.sheet().getRange('C9').getFormula()).toBe('=A4*2')
  expect(formula()).toBe('=A4*2')
})

it('what was edited on the deleted lines before the delete is back after Undo, and nothing else', async () => {
  const { editJournal } = f.state
  f.sheet().getRange('B4').setValue('typed')
  f.sheet().getRange('B8').setFormula('=SUM(A3:A6)')
  recordHyperlinkEdit(editJournal, 'data', 3, 1, 'https://example.com')
  recordPageSetup(editJournal, 'data', { rowBreaks: [3, 9] })
  recordChartEdit(editJournal, 'xl/charts/chart1.xml', {
    series: [{ index: 0, valuesRef: 'Data!$A$4:$A$5', categoriesRef: 'Data!$A$2:$A$9' }],
  })
  await settle()
  const before = journal()
  await remove('row', 3, 4)
  expect(journal()).not.toEqual(before)
  await undo()
  expect(journal()).toEqual(before)
})

it("a file's chart and picture stand where they stood after the Undo", async () => {
  const visual = {
    id: 'v',
    sheetId: 'data',
    chartPath: 'xl/charts/chart1.xml',
    anchor: { from: { row: 3, column: 1 }, to: { row: 6, column: 4 } },
    chart: { series: [{ valuesRef: 'Data!$A$4:$A$5', categoriesRef: 'Data!$B$2:$B$9' }] },
  }
  f.state.file.visuals.push(visual as never)
  await remove('row', 3, 4)
  expect(f.state.file.visuals[0]).not.toEqual(visual)
  await undo()
  expect(f.state.file.visuals[0]).toEqual(visual)
})

it('a picture added this session stands where it stood, whatever was inserted and undone meanwhile', async () => {
  const anchor = {
    fromRow: 3,
    toRow: 6,
    fromColumn: 1,
    toColumn: 4,
    fromRowOffset: 5,
    toRowOffset: 6,
    fromColumnOffset: 7,
    toColumnOffset: 8,
  }
  const { visualAdds, visualEdits } = f.state.editJournal
  visualAdds.push({ id: 'new', sheetId: 'data', anchor } as never)
  visualEdits.set('moved', { sheetId: 'data', anchor } as never)
  await remove('row', 3, 4)
  await insert(0, 1)
  await undo()
  await undo()
  expect(visualAdds[0]!.anchor).toEqual(anchor)
  expect(visualEdits.get('moved')!.anchor).toEqual(anchor)
})

it('one Undo of a batch that wrote cells and then deleted rows takes the cells back too', async () => {
  f.sheet()
    .getRange('A1:B2')
    .setValues([
      ['a', 'b'],
      ['c', 'd'],
    ])
  f.sheet().getRange('A12:B13').setValue('own')
  f.sheet().getRange('A4').setValue('on the deleted row')
  await settle()
  const before = journal().edits
  await f.runOps([
    { op: 'copy_range', sheetId: 'data', source: 'A1:B2', target: 'A12' },
    { op: 'copy_range', sheetId: 'data', source: 'A1', target: 'A4' },
    { op: 'delete_rows', sheetId: 'data', row: 4, count: 1 },
    { op: 'delete_rows', sheetId: 'data', row: 2, count: 1 },
  ])
  await settle()
  expect(journal().structuralOps).toHaveLength(2)
  await undo()
  const values = (edits: typeof before) => edits.map((e) => [e.row, e.column, e.value])
  expect(values(journal().edits)).toEqual(values(before))
  expect(journal().structuralOps).toEqual([])
})

it('rules and notes that a delete and its Undo move count as changed only when they were', async () => {
  f.dispose()
  f = ribbonOpsFixture(true, (univer) => {
    univer.registerPlugin(UniverDataValidationPlugin)
    univer.registerPlugin(UniverSheetsDataValidationPlugin)
    univer.registerPlugin(UniverSheetsNotePlugin)
  })
  const api = FUniver.newAPI(f.runtime.univer)
  f.runtime.univerAPI.newDataValidation = api.newDataValidation.bind(api)
  f.sheet('total').getRange('A1').clear()
  await f.runOps([
    {
      op: 'set_data_validation',
      sheetId: 'data',
      range: 'B3:B6',
      validation: { kind: 'list', values: ['W', 'E'] },
    },
    { op: 'set_note', sheetId: 'data', address: 'A4', text: 'hello' },
  ])
  await settle()
  const { dvDirty, noteDirty } = f.state.editJournal
  expect([dvDirty.size, noteDirty.size]).toEqual([1, 1])
  // from here on the rule and the note are the file's
  dvDirty.clear()
  noteDirty.clear()
  await remove('row', 3, 4)
  expect([dvDirty.size, noteDirty.size]).toEqual([0, 0])
  await undo()
  expect([dvDirty.size, noteDirty.size]).toEqual([0, 0])
  dvDirty.add('data')
  await remove('row', 3, 4)
  await undo()
  expect([dvDirty.size, noteDirty.size]).toEqual([1, 0])
})

it('Undo of a delete keeps the merges and sizes of a later batch that the history had no room for', async () => {
  await remove('row', 3, 4)
  aiBulkUndoGate.cells = 0
  const setValues = FRange.prototype.setValues
  const large = vi.spyOn(FRange.prototype, 'setValues').mockImplementation(function (
    this: FRange,
    values,
  ) {
    // carries the batch past the budget, as a very large write would
    aiBulkUndoGate.cells = AI_UNDO_CELL_BUDGET
    return setValues.call(this, values)
  })
  await f.runOps([
    { op: 'merge_cells', sheetId: 'data', range: 'B8:C9' },
    { op: 'set_row_height', sheetId: 'data', row: 2, count: 1, heightPoints: 50 },
    { op: 'set_cell', sheetId: 'data', address: 'D1', value: 'x' },
  ] as never)
  large.mockRestore()
  await undo()
  const ops = journal().structuralOps
  expect(ops.map((op) => op.kind)).toEqual(['merge-cells', 'set-row-size'])
  expect(ops[0]).toMatchObject({ range: { startRow: 9, endRow: 10, startColumn: 1, endColumn: 2 } })
  expect(ops[1]).toMatchObject({ start: 1, end: 1 })
})

it('allow-edit ranges cut or deleted with their rows are whole again after Undo', async () => {
  const range = (name: string, sqref: string) => ({ name, sqref, hasPassword: false })
  const ranges = [range('cut', 'A2:C5'), range('gone', 'A4:C5 E5'), range('below', 'A9')]
  f.state.sheetProtectedRanges.set('data', ranges)
  await remove('row', 3, 4)
  expect(f.state.sheetProtectedRanges.get('data')).toEqual([
    range('cut', 'A2:C3'),
    range('below', 'A7'),
  ])
  await undo()
  expect(f.state.sheetProtectedRanges.get('data')).toEqual(ranges)
})

it('merged cells and a size set after the delete do not keep the Undo from giving the lines back', async () => {
  f.sheet().getRange('B3:C6').merge()
  f.sheet().getRange('E4:F5').merge()
  await settle()
  const before = journal().structuralOps
  await remove('row', 3, 4)
  f.sheet().setRowHeights(1, 8, 50)
  await settle()
  await undo()
  await undo()
  const ops = journal().structuralOps
  expect(ops.slice(0, before.length)).toEqual(before)
  expect(ops.some((op) => op.kind === 'remove-rows' || op.kind === 'insert-rows')).toBe(false)
  // a size the grid had to give back would replace the file's own
  expect(ops.some((op) => op.kind === 'set-row-size')).toBe(false)
})

it('Redo deletes the lines again, and Undo brings them back once more', async () => {
  await remove('row', 3, 4)
  const deleted = journal()
  await undo()
  await f.runtime.univerAPI.redo()
  await settle()
  expect(journal()).toEqual(deleted)
  await undo()
  expect(journal().structuralOps).toEqual([])
})

it('rows inserted by hand where rows were deleted stay blank rows', async () => {
  await remove('row', 3, 4)
  await insert(3, 4)
  const kinds = () => journal().structuralOps.map((op) => op.kind)
  expect(kinds()).toEqual(['remove-rows', 'insert-rows'])
  // deleted again and brought back they are still the blank ones; then each step goes back
  await remove('row', 3, 4)
  await undo()
  expect(kinds()).toEqual(['remove-rows', 'insert-rows'])
  await undo()
  expect(kinds()).toEqual(['remove-rows'])
  await undo()
  expect(kinds()).toEqual([])
})

/** a workbook whose first sheet shows a picture in A30; its value never reaches the grid */
async function withCellPicture(): Promise<Uint8Array> {
  const file = fs.readFileSync(path.join(FIXTURES, '23-comments-hyperlinks.xlsx'))
  const source = await createBufferEntrySource(file)
  const sheetName = /<sheet [^>]*name="([^"]+)/.exec(await source.readText('xl/workbook.xml'))![1]!
  const base64 = Buffer.from('TKcellpictureKT').toString('base64')
  const pictures = [{ sheetName, row: 29, column: 0, mediaType: 'image/png', base64 }]
  // the pictures are the 28th argument
  const rest = [[], ...Array.from({ length: 25 }), pictures]
  const plan = await planCellEditsToXlsx(
    ...([source, ...rest] as unknown as Parameters<typeof planCellEditsToXlsx>),
  )
  return new Uint8Array((await assembleWithJsZip(file, plan)).buffer)
}

const at = (row: number, column: number) => ({
  startRow: row,
  endRow: row,
  startColumn: column,
  endColumn: column,
  rangeType: 0,
})
const moveCells = (command: string, ranges: object) =>
  f.runtime.univerAPI.executeCommand(`sheet.command.${command}`, ranges)

it.each<[string, (() => unknown)[], boolean]>([
  ['cleared', [() => f.sheet().getRange('A30').clearContent()], false],
  ['cleared, Undo', [() => f.sheet().getRange('A30').clearContent(), undo], true],
  ['cleared with its format, Undo', [() => f.sheet().getRange('A30').clear(), undo], true],
  ['typed over', [() => f.sheet().getRange('A30').setValue('x')], false],
  ['typed over, Undo', [() => f.sheet().getRange('A30').setValue('x'), undo], true],
  [
    'typed over twice, two Undos',
    [
      () => f.sheet().getRange('A30').setValue('x'),
      () => f.sheet().getRange('A30').setValue('y'),
      undo,
      undo,
    ],
    true,
  ],
  [
    'cleared, typed, one Undo',
    [
      () => f.sheet().getRange('A30').clearContent(),
      () => f.sheet().getRange('A30').setValue('x'),
      undo,
    ],
    false,
  ],
  [
    'cleared, Undo, Redo',
    [() => f.sheet().getRange('A30').clearContent(), undo, () => f.runtime.univerAPI.redo()],
    false,
  ],
  [
    'made bold, cleared, two Undos',
    [
      () => f.sheet().getRange('A30').setFontWeight('bold'),
      () => f.sheet().getRange('A30').clearContent(),
      undo,
      undo,
    ],
    true,
  ],
  [
    'cleared, a row put in above, two Undos',
    [() => f.sheet().getRange('A30').clearContent(), () => insert(1, 1), undo, undo],
    true,
  ],
  [
    'cut and pasted, Undo',
    [() => moveCells('move-range', { fromRange: at(29, 0), toRange: at(29, 6) }), undo],
    true,
  ],
  [
    'moved down by a cell put in above, Undo',
    [() => moveCells('insert-range-move-down', { range: at(27, 0) }), undo],
    true,
  ],
  [
    'sorted, Undo',
    [
      () =>
        moveCells('reorder-range', {
          unitId: f.runtime.univerAPI.getActiveWorkbook()!.getId(),
          subUnitId: f.sheet().getSheetId(),
          range: { ...at(27, 0), endRow: 29 },
          order: { 27: 29, 28: 27, 29: 28 },
        }),
      undo,
    ],
    true,
  ],
  ['its row deleted, Undo', [() => remove('row', 29, 29), undo], true],
  [
    'cleared, Undo, Redo, Undo',
    [() => f.sheet().getRange('A30').clearContent(), undo, () => f.runtime.univerAPI.redo(), undo],
    true,
  ],
  [
    'a batch that writes it twice, Undo',
    [
      () =>
        f.runOps([
          { op: 'set_cell', sheetId: 'data', address: 'A30', value: 'x' },
          { op: 'set_cell', sheetId: 'data', address: 'A30', value: 'y' },
        ] as never),
      undo,
    ],
    true,
  ],
])('a picture in a cell: %s', async (_name, steps, kept) => {
  f.sheet().getRange('J30').setValue('kept')
  await settle()
  for (const step of steps) {
    await step()
    await settle()
  }
  const file = parts(await saved('picture.xlsx', await withCellPicture()))
  const text = Object.values(file)
    .map((bytes) => Buffer.from(bytes).toString('latin1'))
    .join()
  expect(text.includes('TKcellpictureKT')).toBe(kept)
  expect(/<c r="A30"[^>]* vm="1"/.test(text)).toBe(kept)
})

it.each<[string, () => unknown, string, boolean]>([
  [
    'cut and pasted',
    () => moveCells('move-range', { fromRange: at(29, 0), toRange: at(29, 6) }),
    'G30',
    true,
  ],
  [
    'a cell put in above',
    () => moveCells('insert-range-move-down', { range: at(27, 0) }),
    'A31',
    true,
  ],
  ['a row put in above', () => insert(1, 1), 'A31', true],
  [
    'sorted',
    () => {
      // the mark a sort leaves: row 30 comes first
      const { rangeType: _, ...cell } = at(27, 0)
      const op = { kind: 'sort-rows', area: { ...cell, endRow: 29 }, rows: [29, 27, 28] } as const
      recordCellsMoved(f.runtime, f.state, {
        unitId: f.workbook.getId(),
        subUnitId: 'data',
        op,
      })
    },
    'A28',
    true,
  ],
  ['cleared', () => f.sheet().getRange('A30').clearContent(), 'A30', false],
])(
  'a picture in a cell, %s: the screen and the save have it where the cell is',
  async (_name, step, place, stays) => {
    f.state.file.sheets[0]!.cellImages.push({ id: 'image', row: 29, column: 0 })
    // the test grid draws no element over a cell
    Object.assign(f.runtime.univerAPI, { registerComponent: () => ({ dispose() {} }) })
    Object.assign(f.sheet().constructor.prototype, { addFloatDomToRange: () => null })
    f.sheet().getRange('J30').setValue('kept')
    await settle()
    await step()
    await settle()
    const { row, column } = parseAddress(place)
    const shown = () => cellImagesNow(f.state, 'data')
    expect(shown()).toEqual(stays ? [{ id: 'image', row, column }] : [])
    const file = parts(await saved('picture.xlsx', await withCellPicture()))
    const sheet = new TextDecoder().decode(file['xl/worksheets/sheet1.xml'])
    expect(new RegExp(`<c r="${place}"[^>]* vm="1"`).test(sheet)).toBe(stays)
    if (_name === 'sorted') return
    await undo()
    expect(shown()).toEqual([{ id: 'image', row: 29, column: 0 }])
  },
)

const blockMove = { op: 'moveRange', sheetId: 'data', source: 'A2:A3', target: 'A3' }
async function assistant(...operations: object[]) {
  await settle()
  await f.begin()
  const result = value(await f.execute({ summary: 'Move cells', operations }))
  await f.end()
  await settle()
  return result
}
const merges = (id = 'data') =>
  f
    .sheet(id)
    .getMergedRanges()
    .map((range) => range.getA1Notation())
const savedSheet = async (number: number) =>
  new TextDecoder().decode(
    parts(await saved('05-sizes-hidden-rows-cols.xlsx'))[`xl/worksheets/sheet${number}.xml`],
  )

it('assistant moves overlapping cells before replacing text and saves their references', async () => {
  const cells = f.sheet().getRange('A2:A4')
  cells.setValues([['West'], ['East'], ['covered']])
  f.sheet().getRange('D6').setFormula('=A2')
  f.sheet('total').getRange('D6').setFormula('=Data!A3')
  f.workbook.insertDefinedName('Region', 'Data!$A$2')
  const result = await assistant(blockMove, {
    op: 'findReplace',
    sheetId: 'data',
    range: 'A3:A4',
    find: 'West',
    replace: 'South',
  })
  expect(result.isError, result.output).not.toBe(true)
  const check = () => {
    expect(cells.getValues()).toEqual([[null], ['South'], ['East']])
    expect(f.sheet().getRange('D6').getFormula()).toBe('=A3')
    expect(f.sheet('total').getRange('D6').getFormula()).toContain('A4')
    expect(f.workbook.getDefinedName('Region')?.getFormulaOrRefString()).toContain('$A$3')
    expect(journal().structuralOps.map((op) => op.kind)).toEqual(['move-range'])
  }
  check()
  await undo()
  expect(cells.getValues()).toEqual([['West'], ['East'], ['covered']])
  expect(journal().structuralOps).toEqual([])
  await f.runtime.univerAPI.redo()
  await settle()
  check()
  expect(await savedSheet(1)).toContain('<f>A3</f>')
  expect(await savedSheet(2)).toContain('<f>Data!A4</f>')
})

it('assistant moves a merge by one column', async () => {
  f.sheet().getRange('A2:B2').merge()
  f.sheet().getRange('A2').setValue('Title')
  const move = { ...blockMove, source: 'A2:B2', target: 'B2' }
  const after = { op: 'setCell', sheetId: 'data', address: 'A2', value: 'left' }
  const result = await assistant(move, after)
  expect(result.isError, result.output).not.toBe(true)
  expect(merges()).toEqual(['B2:C2'])
  expect(f.sheet().getRange('A2:B2').getValues()).toEqual([['left', 'Title']])
  await undo()
  expect(merges()).toEqual(['A2:B2'])
  expect(f.sheet().getRange('A2').getValue()).toBe('Title')
})

it('assistant carries a merge and references across sheets', async () => {
  f.sheet().getRange('A2:B2').merge()
  f.sheet().getRange('D6').setFormula('=A2')
  const result = await assistant({
    ...blockMove,
    source: 'A2:B2',
    sourceSheetId: 'data',
    sheetId: 'total',
    target: 'C5',
  })
  expect(result.isError, result.output).not.toBe(true)
  expect(f.sheet().getRange('D6').getFormula()).toMatch(/Total'?!C5/)
  expect([merges(), merges('total')]).toEqual([[], ['C5:D5']])
  await undo()
  expect([merges(), merges('total')]).toEqual([['A2:B2'], []])
  expect(f.sheet().getRange('D6').getFormula()).toBe('=A2')
  await f.runtime.univerAPI.redo()
  await settle()
  expect([merges(), merges('total')]).toEqual([[], ['C5:D5']])
  expect(await savedSheet(1)).not.toContain('<mergeCell ')
  expect(await savedSheet(2)).toContain('<mergeCell ref="C5:D5"/>')
})

it('assistant rolls back a move before a split merge', async () => {
  f.sheet().getRange('D2:E2').merge()
  await settle()
  const before = journal()
  const result = await assistant(
    { ...blockMove, source: 'A1', target: 'B1' },
    { ...blockMove, source: 'D2', target: 'F2' },
  )
  expect(result.output).toMatch(/unmerge/i)
  expect(f.sheet().getRange('A1:B1').getValues()).toEqual([[2, null]])
  expect(journal()).toEqual(before)
})

const write = { op: 'setCell', sheetId: 'data', address: 'A4', value: 'new' }
const formula = { op: 'setFormula', sheetId: 'total', address: 'E1', formula: '=Data!A2' }
const pivotAt = (id: string) => () => {
  const { pivotRanges } = f.state.file.sheets.find((sheet) => sheet.id === id)!
  const area = { startRow: 1, endRow: 3, startColumn: 0, endColumn: 1 }
  ;(pivotRanges as unknown[]).push(area)
}
it.each<[string, () => unknown, object[], RegExp]>([
  ['cells written before it', () => {}, [write, blockMove], /Put the move first/],
  ['cells a formula before it reads', () => {}, [formula, blockMove], /Put the move first/],
  [
    'part of an array formula',
    () => {
      f.sheet().getRange('A2').setFormula('=C2:C4*2')
      f.state.arrayFormulas.set('data', new Map([['1:0', 'A2:A4']]))
    },
    [blockMove],
    /array formula/,
  ],
  ['cells of a sheet with a PivotTable', pivotAt('data'), [blockMove], /PivotTable.*copyRange/],
  [
    'cells over a PivotTable',
    pivotAt('total'),
    [{ ...blockMove, sourceSheetId: 'data', sheetId: 'total' }],
    /PivotTable.*copyRange/,
  ],
  [
    'cells of a workbook that is not loaded whole',
    () => void (f.state.flags.preloadComplete = false),
    [blockMove],
    /loaded.*copyRange/,
  ],
])('assistant is refused a move of %s', async (_what, given, operations, reason) => {
  const cells = f.sheet().getRange('A2:A4')
  cells.setValues([['West'], ['East'], ['South']])
  await settle()
  given()
  await settle()
  const [before, shown] = [journal(), cells.getCellDatas()]
  const result = await assistant(...operations)
  expect(result.isError).toBe(true)
  expect(result.output).toMatch(reason)
  expect(cells.getCellDatas()).toEqual(shown)
  expect(journal()).toEqual(before)
})
