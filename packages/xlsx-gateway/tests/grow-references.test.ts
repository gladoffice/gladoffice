// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { mergeGrowth } from '../src/glad/grow-references'
import { moveCells } from '../src/glad/move-cells'
import { moveFormula, moveLocation, moveRule, type Move } from '../src/glad/move-references'
import { moveOf } from '../src/glad/sheet-positions'

/** Table A1:D6 of the sheet Data, whose data is A2:D6. */
const data = { startRow: 1, endRow: 5, startColumn: 0, endColumn: 3 }
const op = { kind: 'grow', area: data, headers: 1, rows: [2] } as const
const grow = moveOf(op, 'Data')!
const on = (formula: string, home = 'Data', move: Move = grow) => moveFormula(formula, home, move)

describe('a table that grows', () => {
  it.each([
    ['=SUM(D2:D6)', '=SUM(D2:D8)'],
    ['=SUM($D$2:$D$6)', '=SUM($D$2:$D$8)'],
    ['=SUM(D2:D$6)', '=SUM(D2:D$8)'],
    ['=COUNTA(A1:A6)', '=COUNTA(A1:A8)'],
    ['=VLOOKUP(F1,A2:D6,4,0)', '=VLOOKUP(F1,A2:D8,4,0)'],
    ['=SUM(data!d2:d6)', '=SUM(data!d2:d8)'],
  ])('takes a reference to its whole column along: %s', (was, now) => {
    expect(on(was)).toBe(now)
  })

  it.each([
    '=SUM(D2:D5)',
    '=SUM(D3:D6)',
    '=SUM(D2:E6)',
    '=SUM(D2:D7)',
    '=SUM(D:D)',
    '=SUM(2:6)',
    '=D6',
    '=SUM(Other!D2:D6)',
    '=SUM([1]Data!D2:D6)',
    '=SUM(T[Total])',
    '="D2:D6"',
    // the running total of the last row goes on ending there
    '=SUM(D$2:D6)',
  ])('leaves %s as it is', (formula) => {
    expect(on(formula)).toBe(formula)
  })

  it('reads another sheet only by its name', () => {
    expect(on('=SUM(D2:D6)+SUM(Data!D2:D6)', 'Other')).toBe('=SUM(D2:D6)+SUM(Data!D2:D8)')
  })

  it('a rule keeps its cells, and its formula grows where it is the same for all of them', () => {
    const rule = (formula: string) =>
      moveRule({ kind: 'format', ranges: 'D2:D6', formulas: [formula] }, 'Data', grow)
    expect(rule('D2=MAX($D$2:$D$6)')).toEqual([
      { kind: 'format', ranges: 'D2:D6', formulas: ['D2=MAX($D$2:$D$8)'] },
    ])
    expect(rule('D2=MAX(D2:D6)')[0]!.formulas).toEqual(['D2=MAX(D2:D6)'])
  })

  it('a link goes on opening the cells it opened', () => {
    expect(moveLocation('Data!D2:D6', '', grow)).toBe('Data!D2:D6')
  })

  it('several growths in a row are one, with the references that met any of them', () => {
    const step = (endRow: number, rows: number) => ({
      sheetId: 's',
      ...op,
      area: { ...data, endRow },
      rows: [rows],
    })
    const other = { ...step(9, 1), area: { ...data, endRow: 9, startColumn: 9, endColumn: 9 } }
    const [one, ...rest] = mergeGrowth([step(5, 1), step(6, 2), step(8, 1), other])
    expect(rest).toEqual([other])
    expect(one).toEqual({ sheetId: 's', ...op, rows: [1, 2, 1] })
    const { sheetId: _sheetId, ...merged } = one!
    const move = moveOf(merged, 'Data')!
    expect(on('=SUM(D2:D6,D2:D7,D2:D8,D2:D9)', 'Data', move)).toBe(
      '=SUM(D2:D10,D2:D10,D2:D8,D2:D10)',
    )
  })

  it('writes out a shared formula whose cells come to read differently', () => {
    const xml =
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row r="1"><c r="F1"><f t="shared" ref="F1:F2" si="0">SUM(D2:D6)</f><v>1</v></c></row>' +
      '<row r="2"><c r="F2"><f t="shared" si="0"/><v>2</v></c></row>' +
      '</sheetData></worksheet>'
    const xmls = new Map([['Data', xml]])
    expect(moveCells(xmls, 'Data', op)).toEqual(['Data'])
    expect(xmls.get('Data')).toMatch(
      /r="F1"[^>]*><f>SUM\(D2:D8\)<\/f>.*r="F2"[^>]*><f>SUM\(D3:D7\)/,
    )
  })
})
