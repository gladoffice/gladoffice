// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A reloaded window (patchWorksheetRange: scrolling back, or the reload after a row or
// column insert or delete) installs the file's cells, then replays the session's styles
// from the journal. A file formula the user made bold or filled keeps its formula.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { patchWorksheetRange } from '../src/renderer/univer-sync/worksheet-patch'
import { toSaveEdits } from '../src/renderer/edit-journal'
import type { WorkbookRangeResult } from '../src/shared/desktop-api'
import { ribbonOpsFixture } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((entry) => entry.dispose()))

const WINDOW = { startRow: 0, endRow: 19, startColumn: 0, endColumn: 5 }

/** Installs the file's cells as a window load does: a formula at (row, column). */
function install(
  f: ReturnType<typeof ribbonOpsFixture>,
  row: number,
  column: number,
  previous?: typeof WINDOW,
) {
  const cells: WorkbookRangeResult['cells'] = [{ row, column, value: 6, formula: '=2*3' }]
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

async function styledFormulaFixture(command: 'bold' | 'fill') {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  install(f, 2, 1)
  f.select('B3')
  await f.run(command === 'bold' ? 'bold' : 'fill:#FFFF00')
  return f
}

async function expectFormulaKept(
  f: ReturnType<typeof ribbonOpsFixture>,
  command: 'bold' | 'fill',
  address: string,
  row: number,
  column: number,
) {
  // the reload after the structural edit: the file cell now sits at (row, column)
  install(f, row, column, WINDOW)
  await new Promise((resolve) => setTimeout(resolve, 300))
  await vi.waitFor(() => expect(f.sheet().getRange(address).getValue()).toBe(6))
  expect(f.sheet().getRange(address).getFormula()).toBe('=2*3')
  const style = f.sheet().getRange(address).getCellStyleData()
  if (command === 'bold') expect(style?.bl).toBe(1)
  else expect(style?.bg?.rgb?.toUpperCase()).toBe('#FFFF00')
  const saved = toSaveEdits(f.state.editJournal).find(
    (edit) => edit.row === row && edit.column === column,
  )
  // a moved cell is journaled whole; one that stayed holds only its style, and the
  // save keeps the file's formula
  if (saved?.writeValue) expect(saved.formula).toBe('=2*3')
}

describe('a reloaded window keeps a styled file formula', () => {
  it.each(['bold', 'fill'] as const)('%s, then insert a row above', async (command) => {
    const f = await styledFormulaFixture(command)
    f.select('B2')
    await f.run('insert-row-here')
    await expectFormulaKept(f, command, 'B4', 3, 1)
  })

  it.each(['bold', 'fill'] as const)('%s, then insert a row below', async (command) => {
    const f = await styledFormulaFixture(command)
    f.select('B4')
    await f.run('insert-row-here')
    await expectFormulaKept(f, command, 'B3', 2, 1)
  })

  it.each(['bold', 'fill'] as const)('%s, then delete a row above', async (command) => {
    const f = await styledFormulaFixture(command)
    f.select('B2')
    await f.run('delete-row-here')
    await expectFormulaKept(f, command, 'B2', 1, 1)
  })

  it.each(['bold', 'fill'] as const)('%s, then insert a column left', async (command) => {
    const f = await styledFormulaFixture(command)
    f.select('A3')
    await f.run('insert-col-here')
    await expectFormulaKept(f, command, 'C3', 2, 2)
  })
})
