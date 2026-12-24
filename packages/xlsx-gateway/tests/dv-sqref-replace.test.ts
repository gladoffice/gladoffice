// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { applyDvRules } from '../src/gateway/xlsx-dv'

const SHEET = '<worksheet><sheetData/></worksheet>'

function appendOver(remove: {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}) {
  const existing =
    '<dataValidations count="1">' +
    '<dataValidation type="list" sqref="A1 $&amp; B1"><formula1>"x"</formula1></dataValidation>' +
    '</dataValidations>'
  return applyDvRules(
    `${SHEET}${existing}`,
    [
      {
        ranges: [remove],
        rule: { type: 'list', formula1: '"new"' },
      },
    ],
    { append: true },
  )
}

describe('xlsx-dv sqref rewrite', () => {
  it('inserts a surviving `$&` area literally instead of expanding it to the whole match', () => {
    const xml = appendOver({ startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 })

    // The surviving areas are written back verbatim: "$&" and "B1".
    expect(xml).toContain('sqref="$&amp; B1"')
    // The whole-match expansion must NOT appear — that is the corruption.
    expect(xml).not.toContain('sqref="A1 $&amp; B1" B1"')
    const tag = /<dataValidation\b[^>]*>/.exec(xml)?.[0] ?? ''
    expect(tag).toContain('sqref="$&amp; B1"')
    expect(tag.endsWith('>')).toBe(true)
  })

  it('keeps a surviving area containing $1 literal', () => {
    const existing =
      '<dataValidations count="1">' +
      '<dataValidation type="list" sqref="A1 $1"><formula1>"x"</formula1></dataValidation>' +
      '</dataValidations>'
    const xml = applyDvRules(
      `${SHEET}${existing}`,
      [
        {
          ranges: [{ startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }],
          rule: { type: 'list', formula1: '"new"' },
        },
      ],
      { append: true },
    )
    expect(xml).toContain('sqref="$1"')
  })

  it('writes the formulas for the first cell a rule keeps', () => {
    const base =
      '<dataValidation type="custom" sqref="A1:A5 C3:C8 A9">' +
      '<formula1>AND(A1&gt;B1,A1&lt;$D$1)</formula1></dataValidation>'
    const extended =
      '<x14:dataValidation type="custom"><x14:formula1><xm:f>A1&gt;Other!B1</xm:f></x14:formula1>' +
      '<xm:sqref>A1:A5 C3:C8</xm:sqref></x14:dataValidation>'
    const xml = applyDvRules(
      `<worksheet><sheetData/><dataValidations count="1">${base}</dataValidations><extLst>` +
        '<ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}" ' +
        'xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
        '<x14:dataValidations xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main" ' +
        `count="1">${extended}</x14:dataValidations></ext></extLst></worksheet>`,
      [
        {
          ranges: [{ startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 }],
          rule: { type: 'decimal', operator: 'greaterThan', formula1: '3' },
        },
      ],
      { append: true },
    )
    expect(xml).toContain('sqref="C3:C8 A9"><formula1>AND(C3&gt;D3,C3&lt;$D$1)</formula1>')
    expect(xml).toContain('<xm:f>C3&gt;Other!D3</xm:f>')
    expect(xml).toContain('<xm:sqref>C3:C8</xm:sqref>')
  })
})
