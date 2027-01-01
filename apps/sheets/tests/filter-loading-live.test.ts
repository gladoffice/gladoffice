// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Filters: rows and columns inserted while a filtered sheet is
// still loading.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { formatBook } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })
afterEach(closeWorkbooks)

const LAST = 1500
const SHEET = 'xl/worksheets/sheet1.xml'
/** A filter over A1:B1500 that shows the rows with `yes` in B; below the rows read first every
 *  tenth says `no`. */
const shown = (row: number) => row < 1200 || row % 10 > 0
async function filtered() {
  const cells: Record<string, string | number> = { A1: 'Number', B1: 'Shown' }
  for (let row = 2; row <= LAST; row += 1) {
    cells[`A${row}`] = row
    cells[`B${row}`] = shown(row) ? 'yes' : 'no'
  }
  const filter = '<filterColumn colId="1"><filters><filter val="yes"/></filters></filterColumn>'
  const parts = unzipSync(
    await formatBook(cells, `<autoFilter ref="A1:B${LAST}">${filter}</autoFilter>`),
  )
  const xml = strFromU8(parts[SHEET]!).replace(/<row r="(\d+)"/g, (row, at) =>
    shown(Number(at)) ? row : `${row} hidden="1"`,
  )
  return zipSync({ ...parts, [SHEET]: strToU8(xml) })
}

it.each([
  ['row', 1],
  ['column', 0],
] as const)(
  'a %s inserted in a filtered sheet that is still loading hides no other rows, nor does its Undo',
  async (line, down) => {
    const b = await liveWorkbook(await filtered(), 'book.xlsx', async ({ univerAPI }) => {
      const sheet = univerAPI.getActiveWorkbook()!.getActiveSheet()
      if (line === 'row') sheet.insertRowsBefore(1, 1)
      else sheet.insertColumnsBefore(1, 1)
    })
    const { univerAPI } = b.runtime
    const sheet = univerAPI.getActiveWorkbook()!.getActiveSheet()
    /** Rows, as the file counts them, that are not shown as its filter has them. */
    const wrong = (moved: number) =>
      Array.from({ length: LAST - 1 }, (_, at) => at + 2).filter(
        (row) => sheet.getSheet().getRowVisible(row - 1 + moved) !== shown(row),
      )
    expect(sheet.getRange(1 + down, 0).getValue()).toBe(2)
    expect(wrong(down)).toEqual([])
    await univerAPI.executeCommand('univer.command.undo')
    expect(wrong(0)).toEqual([])
    await univerAPI.executeCommand('univer.command.redo')
    expect(wrong(down)).toEqual([])
    // the file is read again under the insert
    await b.settle(1500)
    expect(wrong(down)).toEqual([])
  },
)

it('deleting the filtered column restores its rows in the grid and on save', async () => {
  const b = await liveWorkbook(await filtered(), 'book.xlsx')
  const sheet = b.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
  expect(sheet.getSheet().getRowVisible(1199)).toBe(false)
  sheet.deleteColumns(1, 1)
  expect.soft(sheet.getSheet().getRowVisible(1199)).toBe(true)
  expect(strFromU8(unzipSync(await b.save())[SHEET]!)).not.toContain('hidden="1"')
})
