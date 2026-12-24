// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Undo of deleted rows and columns: after the Undo the
// save writes the file as if nothing had been deleted. Real workbooks go through the
// App's journal listeners, then the browser's own save path.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest'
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
import { cleanSaveProblems, save, saveRequest } from './helpers/browser-save'
import { InProcessWorker } from './helpers/in-process-worker'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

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
  // its formula on Data!A1 would refuse to let that row or column go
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
async function saved(name: string) {
  const bytes = new Uint8Array(fs.readFileSync(path.join(FIXTURES, name)))
  const meta = await workbookMetadata(
    await client.open<Record<string, unknown>>(bytes, name, 'en'),
    { id: 'b', name, bytes },
  )
  try {
    const onSheet = JSON.parse(
      JSON.stringify(journal()).replaceAll('"sheetId":"data"', `"sheetId":"${meta.sheets[0]!.id}"`),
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
    await undo()
    expect(cleanSaveProblems(expected, await saved(name))).toEqual([])
  },
  60_000,
)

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
  // the size the grid gave back never names the deleted lines: theirs is still the file's
  for (const op of ops)
    if (op.kind === 'set-row-size') expect(op.end < 3 || op.start > 4).toBe(true)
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
  await f.runtime.univerAPI.executeCommand('sheet.command.insert-row-by-range', {
    unitId: f.workbook.getId(),
    subUnitId: 'data',
    range: { startRow: 3, endRow: 4, startColumn: 0, endColumn: 9 },
    direction: 0,
  })
  await settle()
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
