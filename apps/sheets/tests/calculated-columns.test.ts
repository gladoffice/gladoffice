// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Rows inserted into a table of the file (docs/spec/editors/spreadsheet.md, Tables and their
// lines); the table's column B is calculated.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'
import { SHEET, tablePart, withTable } from './helpers/table-workbook'

afterEach(closeWorkbooks)

/** Table Sales, A1:B10: B is A*2+$D$20, B5 is an exception, a number. `total`: B10 is a total. */
function calculated(total = false): Uint8Array {
  const files = unzipSync(withTable())
  const edit = (name: string, change: (xml: string) => string) => {
    files[name] = strToU8(change(strFromU8(files[name]!)))
  }
  edit(tablePart(0), (xml) =>
    xml
      .replace('totalsRowShown="0"', total ? 'totalsRowCount="1"' : '')
      .replace('<autoFilter ref="A1:B10">', `<autoFilter ref="A1:B${total ? 9 : 10}">`)
      .replace(
        'name="Amount"/>',
        () =>
          'name="Amount"><calculatedColumnFormula>A2*2+$D$20</calculatedColumnFormula></tableColumn>',
      ),
  )
  edit(SHEET, (xml) =>
    xml.replace(/<c r="B(\d+)">.*?<\/c>/g, (cell, row) => {
      if (row === '1' || row === '5' || Number(row) > 10) return cell
      const f = total && row === '10' ? 'SUM(B2:B9)' : `A${row}*2+$D$20`
      return `<c r="B${row}"><f>${f}</f></c>`
    }),
  )
  return zipSync(files)
}

type Want = Record<string, string>
const cases: [string, boolean, number, number, Want][] = [
  ['between two rows', false, 2, 2, { B3: 'A3*2+$D$22', B4: 'A4*2+$D$22' }],
  ['above the first row of data, from the row below', false, 1, 1, { B2: 'A2*2+$D$21' }],
  ['below an exception, from the row below', false, 5, 1, { B6: 'A6*2+$D$21' }],
  ['above the totals row', true, 9, 1, { B10: 'A10*2+$D$21' }],
]

describe('rows inserted into a table of the file', () => {
  it.each(cases)('get the formula of the column: %s', async (_, total, at, count, want) => {
    const b = await liveWorkbook(calculated(total))
    const formula = (cell: string) => b.sheet('Data').getRange(cell).getFormula()
    const all = () => Array.from({ length: 14 }, (_, row) => formula(`B${row + 1}`))
    await b.settle()
    const before = all()
    await perform(b, { kind: 'insert', axis: 'row', sheet: 'Data', at, count })
    const after = all()
    for (const [cell, text] of Object.entries(want)) expect(formula(cell)).toBe(`=${text}`)
    await b.run('univer.command.undo')
    expect(all()).toEqual(before)
    await b.run('univer.command.redo')
    expect(all()).toEqual(after)
    await b.settle()
    const saved = strFromU8(unzipSync(await b.save())[SHEET]!)
    for (const [cell, text] of Object.entries(want))
      expect(new RegExp(`<c r="${cell}"[^>]*><f>([^<]*)`).exec(saved)?.[1]).toBe(text)
  })

  it('stay empty between exceptions, outside the table and in other columns', async () => {
    const b = await liveWorkbook(calculated())
    const formula = (cell: string) => b.sheet('Data').getRange(cell).getFormula()
    b.sheet('Data').getRange('B6').setValue(7)
    await perform(b, { kind: 'insert', axis: 'row', sheet: 'Data', at: 5, count: 1 })
    expect(formula('B6')).toBe('')
    // the table ends with row 11 now
    await perform(b, { kind: 'insert', axis: 'row', sheet: 'Data', at: 11, count: 1 })
    expect(formula('B12')).toBe('')
    await perform(b, { kind: 'insert', axis: 'row', sheet: 'Data', at: 2, count: 1 })
    expect([formula('A3'), formula('B3')]).toEqual(['', '=A3*2+$D$23'])
  })
})
