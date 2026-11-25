// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { engineGap } from '../src/formats/formula-dependents'

it('engine gaps: 3D references, other workbooks, locale-bound results and 1904 dates', () => {
  expect(engineGap('SUM(Jan:Mar!B2)', false)).toBe('3D reference')
  expect(engineGap("SUM('Q1 Jan:Q1 Mar'!B2:B4)", false)).toBe('3D reference')
  expect(engineGap("'[1]Price list'!A1+1", false)).toBe('reference to another workbook')
  expect(engineGap('IFERROR([2]Rates!B1,0)', false)).toBe('reference to another workbook')
  expect(engineGap('TEXT(A1,"d-m-y")', true)).toBe('a 1904 workbook')
  expect(engineGap('SUM(A1:B2)*2', true)).toBe('a 1904 workbook')
  expect(engineGap('YEAR(A1)+1', false)).toBeUndefined()
  expect(engineGap('DOLLAR(A1,2)', false)).toBe('locale-bound result')
  expect(engineGap('__xludf.DUMMYFUNCTION("x")', false)).toBe('Google Sheets function')
  expect(engineGap('Sheet1!A1:B2', false)).toBeUndefined()
  // a table reference and text that only looks like one
  expect(engineGap('SUM(Sales[Amount])', false)).toBeUndefined()
  expect(engineGap('"Jan:Mar!B2"&"[1]"', false)).toBeUndefined()
})

it('engine gaps: two quoted sheet references are not a 3D reference', () => {
  expect(engineGap("'A'!B1:B2+'C'!D1", false)).toBeUndefined()
  expect(engineGap("SUM('Jan:Mar'!B1:B2)", false)).toBe('3D reference')
})
