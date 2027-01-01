// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../src/parse'
import { buildDocx } from './helpers/build-docx'

/** docs/spec/docs-word-fidelity.md section 3: WordArt watermark paint and body watermarks */

const VML_NS =
  ' xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"' +
  ' xmlns:w10="urn:schemas-microsoft-com:office:word"'

const SHAPETYPE =
  '<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e">' +
  '<v:textpath on="t" fitshape="t"/></v:shapetype>'

const CENTRED =
  'position:absolute;margin-left:0;margin-top:0;width:412.4pt;height:247.45pt;rotation:315;' +
  'z-index:-251657216;mso-position-horizontal:center;mso-position-horizontal-relative:margin;' +
  'mso-position-vertical:center;mso-position-vertical-relative:margin'

function wmShape(attrs: string, inner: string, path = ''): string {
  return (
    `<w:pict>${SHAPETYPE}<v:shape id="PowerPlusWaterMarkObject1" type="#_x0000_t136" style="${CENTRED}"` +
    ` o:allowincell="f"${attrs}>${inner}` +
    '<v:textpath style="font-family:&quot;Arial Black&quot;;font-size:1pt" string="DRAFT"' +
    `${path}/></v:shape></w:pict>`
  )
}

async function headerWatermark(attrs: string, inner: string, path = '') {
  const headerXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"' +
    ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"' +
    VML_NS +
    `><w:p><w:r>${wmShape(attrs, inner, path)}</w:r></w:p></w:hdr>`
  const doc = await parseDocx(
    await buildDocx({
      bodyXml: '<w:p><w:r><w:t>Body</w:t></w:r></w:p>',
      withImage: true,
      extraRels:
        '<Relationship Id="rId20" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header2.xml"/>',
      sectPrExtra: '<w:headerReference w:type="default" r:id="rId20"/>',
      extraParts: [
        {
          path: 'word/header2.xml',
          xml: headerXml,
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
        },
        {
          path: 'word/_rels/header2.xml.rels',
          xml:
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>' +
            '</Relationships>',
          contentType: 'application/vnd.openxmlformats-package.relationships+xml',
        },
      ],
    }),
  )
  const wm = doc.headerImages?.find((img) => img.wordArt)
  expect(wm).toBeDefined()
  return wm!
}

describe('WordArt watermark paint (VML defaults)', () => {
  it('only a textpath with trim="t" is trimmed to its letters', async () => {
    expect((await headerWatermark('', '')).wordArt?.trim).toBeUndefined()
    expect((await headerWatermark('', '', ' trim="t"')).wordArt?.trim).toBe(true)
  })

  it("a header watermark without fillcolor paints VML's default white with a black outline", async () => {
    const wm = await headerWatermark('', '')
    expect(wm.wordArt).toMatchObject({
      text: 'DRAFT',
      colorHex: 'FFFFFF',
      opacity: 1,
      fontFamily: 'Arial Black',
      strokeHex: '000000',
      strokeWidthPx: 1,
    })
    expect(wm.rotationDeg).toBe(315)
    expect(wm.behind).toBe(true)
  })

  it('a picture-filled header watermark never paints solid black', async () => {
    // tdf114308: v:fill r:id + v:stroke r:id, no fillcolor, stroke on by default
    const outlined = await headerWatermark(
      '',
      '<v:fill r:id="rId1" o:title=""/><v:stroke r:id="rId1" o:title=""/>',
    )
    expect(outlined.wordArt?.colorHex).toBe('FFFFFF')
    expect(outlined.wordArt?.strokeHex).toBe('000000')
    // no outline to carry the letters: a light silver fill instead
    const unstroked = await headerWatermark(' stroked="f"', '<v:fill r:id="rId1" type="tile"/>')
    expect(unstroked.wordArt?.colorHex).toBe('C0C0C0')
    expect(unstroked.wordArt?.strokeHex).toBeUndefined()
  })

  it('stroked="f" and v:stroke on="f" draw no outline', async () => {
    const a = await headerWatermark(' fillcolor="#e4e4e4" stroked="f"', '<v:fill opacity=".5"/>')
    expect(a.wordArt).toEqual({
      text: 'DRAFT',
      colorHex: 'e4e4e4',
      opacity: 0.5,
      fontFamily: 'Arial Black',
    })
    const b = await headerWatermark(
      ' fillcolor="red" strokecolor="blue" strokeweight="2pt"',
      '<v:fill o:opacity="32768f"/><v:stroke on="f"/>',
    )
    expect(b.wordArt?.strokeHex).toBeUndefined()
    expect(b.wordArt?.opacity).toBe(0.5)
    const c = await headerWatermark(' fillcolor="red" strokecolor="blue" strokeweight="2pt"', '')
    expect(c.wordArt?.strokeHex).toBe('0000FF')
    expect(c.wordArt?.strokeWidthPx).toBe(2.67)
  })

  it('a body watermark in a Watermarks sdt floats centred on the margin box, rotated and behind the text', async () => {
    // Watermark-2 / Letterhead-with-Watermark: run-level sdt in a body paragraph
    const bodyXml =
      `<w:p${VML_NS}><w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Watermarks"/>` +
      '<w:docPartUnique/></w:docPartObj></w:sdtPr><w:sdtContent><w:r>' +
      wmShape(' fillcolor="#e4e4e4" stroked="f"', '<v:fill opacity=".5"/>') +
      '</w:r></w:sdtContent></w:sdt></w:p>' +
      '<w:p><w:r><w:t>Body text</w:t></w:r></w:p>'
    const doc = await parseDocx(await buildDocx({ bodyXml }))
    const box = doc.blocks[0].textboxes?.find((b) => b.wordArt)
    expect(box).toBeDefined()
    expect(box!.wordArt).toEqual({
      text: 'DRAFT',
      colorHex: 'e4e4e4',
      opacity: 0.5,
      fontFamily: 'Arial Black',
    })
    expect(box!.floating).toBe(true)
    expect(box!.behind).toBe(true)
    expect(box!.rotDeg).toBe(315)
    expect(box!.widthPx).toBe(550) // 412.4pt
    expect(box!.heightPx).toBe(330) // 247.45pt
    // default build-docx section: A4 (11906 x 16838 twips), 1440 twip margins
    const EMU_PER_TWIP = 635
    const EMU_PER_PX = 9525
    expect(box!.offsetXEmu).toBe(Math.round(((11906 - 2880) * EMU_PER_TWIP - 550 * EMU_PER_PX) / 2))
    expect(box!.offsetYEmu).toBe(Math.round(((16838 - 2880) * EMU_PER_TWIP - 330 * EMU_PER_PX) / 2))
    expect(box!.pageRelV).toBe(true)
  })
})
