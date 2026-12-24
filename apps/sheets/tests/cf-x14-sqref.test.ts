// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'

import { keepFileFormats } from '@gladoffice/xlsx-gateway/glad/file-formats'

const DOLLAR_BAR =
  '<conditionalFormatting sqref="$C$1:$C$5">' +
  '<cfRule type="dataBar" priority="2">' +
  '<dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar>' +
  '<extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"' +
  ' xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
  '<x14:id>{DATA-BAR-GUID}</x14:id></ext></extLst>' +
  '</cfRule></conditionalFormatting>'

const SHEET =
  '<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>' +
  `${DOLLAR_BAR}<pageMargins left="0.7"/></worksheet>`

describe('cf x14 sqref normalize', () => {
  it('matches dollarized sqref to the unchanged rule', () => {
    const sheets = new Map([['S', SHEET]])
    const ranges = [{ startRow: 0, endRow: 4, startColumn: 2, endColumn: 2 }]
    const bar = { ranges, stopIfTrue: false, rule: {}, file: 0, same: true }
    const shown = [{ n: 0, type: 'dataBar', priority: 2 }]
    expect(keepFileFormats({ sheetName: 'S', rules: [bar], shown }, sheets).rules).toEqual([])
    expect(sheets.get('S')).toBe(SHEET)
  })
})
