// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 1: the paragraph text beside an anchored SmartArt
// (corpus DB007-Abstract, tdf143455_SmartArtPosition) must not be dropped.
import { describe, expect, it } from 'vitest'
import { parseDocx } from '../src/index'
import { buildDocx, CHART_PART_XML, CHART_RELS } from './helpers/build-docx'

const DGM_NS = 'http://schemas.openxmlformats.org/drawingml/2006/diagram'

const DATA_XML =
  `<dgm:dataModel xmlns:dgm="${DGM_NS}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
  '<dgm:ptLst><dgm:pt modelId="{1}"><dgm:t><a:bodyPr/><a:p><a:r><a:t>Nunc</a:t></a:r></a:p></dgm:t></dgm:pt></dgm:ptLst>' +
  '</dgm:dataModel>'

const DRAWING_XML =
  '<dsp:drawing xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><dsp:spTree>' +
  '<dsp:sp modelId="{1}"><dsp:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="476250"/></a:xfrm>' +
  '<a:prstGeom prst="rect"/><a:solidFill><a:srgbClr val="808080"/></a:solidFill></dsp:spPr>' +
  '<dsp:txBody><a:bodyPr/><a:p><a:r><a:t>Nunc</a:t></a:r></a:p></dsp:txBody></dsp:sp>' +
  '</dsp:spTree></dsp:drawing>'

const BODY_TEXT = 'Lorem ipsum dolor sit amet, consectetuer adipiscing elit.'

function anchoredDiagram(wrap: string, x = 3657600, y = 55245): string {
  return (
    '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ' +
    'relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/>' +
    `<wp:positionH relativeFrom="column"><wp:posOffset>${x}</wp:posOffset></wp:positionH>` +
    `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${y}</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="2080895" cy="1125855"/>${wrap}<wp:docPr id="1" name="Diagram 1"/>` +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram">' +
    `<dgm:relIds xmlns:dgm="${DGM_NS}" r:dm="rId40" r:lo="rId41" r:qs="rId42" r:cs="rId43"/>` +
    '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>'
  )
}

async function parse(paragraph: string) {
  const doc = await parseDocx(
    await buildDocx({
      bodyXml: paragraph,
      extraRels:
        '<Relationship Id="rId40" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData" Target="diagrams/data1.xml"/>',
      extraParts: [
        {
          path: 'word/diagrams/data1.xml',
          xml: DATA_XML,
          contentType: 'application/vnd.openxmlformats-officedocument.drawingml.diagramData+xml',
        },
        {
          path: 'word/diagrams/drawing1.xml',
          xml: DRAWING_XML,
          contentType: 'application/vnd.ms-office.drawingml.diagramDrawing+xml',
        },
      ],
    }),
  )
  return doc.blocks[0]
}

describe('docs-word-fidelity: text beside an anchored SmartArt', () => {
  it('an anchored SmartArt keeps the paragraph text as stray runs', async () => {
    // DB007-Abstract: wrapSquare on the column's right; the text flows on its left
    const block = await parse(
      `<w:p><w:pPr><w:ind w:left="720"/></w:pPr>${anchoredDiagram('<wp:wrapSquare wrapText="bothSides"/>')}` +
        `<w:r><w:t>${BODY_TEXT}</w:t></w:r></w:p>`,
    )
    expect(block.label).toBe('SmartArt')
    expect(block.strayRuns?.map((r) => r.text).join('')).toBe(BODY_TEXT)
    expect(block.strayIndent).toMatchObject({ leftTwips: 720 })
    expect(block.previewText).toContain(BODY_TEXT)
    expect(block.diagramDisplay?.floating).toBeUndefined()
    expect(block.diagramDisplay).toMatchObject({
      offsetXEmu: 3657600,
      offsetYEmu: 55245,
      wrapSide: 'right',
    })
  })

  it('an anchored SmartArt alone in its paragraph floats at its anchor offset', async () => {
    // tdf143455: wrapNone over the text; the text stays in the flow under it
    const block = await parse(
      `<w:p>${anchoredDiagram('<wp:wrapNone/>', 1028700, 571500)}<w:r><w:t>${BODY_TEXT}</w:t></w:r></w:p>`,
    )
    expect(block.strayRuns?.map((r) => r.text).join('')).toBe(BODY_TEXT)
    expect(block.diagramDisplay).toMatchObject({
      floating: true,
      offsetXEmu: 1028700,
      offsetYEmu: 571500,
    })
    expect(block.diagramDisplay?.wrapSide).toBeUndefined()
  })

  it('a SmartArt without text beside it renders as before', async () => {
    const block = await parse(`<w:p>${anchoredDiagram('<wp:wrapNone/>')}</w:p>`)
    expect(block.strayRuns).toBeUndefined()
    expect(block.previewText).toBe('Nunc')
    expect(block.diagramDisplay?.floating).toBeUndefined()
  })
})

async function parseChart(paragraph: string) {
  const doc = await parseDocx(
    await buildDocx({
      bodyXml: paragraph,
      extraRels: CHART_RELS,
      extraParts: [
        {
          path: 'word/charts/chart1.xml',
          xml: CHART_PART_XML,
          contentType: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
        },
      ],
    }),
  )
  return doc.blocks[0]
}

function chartDrawing(placement: string): string {
  return (
    `<w:r><w:drawing>${placement}<wp:docPr id="2" name="Chart 2"/>` +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">' +
    '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId30"/>' +
    `</a:graphicData></a:graphic>${placement.startsWith('<wp:anchor') ? '</wp:anchor>' : '</wp:inline>'}</w:drawing></w:r>`
  )
}

describe('docs-word-fidelity: anchored and inline charts', () => {
  it('an anchored chart keeps the paragraph text and floats at its anchor offset', async () => {
    // tdf170215_nullDate: wrapTight chart 2.5 in from the column edge, text in the same paragraph
    const anchor =
      '<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251659264" ' +
      'behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>' +
      '<wp:positionH relativeFrom="column"><wp:posOffset>2415540</wp:posOffset></wp:positionH>' +
      '<wp:positionV relativeFrom="paragraph"><wp:posOffset>1487170</wp:posOffset></wp:positionV>' +
      '<wp:extent cx="3053840" cy="2346960"/><wp:wrapTight wrapText="bothSides"/>'
    const block = await parseChart(
      `<w:p>${chartDrawing(anchor)}<w:r><w:t>Axis title using: Rotate text 270 deg</w:t></w:r></w:p>`,
    )
    expect(block.label).toBe('Chart')
    expect(block.fieldDisplay).toBeUndefined()
    expect(block.strayRuns?.map((r) => r.text).join('')).toBe(
      'Axis title using: Rotate text 270 deg',
    )
    expect(block.chartDisplay).toMatchObject({
      offsetXEmu: 2415540,
      offsetYEmu: 1487170,
      wrapSide: 'right',
    })
  })

  it('a chart-space fill and title colour are read', async () => {
    // CU008-Chart-Cached-Data-08: dk1 at 75 % + 25 % under a white title
    const part = CHART_PART_XML.replace(
      '<a:p><a:r><a:t>销售</a:t>',
      '<a:p><a:pPr><a:defRPr sz="1400"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:defRPr></a:pPr><a:r><a:t>销售</a:t>',
    ).replace(
      '</c:chart>',
      '</c:chart><c:spPr><a:solidFill><a:srgbClr val="000000"><a:lumMod val="75000"/><a:lumOff val="25000"/></a:srgbClr></a:solidFill></c:spPr>',
    )
    const doc = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p>${chartDrawing('<wp:inline><wp:extent cx="3368205" cy="2441050"/>')}</w:p>`,
        extraRels: CHART_RELS,
        extraParts: [
          {
            path: 'word/charts/chart1.xml',
            xml: part,
            contentType: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
          },
        ],
      }),
    )
    expect(doc.blocks[0].chartDisplay).toMatchObject({ frameFill: '404040', titleColor: 'FFFFFF' })
  })

  it('an inline chart follows its paragraph alignment', async () => {
    // chart-Pie: an inline chart in a left-aligned paragraph is not centred
    const inline = '<wp:inline><wp:extent cx="3368205" cy="2441050"/>'
    const left = await parseChart(`<w:p>${chartDrawing(inline)}</w:p>`)
    expect(left.imageAlign).toBeUndefined()
    const centred = await parseChart(
      `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${chartDrawing(inline)}</w:p>`,
    )
    expect(centred.imageAlign).toBe('center')
  })
})
