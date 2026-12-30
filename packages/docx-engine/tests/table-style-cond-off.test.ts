// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

// Rec2013_033: "Table GA No Header" is basedOn "Table GA Header Row" and turns its
// first-row bold white text back off (w:b w:val="0", w:color w:val="auto")
const STYLES =
  '<w:style w:type="table" w:styleId="HeaderRow"><w:name w:val="Header Row"/>' +
  '<w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr>' +
  '<w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="444444"/></w:tcPr></w:tblStylePr></w:style>' +
  '<w:style w:type="table" w:styleId="NoHeader"><w:name w:val="No Header"/><w:basedOn w:val="HeaderRow"/>' +
  '<w:tblStylePr w:type="firstRow"><w:rPr><w:b w:val="0"/><w:color w:val="auto"/></w:rPr>' +
  '<w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="DADADA"/></w:tcPr></w:tblStylePr></w:style>'

const table = (style: string) =>
  `<w:tbl><w:tblPr><w:tblStyle w:val="${style}"/><w:tblW w:w="0" w:type="auto"/>` +
  '<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>' +
  '<w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>Note</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'

describe('table style conditional formats through basedOn (docs-word-fidelity 9)', () => {
  it('a derived table style turns its base style first-row bold and colour back off', async () => {
    const parsed = await parseDocx(
      await buildDocx({ extraStylesXml: STYLES, bodyXml: table('NoHeader') + table('HeaderRow') }),
    )
    const [derived, base] = parsed.blocks.filter((b) => b.type === 'table')
    const cell = derived.table!.rows[0][0]
    expect(cell.styleFill).toBe('DADADA')
    expect(cell.bold).not.toBe(true)
    expect(cell.color).toBeUndefined()
    const baseCell = base.table!.rows[0][0]
    expect(baseCell.bold).toBe(true)
    expect(baseCell.color).toBe('FFFFFF')
    expect(parsed.styles.get('NoHeader')?.tableDisplay?.firstRow?.color).toBeUndefined()
  })
})
