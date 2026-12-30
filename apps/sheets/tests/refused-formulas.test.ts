// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { ICommandService, IUndoRedoService, ObjectMatrix } from '@univerjs/core'
import { PREDEFINED_HOOK_NAME_PASTE } from '@univerjs/sheets-ui'
import { SheetReplaceCommand } from '@univerjs/preset-sheets-find-replace'
import { afterAll, expect, it } from 'vitest'
import { installRegionPaste } from '../src/renderer/region-paste'
import { enterCell, text } from './helpers/enter-cell'
import { select } from './helpers/format-grid'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterAll(closeWorkbooks)

const costly = '=COUNTIF(A1:A2100,A1:A2100)'

it('Fill Down keeps the whole row when a shifted formula exceeds 8,192 characters', async () => {
  const bytes = trickyBook({
    D1: 1,
    L9: { f: 'D1+1' },
    M9: { f: `SUM(A9,${'1,'.repeat(4091)}1)` },
    L10: 77,
    M10: 88,
  })
  const b = await liveWorkbook(bytes)
  select(b, 'Ledger', 'L9:M10')
  const history = b.runtime.univer.__getInjector().get(IUndoRedoService)
  const before = history.pitchTopUndoElement()
  await b.run('sheet.command.copy-down')
  expect(b.messages.at(-1)).toMatch(/8,192/)
  expect(b.sheet('Ledger').getRange('L10:M10').getValues()).toEqual([[77, 88]])
  expect(b.edits()).toEqual([])
  expect(history.pitchTopUndoElement()).toBe(before)
  expect(await b.save()).toEqual(bytes)
})

it('a plain number pasted into a decimal cell reopens as a number', async () => {
  const b = await liveWorkbook(trickyBook())
  installRegionPaste(b.runtime, () => false)
  b.sheet('Ledger').getRange('L1').setNumberFormat('0.00')
  select(b, 'Ledger', 'L1')
  await b.clipboard.legacyPaste!('', '12')
  const again = await liveWorkbook(await b.save(), 'again.xlsx')
  expect(again.sheet('Ledger').getRange('L1').getRawValue()).toBe(12)
  expect(again.sheet('Ledger').getRange('L1').getDisplayValue()).toBe('12.00')
})

it('a costly formula pasted into a Text cell stays literal', async () => {
  const b = await liveWorkbook(trickyBook())
  installRegionPaste(b.runtime, () => false)
  b.sheet('Ledger').getRange('L1').setNumberFormat('@')
  select(b, 'Ledger', 'L1')
  const before = b.messages.length
  await b.clipboard.legacyPaste!('', costly)
  expect(b.messages.slice(before)).toEqual([])
  expect(b.cell('Ledger', 'L1')).toBe(costly)
})

it('a refused paste leaves the grid, Undo and saved file untouched', async () => {
  const bytes = trickyBook({ D1: 77 })
  const b = await liveWorkbook(bytes)
  const history = b.runtime.univer.__getInjector().get(IUndoRedoService)
  const step = history.pitchTopUndoElement()
  select(b, 'Ledger', 'D1')
  const before = b.messages.length
  await b.clipboard.legacyPaste!('', costly)
  expect(b.messages.slice(before)).toEqual([expect.stringMatching(/freeze/)])
  expect(b.cell('Ledger', 'D1')).toBe(77)
  expect(history.pitchTopUndoElement()).toBe(step)
  expect(b.edits()).toEqual([])
  expect(await b.save()).toEqual(bytes)
  await b.clipboard.legacyPaste!('', '=1+2')
  expect(b.sheet('Ledger').getRange('D1').getFormula()).toBe('=1+2')
})

it('a refused formula in the last paste chunk keeps the first chunk too', async () => {
  const b = await liveWorkbook(trickyBook({ M3: 77 }))
  select(b, 'Ledger', 'M3')
  const rows = Array.from({ length: 1001 }, (_, i) => i + 2)
  const cols = Array.from({ length: 20 }, (_, i) => i + 12)
  const cellMatrix = new ObjectMatrix()
  for (const r of rows.keys()) for (const c of cols.keys()) cellMatrix.setValue(r, c, { v: '1' })
  cellMatrix.setValue(0, 0, { v: '=1+2' })
  cellMatrix.setValue(1000, 0, { v: costly })
  b.clipboard._pasteUSM!(
    { cellMatrix },
    { ...b.at('Ledger'), pastedRange: { rows, cols } },
    PREDEFINED_HOOK_NAME_PASTE.DEFAULT_PASTE,
  )
  expect(b.messages.at(-1)).toMatch(/freeze/)
  expect(b.cell('Ledger', 'M3')).toBe(77)
  expect(b.edits()).toHaveLength(0)
})

it('Ctrl+Enter keeps the selection when the formula is too expensive', async () => {
  const b = await liveWorkbook(trickyBook())
  const sheet = b.sheet('Ledger')
  const fill = sheet.getRange('B2:B3').getRange()
  await enterCell({ runtime: b.runtime, sheet }, { row: 1, column: 1, type: text(costly), fill })
  expect(b.messages.at(-1)).toMatch(/freeze/)
  expect(sheet.getRange('B2:B3').getValues()).toEqual([[400], [100]])
  expect(b.edits()).toEqual([])
})

it('Replace All refuses every sheet together', async () => {
  const b = await liveWorkbook(trickyBook())
  select(b, 'Ledger', 'B2')
  b.runtime.univer.__getInjector().get(ICommandService).registerCommand(SheetReplaceCommand)
  await b.run(SheetReplaceCommand.id, {
    unitId: b.at('Ledger').unitId,
    replacements: [
      { ...b.at('Ledger'), count: 1, value: { 1: { 1: { v: 42 } } } },
      { ...b.at('Rates'), count: 1, value: { 1: { 0: { f: costly } } } },
    ],
  })
  expect(b.messages.at(-1)).toMatch(/freeze/)
  expect(b.cell('Ledger', 'B2')).toBe(400)
  expect(b.edits()).toEqual([])
})
