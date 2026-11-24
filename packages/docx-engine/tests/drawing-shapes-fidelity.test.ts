// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../src/parse'
import { buildDocx } from './helpers/build-docx'

/** docs/spec/docs-word-fidelity.md section 7: drawing shapes as Word draws them */

const WPS_URI = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'

/** an anchored wps rectangle (filled, outlined) with optional text and anchor extras */
export function anchoredShape(opts: {
  docPr?: string
  posH?: string
  posV?: string
  cx?: number
  cy?: number
  ln?: string
  text?: string
  anchorAttrs?: string
  extra?: string
}): string {
  const cx = opts.cx ?? 1828800
  const cy = opts.cy ?? 914400
  const txbx = opts.text
    ? `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${opts.text}</w:t></w:r></w:p></w:txbxContent></wps:txbx>`
    : ''
  return (
    '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ' +
    `relativeHeight="2" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"${opts.anchorAttrs ?? ''}>` +
    '<wp:simplePos x="0" y="0"/>' +
    (opts.posH ??
      '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>') +
    (opts.posV ??
      '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>') +
    `<wp:extent cx="${cx}" cy="${cy}"/>${opts.extra ?? ''}<wp:wrapNone/>` +
    `<wp:docPr id="1" name="Shape 1"${opts.docPr ?? ''}/>` +
    `<a:graphic><a:graphicData uri="${WPS_URI}"><wps:wsp><wps:cNvSpPr/>` +
    `<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
    '<a:solidFill><a:srgbClr val="FFCC00"/></a:solidFill>' +
    (opts.ln ?? '<a:ln><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln>') +
    `</wps:spPr>${txbx}<wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`
  )
}

describe('hidden drawings (wp:docPr hidden)', () => {
  it('a hidden anchored shape is not drawn', async () => {
    const shown = await parseDocx(
      await buildDocx({ bodyXml: `<w:p>${anchoredShape({ text: 'box' })}</w:p>` }),
    )
    expect(shown.blocks[0].textboxes?.length).toBe(1)
    const hidden = await parseDocx(
      await buildDocx({
        bodyXml:
          `<w:p>${anchoredShape({ docPr: ' hidden="1"', text: 'box' })}</w:p>` +
          `<w:p>${anchoredShape({ docPr: ' hidden="true"' })}<w:r><w:t>text</w:t></w:r></w:p>`,
      }),
    )
    for (const block of hidden.blocks.slice(0, 2)) {
      expect(block.textboxes ?? []).toHaveLength(0)
    }
    expect(hidden.blocks[1].runs?.map((r) => r.text).join('')).toBe('text')
  })

  it('a hidden inline picture is not drawn but is kept for save', async () => {
    const pic =
      '<w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/>' +
      '<wp:docPr id="7" name="Picture 7" hidden="1"/>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic>' +
      '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
    const doc = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p><w:r><w:t xml:space="preserve">before </w:t></w:r>${pic}<w:r><w:t>after</w:t></w:r></w:p>`,
        withImage: true,
      }),
    )
    const block = doc.blocks[0]
    expect(block.type).not.toBe('image')
    const runs = block.runs ?? []
    expect(runs.some((r) => r.image?.dataUrl)).toBe(false)
    // the drawing rides along unseen, so an edited paragraph saves it back
    expect(runs.some((r) => r.image?.xml.includes('hidden="1"'))).toBe(true)
  })
})

describe('wp:align on anchored text boxes', () => {
  it('a centred square-wrapped text box floats at the column centre', async () => {
    // WC037-Textbox-After1: positionH column + align center, wrapSquare, single column
    const shape = anchoredShape({
      text: 'In',
      cx: 2286000, // 240px
      posH: '<wp:positionH relativeFrom="column"><wp:align>center</wp:align></wp:positionH>',
    }).replace('<wp:wrapNone/>', '<wp:wrapSquare wrapText="bothSides"/>')
    const doc = await parseDocx(
      await buildDocx({ bodyXml: `<w:p><w:r><w:t>Out</w:t></w:r>${shape}</w:p>` }),
    )
    const box = doc.blocks[0].textboxes?.find((b) => b.paras[0]?.runs[0]?.text === 'In')
    expect(box).toBeDefined()
    // A4 with 1in margins: column 9026 twips = 601.73px; (601.73 - 240) / 2
    const colPx = (9026 * 635) / 9525
    expect(box!.wrapSide).toBe('right')
    expect(box!.wrapEdgePx).toBeCloseTo((colPx - 240) / 2, 1)
  })
})

describe('line width and dash', () => {
  it('a thick long-dashed connector keeps its width, dash and own colour', async () => {
    // fdo79256: a:ln w=127000 (10pt) + prstDash lgDash, schemeClr tx1 over lnRef accent1
    const shape = anchoredShape({
      cx: 4791075,
      cy: 9525,
      ln:
        '<a:ln w="127000"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill>' +
        '<a:prstDash val="lgDash"/></a:ln>',
    })
      .replace('<a:prstGeom prst="rect">', '<a:prstGeom prst="line">')
      .replace('<a:solidFill><a:srgbClr val="FFCC00"/></a:solidFill>', '')
      .replace('<a:xfrm>', '<a:xfrm flipV="1">')
      .replace(
        '<wps:bodyPr/>',
        '<wps:style><a:lnRef idx="1"><a:schemeClr val="accent1"/></a:lnRef></wps:style><wps:bodyPr/>',
      )
    const doc = await parseDocx(await buildDocx({ bodyXml: `<w:p>${shape}</w:p>` }))
    const box = doc.blocks[0].textboxes?.[0]
    expect(box?.prst).toBe('line')
    expect(box?.borderColor).toBe('000000')
    expect(box?.lineWidthPx).toBe(13.33)
    expect(box?.lineDash).toBe('lgDash')
    // the 1px box grows to hold the stroke, centred on the line, drawn level
    expect(box?.heightPx).toBe(16)
    expect(box?.lineDiag).toBeUndefined()
    expect(box?.offsetYEmu).toBe(-Math.round(7.5 * 9525))
  })
})
