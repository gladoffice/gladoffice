// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What computes with the values of a range takes the held ones as they are and says so
// (docs/spec/editors/spreadsheet.md, Held values).
import { afterEach, expect, it } from 'vitest'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

it('Sort, Remove Duplicates and Convert to Values name the held values of their range after an edit', async () => {
  const b = await liveWorkbook(trickyBook())
  const at = b.at('Ledger')
  const sort = async (column: string) => {
    const before = b.messages.length
    const range = b.sheet('Ledger').getRange(`${column}2:${column}4`).getRange()
    const orderRules = [{ type: 'asc', colIndex: range.startColumn }]
    await b.run('sheet.command.sort-range', { ...at, range, orderRules, hasTitle: false })
    return b.messages.slice(before)
  }
  const apply = async (op: object) => {
    const workbook = b.runtime.univerAPI.getActiveWorkbook()!
    const context = {
      runtime: b.runtime,
      workbook,
      state: b.state(),
      lazyWorkbookRef: { current: b.state() },
      setMessage() {},
      setPendingEdits() {},
    }
    const plan = planFromOps([{ sheetId: at.subUnitId, ...op } as never], workbook, 'test')
    const done = await applyChangePlan(plan, context as never, { successMessage: null })
    expect(done.ok).toBe(true)
    return (done as { notices?: readonly string[] }).notices?.join('\n') ?? ''
  }
  // nothing was edited: the file's values are right
  expect(await sort('E')).toEqual([])
  await b.run('univer.command.undo')
  await perform(b, { kind: 'type', sheet: 'Ledger', row: 1, column: 1, text: '1' })
  await b.settle()

  const notice = /last calculation in Excel.* \(Ledger!E3\)/
  expect(await sort('C')).toEqual([])
  expect((await sort('E')).join('\n')).toMatch(notice)
  await b.run('univer.command.undo')
  expect(await apply({ op: 'remove_duplicates', range: 'E2:E4' })).toMatch(notice)
  expect(await apply({ op: 'convert_to_values', range: 'C2:C4' })).not.toMatch(notice)
  expect(await apply({ op: 'convert_to_values', range: 'E2:E4' })).toMatch(notice)
  expect(b.cell('Ledger', 'E3')).toBe(42)
}, 60_000)
