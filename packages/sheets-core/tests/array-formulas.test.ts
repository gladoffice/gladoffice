// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { arrayFormulasAsValues } from '../src/array-formulas'

describe('arrayFormulasAsValues', () => {
  const xml =
    '<sheetData><row r="1">' +
    '<c r="A1" cm="1"><f t="array" ref="A1:A2">SORT(B1:B2)</f><v>1</v></c>' +
    '<c r="B1"><f>C1</f><v>2</v></c>' +
    '<c r="C1" s="2"><f t="dataTable" ref="C1:C2" dt2D="0" dtr="0" r1="D1"/><v>3</v></c>' +
    '<c r="D1"/>' +
    '</row></sheetData>'

  it('keeps only the stored value of array and data-table formula cells', () => {
    expect(arrayFormulasAsValues(xml)).toBe(
      '<sheetData><row r="1">' +
        '<c r="A1"><v>1</v></c>' +
        '<c r="B1"><f>C1</f><v>2</v></c>' +
        '<c r="C1" s="2"><v>3</v></c>' +
        '<c r="D1"/>' +
        '</row></sheetData>',
    )
  })

  it('returns a worksheet without array formulas unchanged', () => {
    const plain = '<sheetData><row r="1"><c r="B1"><f>C1</f><v>2</v></c></row></sheetData>'
    expect(arrayFormulasAsValues(plain)).toBe(plain)
  })
})
