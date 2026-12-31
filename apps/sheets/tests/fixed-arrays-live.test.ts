// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Array formulas that keep their area (docs/spec/editors/spreadsheet.md, Held values).
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { settleForSave } from '../src/renderer/visual-edit-sync'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

/** F1:F3 is {=B2:B4*2}, G1:G4 the dynamic SORT(B2:B5). */
async function opened(bytes?: Uint8Array) {
  const b = await liveWorkbook(
    bytes ??
      trickyBook({
        I1: { f: 'F2+1', v: 201 },
        I2: { f: 'SUM(F1:F3)', v: 1600 },
        // one column over two, and an area longer than the result
        J1: { f: 'B2:B3+I1', v: 601, ref: 'J1:K3' },
        J2: { v: 301 },
        J3: { v: 0 },
        K1: { v: 601 },
        K2: { v: 301 },
        K3: { v: 0 },
        L1: { f: 'IF(B2:B4>200,B2:B4,0)', v: 400, ref: 'L1:L2' },
        L2: { v: 0 },
        L3: 5,
      }),
  )
  const read = (range: string) => b.sheet('Ledger').getRange(range).getRawValues()
  const type = async (row: number, column: number, text: string) => {
    await perform(b, { kind: 'type', sheet: 'Ledger', row, column, text })
    await b.settle()
  }
  return Object.assign(b, { read, type })
}

describe('an array formula with a fixed area', () => {
  it('is calculated again with an edit, and so is what reads any of its cells', async () => {
    const b = await opened()
    await b.type(2, 1, '150')
    expect(b.read('F1:F3')).toEqual([[800], [300], [600]])
    expect(b.read('I1:I2')).toEqual([[301], [1700]])
    // SORT may take more cells or fewer, and stays as it was
    expect(b.read('G1:G4')).toEqual([[100], [200], [300], [400]])
    await b.run('univer.command.undo')
    await b.settle()
    expect(b.read('F1:F3')).toEqual([[800], [200], [600]])
    expect(b.read('I1:I2')).toEqual([[201], [1600]])
  }, 60_000)

  it('repeats a column, cuts off what is over, and says #N/A where nothing is', async () => {
    const b = await opened()
    await b.type(2, 1, '250')
    expect(b.read('J1:K3')).toEqual([
      [901, 901],
      [751, 751],
      ['#N/A', '#N/A'],
    ])
    expect(b.read('L1:L3')).toEqual([[400], [250], [5]])
  }, 60_000)

  it('keeps its area in the saved file and is calculated when that is opened', async () => {
    const b = await opened()
    await b.type(2, 1, '150')
    const saved = await b.save()
    const xml = strFromU8(unzipSync(saved)['xl/worksheets/sheet1.xml']!)
    // no result from before the edit
    expect(xml).toContain('<c r="F1"><f t="array" ref="F1:F3">B2:B4*2</f></c><c r="G1"')
    const again = await opened(saved)
    await again.settle()
    expect(again.read('F1:F3')).toEqual([[800], [300], [600]])
    await again.type(1, 1, '1')
    expect(again.read('F1:F3')).toEqual([[2], [300], [600]])
  }, 60_000)

  it('grows with a row put into it', async () => {
    const b = await opened()
    await perform(b, { kind: 'insert', axis: 'row', sheet: 'Ledger', at: 2, count: 1 })
    await b.type(1, 1, '1')
    expect(b.read('F1:F4')).toEqual([[2], [0], [200], [600]])
  }, 60_000)

  it('leaves a value the user writes into it, and the save has all as shown', async () => {
    const b = await opened()
    await b.type(1, 5, 'mine')
    await b.type(3, 1, '10')
    const shown = [[800], ['mine'], [20]]
    expect(b.read('F1:F3')).toEqual(shown)
    const again = await opened(await b.save())
    await again.settle()
    expect(again.read('F1:F3')).toEqual(shown)
  }, 60_000)

  it('leaves what was moved into it, a value or a formula, and the save waits for the rest', async () => {
    const b = await opened()
    for (const [r, c, row] of [
      [4, 1, 1],
      [0, 8, 2],
    ] as const)
      await perform(b, {
        kind: 'move',
        sheet: 'Ledger',
        box: { r0: r, c0: c, r1: r, c1: c },
        toSheet: 'Ledger',
        row,
        column: 5,
      })
    await perform(b, { kind: 'type', sheet: 'Ledger', row: 1, column: 1, text: '1' })
    await settleForSave({
      univerRef: { current: b.runtime },
      lazyWorkbookRef: { current: b.state() },
      chartSyncRef: { current: { timer: null } },
    } as never)
    const shown = b.read('F1:F3')
    expect(shown).toEqual([[2], [200], [201]])
    const again = await opened(await b.save())
    await again.settle()
    expect(again.read('F1:F3')).toEqual(shown)
    expect(again.cell('Ledger', 'F3')).toContain('=F2+1')
  }, 60_000)
})
