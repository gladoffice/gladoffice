// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { PAGE_MARK, parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

/**
 * Chinese government documents (repro) place the footer page number
 * inside a VML textbox: w:p > w:r > w:pict > v:shape > v:textbox > w:txbxContent,
 * with a complex PAGE field ("— PAGE —") whose cached result is a literal digit.
 * The parser must surface the textbox paragraphs instead of dropping the footer.
 */

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
const FTR_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:v="urn:schemas-microsoft-com:vml" ' +
  'xmlns:o="urn:schemas-microsoft-com:office:office" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

const RPR =
  '<w:rPr><w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:cs="SimSun"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>'

/** structure copied from the repro document's word/footer1.xml (fonts renamed, ids shortened) */
const GOV_TEXTBOX_FOOTER =
  XML_DECL +
  `<w:ftr ${FTR_NS}><w:p><w:pPr><w:pStyle w:val="6"/></w:pPr><w:r><w:pict>` +
  '<v:shape id="Text Box 8" o:spid="_x0000_s4096" o:spt="202" type="#_x0000_t202" ' +
  'style="position:absolute;left:0pt;margin-top:0pt;height:144pt;width:144pt;mso-position-horizontal:outside;mso-position-horizontal-relative:margin;mso-wrap-style:none;z-index:251659264;" ' +
  'filled="f" stroked="f" coordsize="21600,21600">' +
  '<v:path/><v:fill on="f" focussize="0,0"/><v:stroke on="f"/><v:imagedata o:title=""/>' +
  '<o:lock v:ext="edit" aspectratio="f"/>' +
  '<v:textbox inset="0mm,0mm,0mm,0mm" style="mso-fit-shape-to-text:t;"><w:txbxContent>' +
  '<w:p><w:pPr><w:pStyle w:val="6"/><w:ind w:left="315" w:leftChars="150" w:right="315" w:rightChars="150"/>' +
  `${RPR}</w:pPr>` +
  `<w:r>${RPR}<w:t xml:space="preserve">\u2014 </w:t></w:r>` +
  `<w:r>${RPR}<w:fldChar w:fldCharType="begin"/></w:r>` +
  `<w:r>${RPR}<w:instrText xml:space="preserve"> PAGE  \\* MERGEFORMAT </w:instrText></w:r>` +
  `<w:r>${RPR}<w:fldChar w:fldCharType="separate"/></w:r>` +
  `<w:r>${RPR}<w:t>1</w:t></w:r>` +
  `<w:r>${RPR}<w:fldChar w:fldCharType="end"/></w:r>` +
  `<w:r>${RPR}<w:t xml:space="preserve"> \u2014</w:t></w:r>` +
  '</w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p></w:ftr>'

async function parseWithFooter(footerXml: string) {
  const bytes = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>body</w:t></w:r></w:p>',
    extraRels:
      '<Relationship Id="rId70" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>',
    extraParts: [
      {
        path: 'word/footer1.xml',
        xml: footerXml,
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
      },
    ],
    sectPrExtra: '<w:footerReference w:type="default" r:id="rId70"/>',
  })
  return parseDocx(bytes)
}

describe('footer content inside a VML textbox', () => {
  it('parses the textbox paragraph into non-empty footer content with the PAGE marker', async () => {
    const parsed = await parseWithFooter(GOV_TEXTBOX_FOOTER)
    expect(parsed.footerHasPageNumber).toBe(true)
    // the "\u2014 N \u2014" literal runs survive; the PAGE field becomes the PAGE_MARK marker
    expect(parsed.footerText).toBe(`\u2014 ${PAGE_MARK} \u2014`)
    expect(parsed.footerParas).not.toBeNull()
    expect(parsed.footerParas!.length).toBeGreaterThan(0)
    const line = parsed.footerParas!.flatMap((p) => p.runs.map((r) => r.text)).join('')
    expect(line).toBe(`\u2014 ${PAGE_MARK} \u2014`)
    // run formatting from inside the textbox is preserved
    const firstRun = parsed.footerParas!.find((p) => p.runs.length > 0)!.runs[0]
    expect(firstRun.font).toBe('SimSun')
    expect(firstRun.sizeHalfPoints).toBe(28)
  })

  it('hfParts (multi-section lookup path) also carries the textbox paragraphs', async () => {
    const parsed = await parseWithFooter(GOV_TEXTBOX_FOOTER)
    const part = parsed.hfParts?.rId70
    expect(part).toBeDefined()
    expect(part!.hasPageNumber).toBe(true)
    expect(part!.paras.length).toBeGreaterThan(0)
    expect(part!.paras.flatMap((p) => p.runs.map((r) => r.text)).join('')).toBe(
      `\u2014 ${PAGE_MARK} \u2014`,
    )
  })

  it('footer PAGE field with a cached result drops the stale number and keeps literal runs', async () => {
    // same field structure but as a plain paragraph (no textbox): cached "7" must
    // not leak into the display text; the marker takes its place
    const plainFooter =
      XML_DECL +
      `<w:ftr ${FTR_NS}><w:p>` +
      '<w:r><w:t xml:space="preserve">\u2014 </w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
      '<w:r><w:instrText xml:space="preserve"> PAGE  \\* MERGEFORMAT </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      '<w:r><w:t>7</w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
      '<w:r><w:t xml:space="preserve"> \u2014</w:t></w:r>' +
      '</w:p></w:ftr>'
    const parsed = await parseWithFooter(plainFooter)
    expect(parsed.footerHasPageNumber).toBe(true)
    expect(parsed.footerText).toBe(`\u2014 ${PAGE_MARK} \u2014`)
    expect(parsed.footerParas!.flatMap((p) => p.runs.map((r) => r.text)).join('')).toBe(
      `\u2014 ${PAGE_MARK} \u2014`,
    )
  })

  it('a footer text box keeps the fill and the outline of its shape', async () => {
    const A = 'http://schemas.openxmlformats.org/drawingml/2006'
    const WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
    const boxOf = async (drawing: string) => {
      const ns = `${FTR_NS} xmlns:wp="${A}/wordprocessingDrawing" xmlns:a="${A}/main" xmlns:wps="${WPS}"`
      const xml = `${XML_DECL}<w:ftr ${ns}><w:p><w:r>${drawing}</w:r></w:p></w:ftr>`
      return (await parseWithFooter(xml)).footerParas!.find((p) => p.box)!.box!
    }
    const text = '<w:txbxContent><w:p><w:r><w:t>Band</w:t></w:r></w:p></w:txbxContent>'
    const shape = (spPr: string, style = '') =>
      '<w:drawing><wp:anchor behindDoc="0"><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset>' +
      '</wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
      `<wp:extent cx="952500" cy="381000"/><wp:wrapNone/><a:graphic><a:graphicData uri="${WPS}"><wps:wsp>` +
      `<wps:spPr>${spPr}</wps:spPr>${style}<wps:txbx>${text}</wps:txbx><wps:bodyPr/></wps:wsp>` +
      '</a:graphicData></a:graphic></wp:anchor></w:drawing>'
    const solid = (val: string, more = '') =>
      `<a:solidFill><a:srgbClr val="${val}">${more}</a:srgbClr></a:solidFill>`
    const own = await boxOf(
      shape(
        `<a:prstGeom prst="roundRect"/>${solid('00B050', '<a:alpha val="40000"/>')}<a:ln w="19050">${solid('112233')}</a:ln>`,
      ),
    )
    expect(own).toMatchObject({ fill: '00B050', fillAlpha: 0.4, prst: 'roundRect' })
    expect(own).toMatchObject({ borderColor: '112233', borderWidthPx: 2 })
    const style =
      '<wps:style><a:lnRef idx="2"><a:srgbClr val="445566"/></a:lnRef>' +
      '<a:fillRef idx="1"><a:srgbClr val="778899"/></a:fillRef></wps:style>'
    expect(await boxOf(shape('', style))).toMatchObject({ fill: '778899', borderColor: '445566' })
    const bare = await boxOf(shape('<a:noFill/><a:ln><a:noFill/></a:ln>', style))
    expect([bare.fill, bare.borderColor]).toEqual([undefined, undefined])
    const vml = (type: string, attrs: string) =>
      `<w:pict><v:shapetype id="t" ${type}/><v:shape type="#t" style="position:absolute;width:75pt;height:30pt;margin-left:0;margin-top:0" ${attrs}>` +
      `<v:textbox>${text}</v:textbox></v:shape></w:pict>`
    const filled = await boxOf(vml('stroked="f"', 'fillcolor="#ff0000"'))
    expect([filled.fill?.toUpperCase(), filled.borderColor]).toEqual(['FF0000', undefined])
    expect((await boxOf(vml('filled="f"', 'fillcolor="#ff0000"'))).fill).toBeUndefined()
    // Word writes a v:shapetype once, with the first shape of the part that uses it
    const [type, shapeOfIt] = vml('fillcolor="#ff0000" stroked="f"', '').split('/>')
    const typed = await boxOf(`${type}/></w:pict></w:r></w:p><w:p><w:r><w:pict>${shapeOfIt}`)
    expect([typed.fill?.toUpperCase(), typed.borderColor]).toEqual(['FF0000', undefined])
  })

  it('an empty decorative textbox still contributes no footer paragraphs', async () => {
    const emptyTextboxFooter =
      XML_DECL +
      `<w:ftr ${FTR_NS}><w:p><w:r><w:pict>` +
      '<v:shape id="s1" o:spt="202" type="#_x0000_t202" style="position:absolute;" filled="t" stroked="f">' +
      '<v:textbox><w:txbxContent><w:p/></w:txbxContent></v:textbox>' +
      '</v:shape></w:pict></w:r></w:p></w:ftr>'
    const parsed = await parseWithFooter(emptyTextboxFooter)
    expect(parsed.footerParas ?? []).toHaveLength(0)
  })
})
