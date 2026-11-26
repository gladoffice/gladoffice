// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

// tdf164907_rowHeightAtLeast: the table's cell margins are 284 twips top and bottom; every
// body row resets them to 0 in w:tblPrEx, so its 850-twip atLeast height holds one line
const cell = (text: string, tcMar = '') =>
  `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>${tcMar}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
const BODY =
  '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/><w:tblCellMar><w:top w:w="284" w:type="dxa"/>' +
  '<w:bottom w:w="284" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
  '<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>' +
  `<w:tr>${cell('Head')}${cell('Head')}</w:tr>` +
  '<w:tr><w:tblPrEx><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/>' +
  '</w:tblCellMar></w:tblPrEx><w:trPr><w:trHeight w:val="850"/></w:trPr>' +
  `${cell('Body')}${cell('Own', '<w:tcMar><w:top w:w="100" w:type="dxa"/></w:tcMar>')}</w:tr></w:tbl>`

describe('row-level table property exceptions (docs-word-fidelity 9)', () => {
  it('a row exception overrides the table cell margins of its cells', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY }))
    const table = parsed.blocks.find((b) => b.type === 'table')!.table!
    expect(table.cellMarTwips).toMatchObject({ top: 284, bottom: 284 })
    expect(table.rows[0][0].cellMarTwips).toBeUndefined()
    expect(table.rows[1][0].cellMarTwips).toEqual({ top: 0, bottom: 0 })
    // a cell's own w:tcMar side wins over the row exception
    expect(table.rows[1][1].cellMarTwips).toEqual({ top: 100, bottom: 0 })
  })
})
