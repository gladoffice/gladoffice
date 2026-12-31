// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Dynamic arrays of a file follow what they read (docs/spec/editors/spreadsheet.md, Held values).
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { isHeld } from '../src/renderer/held-cells'
import { settleForSave } from '../src/renderer/visual-edit-sync'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

/** G1:G4 is SORT(B2:B5) of 400, 100, 300, 200. */
async function opened(bytes?: Uint8Array) {
  const b = await liveWorkbook(
    bytes ??
      trickyBook({
        I1: { f: '_xlfn._xlws.FILTER(B2:B5,B2:B5&gt;250)', v: 400, ref: 'I1:I2', cm: true },
        I2: 300,
        J1: { f: 'SUM(I1:I6)', v: 700 },
        J2: { f: 'SUM(G2:G3)', v: 500 },
        J3: { f: 'I3+1', v: 1 },
        K1: { f: 'TRANSPOSE(B2:B4)', v: 400, ref: 'K1:M1', cm: true },
        L1: 100,
        M1: 300,
        // no dynamic ones
        K3: { f: 'MMULT(B2:B3,C2:D2)', v: 40000, ref: 'K3:L4' },
        L3: 480000,
        K4: 10000,
        L4: 120000,
        K6: { f: 'LINEST(B2:B5,C2:C5)', v: 4, ref: 'K6:L6' },
        L6: 0,
        // Univer's SORT has one key only
        N1: { f: '_xlfn._xlws.SORT(B2:C5,{1,2},{-1,1})', v: 400, ref: 'N1:O4', cm: true },
        O1: 100,
        N2: 300,
        O2: 75,
        N3: 200,
        O3: 50,
        N4: 100,
        O4: 25,
      }),
  )
  const read = (range: string) => b.sheet('Ledger').getRange(range).getValues()
  const type = async (address: string, value: number) => {
    b.sheet('Ledger').getRange(address).setValue(value)
    await b.settle()
  }
  const undo = async () => {
    await b.run('univer.command.undo')
    await b.settle()
  }
  return Object.assign(b, { read, type, undo })
}

describe('a dynamic array of the file', () => {
  it('follows an edit, as do formulas that read it, and comes back with Undo', async () => {
    const b = await opened()
    await b.type('B3', 350)
    expect(b.read('G1:G4')).toEqual([[200], [300], [350], [400]])
    expect(b.read('J1:J3')).toEqual([[1050], [650], [301]])
    expect(b.read('K1:M1')).toEqual([[400, 350, 300]])
    await b.undo()
    expect(b.read('G1:G4')).toEqual([[100], [200], [300], [400]])
    expect(b.read('J1:J3')).toEqual([[700], [500], [1]])
  }, 60_000)

  it('takes more cells or fewer', async () => {
    const b = await opened()
    await b.type('B3', 350)
    expect(b.read('I1:I4')).toEqual([[400], [350], [300], [null]])
    await b.type('B2', 1)
    await b.type('B4', 2)
    expect(b.read('I1:I4')).toEqual([[350], [null], [null], [null]])
    expect(b.read('J1:J3')).toEqual([[350], [202], [1]])
  }, 60_000)

  it('keeps the results of the file while nothing it reads changes', async () => {
    const b = await opened(
      trickyBook({
        // not what the formula gives
        I1: { f: '_xlfn._xlws.FILTER(B2:B5,B2:B5&gt;250)', v: 7, ref: 'I1:I2', cm: true },
        I2: 8,
        J1: { f: 'SUM(I1:I2)+Z9', v: 15 },
      }),
    )
    await b.type('Z9', 1)
    expect(b.read('I1:J2')).toEqual([
      [7, 16],
      [8, null],
    ])
    expect(isHeld(b.sheet('Ledger').getRange('I1').getCellData())).toBe(false)
  }, 60_000)

  it('is blocked by a value written into it, and is whole again with Undo', async () => {
    const b = await opened()
    await b.type('G3', 9)
    expect(b.read('G1:G4')).toEqual([['#SPILL!'], [null], [9], [null]])
    await b.undo()
    expect(b.read('G1:G4')).toEqual([[100], [200], [300], [400]])
    await b.type('B2', 1)
    expect(b.read('G1:G4')).toEqual([[1], [100], [200], [300]])
  }, 60_000)

  it('has 0 for an empty cell among its results', async () => {
    const b = await opened(
      trickyBook({
        ...{ P1: 1, P3: 3 },
        I1: { f: 'TRANSPOSE(P1:P3)', v: 1, ref: 'I1:K1', cm: true },
        ...{ J1: 0, K1: 3 },
      }),
    )
    await b.type('P3', 5)
    expect(b.read('I1:K1')).toEqual([[1, 0, 5]])
    b.sheet('Ledger').getRange('P1').clearContent()
    await b.settle()
    expect(b.read('I1:K1')).toEqual([[0, 0, 5]])
  }, 60_000)

  it('the file has as blocked is whole once nothing is in its way', async () => {
    const b = await opened(
      trickyBook({ G1: { f: '_xlfn._xlws.SORT(B2:B5)', v: '#SPILL!', ref: 'G1', cm: true } }),
    )
    expect(b.read('G1:G2')).toEqual([['#SPILL!'], [200]])
    b.sheet('Ledger').getRange('G2:G4').clearContent()
    await b.settle()
    expect(b.read('G1:G4')).toEqual([[100], [200], [300], [400]])
  }, 60_000)

  it('is calculated before a save that follows the first edit at once', async () => {
    const b = await opened()
    b.sheet('Ledger').getRange('B3').setValue(350)
    await settleForSave({
      univerRef: { current: b.runtime },
      lazyWorkbookRef: { current: b.state() },
      chartSyncRef: { current: { timer: null } },
    } as never)
    expect(b.read('G1:G4')).toEqual([[200], [300], [350], [400]])
  }, 60_000)

  it('is right in the saved file when that is opened', async () => {
    const b = await opened()
    await b.type('B3', 350)
    const saved = await b.save()
    const xml = strFromU8(unzipSync(saved)['xl/worksheets/sheet1.xml']!)
    // no result from before the edit
    expect(xml).toMatch(/<c r="G1" cm="1"><f t="array" ref="G1">[^<]*<\/f><\/c>/)
    const again = await opened(saved)
    await again.settle()
    for (const range of ['G1:G5', 'I1:I4', 'K1:M1', 'J1:J2'])
      expect(again.read(range)).toEqual(b.read(range))
    await again.type('B3', 1)
    expect(again.read('I1:I4')).toEqual([[400], [300], [null], [null]])
  }, 60_000)

  it('moves and grows with rows put above and among what it reads', async () => {
    const b = await opened()
    await perform(b, { kind: 'insert', axis: 'row', sheet: 'Ledger', at: 0, count: 1 })
    await b.type('B4', 350)
    expect(b.read('G1:G5')).toEqual([[null], [200], [300], [350], [400]])
    await perform(b, { kind: 'insert', axis: 'row', sheet: 'Ledger', at: 3, count: 1 })
    await b.type('B4', 50)
    expect(b.read('G2:G6')).toEqual([[50], [200], [300], [350], [400]])
  }, 60_000)

  it('stays held, and is named, when the engine does not compute it as Excel does', async () => {
    const b = await opened()
    await b.type('B3', 350)
    expect(b.read('N2:O2')).toEqual([[300, 75]])
    expect(b.messages.join()).toContain('Ledger!N1:N4')
    expect(b.messages.join()).not.toContain('Ledger!G1')
  }, 60_000)
})

describe('a fixed array', () => {
  it('with MMULT or LINEST follows an edit', async () => {
    const b = await opened()
    await b.type('B2', 200)
    // C2 is B2 / 4, D2 is B2 * 3
    expect(b.read('K3:L4')).toEqual([
      [10000, 120000],
      [5000, 60000],
    ])
    expect(b.read('K6:L6')).toEqual([[4, 0]])
  }, 60_000)
})
