// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files
import { CellValueType } from '@univerjs/core'
import { afterEach, expect, it } from 'vitest'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { regionEditorCell, regionTypedCell } from '../src/renderer/region-typing'

afterEach(() => useRegionFormats(undefined))
const NUMBER = CellValueType.NUMBER

it('a typed value is read as the Region writes it', () => {
  useRegionFormats('DE')
  expect(regionTypedCell({ v: '1,5' }, undefined, false)).toEqual({ v: 1.5, t: NUMBER })
  expect(regionTypedCell({ v: '1,56' }, '0.00', false)).toEqual({ v: 1.56, t: NUMBER })
  // the date takes the region's short date as its format
  expect(regionTypedCell({ v: '9.3.2016' }, undefined, false)).toEqual({
    v: 42438,
    t: NUMBER,
    s: { n: { pattern: 'd.m.yyyy' } },
  })
  // a cell formatted as a date keeps its format; the 1904 date system counts from 1904
  expect(regionTypedCell({ v: '9.3.2016' }, 'yyyy-mm-dd', true)).toEqual({ v: 40976, t: NUMBER })
  expect(
    regionTypedCell({ p: { body: { dataStream: '1.234,5\r\n' } } } as never, undefined, false),
  ).toMatchObject({ v: 1234.5, s: { n: { pattern: '#,##0.00' } } })
  // Univer would read these as en-US: they stay text
  for (const v of ['192.168.1.1', '1.56', '3/31/2016'])
    expect(regionTypedCell({ v }, undefined, false)).toEqual({ v, t: CellValueType.FORCE_STRING })
  // Univer's own reading goes on for the rest, a Text format and formulas keep the text
  const kept = [{ v: 'Apfel' }, { v: '14:30' }, { v: '007' }, { v: '=1.5*2' }, { f: '=A1' }]
  for (const cell of kept) expect(regionTypedCell(cell, undefined, false)).toBe(cell)
  // also where the Text format is the row's or column's, which Univer does not check
  expect(regionTypedCell({ v: '12/03/2016' }, '@', false)).toEqual({
    v: '12/03/2016',
    t: CellValueType.FORCE_STRING,
  })

  useRegionFormats(undefined)
  const typed = { v: '3/9/2016' }
  expect(regionTypedCell(typed, undefined, false)).toBe(typed)
})

it("the editor shows a number with the Region's decimal separator", () => {
  useRegionFormats('DE')
  expect(regionEditorCell({ v: 1.5, t: NUMBER })).toEqual({ v: '1,5', t: NUMBER })
  // Univer's percent text for a percent-formatted cell
  expect(regionEditorCell({ v: '150.5%', t: NUMBER })).toEqual({ v: '150,5%', t: NUMBER })
  const others = [
    { v: 1.5, f: '=3/2' },
    { v: '1.5', t: CellValueType.STRING },
    { v: 1, t: CellValueType.BOOLEAN },
    { v: 'x' },
  ]
  for (const cell of others) expect(regionEditorCell(cell)).toBe(cell)
  useRegionFormats('MX')
  expect(regionEditorCell({ v: 1.5 })).toEqual({ v: '1.5' })
  useRegionFormats(undefined)
  const cell = { v: 1.5 }
  expect(regionEditorCell(cell)).toBe(cell)
})
