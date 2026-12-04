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

  it('reads single-quoted and spaced attributes, and turns a formula without a result into #NAME?', () => {
    expect(
      arrayFormulasAsValues(
        "<c r='A1' cm = '1'><f t = 'array' ref='A1'>1</f><v>1</v></c>" +
          '<c r="A2" cm="1"><f t="array" ref="A2">_xlfn.SEQUENCE(1)</f></c>',
      ),
    ).toBe("<c r='A1'><v>1</v></c>" + '<c r="A2" t="e"><v>#NAME?</v></c>')
  })

  it('counts an empty stored value as no result, except an empty text', () => {
    expect(
      arrayFormulasAsValues(
        '<c r="A1" cm="1"><f t="array" ref="A1">_xlfn.SEQUENCE(1)</f><v/></c>' +
          '<c r="A2" t="b"><f t="array" ref="A2">X</f><v></v></c>' +
          '<c r="A3"><f t="array" ref="A3">X</f><v />  </c>' +
          // a formula's "" result is stored as an empty text: its dependents read ""
          '<c r="A4" t="str"><f t="array" ref="A4">X</f><v/></c>' +
          '<c r=\'A5\' t = \'str\'><f t="array" ref="A5">X</f><v></v></c>',
      ),
    ).toBe(
      '<c r="A1" t="e"><v>#NAME?</v></c>' +
        '<c r="A2" t="e"><v>#NAME?</v></c>' +
        '<c r="A3" t="e"><v>#NAME?</v></c>' +
        '<c r="A4" t="str"><v/></c>' +
        "<c r='A5' t = 'str'><v></v></c>",
    )
  })

  it('reads many unclosed cells in linear time', () => {
    const unclosed = '<c r="A1"><f t="array">X</f>'.repeat(20_000)
    const start = performance.now()
    expect(arrayFormulasAsValues(unclosed)).toBe(unclosed)
    expect(arrayFormulasAsValues('<c r="A1"'.repeat(20_000))).toBe('<c r="A1"'.repeat(20_000))
    expect(performance.now() - start).toBeLessThan(250)
  })

  it('leaves column, conditional-format and other c-named tags alone', () => {
    const other = '<cols><col min="1"/></cols><cfRule type="x"><formula>1</formula></cfRule>'
    expect(arrayFormulasAsValues(other)).toBe(other)
  })
})
