// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A reloaded window (patchWorksheetRange: scrolling back, or the reload after a row or
// column insert or delete) installs the file's cells, then replays the session's styles
// from the journal. A file formula the user made bold or filled keeps its formula and
// its cached value.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { patchWorksheetRange } from '../src/renderer/univer-sync/worksheet-patch'
import { toSaveEdits } from '../src/renderer/edit-journal'
import { calculateSheet, setManualCalculation } from '../src/renderer/calc-options'
import type { WorkbookRangeResult } from '../src/shared/desktop-api'
import { ribbonOpsFixture } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((entry) => entry.dispose()))

const WINDOW = { startRow: 0, endRow: 19, startColumn: 0, endColumn: 5 }
const FORMULA = '=SUM(2,4)'

/** Installs the file's cells as a window load does: a formula cached as 6 at (row, column). */
function install(
  f: ReturnType<typeof ribbonOpsFixture>,
  row: number,
  column: number,
  previous?: typeof WINDOW,
) {
  const cells: WorkbookRangeResult['cells'] = [{ row, column, value: 6, formula: FORMULA }]
  patchWorksheetRange(
    f.sheet(),
    previous,
    WINDOW,
    cells,
    [],
    [],
    [],
    [],
    null,
    true,
    f.state.editJournal,
  )
}

type Command = 'bold' | 'fill'

async function styledFormulaFixture(command: Command) {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  install(f, 2, 1)
  f.select('B3')
  await f.run(command === 'bold' ? 'bold' : 'fill:#FFFF00')
  return f
}

/** `moved`: the structural edit moved the cell, so the journal holds it whole. */
async function expectFormulaKept(
  f: ReturnType<typeof ribbonOpsFixture>,
  command: Command,
  address: string,
  [row, column]: [number, number],
  moved: boolean,
) {
  // the reload after the structural edit: the file cell now sits at (row, column)
  install(f, row, column, WINDOW)
  const cell = () => f.sheet().getRange(address)
  // the cached value shows at once, without a recalculation (Manual calculation)
  expect(cell().getValue()).toBe(6)
  await new Promise((resolve) => setTimeout(resolve, 300))
  await vi.waitFor(() => expect(cell().getValue()).toBe(6))
  expect(cell().getFormula()).toBe(FORMULA)
  const style = cell().getCellStyleData()
  if (command === 'bold') expect(style?.bl).toBe(1)
  else expect(style?.bg?.rgb?.toUpperCase()).toBe('#FFFF00')
  const saved = toSaveEdits(f.state.editJournal).find(
    (edit) => edit.row === row && edit.column === column,
  )
  expect(saved?.style).toBeTruthy()
  // a cell that stayed is saved style-only, over the file's own formula
  expect(saved?.writeValue).toBe(moved)
  if (moved) expect(saved?.formula).toBe(FORMULA)
}

describe('a reloaded window keeps a styled file formula', () => {
  it.each(['bold', 'fill'] as const)('%s, then insert a row above', async (command) => {
    const f = await styledFormulaFixture(command)
    f.select('B2')
    await f.run('insert-row-here')
    await expectFormulaKept(f, command, 'B4', [3, 1], true)
  })

  it.each(['bold', 'fill'] as const)('%s, then insert a row below', async (command) => {
    const f = await styledFormulaFixture(command)
    f.select('B4')
    await f.run('insert-row-here')
    await expectFormulaKept(f, command, 'B3', [2, 1], false)
  })

  it.each(['bold', 'fill'] as const)('%s, then delete a row above', async (command) => {
    const f = await styledFormulaFixture(command)
    f.select('B2')
    await f.run('delete-row-here')
    await expectFormulaKept(f, command, 'B2', [1, 1], true)
  })

  it.each(['bold', 'fill'] as const)('%s, then insert a column left', async (command) => {
    const f = await styledFormulaFixture(command)
    f.select('A3')
    await f.run('insert-col-here')
    await expectFormulaKept(f, command, 'C3', [2, 2], true)
  })
})

describe('in Manual calculation a reloaded styled formula keeps its text result', () => {
  const reload = (
    f: ReturnType<typeof ribbonOpsFixture>,
    cells: WorkbookRangeResult['cells'],
    previous?: typeof WINDOW,
  ) =>
    patchWorksheetRange(
      f.sheet(),
      previous,
      WINDOW,
      cells,
      [],
      [],
      [],
      [],
      null,
      true,
      f.state.editJournal,
    )

  it('a text result such as "007"', async () => {
    const f = ribbonOpsFixture()
    fixtures.push(f)
    setManualCalculation(f.runtime, true)
    const cells = [{ row: 2, column: 1, value: '007', formula: '=TEXT(7,"000")' }]
    reload(f, cells)
    f.select('B3')
    await f.run('bold')
    f.select('B5')
    await f.run('insert-row-here')
    reload(f, cells, WINDOW)
    const cell = f.sheet().getRange('B3')
    expect(cell.getFormula()).toBe('=TEXT(7,"000")')
    expect(cell.getValue()).toBe('007')
    expect(cell.getCellStyleData()?.bl).toBe(1)
  })
})

describe("in Manual calculation a reloaded session formula keeps the grid's last result", () => {
  const reload = (
    f: ReturnType<typeof ribbonOpsFixture>,
    cells: WorkbookRangeResult['cells'],
    previous?: typeof WINDOW,
  ) =>
    patchWorksheetRange(
      f.sheet(),
      previous,
      WINDOW,
      cells,
      [],
      [],
      [],
      [],
      null,
      true,
      f.state.editJournal,
    )

  /** B3 `=SUM(A3)` made bold, then a row inserted above it: the formula is now B4 `=SUM(A4)`. */
  async function shiftedStyledFormula() {
    const f = ribbonOpsFixture()
    fixtures.push(f)
    setManualCalculation(f.runtime, true)
    reload(f, [
      { row: 2, column: 0, value: 6 },
      { row: 2, column: 1, value: 6, formula: '=SUM(A3)' },
    ])
    f.select('B3')
    await f.run('bold')
    f.select('B2')
    await f.run('insert-row-here')
    return f
  }

  // the file's cells one row down, the formula's text as the file holds it
  const fileCells = (cached: number): WorkbookRangeResult['cells'] => [
    { row: 3, column: 0, value: 6 },
    { row: 3, column: 1, value: cached, formula: '=SUM(A3)' },
  ]

  it('a row insert that shifts its reference', async () => {
    const f = await shiftedStyledFormula()
    reload(f, fileCells(6), WINDOW)
    const cell = f.sheet().getRange('B4')
    expect(cell.getFormula()).toBe('=SUM(A4)')
    expect(cell.getValue()).toBe(6)
    expect(cell.getCellStyleData()?.bl).toBe(1)
  })

  it('the grid result, never the file cache, after a session edit of a precedent', async () => {
    const f = await shiftedStyledFormula()
    f.sheet().getRange('A4').setValue(9)
    expect(f.sheet().getRange('B4').getValue()).toBe(6)
    reload(f, fileCells(5), WINDOW)
    expect(f.sheet().getRange('A4').getValue()).toBe(9)
    expect(f.sheet().getRange('B4').getValue()).toBe(6)
  })

  it("a row insert keeps another sheet's formula result too", async () => {
    const f = ribbonOpsFixture()
    fixtures.push(f)
    setManualCalculation(f.runtime, true)
    const totalSheet = f.runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId('total')!
    const total = () => totalSheet.getRange('A1')
    expect(total().getFormula()).toBe('=Data!A1*2')
    calculateSheet(f.runtime, totalSheet)
    await vi.waitFor(() => expect(total().getValue()).not.toBeNull())
    const before = total().getValue()
    f.select('B2')
    await f.run('insert-row-here')
    expect(total().getValue()).toBe(before)
  })
})
