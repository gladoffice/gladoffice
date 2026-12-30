// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// docs/spec/sheets-agent.md, A file's own tables, shapes and visuals: editShape text and fill.
import { describe, expect, it } from 'vitest'
import type { MutablePackage } from '../src/gateway/xlsx-drawing-add'
import { applyVisualEdits } from '../src/gateway/xlsx-drawing-edit'

const DRAWING = 'xl/drawings/drawing1.xml'
const DML = 'http://schemas.openxmlformats.org/drawingml/2006/main'

function packageOf(entries: Map<string, string>): MutablePackage {
  return {
    paths: () => Promise.resolve([...entries.keys()]),
    has: (path) => Promise.resolve(entries.has(path)),
    readText: (path) => Promise.resolve(entries.get(path) ?? ''),
    write: (path, content) => void entries.set(path, content),
    add: (path, content) => void entries.set(path, content),
    addBinary: () => undefined,
    remove: (path) => void entries.delete(path),
  }
}

function edited(drawing: string, edit: { text?: string; fillColor?: string }): Promise<string> {
  const entries = new Map([[DRAWING, drawing]])
  return applyVisualEdits(
    packageOf(entries),
    [{ drawingPath: DRAWING, drawingIndex: 0, ...edit }],
    new Set(),
  ).then(() => entries.get(DRAWING)!)
}

const shape = (root: string, spPr: string, body = '') =>
  `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"${root}>` +
  '<xdr:twoCellAnchor><xdr:from/><xdr:to/><xdr:sp><xdr:nvSpPr/>' +
  `<xdr:spPr>${spPr}</xdr:spPr>${body}</xdr:sp><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`

describe('picture edits', () => {
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const RELS = 'xl/drawings/_rels/drawing1.xml.rels'
  const svgExt = (id: string) =>
    '<a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}">' +
    `<asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${id}"/></a:ext>`
  const picture = (ext: string) =>
    '<xdr:twoCellAnchor><xdr:from/><xdr:to/><xdr:pic><xdr:blipFill>' +
    `<a:blip r:embed="rId1" cstate="print"><a:extLst>${ext}</a:extLst></a:blip>` +
    '</xdr:blipFill></xdr:pic><xdr:clientData/></xdr:twoCellAnchor>'

  async function replaced(pictures: string, link = ''): Promise<Map<string, string>> {
    const entries = new Map([
      [
        '[Content_Types].xml',
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
      ],
      [
        DRAWING,
        `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="${DML}" xmlns:r="${REL}">${pictures}</xdr:wsDr>`,
      ],
      [
        RELS,
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          `<Relationship Id="rId1" Type="${REL}/image" Target="../media/image1.png"/>` +
          `<Relationship Id="rId2" Type="${REL}/image" Target="../media/image2.svg"/>${link}</Relationships>`,
      ],
      ['xl/media/image1.png', 'png'],
      ['xl/media/image2.svg', 'svg'],
    ])
    const pkg: MutablePackage = {
      ...packageOf(entries),
      addBinary: (path) => void entries.set(path, 'new'),
    }
    await applyVisualEdits(
      pkg,
      [
        {
          drawingPath: DRAWING,
          drawingIndex: 0,
          image: { mediaType: 'image/png', base64: 'AAAA' },
        },
      ],
      new Set(),
    )
    return entries
  }

  it('replacing a picture keeps a drawing hyperlink to a cell in the workbook', async () => {
    const link = `<Relationship Id="rId3" Type="${REL}/hyperlink" Target="#Sheet1!A1"/>`
    const linked = picture('').replace(
      '<xdr:pic>',
      '<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Photo"><a:hlinkClick r:id="rId3"/></xdr:cNvPr></xdr:nvPicPr>',
    )
    const entries = await replaced(linked, link)
    expect(entries.get(RELS)).toContain(link)
    expect(entries.get(DRAWING)).toContain('<a:hlinkClick r:id="rId3"/>')
    expect(entries.has('xl/media/image1.png')).toBe(false)
  })

  it('resizing a one-cell picture saves both corners and keeps its placement mode', async () => {
    const from =
      '<xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>'
    const single = picture('')
      .replaceAll('twoCellAnchor', 'oneCellAnchor')
      .replace('<xdr:from/><xdr:to/>', from + '<xdr:ext cx="914400" cy="914400"/>')
    const entries = new Map([[DRAWING, `<xdr:wsDr xmlns:a="${DML}">${single}${single}</xdr:wsDr>`]])
    await applyVisualEdits(
      packageOf(entries),
      [
        {
          drawingPath: DRAWING,
          drawingIndex: 0,
          anchor: {
            fromColumn: 1,
            fromRow: 1,
            fromRowOffset: 0,
            fromColumnOffset: 0,
            toColumn: 7,
            toRow: 10,
            toColumnOffset: 0,
            toRowOffset: 9525,
            explicitTo: true,
          },
        },
      ],
      new Set(),
    )
    const to =
      '<xdr:to><xdr:col>7</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>10</xdr:row><xdr:rowOff>9525</xdr:rowOff></xdr:to>'
    expect(entries.get(DRAWING)).toContain(
      `<xdr:twoCellAnchor editAs="oneCell">${from}${to}<xdr:pic>`,
    )
    expect(entries.get(DRAWING)).toContain('</xdr:twoCellAnchor>' + single)
  })

  it('a replaced picture loses the SVG version Excel would show instead', async () => {
    const entries = await replaced(picture(svgExt('rId2')))
    expect(entries.get(DRAWING)).toMatch(/<a:blip r:embed="rId\d+" cstate="print"><\/a:blip>/)
    expect(entries.get(DRAWING)).not.toContain('rId1"')
    expect(entries.get(RELS)).not.toContain('image2.svg')
    expect(entries.has('xl/media/image1.png')).toBe(false)
    expect(entries.has('xl/media/image2.svg')).toBe(false)
  })

  it('replaces a picture whose SVG version names no relationship', async () => {
    const entries = await replaced(picture(svgExt('rId9')))
    expect(entries.get(DRAWING)).not.toContain('svgBlip')
  })

  it('keeps the other extensions, and an SVG another picture still shows', async () => {
    const dpi = '<a:ext uri="{28A0092B-C50C-407E-A947-70E740481C1C}"><a14:useLocalDpi/></a:ext>'
    const entries = await replaced(picture(dpi + svgExt('rId2')) + picture(svgExt('rId2')))
    const [first, second] = entries.get(DRAWING)!.split('</xdr:twoCellAnchor>')
    expect(first).toContain(`<a:extLst>${dpi}</a:extLst></a:blip>`)
    expect(`${second}</xdr:twoCellAnchor>`).toBe(picture(svgExt('rId2')))
    expect(entries.has('xl/media/image2.svg')).toBe(true)
  })
})

describe('shape edits', () => {
  it('writes DrawingML with the prefix a, whatever prefix the drawing had', async () => {
    const xml = await edited(
      shape(
        ` xmlns:d="${DML}"`,
        '<d:prstGeom prst="rect"/>',
        '<xdr:txBody><d:bodyPr/><d:p><d:pPr algn="ctr"/><d:r><d:rPr b="1"/><d:t>Old</d:t></d:r></d:p></xdr:txBody>',
      ),
      { fillColor: '#ff0000', text: 'New' },
    )
    expect(xml).toContain(
      '<a:prstGeom prst="rect"/><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>',
    )
    expect(xml).toContain(
      '<xdr:txBody><a:bodyPr/><a:p><a:pPr algn="ctr"/><a:r><a:rPr b="1"/><a:t>New</a:t></a:r></a:p></xdr:txBody>',
    )
    expect(xml).not.toMatch(/<\/?d:/)
    expect(/^<xdr:wsDr[^>]*>/.exec(xml)![0]).toContain(`xmlns:a="${DML}"`)
  })

  it('declares the DrawingML namespace where the drawing binds none', async () => {
    const xml = await edited(shape('', ''), { fillColor: '#00ff00', text: 'Hi' })
    expect(/^<xdr:wsDr[^>]*>/.exec(xml)![0]).toContain(`xmlns:a="${DML}"`)
    expect(xml).toContain('<a:solidFill><a:srgbClr val="00FF00"/></a:solidFill>')
    expect(xml).toContain('<xdr:txBody><a:bodyPr')
  })
})
