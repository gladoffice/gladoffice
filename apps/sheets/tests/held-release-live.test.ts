// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A held formula is computed once the workbook has what it names (docs/spec/editors/spreadsheet.md,
// Held values).
import { BaseFunction, IFunctionService, NumberValueObject } from '@univerjs/engine-formula'
import { afterEach, describe, expect, it } from 'vitest'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'
import { isHeld } from '../src/renderer/held-cells'
import { applyAiTableAdd } from '../src/renderer/workbook-ops'

afterEach(closeWorkbooks)

const book = () =>
  trickyBook(
    {
      P1: { f: 'B2*Later', v: 8 },
      P2: { f: 'P1+1', v: 9 },
      P3: { f: 'B2*Other', v: 7 },
      P4: { f: 'B2*Through', v: 6 },
      P5: { f: 'SUM(Bills[Cost])', v: 5 },
      P6: { f: '_xlfn.NOTINUNIVER(B2)', v: 4 },
      P7: { f: 'B2:B3*Later', v: 3, ref: 'P7:P8' },
      P8: 2,
    },
    { Through: 'Later*10' },
  )

async function opened() {
  const b = await liveWorkbook(book())
  const ledger = b.sheet('Ledger')
  return {
    ...b,
    values: () =>
      [1, 2, 3, 4, 5, 6, 7, 8].map((row) => ledger.getRange(`P${row}`).getCellData()!.v),
    held: () =>
      [1, 3, 4, 5, 6, 7].filter((row) => isHeld(ledger.getRange(`P${row}`).getCellData())),
    name: (name: string, text: string) =>
      b.runtime.univerAPI.getActiveWorkbook()!.insertDefinedName(name, text),
  }
}

describe('a held formula', () => {
  it('is computed when its name comes, alone or through another name', async () => {
    const b = await opened()
    expect(b.values()).toEqual([8, 9, 7, 6, 5, 4, 3, 2])
    b.name('Later', '=2')
    await b.settle()
    expect(b.values()).toEqual([800, 801, 7, 8000, 5, 4, 3, 2])
    expect(b.held()).toEqual([3, 5, 6, 7])
    // the formulas are the file's, no edit of the user
    expect([...b.state().editJournal.cells.values()].flatMap((cells) => [...cells.keys()])).toEqual(
      [],
    )
    const again = await liveWorkbook(await b.save(), 'again.xlsx')
    expect(again.cell('Ledger', 'P1')).toBe('=B2*Later → 800')
  }, 60_000)

  it('is held again to the value of the file when the name goes with an Undo', async () => {
    const b = await opened()
    b.name('Later', '=2')
    await b.settle()
    await b.run('univer.command.undo')
    await b.settle()
    expect(b.values()).toEqual([8, 9, 7, 6, 5, 4, 3, 2])
    expect(b.held()).toEqual([1, 3, 4, 5, 6, 7])
  }, 60_000)

  it('is computed when its table comes', async () => {
    const b = await opened()
    const ledger = b.sheet('Ledger')
    ledger.getRange('R1:R3').setValues([['Cost'], [20], [30]])
    applyAiTableAdd(b.runtime, b.state(), {
      op: 'add_table',
      sheetId: ledger.getSheetId(),
      range: 'R1:R3',
      name: 'Bills',
    } as never)
    await b.settle()
    expect(b.values()).toEqual([8, 9, 7, 6, 50, 4, 3, 2])
  }, 60_000)

  it('is computed when its function comes', async () => {
    const b = await opened()
    class Came extends BaseFunction {
      override calculate() {
        return NumberValueObject.create(42)
      }
    }
    b.runtime.univer
      .__getInjector()
      .get(IFunctionService)
      .registerExecutors(new Came('NOTINUNIVER', 1, 1))
    await perform(b, { kind: 'type', sheet: 'Ledger', row: 20, column: 12, text: '7' })
    await b.settle()
    expect(b.values()).toEqual([8, 9, 7, 6, 5, 42, 3, 2])
  }, 60_000)
})
