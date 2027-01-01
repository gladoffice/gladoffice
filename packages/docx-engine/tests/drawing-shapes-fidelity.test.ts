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

it('a shape in a line of text is drawn there from its VML twin, and keeps its XML', async () => {
  // 128197_compat15: a rule of 468 by 2 pt between two parts of a sentence
  const shape = (docPr: string) =>
    '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:inline>' +
    `<wp:extent cx="5943600" cy="25400"/><wp:docPr id="7" name="Rectangle 7"${docPr}/>` +
    `<a:graphic><a:graphicData uri="${WPS_URI}"><wps:wsp><wps:cNvSpPr/><wps:spPr>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:bodyPr/></wps:wsp>' +
    '</a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice><mc:Fallback><w:pict>' +
    '<v:rect style="width:468pt;height:2pt" fillcolor="#0d0d0d" stroked="f"/>' +
    '</w:pict></mc:Fallback></mc:AlternateContent></w:r>'
  const runsOf = async (docPr = '') => {
    const bodyXml = `<w:p><w:r><w:t>before</w:t></w:r>${shape(docPr)}<w:r><w:t>after</w:t></w:r></w:p>`
    return (await parseDocx(await buildDocx({ bodyXml }))).blocks[0].runs!
  }
  const runs = await runsOf()
  expect(runs.map((r) => r.text)).toEqual(['before', '', 'after'])
  expect(runs[1].image).toMatchObject({ widthPx: 624, heightPx: 3 })
  expect(decodeURIComponent(runs[1].image!.dataUrl)).toContain('fill="#0d0d0d"')
  expect(runs[1].image!.xml).toMatch(/^<mc:AlternateContent>.*<w:pict>.*<\/mc:AlternateContent>$/)
  expect((await runsOf(' hidden="1"')).find((r) => r.image)?.image?.dataUrl).toBe('')
})

it('words beside a VML shape that draws nothing stay a paragraph of their own kind', async () => {
  // fdo80997: an empty text box without line or fill in a list item
  const picts = [
    '<v:shape style="position:absolute;width:100pt;height:20pt" fillcolor="none" stroked="f">' +
      '<v:textbox><w:txbxContent><w:p/></w:txbxContent></v:textbox></v:shape>',
    '<v:polyline style="position:absolute" points="76pt,77pt,143pt,94pt,229pt,40pt"/>',
  ]
  for (const pict of picts) {
    const bodyXml = `<w:p><w:r><w:t>words</w:t></w:r><w:r><w:pict>${pict}</w:pict></w:r></w:p>`
    const block = (await parseDocx(await buildDocx({ bodyXml }))).blocks[0]
    expect(block.type).toBe('paragraph')
    expect(block.runs!.map((r) => r.text)).toEqual(['words', ''])
    expect(block.runs![1].image).toEqual({ dataUrl: '', xml: `<w:pict>${pict}</w:pict>` })
  }
})

it('a floating VML line is drawn from its run, with words beside it or alone', async () => {
  const line = (style: string, points: string, more = '') =>
    `<w:pict><v:line style="position:absolute;${style}" ${points}${more}/></w:pict>`
  const read = async (pict: string, words: string) => {
    const bodyXml = `<w:p><w:r>${pict}</w:r>${words}</w:p>`
    return (await parseDocx(await buildDocx({ bodyXml }))).blocks[0]
  }
  const page = 'mso-position-horizontal-relative:page;mso-position-vertical-relative:page'
  // cartier-plan: a rule at a place of the page, over a note
  const rule = line(page, 'from="72pt,590.25pt" to="432pt,590.25pt"', ' strokeweight="1.5pt"')
  for (const words of ['<w:r><w:t>note</w:t></w:r>', '']) {
    const block = await read(rule, words)
    expect(block.type).toBe('paragraph')
    expect(block.runs![0].image).toMatchObject({
      ...{ xml: rule, wrap: 'front', relH: 'page', relV: 'page', widthPx: 482, heightPx: 2 },
      ...{ offsetXEmu: 95 * 9525, offsetYEmu: 786 * 9525 },
    })
  }
  const path = async (style: string) => {
    const pict = line(style, 'from="0,0" to="30pt,60pt"', ' strokeweight=".75pt"')
    const { runs } = await read(pict, '')
    return / d="([^"]+)"/.exec(decodeURIComponent(runs![0].image!.dataUrl))?.[1]
  }
  expect(await path('z-index:1')).toBe('M0.5 0.5L40.5 80.5')
  expect(await path('flip:x;z-index:1')).toBe('M40.5 0.5L0.5 80.5')

  // fdo67737: a straight connector, its arrowhead at the end that the flip moves to the left
  const connector =
    '<w:pict><v:shape type="#_x0000_t32" style="position:absolute;margin-left:6pt;margin-top:3pt;' +
    'width:60pt;height:0;flip:x;z-index:1"><v:stroke endarrow="block"/></v:shape></w:pict>'
  const { type, runs } = await read(connector, '<w:r><w:t>words</w:t></w:r>')
  expect(type).toBe('paragraph')
  expect(runs![0].image).toMatchObject({ widthPx: 87, heightPx: 7, offsetXEmu: 42863 })
  const svg = decodeURIComponent(runs![0].image!.dataUrl)
  expect(svg).toContain('<path d="M83.5 3.5L9.1 3.5"')
  expect(svg.match(/translate\(3\.5 3\.5\)rotate\(180\)/g)).toHaveLength(1)
})

it('a floating VML line in a table cell is drawn over the cell and takes no room', async () => {
  const cell = async (more: string) => {
    const line = `<w:pict><v:line style="position:absolute${more}" from="0,30pt" to="90pt,30pt"/></w:pict>`
    const bodyXml =
      '<w:tbl><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc>' +
      `<w:p><w:r>${line}</w:r><w:r><w:t>words</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`
    return (await parseDocx(await buildDocx({ bodyXml }))).blocks[0].table!.rows[0][0]
  }
  const { anchoredBoxes, paras } = await cell('')
  expect(paras).toEqual(['words'])
  expect(anchoredBoxes).toMatchObject([
    { widthPx: 121, heightPx: 1, offsetYEmu: 376238, floating: true, noWrap: true },
  ])
  // a place on the page: the cell cannot reach it
  expect((await cell(';mso-position-vertical-relative:page')).anchoredBoxes).toBeUndefined()
})

it('a VML group without text is drawn shape by shape, at its place on the page', async () => {
  // Rec2017_011: a cover of pictures, bands and lines placed from the page's corner
  const group =
    '<v:group style="position:absolute;margin-left:0;margin-top:0;width:300pt;height:150pt;' +
    'mso-position-horizontal-relative:page;mso-position-vertical-relative:page"' +
    ' coordorigin="0,0" coordsize="600,300">' +
    '<v:shape style="position:absolute;left:0;top:0;width:200;height:100"><v:imagedata r:id="rId10"/></v:shape>' +
    '<v:rect style="position:absolute;left:200;top:0;width:400;height:100" fillcolor="#00718b" stroked="f"/>' +
    '<v:line style="position:absolute" from="0,300" to="600,300" strokeweight=".75pt"/></v:group>'
  const bodyXml = `<w:p><w:r><w:pict>${group}</w:pict></w:r></w:p>`
  const block = (await parseDocx(await buildDocx({ bodyXml, withImage: true }))).blocks[0]
  const margin = 96 * 9525
  expect(block.textboxes).toMatchObject([
    { widthPx: 133, heightPx: 67, offsetXEmu: -margin, offsetYEmu: -margin },
    { widthPx: 267, heightPx: 67, fill: '00718b' },
    { widthPx: 401, heightPx: 1, offsetYEmu: Math.round(199.5 * 9525) - margin },
  ])
  expect(block.textboxes![0].fillImageDataUrl).toMatch(/^data:image/)
  expect(block.textboxes!.map((b) => b.pageRelVFrom)).toEqual(['page', 'page', 'page'])
})

it('a VML group beside words, or with a space in its style, is drawn whole at its place', async () => {
  const pict =
    '<w:pict><v:group style="position: absolute;margin-left:1in;margin-top:2in;width:300pt;height:150pt"' +
    ' coordorigin="0,0" coordsize="600,300">' +
    '<v:rect style="position:absolute;left:0;top:0;width:200;height:100" fillcolor="#00718b"/>' +
    '<v:shape style="position:absolute;left:200;top:0;width:200;height:100"><v:imagedata r:id="rId10"/></v:shape>' +
    '</v:group></w:pict>'
  for (const words of ['', '<w:r><w:t>words</w:t></w:r>']) {
    const bodyXml = `<w:p><w:r>${pict}</w:r>${words}</w:p>`
    const block = (await parseDocx(await buildDocx({ bodyXml, withImage: true }))).blocks[0]
    const [band, photo, ...more] = block.textboxes ?? []
    expect(band).toMatchObject({ fill: '00718b', offsetXEmu: 914400, offsetYEmu: 1828800 })
    expect(photo!.fillImageDataUrl).toMatch(/^data:image/)
    expect(more.map((box) => box.paras[0]!.runs[0]!.text)).toEqual(words ? ['words'] : [])
  }
})

it('a picture in the line beside a floating VML connector is shown', async () => {
  const connector =
    '<w:pict><v:shape type="#_x0000_t32" style="position:absolute;width:60pt;height:0"/></w:pict>'
  const picture =
    '<w:drawing><wp:inline><wp:extent cx="95250" cy="95250"/><a:graphic><a:graphicData>' +
    '<pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic>' +
    '</a:graphicData></a:graphic></wp:inline></w:drawing>'
  const bodyXml = `<w:p><w:r>${connector}</w:r><w:r>${picture}</w:r></w:p>`
  const { runs } = (await parseDocx(await buildDocx({ bodyXml, withImage: true }))).blocks[0]
  expect(runs!.map((run) => run.image?.dataUrl.slice(0, 10))).toEqual(['data:image', 'data:image'])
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
    // Word's plain Square wrap: the Wrap Text control shows no side for it
    expect(box!.wrapCentered).toBe(true)
  })
})

describe('shape fills', () => {
  const boxOf = async (shape: string) => {
    const doc = await parseDocx(await buildDocx({ bodyXml: `<w:p>${shape}</w:p>` }))
    return doc.blocks[0].textboxes?.[0]
  }
  const solid = '<a:solidFill><a:srgbClr val="FFCC00"/></a:solidFill>'

  it('a linear gradient is read with its stops, its angle and the one colour it stands for', async () => {
    const box = await boxOf(
      anchoredShape({ text: 'box' }).replace(
        solid,
        '<a:gradFill><a:gsLst><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs>' +
          '<a:gs pos="0"><a:srgbClr val="FF0000"><a:alpha val="50000"/></a:srgbClr></a:gs></a:gsLst>' +
          '<a:lin ang="5400000" scaled="1"/></a:gradFill>',
      ),
    )
    expect(box?.fill).toMatch(/^[0-9A-F]{6}$/i)
    expect(box?.gradient).toEqual({
      of: box!.fill,
      angle: 90,
      scaled: true,
      stops: [
        { at: 0, hex: 'FF0000', alpha: 0.5 },
        { at: 1, hex: '0000FF' },
      ],
    })
    const path = await boxOf(
      anchoredShape({ text: 'box' }).replace(
        solid,
        '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs>' +
          '<a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst>' +
          '<a:path path="circle"/></a:gradFill>',
      ),
    )
    expect(path?.fill).toBeDefined()
    expect(path?.gradient).toBeUndefined()
  })

  it('a VML gradient has the colours between its two, and a VML fill its opacity', async () => {
    const vml = (fill: string) =>
      '<w:r><w:pict><v:rect style="position:absolute;width:100pt;height:50pt" fillcolor="#ff0000">' +
      `${fill}<v:textbox><w:txbxContent><w:p><w:r><w:t>box</w:t></w:r></w:p></w:txbxContent>` +
      '</v:textbox></v:rect></w:pict></w:r>'
    const plain = await boxOf(vml('<v:fill color2="#0000ff" angle="-90" type="gradient"/>'))
    expect(plain?.fill?.toLowerCase()).toBe('ff0000')
    expect(plain?.gradient?.stops.map((s) => s.hex.toLowerCase()).sort()).toEqual([
      '0000ff',
      'ff0000',
    ])
    const three = await boxOf(
      vml('<v:fill color2="#0000ff" colors="0 red;16384f #00ff00;1 blue" type="gradient"/>'),
    )
    const stops = three!.gradient!.stops
    const first = stops.find((s) => s.hex.toLowerCase() === 'ff0000')!
    const green = stops.find((s) => s.hex.toLowerCase() === '00ff00')!
    expect(Math.abs(green.at - first.at)).toBeCloseTo(0.25)
    expect(stops.map((s) => s.at)).toEqual(stops.map((s) => s.at).sort((a, b) => a - b))
    expect((await boxOf(vml('<v:fill opacity="32768f"/>')))?.fillAlpha).toBe(0.5)
  })

  it("a shape in the theme's styles has the theme's gradient in its own colour, and its shadow", async () => {
    const stop = (pos: number, shade: number) =>
      `<a:gs pos="${pos}"><a:schemeClr val="phClr"><a:shade val="${shade}"/></a:schemeClr></a:gs>`
    const theme =
      '<a:theme name="T"><a:themeElements><a:clrScheme name="T"><a:accent2><a:srgbClr val="C86432"/>' +
      '</a:accent2></a:clrScheme><a:fmtScheme name="T"><a:fillStyleLst><a:solidFill>' +
      '<a:schemeClr val="phClr"/></a:solidFill><a:gradFill><a:gsLst>' +
      `${stop(0, 50000)}${stop(100000, 100000)}</a:gsLst><a:lin ang="5400000"/></a:gradFill>` +
      '</a:fillStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle>' +
      '<a:effectStyle><a:effectLst><a:outerShdw dist="95250" dir="5400000"><a:srgbClr val="000000"/>' +
      '</a:outerShdw></a:effectLst></a:effectStyle></a:effectStyleLst></a:fmtScheme></a:themeElements></a:theme>'
    const styled = async (fill: number, effect: number, own = '') => {
      const ref = (name: string, idx: number) =>
        `<a:${name} idx="${idx}"><a:schemeClr val="accent2"/></a:${name}>`
      const shape = anchoredShape({ text: 'box' })
        .replace(solid, own)
        .replace(
          '</wps:spPr>',
          `</wps:spPr><wps:style>${ref('fillRef', fill)}${ref('effectRef', effect)}</wps:style>`,
        )
      const contentType = 'application/vnd.openxmlformats-officedocument.theme+xml'
      const extraParts = [{ path: 'word/theme/theme1.xml', xml: theme, contentType }]
      const doc = await parseDocx(await buildDocx({ bodyXml: `<w:p>${shape}</w:p>`, extraParts }))
      return doc.blocks[0].textboxes![0]
    }
    const blended = await styled(2, 2)
    expect(blended.gradient).toMatchObject({
      of: blended.fill,
      angle: 90,
      stops: [{ hex: '643219' }, { hex: 'C86432' }],
    })
    expect(blended.shadow).toMatchObject({ yPx: 10, hex: '000000' })
    const plain = await styled(1, 1)
    expect([plain.fill, plain.gradient, plain.shadow]).toEqual(['C86432', undefined, undefined])
    // the shape's own fill goes before the style's
    expect((await styled(2, 0, solid)).gradient).toBeUndefined()
  })

  it('a shadow is read with its offset, blur and colour, and a slanted one is left out', async () => {
    const effects = (attrs: string) =>
      anchoredShape({ text: 'box' }).replace(
        '</wps:spPr>',
        `<a:effectLst><a:outerShdw blurRad="19050" dist="95250" ${attrs}><a:srgbClr val="808080">` +
          '<a:alpha val="40000"/></a:srgbClr></a:outerShdw></a:effectLst></wps:spPr>',
      )
    const shadow = (await boxOf(effects('dir="5400000"')))?.shadow
    expect(shadow?.xPx).toBeCloseTo(0)
    expect(shadow).toMatchObject({ yPx: 10, blurPx: 2, hex: '808080', alpha: 0.4 })
    expect((await boxOf(effects('sy="23000" kx="-1200000"')))?.shadow).toBeUndefined()
    // a glow is one that falls nowhere
    const glow = effects('').replace(/outerShdw[^>]*/g, (m) =>
      m.includes('dist') ? 'glow rad="95250"' : 'glow',
    )
    expect((await boxOf(glow))?.shadow).toMatchObject({ xPx: 0, blurPx: 10, glow: true })
    const vml = (fill: string) =>
      '<w:r><w:pict><v:rect style="position:absolute;width:100pt;height:50pt" fillcolor="red">' +
      `${fill}<v:textbox><w:txbxContent><w:p><w:r><w:t>box</w:t></w:r></w:p></w:txbxContent>` +
      '</v:textbox></v:rect></w:pict></w:r>'
    expect((await boxOf(vml('<v:shadow on="t" opacity=".5" offset="6pt,3pt"/>')))?.shadow).toEqual({
      xPx: 8,
      yPx: 4,
      blurPx: 0,
      hex: '808080',
      alpha: 0.5,
    })
    expect((await boxOf(vml('<v:shadow color="red"/>')))?.shadow).toBeUndefined()
  })

  it('a preset shape keeps its own adjustments', async () => {
    const box = await boxOf(
      anchoredShape({ text: 'box' }).replace(
        '<a:prstGeom prst="rect"><a:avLst/>',
        '<a:prstGeom prst="homePlate"><a:avLst><a:gd name="adj" fmla="val 20000"/></a:avLst>',
      ),
    )
    expect(box?.adjust).toEqual({ adj: 20000 })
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
    expect(box?.borderWidthPx).toBeCloseTo(13.33, 1)
    expect(box?.lineDash).toBe('lgDash')
    // the 1px box grows to hold the stroke, centred on the line, drawn level
    expect(box?.heightPx).toBe(16)
    expect(box?.lineDiag).toBeUndefined()
    expect(box?.offsetYEmu).toBe(-Math.round(7.5 * 9525))
  })
})

it('a layoutInCell shape is placed and aligned in its cell, another one on the page', async () => {
  const boxIn = async (h: string, v: string, layoutInCell = '1') => {
    const shape = anchoredShape({ cx: 952500, cy: 476250 })
      .replace(
        /<wp:positionH[\s\S]*?<\/wp:positionH>/,
        `<wp:positionH relativeFrom="page">${h}</wp:positionH>`,
      )
      .replace(
        /<wp:positionV[\s\S]*?<\/wp:positionV>/,
        `<wp:positionV relativeFrom="page">${v}</wp:positionV>`,
      )
      .replace(/layoutInCell="\d"/, `layoutInCell="${layoutInCell}"`)
    const doc = await parseDocx(
      await buildDocx({
        bodyXml: `<w:tbl><w:tblGrid><w:gridCol w:w="5000"/></w:tblGrid><w:tr><w:tc><w:p>${shape}</w:p></w:tc></w:tr></w:tbl><w:p/>`,
      }),
    )
    return doc.blocks[0].table!.rows[0][0].anchoredBoxes![0]
  }
  const offset = '<wp:posOffset>95250</wp:posOffset>'
  const placed = await boxIn(offset, offset)
  expect(placed).toMatchObject({ offsetXEmu: 95250, offsetYEmu: 95250 })
  expect(placed.pageRelX ?? placed.pageRelV).toBeUndefined()
  expect((await boxIn('<wp:align>center</wp:align>', offset)).cellAlign).toBe('center')
  const onPage = await boxIn(offset, offset, '0')
  expect(onPage).toMatchObject({ pageRelX: true, pageRelV: true })
})

it('a connector keeps its bends, its flips and the ends its arrows stand at', async () => {
  const shape = anchoredShape({
    cx: 1714501,
    cy: 90488,
    ln: '<a:ln><a:tailEnd type="triangle"/></a:ln>',
  })
    .replace(
      /<a:prstGeom prst="rect">[\s\S]*?<\/a:prstGeom>/,
      '<a:prstGeom prst="bentConnector5"><a:avLst><a:gd name="adj1" fmla="val -13333"/>' +
        '<a:gd name="adj2" fmla="val 352630"/></a:avLst></a:prstGeom>',
    )
    .replace('<a:xfrm>', '<a:xfrm rot="10800000" flipH="1">')
  const doc = await parseDocx(await buildDocx({ bodyXml: `<w:p>${shape}</w:p>` }))
  const box = doc.blocks[0].textboxes?.[0]
  expect(box?.connector).toEqual({
    prst: 'bentConnector5',
    adjust: { adj1: -13333, adj2: 352630 },
    tail: true,
  })
  expect(box).toMatchObject({ prst: 'lineBent', rotDeg: 180, flipH: true })
})

const WPC_URI = 'http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas'
const lineWsp = (x: number, y: number, cx: number, cy: number, xfrmAttrs = ''): string =>
  `<wps:wsp><wps:cNvCnPr/><wps:spPr><a:xfrm${xfrmAttrs}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
  '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>' +
  '<a:ln w="19050"><a:solidFill><a:srgbClr val="4F81BD"/></a:solidFill></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>'

describe('groups and canvases', () => {
  it('a vertical line in a group is a band around its stroke at its place', async () => {
    // tdf118693: zero-width connectors in a wpg group were boxes 0px wide
    const group =
      '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="2" ' +
      'behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>' +
      '<wp:positionH relativeFrom="column"><wp:posOffset>952500</wp:posOffset></wp:positionH>' +
      '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
      '<wp:extent cx="952500" cy="952500"/><wp:wrapNone/><wp:docPr id="9" name="Group 9"/>' +
      '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup">' +
      '<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/>' +
      '<a:chOff x="0" y="0"/><a:chExt cx="952500" cy="952500"/></a:xfrm></wpg:grpSpPr>' +
      lineWsp(476250, 0, 0, 952500) + // 100px tall at x 50px
      '</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>'
    const doc = await parseDocx(await buildDocx({ bodyXml: `<w:p>${group}</w:p>` }))
    const box = doc.blocks[0].textboxes?.find((b) => b.prst === 'line')
    expect(box).toBeDefined()
    expect(box!.lineVert).toBe(true)
    expect(box!.widthPx).toBe(12)
    expect(box!.heightPx).toBe(100)
    expect(box!.lineDiag).toBeUndefined()
    // the stroke's own place: x 100 + 50, y 0 (px)
    expect(box!.offsetXEmu).toBe(150 * 9525)
    expect(box!.offsetYEmu ?? 0).toBe(0)
  })

  it('canvas children sit at their own offsets over the canvas background', async () => {
    // WPC_CurvedConnector2: children were stacked at the canvas origin, background missing
    const canvas =
      '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="2" ' +
      'behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>' +
      '<wp:positionH relativeFrom="column"><wp:posOffset>95250</wp:posOffset></wp:positionH>' +
      '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
      '<wp:extent cx="1905000" cy="952500"/><wp:wrapNone/><wp:docPr id="5" name="Canvas 5"/>' +
      `<a:graphic><a:graphicData uri="${WPC_URI}"><wpc:wpc>` +
      '<wpc:bg><a:solidFill><a:srgbClr val="EEECE1"/></a:solidFill></wpc:bg><wpc:whole/>' +
      '<wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="952500" y="476250"/><a:ext cx="476250" cy="285750"/></a:xfrm>' +
      '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></wps:spPr>' +
      '<wps:bodyPr/></wps:wsp></wpc:wpc></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>'
    const doc = await parseDocx(await buildDocx({ bodyXml: `<w:p>${canvas}</w:p>` }))
    const boxes = doc.blocks[0].textboxes ?? []
    expect(boxes).toHaveLength(2)
    expect(boxes[0]).toMatchObject({ fill: 'EEECE1', widthPx: 200, heightPx: 100 })
    expect(boxes[0].offsetXEmu).toBe(95250)
    expect(boxes[1]).toMatchObject({ fill: 'FF0000', prst: 'ellipse', widthPx: 50, heightPx: 30 })
    expect(boxes[1].offsetXEmu).toBe(95250 + 952500)
    expect(boxes[1].offsetYEmu).toBe(476250)
  })

  it('an inline canvas draws its picture at the picture own size and offset', async () => {
    // fdo65833: a 6 x 3.5 in canvas holding a 2 x 1.1 in picture
    const canvas =
      '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="5486400" cy="3200400"/>' +
      `<wp:docPr id="1" name="Canvas 1"/><a:graphic><a:graphicData uri="${WPC_URI}"><wpc:wpc><wpc:bg/><wpc:whole/>` +
      '<pic:pic><pic:nvPicPr><pic:cNvPr id="2" name="Picture 2"/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="rId10"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="1828800" y="1100554"/><a:ext cx="1828800" cy="999291"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
      '</wpc:wpc></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
    const doc = await parseDocx(
      await buildDocx({ bodyXml: `<w:p>${canvas}</w:p>`, withImage: true }),
    )
    const block = doc.blocks[0]
    expect(block.type).not.toBe('image')
    const photos = (block.textboxes ?? []).filter((b) => b.fillImageDataUrl)
    expect(photos).toHaveLength(1)
    expect(photos[0]).toMatchObject({ widthPx: 192, offsetXEmu: 1828800, offsetYEmu: 1100554 })
    expect(photos[0].heightPx).toBeCloseTo(104.91, 1)
    // the canvas keeps its flow height
    expect(photos[0].inlineExtentPx).toBe(336)
  })
})

describe('drawings anchored in table cells', () => {
  it('a layoutInCell picture measures its margin-relative offset from the cell', async () => {
    // tdf160077_layoutInCell: the picture was placed from the page margin, above the table
    const pic = (layoutInCell: string) =>
      '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ' +
      `relativeHeight="2" behindDoc="1" locked="0" layoutInCell="${layoutInCell}" allowOverlap="1">` +
      '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:posOffset>95250</wp:posOffset></wp:positionH>' +
      '<wp:positionV relativeFrom="margin"><wp:posOffset>-360045</wp:posOffset></wp:positionV>' +
      '<wp:extent cx="608400" cy="608400"/><wp:wrapNone/><wp:docPr id="1" name="Picture 1"/>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic>' +
      '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>'
    const table = (layoutInCell: string) =>
      '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>' +
      `<w:tr><w:tc><w:p><w:r><w:t>Some text</w:t></w:r>${pic(layoutInCell)}</w:p></w:tc></w:tr></w:tbl>`
    const doc = await parseDocx(
      await buildDocx({ bodyXml: table('1') + '<w:p/>' + table('0'), withImage: true }),
    )
    const imageOf = (b: number) =>
      doc.blocks[b].table?.rows[0]?.[0]?.richParas?.[0]?.runs.find((r) => r.image)?.image
    const inCell = imageOf(0)
    expect(inCell?.offsetYEmu).toBe(-360045)
    expect(inCell?.relV).toBeUndefined()
    expect(inCell?.relH).toBeUndefined()
    // layoutInCell="0" keeps the page frame
    expect(imageOf(2)?.relV).toBe('margin')
  })
})

describe('group child sizes', () => {
  it('children of a group with tiny child units keep their mapped size', async () => {
    // fdo69616: a 7.3in group whose child space is 11015 x 6336 units
    const rect = (x: number, cx: number, text: string) =>
      `<wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="${x}" y="8712"/><a:ext cx="${cx}" cy="6336"/></a:xfrm>` +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></wps:spPr>' +
      `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`
    const group =
      '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="2" ' +
      'behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>' +
      '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
      '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
      '<wp:extent cx="6994525" cy="4023360"/><wp:wrapNone/><wp:docPr id="20" name="Group 7"/>' +
      '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup">' +
      '<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="6994525" cy="4023360"/>' +
      '<a:chOff x="613" y="8712"/><a:chExt cx="11015" cy="6336"/></a:xfrm></wpg:grpSpPr>' +
      rect(4897, 6731, 'right') +
      rect(613, 4283, 'left') +
      '</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>'
    const doc = await parseDocx(await buildDocx({ bodyXml: `<w:p>${group}</w:p>` }))
    const boxes = doc.blocks[0].textboxes ?? []
    const sx = 6994525 / 11015
    expect(boxes[0]?.widthPx).toBe(Math.round((6731 * sx) / 9525)) // 449
    expect(boxes[1]?.widthPx).toBe(Math.round((4283 * sx) / 9525)) // 286
    expect(boxes[0]?.heightPx).toBe(422)
  })
})
