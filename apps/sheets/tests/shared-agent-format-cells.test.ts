// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Format Cells parity: the dock's formatRange sets what the
// Format Cells dialog and the ribbon set (line styles and outline, alignment variants,
// double underline, cell protection) through the same grid styles and journal.
import { BorderStyleTypes } from '@univerjs/core'
import { afterEach, expect, it } from 'vitest'
import { recordNeutralStyleRange } from '../src/renderer/edit-journal'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = () => {
  const result = workbookFixture()
  fixtures.push(result)
  return result
}
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})
const run = (operations: Record<string, unknown>[]) => ({ summary: 'Edit', operations })
const format = (range: string, patch: Record<string, unknown>, sheetId = 'data') => ({
  op: 'formatRange',
  sheetId,
  range,
  format: patch,
})

it('formatRange draws an outline in the chosen line style and leaves the inside alone', async () => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  await f.begin()
  const result = value(
    await f.execute(
      run([format('B2:D4', { border: { type: 'outline', style: 'thick', color: '#FF0000' } })]),
    ),
  )
  expect(result.isError).not.toBe(true)
  const corner = sheet.getRange('B2').getCellStyleData()?.bd
  expect(corner?.t?.s).toBe(BorderStyleTypes.THICK)
  expect(corner?.l?.s).toBe(BorderStyleTypes.THICK)
  expect(corner?.t?.cl?.rgb?.toUpperCase()).toBe('#FF0000')
  expect(sheet.getRange('D4').getCellStyleData()?.bd?.r?.s).toBe(BorderStyleTypes.THICK)
  expect(sheet.getRange('C3').getCellStyleData()?.bd?.t ?? null).toBeNull()
})

it('formatRange sets justify, distributed and a double underline and keeps formulas', async () => {
  const f = fixture()
  const total = f.workbook.getSheetBySheetId('total')!
  const data = f.workbook.getSheetBySheetId('data')!
  await f.begin()
  const result = value(
    await f.execute(
      run([
        format(
          'A1',
          { horizontalAlign: 'justify', verticalAlign: 'distributed', underlineStyle: 'double' },
          'total',
        ),
        format('B1', { horizontalAlign: 'distributed', justifyLastLine: true }),
        format('C1', { horizontalAlign: 'distributed' }),
      ]),
    ),
  )
  expect(result.isError).not.toBe(true)
  const a1 = total.getRange('A1')
  expect(a1.getFormula()).toBe('=Data!A1*2')
  expect(a1.getCellStyleData()).toMatchObject({ ht: 4, vt: 4, ul: { s: 1, t: 10 } })
  // 7 is GladOffice's distributed with justifyLastLine (distributed-align.ts)
  expect(data.getRange('B1').getCellStyleData()?.ht).toBe(7)
  expect(data.getRange('C1').getCellStyleData()?.ht).toBe(6)
})

it('formatRange refuses cell protection over 10,000 cells before anything changes', async () => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  await f.begin()
  const result = value(await f.execute(run([format('A1:Z400', { bold: true, locked: false })])))
  expect(result.isError).toBe(true)
  expect(result.output).toContain('10,000')
  expect(sheet.getRange('A1').getCellStyleData()?.bl ?? null).toBeNull()
})

it('formatRange records cell protection for the save and its undo takes it back', async () => {
  const f = fixture()
  await f.begin()
  const result = value(await f.execute(run([format('A1:B1', { locked: false, hidden: true })])))
  expect(result.isError).not.toBe(true)
  const entry = (key: string) => f.state.editJournal.cells.get('data')?.get(key)?.style
  expect(entry('0:0')).toMatchObject({ protectionLocked: false, protectionHidden: true })
  expect(entry('0:1')).toMatchObject({ protectionLocked: false, protectionHidden: true })
  await f.end()
  expect(await f.undo()).toBe('undone')
  expect(entry('0:0')?.protectionLocked).toBeUndefined()
  expect(entry('0:1')?.protectionHidden).toBeUndefined()
})

it('undoing an AI protection change keeps a later Format Cells Hidden', async () => {
  const f = fixture()
  await f.begin()
  expect(value(await f.execute(run([format('A1', { locked: false })]))).isError).not.toBe(true)
  await f.end()
  // what the Format Cells dialog records, without an undo step of its own
  const bounds = { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
  recordNeutralStyleRange(f.state.editJournal, 'data', bounds, { protectionHidden: true })
  expect(await f.undo()).toBe('undone')
  const style = f.state.editJournal.cells.get('data')?.get('0:0')?.style
  expect(style?.protectionLocked).toBeUndefined()
  expect(style?.protectionHidden).toBe(true)
})
