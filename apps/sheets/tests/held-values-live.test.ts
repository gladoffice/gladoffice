// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Formulas our engine does not compute keep the file's value through edits and in the saved file
// (docs/spec/editors/spreadsheet.md, Held values).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { expectBudget } from '../../../tools/testing/perf-gate.mjs'
import { trickyBook } from './helpers/formula-book'
import type { Edit } from './helpers/formula-oracle'
import { cellAreas, isHeld } from '../src/renderer/held-cells'
import { installRegionPaste } from '../src/renderer/region-paste'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { enterCell, text } from './helpers/enter-cell'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

const TOO_COSTLY = 'SUMPRODUCT(1/COUNTIF(A2:A3001,A2:A3001))'
const book = () =>
  trickyBook({
    I4: { f: '_xlfn.NOTINUNIVER(B4)*Loaded', v: 7 },
    J2: { f: TOO_COSTLY, v: 4 },
    J4: { f: '_xlfn.NOTINUNIVER(C7)', v: 8 },
    J5: { f: "_xlfn.NOTINUNIVER(E3,Items['# Left])", v: 9 },
  })

/** The cells of a sheet (from 1) by address: formula, its array's range and value. */
function cellsOf(bytes: Uint8Array, sheet: number) {
  const xml = strFromU8(unzipSync(bytes)[`xl/worksheets/sheet${sheet}.xml`]!)
  const cells = new DOMParser().parseFromString(xml, 'text/xml').getElementsByTagName('c')
  return Object.fromEntries(
    [...cells].map((cell) => {
      const [f] = cell.getElementsByTagName('f')
      const ref = f?.getAttribute('ref')
      const [value] = [...cell.children].filter(({ localName }) => localName !== 'f')
      const formula = f ? `=${f.textContent}${ref ? ` {${ref}}` : ''}` : ''
      return [cell.getAttribute('r')!, [formula, value?.textContent].filter(Boolean).join(' → ')]
    }),
  )
}

async function after(...edits: (Edit | 'undo')[]) {
  const b = await liveWorkbook(book())
  for (const edit of edits)
    expect(await (edit === 'undo' ? b.run('univer.command.undo') : perform(b, edit))).toBe(true)
  await b.settle()
  return b
}
const typed = (row: number, column: number, text: string): Edit => ({
  kind: 'type',
  sheet: 'Ledger',
  row,
  column,
  text,
})
const elsewhere = typed(20, 12, '7')
const HELD = {
  E1: '=SUM(B2:B5*B2:B5) {E1} → 300000',
  E3: '=_xlfn.NOTINUNIVER(B2)*TaxRate → 42',
  // the name has an operator
  I4: '=_xlfn.NOTINUNIVER(B4)*Loaded → 7',
  F1: '=B2:B4*2 {F1:F3} → 800',
  F2: '200',
  F3: '600',
  G1: '=_xlfn._xlws.SORT(B2:B5) {G1:G4} → 100',
  G2: '200',
  G4: '400',
  J2: `=${TOO_COSTLY} → 4`,
}

describe('formulas held to the value of the file', () => {
  it('keep it in the saved file, where the others lose theirs, and show it when opened again', async () => {
    const saved = await (await after(elsewhere)).save()
    expect(cellsOf(saved, 1)).toMatchObject({ ...HELD, H3: '=SUM(B:B)' })
    const again = await liveWorkbook(saved, 'again.xlsx')
    expect(['E2', 'F3', 'G1', 'G4', 'J2', 'H3'].map((at) => again.cell('Ledger', at))).toEqual([
      '=SUM(Items[Cost]) → 15',
      600,
      '=SORT(B2:B5) → 100',
      400,
      `=${TOO_COSTLY} → 4`,
      '=SUM(B:B) → 1000',
    ])
  }, 60_000)

  it("are the file's again when what was typed over them is undone", async () => {
    const over = [typed(2, 4, '9'), typed(2, 6, '9'), typed(0, 5, '=1+1'), typed(1, 9, '9')]
    const b = await after(elsewhere, ...over.flatMap((edit) => [edit, 'undo' as const]))
    expect(b.edits().filter(({ hasValue }) => hasValue)).toHaveLength(1)
    expect(cellsOf(await b.save(), 1)).toMatchObject(HELD)
  }, 60_000)

  it('keep it when an edit changes what they read, and the status bar says so once', async () => {
    const notice = 'last calculation in Excel'
    const b = await after(typed(1, 1, '1'))
    expect(b.messages.at(-1)).toContain(notice)
    expect(b.messages.at(-1)).toMatch(/ \(Ledger!F1:F3, Ledger!G1:G4, .*Ledger!E3/)
    await perform(b, { ...typed(0, 0, '0.5'), sheet: 'Rates' })
    await perform(b, { kind: 'delete', axis: 'row', sheet: 'Stock', at: 2, count: 1 })
    await b.settle()
    expect(b.messages.filter((message) => message.includes(notice))).toHaveLength(1)
    expect(b.cell('Ledger', 'E3')).toBe('=NOTINUNIVER(B2)*TaxRate → 42')
    const saved = await b.save()
    expect(cellsOf(saved, 1)).toMatchObject({
      ...HELD,
      J4: '=_xlfn.NOTINUNIVER(C7) → 8',
      J5: "=_xlfn.NOTINUNIVER(E3,Items['# Left]) → 9",
    })
    expect(strFromU8(unzipSync(saved)['xl/workbook.xml']!)).toContain('fullCalcOnLoad="1"')
    const again = await liveWorkbook(saved, 'again.xlsx')
    expect(['E3', 'G1', 'J5'].map((at) => again.sheet('Ledger').getRange(at).getValue())).toEqual([
      42, 100, 9,
    ])
  }, 60_000)

  it('name their current places after a sheet rename and a row insertion', async () => {
    const b = await after(
      { kind: 'rename', sheet: 'Ledger', to: 'Books' },
      { kind: 'insert', axis: 'row', sheet: 'Books', at: 0, count: 1 },
      { ...typed(2, 1, '1'), sheet: 'Books' },
    )
    expect(b.messages.at(-1)).toMatch(/last calculation in Excel.*Books!E4/)
    expect(b.cell('Books', 'E4')).toBe('=NOTINUNIVER(B3)*TaxRate → 42')
  })

  it('stay, as all others do, when a row or column is resized or hidden, and when a name goes', async () => {
    const file = trickyBook(
      {
        P1: { f: '_xlfn.NOTINUNIVER(B2)', v: 7 },
        P2: { f: 'B2*NoSuchName', v: 8 },
        P3: { f: 'Elsewhere*2', v: 9 },
        P4: { f: 'Double(B2)', v: 800 },
        P5: { f: 'ROWS(Items)', v: 3 },
        // the engine has an error where the file has a value
        P6: { f: '1/0', v: 5 },
      },
      { Elsewhere: '[1]Sheet1!$A$1', Double: '_xlfn.LAMBDA(_xlpm.x,_xlpm.x*2)' },
    )
    const b = await liveWorkbook(file)
    const shown = () =>
      b.runtime.univerAPI
        .getActiveWorkbook()!
        .getSheets()
        .map((sheet) => {
          const cells = Array.from({ length: 9 * 20 }, (_, at) => [Math.floor(at / 20), at % 20])
          return cells.map(([row, column]) => sheet.getSheet().getCell(row!, column!)?.v ?? null)
        })
    const before = shown()
    expect(before[0]!.filter((value) => /^#/.test(String(value)))).toEqual([])
    const sheet = b.sheet('Ledger')
    sheet.setRowHeight(1, 60)
    sheet.setColumnWidth(1, 200)
    await b.settle(1500)
    expect(shown()).toEqual(before)
    const resized = await b.save()
    for (const at of [1, 2, 3]) expect(cellsOf(resized, at)).toEqual(cellsOf(file, at))
    sheet.hideRows(2, 1)
    sheet.hideColumns(3, 1)
    await b.settle(1500)
    expect(b.state().editJournal.structuralOps.size).toBe(1)
    expect(shown()).toEqual(before)
    // SUBTOTAL reads which rows are hidden: a save leaves what is computed to who opens the file
    const [hidden, asFile] = [cellsOf(await b.save(), 1), cellsOf(file, 1)]
    for (const [at, cell] of Object.entries(asFile))
      expect([cell, cell.replace(/ → .*/, '')], at).toContain(hidden[at])
    for (const at of ['E1', 'E3', 'F1', 'G1', 'P1', 'P2', 'P3', 'P4'])
      expect(hidden[at], at).toBe(asFile[at])
    // only what the workbook has no longer is an error
    b.runtime.univerAPI.getActiveWorkbook()!.deleteDefinedName('TaxRate')
    await b.settle()
    const changed = shown()[0]!.flatMap((value, at) =>
      value === before[0]![at]
        ? []
        : [[String.fromCharCode(65 + (at % 20)) + (Math.floor(at / 20) + 1), value]],
    )
    expect(Object.fromEntries(changed)).toEqual({
      ...Object.fromEntries(['C2', 'C3', 'C4', 'C5', 'C7'].map((at) => [at, '#NAME?'])),
      P6: '#DIV/0!',
    })
  }, 60_000)

  it('are asked about anew when they are typed, entered or pasted again, and end under another content', async () => {
    const later = (at: number) => ({ f: `B${at}*Later`, v: 42 })
    const b = await liveWorkbook(
      trickyBook({ P2: later(2), P3: later(3), P4: later(4), P5: { f: 'P3+1', v: 43 } }),
    )
    b.runtime.univerAPI.getActiveWorkbook()!.insertDefinedName('Later', 'Rates!$A$1')
    await b.settle()
    const now = (at: string) => at.split(' ').map((a1) => b.sheet('Ledger').getRange(a1).getValue())
    expect(now('P2 P3 P4 P5')).toEqual([42, 42, 42, 43])
    const enter = async (a1: string, content: string, dirty: boolean) => {
      const range = b.sheet('Ledger').getRange(a1)
      const at = { row: range.getRow(), column: range.getColumn() }
      await enterCell(
        { runtime: b.runtime, sheet: b.sheet('Ledger') },
        { ...at, type: text(content), dirty },
      )
      await b.settle()
    }
    await enter('P2', '=B2*Later', true)
    await enter('P3', '=B3*Later', false)
    await perform(b, {
      kind: 'paste',
      sheet: 'Ledger',
      box: { r0: 3, c0: 15, r1: 3, c1: 15 },
      row: 3,
      column: 15,
    })
    await b.settle()
    // the engine still lacks this one
    await enter('E3', '=NOTINUNIVER(B2)*TaxRate', false)
    // an array stays one
    await enter('F1', '=B2:B4*2', false)
    await enter('G1', '=SORT(B2:B5)', false)
    await enter('E1', '9', true)
    expect(now('P2 P3 P4 P5 E3 E1')).toEqual([100, 25, 75, 26, 42, 9])
    expect(now('F1 F2 G1 G4')).toEqual([800, 200, 100, 400])
    expect(cellsOf(await b.save(), 1)).toMatchObject({
      P2: '=B2*Later',
      P3: '=B3*Later',
      P4: '=B4*Later',
      E3: HELD.E3,
      F1: HELD.F1,
      F2: HELD.F2,
      G1: HELD.G1,
      G4: HELD.G4,
      E1: '9',
    })
    for (let step = 0; step < 3; step += 1) await b.run('univer.command.undo')
    await b.settle()
    expect(now('P2 P3 P4 E1')).toEqual([100, 42, 42, 300000])
  }, 60_000)

  it('are saved without a pause, however many they are and however many rows came between', async () => {
    const many = Array.from({ length: 3000 }, (_, at) => [
      `K${at + 10}`,
      { f: `_xlfn.NOTINUNIVER(J${at + 10},J$10:J${at + 10})`, v: 1 },
    ])
    const b = await liveWorkbook(trickyBook(Object.fromEntries(many)))
    for (let row = 0; row < 10; row += 1)
      await perform(b, {
        kind: 'insert',
        axis: 'row',
        sheet: 'Ledger',
        at: 100 * row + 20,
        count: 1,
      })
    const start = performance.now()
    const areas = cellAreas(b.runtime, b.state(), isHeld)
    expectBudget(expect, 'finding 3,000 held cells, ms', performance.now() - start, 500)
    expect(areas.filter(({ startColumn }) => startColumn === 10)).toHaveLength(11)
  }, 60_000)

  it('go with their cells to another sheet, down with a sort and past a new row', async () => {
    const b = await after(
      {
        kind: 'move',
        sheet: 'Ledger',
        box: { r0: 4, c0: 9, r1: 4, c1: 9 },
        toSheet: 'Rates',
        row: 8,
        column: 2,
      },
      { kind: 'insert', axis: 'row', sheet: 'Ledger', at: 0, count: 1 },
      { kind: 'sort', sheet: 'Ledger', box: { r0: 2, c0: 8, r1: 5, c1: 8 }, rows: [3, 4, 2, 5] },
      { kind: 'insert', axis: 'row', sheet: 'Ledger', at: 5, count: 1 },
    )
    const saved = await b.save()
    expect(cellsOf(saved, 2)).toMatchObject({
      C9: "=_xlfn.NOTINUNIVER(Ledger!E4,Items['# Left]) → 9",
    })
    expect(cellsOf(saved, 1)).toMatchObject({
      E2: '=SUM(B3:B7*B3:B7) {E2} → 300000',
      E4: '=_xlfn.NOTINUNIVER(B3)*TaxRate → 42',
      F2: '=B3:B5*2 {F2:F4} → 800',
      J3: '=SUMPRODUCT(1/COUNTIF(A3:A3003,A3:A3003)) → 4',
    })
  }, 60_000)

  it('are not those with a name: one typed here has its value when the saved file is opened', async () => {
    const b = await after(typed(10, 11, '=B2*TaxRate'), typed(11, 11, '=L11+1'))
    expect(b.cell('Ledger', 'L12')).toBe('=L11+1 → 101')
    const again = await liveWorkbook(await b.save(), 'again.xlsx')
    expect(again.cell('Ledger', 'L11')).toBe('=B2*TaxRate → 100')
    expect(again.cell('Ledger', 'L12')).toBe('=L11+1 → 101')
  }, 60_000)

  it('are copied as formulas, and the copies are not held', async () => {
    const b = await after(
      { kind: 'fill', sheet: 'Ledger', box: { r0: 5, c0: 4, r1: 7, c1: 4 } },
      { kind: 'paste', sheet: 'Ledger', box: { r0: 1, c0: 4, r1: 1, c1: 4 }, row: 9, column: 8 },
      { kind: 'fill', sheet: 'Ledger', box: { r0: 3, c0: 6, r1: 5, c1: 6 } },
    )
    const cells = cellsOf(await b.save(), 1)
    expect(cells).toMatchObject({
      E6: "=SUM(Items['# Left])+B2",
      E7: "=SUM(Items['# Left])+B3",
      E8: "=SUM(Items['# Left])+B4",
      I10: '=SUM(Items[Cost])',
      // of an array's result the value is copied
      G5: '400',
      G6: '400',
    })
  }, 60_000)

  it('of an array give way to a new formula in its first cell and return on Undo', async () => {
    const edit = typed(0, 5, '=B2:B4*3')
    const b = await after(edit)
    const values = (of = b) => of.sheet('Ledger').getRange('F1:F3').getValues()
    expect(values()).toEqual([[1200], [300], [900]])
    expect(b.edits()).toHaveLength(1)
    expect(values(await liveWorkbook(await b.save(), 'again.xlsx'))).toEqual(values())
    await b.run('univer.command.undo')
    await b.settle()
    expect(values()).toEqual([[800], [200], [600]])
    await perform(b, typed(1, 5, '7'))
    await perform(b, edit)
    await b.settle()
    expect(values()).toEqual([['#SPILL!'], [7], ['']])
  })

  it('of an array give way to a paste over its first cell', async () => {
    const b = await after({
      kind: 'paste',
      sheet: 'Ledger',
      box: { r0: 1, c0: 1, r1: 2, c1: 1 },
      row: 0,
      column: 5,
    })
    const range = b.sheet('Ledger').getRange('F1:F3')
    expect(range.getValues()).toEqual([[400], [100], [null]])
    expect(b.edits()).toHaveLength(2)
    await b.run('univer.command.undo')
    expect(range.getValues()).toEqual([[800], [200], [600]])
  })

  it('of an array give way to plain text over its first cell', async () => {
    const b = await liveWorkbook(book())
    installRegionPaste(b.runtime, () => false)
    const range = b.sheet('Ledger').getRange('F1:F3')
    b.sheet('Ledger').getRange('F1').activate()
    await b.clipboard.legacyPaste!('', 'paid')
    const again = await liveWorkbook(await b.save(), 'again.xlsx')
    expect(again.sheet('Ledger').getRange('F1:F3').getValues()).toEqual([['paid'], [null], [null]])
    expect(range.getValues()).toEqual([['paid'], [null], [null]])
    await b.run('univer.command.undo')
    expect(range.getValues()).toEqual([[800], [200], [600]])
  })

  it('of an array return after Fill Formatting Only and Redo', async () => {
    const b = await liveWorkbook(
      trickyBook({
        I1: { f: 'B2:C2*3', ref: 'I1:J1', v: 1200 },
        J1: 300,
        I2: { f: 'B3:C3*2', ref: 'I2:J2', v: 200 },
        J2: 50,
      }),
    )
    await perform(b, { kind: 'fill', sheet: 'Ledger', box: { r0: 0, c0: 8, r1: 1, c1: 8 } })
    await b.settle()
    const range = b.sheet('Ledger').getRange('I2:J2')
    expect(range.getValues()).toEqual([[300, 75]])
    await b.run('sheet.command.refill', { type: 'ONLY_FORMAT' })
    await b.settle()
    expect(range.getValues()).toEqual([[200, 50]])
    await b.run('univer.command.undo')
    await b.run('univer.command.redo')
    await b.settle()
    expect(range.getValues()).toEqual([[200, 50]])
    expect(cellsOf(await b.save(), 1)).toMatchObject({ I2: '=B3:C3*2 {I2:J2} → 200', J2: '50' })
  })

  it('of an array end where a value stands in its way, as Excel then finds it blocked', async () => {
    const b = await after(typed(2, 6, '9'))
    const cells = cellsOf(await b.save(), 1)
    expect(cells).toMatchObject({ G1: '=_xlfn._xlws.SORT(B2:B5) {G1}', G2: '', G3: '9', G4: '' })
    expect(cells).toMatchObject({ F1: HELD.F1, F3: HELD.F3 })
  }, 60_000)

  it('of a fixed array reopen as shown after a paste outside its first cell', async () => {
    const b = await after({
      kind: 'paste',
      sheet: 'Ledger',
      box: { r0: 1, c0: 1, r1: 1, c1: 1 },
      row: 1,
      column: 5,
    })
    const shown = (book = b) => ['F1', 'F2', 'F3'].map((at) => book.cell('Ledger', at))
    const before = shown()
    expect(before).toEqual(['=B2:B4*2 → 800', 400, 600])
    const saved = await b.save()
    expect(cellsOf(saved, 1)).toMatchObject({ F1: '=B2:B4*2 {F1} → 800' })
    expect(shown(await liveWorkbook(saved, 'again.xlsx'))).toEqual(before)
  }, 60_000)

  it('of an array reopen as shown after the row of its first cell is deleted', async () => {
    const b = await after(
      {
        kind: 'paste',
        sheet: 'Ledger',
        box: { r0: 1, c0: 1, r1: 1, c1: 1 },
        row: 1,
        column: 5,
      },
      { kind: 'delete', axis: 'row', sheet: 'Ledger', at: 0, count: 1 },
    )
    const shown = (book = b) => ['F1', 'F2', 'G1', 'G2', 'G3'].map((at) => book.cell('Ledger', at))
    expect(shown()).toEqual([400, 600, 200, 300, 400])
    expect(shown(await liveWorkbook(await b.save(), 'again.xlsx'))).toEqual(shown())
  }, 60_000)

  it.each<[string, Edit, string, (string | number | null)[]]>([
    ['an edit elsewhere', elsewhere, 'P1:P3', [5, 6, 7]],
    ['a value over a result', typed(1, 15, '77'), 'P1', [5, 77, 7]],
    ['a value over the first cell', typed(0, 15, '77'), '', [77, 6, 7]],
    [
      'its first row is deleted',
      { kind: 'delete', axis: 'row', sheet: 'Ledger', at: 0, count: 1 },
      '',
      [6, 7, null],
    ],
  ])(
    'of a data table reopen as shown, twice, after %s',
    async (_, edit, ref, values) => {
      const part = 'xl/worksheets/sheet1.xml'
      const files = unzipSync(trickyBook({ P1: { f: 'TABLE', v: 5 }, P2: 6, P3: 7 }))
      const xml = strFromU8(files[part]!).replace(
        '<f>TABLE</f>',
        '<f t="dataTable" ref="P1:P3" dt2D="0" dtr="0" r1="B2"/>',
      )
      let b = await liveWorkbook(zipSync({ ...files, [part]: strToU8(xml) }))
      for (const next of [edit, typed(22, 12, '8')]) {
        expect(await perform(b, next)).toBe(true)
        await b.settle()
        const saved = await b.save()
        const table = /<f t="dataTable" ref="([^"]*)"/
        expect(table.exec(strFromU8(unzipSync(saved)[part]!))?.[1] ?? '').toBe(ref)
        b = await liveWorkbook(saved, 'again.xlsx')
        // the helper types a number as text
        const shown = ['P1', 'P2', 'P3'].map((at) => b.cell('Ledger', at))
        expect(shown.map((value) => (value === null ? null : Number(value)))).toEqual(values)
      }
    },
    90_000,
  )

  it('are formulas to the assistant and to who replaces a text', async () => {
    const b = await after({ kind: 'insert', axis: 'row', sheet: 'Ledger', at: 0, count: 1 })
    const formulas = b.sheet('Ledger').getRange('E2:F4').getFormulas()
    expect(formulas).toEqual([
      ['=SUM(B3:B6*B3:B6)', '=B3:B5*2'],
      ['=SUM(Items[Cost])', ''],
      ['=NOTINUNIVER(B3)*TaxRate', ''],
    ])
  }, 60_000)

  it('of a copied sheet are those of its source', async () => {
    const b = await after({ kind: 'insert', axis: 'row', sheet: 'Ledger', at: 6, count: 1 })
    await b.run('sheet.command.copy-sheet', b.at('Ledger'))
    const sheet = b.runtime.univerAPI.getActiveWorkbook()!.getSheets()[1]!.getSheetName()
    expect(b.cell(sheet, 'E2')).toBe('=SUM(Items[Cost]) → 15')
    for (const edit of [
      { kind: 'insert', axis: 'row', sheet, at: 0, count: 1 },
      { kind: 'sort', sheet, box: { r0: 2, c0: 0, r1: 5, c1: 2 }, rows: [3, 5, 4, 2] },
      { kind: 'fill', sheet, box: { r0: 2, c0: 4, r1: 3, c1: 4 } },
    ] as const)
      expect(await perform(b, edit)).toBe(true)
    expect(cellsOf(await b.save(), 4)).toMatchObject({
      E3: '=SUM(Items[Cost])',
      E4: '=SUM(Items[Cost])',
    })
  }, 60_000)

  it('of an array are not sorted apart', async () => {
    const b = await after()
    const sorted = (column: number) =>
      perform(b, {
        kind: 'sort',
        sheet: 'Ledger',
        box: { r0: 0, c0: column, r1: 1, c1: column },
        rows: [1, 0],
      })
    expect(await sorted(5)).toBe(false)
    expect(b.messages.at(-1)).toContain('formula-array')
    // an array of one cell goes with its row
    expect(await sorted(4)).toBe(true)
    expect(cellsOf(await b.save(), 1)).toMatchObject({
      E1: '=SUM(Items[Cost])',
      // reads one row further down now, as sorted formulas do
      E2: '=SUM(B3:B6*B3:B6) {E2} → 300000',
      F1: HELD.F1,
    })
  }, 60_000)
})
