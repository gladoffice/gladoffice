// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { effectiveCellBorders, effectiveCellFill, parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

// Rec2013_005's "Table Style GA Header Row": 1 pt white rules around every banded row
const rule = (color: string, sz = 8) => `w:val="single" w:sz="${sz}" w:space="0" w:color="${color}"`
const borders = (color: string, inside = color) =>
  `<w:tcBorders><w:top ${rule(color)}/><w:left ${rule(color)}/><w:bottom ${rule(color)}/>` +
  `<w:right ${rule(color)}/><w:insideH ${rule(inside)}/><w:insideV ${rule(inside)}/></w:tcBorders>`
const STYLES =
  '<w:style w:type="table" w:styleId="Banded"><w:name w:val="Banded"/>' +
  `<w:tblStylePr w:type="firstRow"><w:tcPr>${borders('FFFFFF', '00FF00')}</w:tcPr></w:tblStylePr>` +
  `<w:tblStylePr w:type="band1Horz"><w:tcPr>${borders('AAAAAA')}` +
  '<w:shd w:val="clear" w:color="auto" w:fill="ECECEC"/></w:tcPr></w:tblStylePr>' +
  `<w:tblStylePr w:type="band2Horz"><w:tcPr>${borders('BBBBBB')}</w:tcPr></w:tblStylePr>` +
  '</w:style>'

const cellXml = (text: string, tcPr = '') =>
  `<w:tc>${tcPr ? `<w:tcPr>${tcPr}</w:tcPr>` : ''}<w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
const row = (...cells: string[]) => `<w:tr>${cells.join('')}</w:tr>`
const table = (rows: string[]) =>
  '<w:tbl><w:tblPr><w:tblStyle w:val="Banded"/><w:tblW w:w="0" w:type="auto"/>' +
  '<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>' +
  '<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>' +
  rows.join('') +
  '</w:tbl>'

async function rows(body: string) {
  const parsed = await parseDocx(await buildDocx({ extraStylesXml: STYLES, bodyXml: body }))
  return parsed.blocks
    .find((b) => b.type === 'table')!
    .table!.rows.map((cells) =>
      cells.map((cell) => ({
        borders: effectiveCellBorders(cell),
        fill: effectiveCellFill(cell),
      })),
    )
}

describe('conditional cell borders of a table style (docs-word-fidelity 9)', () => {
  it('odd and even row bands border their cells', async () => {
    const [, odd, even] = await rows(
      table([
        row(cellXml('H1'), cellXml('H2')),
        row(cellXml('a'), cellXml('b')),
        row(cellXml('c'), cellXml('d')),
      ]),
    )
    expect(odd[0].borders?.top).toMatchObject({ style: 'single', szEighths: 8, color: 'AAAAAA' })
    expect(odd[0].borders?.bottom?.color).toBe('AAAAAA')
    expect(odd[1].borders?.left?.color).toBe('AAAAAA')
    expect(even[0].borders?.top?.color).toBe('BBBBBB')
    expect(odd[0].fill).toBe('ECECEC')
  })

  it('a band inside rule parts its cells and the first row takes its own borders', async () => {
    const [header, odd] = await rows(
      table([row(cellXml('H1'), cellXml('H2')), row(cellXml('a'), cellXml('b'))]),
    )
    expect(odd[0].borders?.right?.color).toBe('AAAAAA')
    expect(header[0].borders?.bottom?.color).toBe('FFFFFF')
  })

  it('a band row with its own height takes no band border', async () => {
    const tall = row(cellXml('a'), cellXml('b')).replace(
      '<w:tr>',
      '<w:tr><w:trPr><w:trHeight w:val="567"/></w:trPr>',
    )
    const [, odd] = await rows(table([row(cellXml('H1'), cellXml('H2')), tall]))
    expect(odd[0].borders).toBeUndefined()
    expect(odd[0].fill).toBe('ECECEC')
  })

  it("a cell's own border wins over the condition", async () => {
    const own = `<w:tcBorders><w:top ${rule('FF0000', 16)}/></w:tcBorders>`
    const [, odd] = await rows(
      table([row(cellXml('H1'), cellXml('H2')), row(cellXml('a', own), cellXml('b'))]),
    )
    expect(odd[0].borders?.top).toMatchObject({ color: 'FF0000', szEighths: 16 })
    expect(odd[0].borders?.bottom?.color).toBe('AAAAAA')
  })
})
