// SPDX-License-Identifier: Apache-2.0
// Saving a changed group onto the original package keeps every child the user did not
// change (docs/spec/pptx-mapping.md, Saving onto the original).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { CanvasElement, GroupElement, TextElement } from '@gladoffice/artboard/model'
import { groupChildSlices } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { scaleRunSizes } from '../../artboard/src/text/runs'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const read = (path: string) => new Uint8Array(readFileSync(resolve(repo, path)))

const rel = (id: string, type: string, target: string) =>
  `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`
const xfrm = (tag: string, x: number, y: number, cx: number, cy: number) =>
  `<${tag}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></${tag}>`

/** The group's frame on the slide and its child coordinate space, which is twice as large:
 * the children are drawn at half their size. */
const GROUP =
  '<a:xfrm><a:off x="914400" y="1828800"/><a:ext cx="7315200" cy="2743200"/>' +
  '<a:chOff x="0" y="0"/><a:chExt cx="14630400" cy="5486400"/></a:xfrm>'

const SVG_PICTURE =
  '<p:pic><p:nvPicPr><p:cNvPr id="10" name="Graphic 10"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
  '<p:blipFill><a:blip r:embed="rId3"><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}">' +
  '<asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rId4"/>' +
  '</a:ext></a:extLst></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
  `<p:spPr>${xfrm('a:xfrm', 0, 0, 3657600, 3657600)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`

const OLE_OBJECT =
  '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="11" name="Worksheet 11"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
  xfrm('p:xfrm', 10972800, 0, 3657600, 3657600) +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">' +
  '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
  '<mc:Choice xmlns:v="urn:schemas-microsoft-com:vml" Requires="v"><p:oleObj spid="_x0000_s1026" name="Worksheet" r:id="rId5" imgW="914400" imgH="914400" progId="Excel.Sheet.12"><p:embed/></p:oleObj></mc:Choice>' +
  '<mc:Fallback><p:oleObj name="Worksheet" r:id="rId5" imgW="914400" imgH="914400" progId="Excel.Sheet.12"><p:embed/>' +
  '<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId3"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
  `<p:spPr>${xfrm('a:xfrm', 10972800, 0, 3657600, 3657600)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></mc:Fallback>` +
  '</mc:AlternateContent></a:graphicData></a:graphic></p:graphicFrame>'

const CAPTION =
  '<p:sp><p:nvSpPr><p:cNvPr id="12" name="TextBox 12"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
  `<p:spPr>${xfrm('a:xfrm', 0, 3657600, 3657600, 1828800)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
  '<p:txBody><a:bodyPr wrap="square" rtlCol="0"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2000"/><a:t>Caption</a:t></a:r></a:p></p:txBody></p:sp>'

/**
 * The chart deck with its chart moved into a group beside an SVG picture (with its PNG
 * fallback), an OLE object (with its preview) and a text box.
 */
function groupDeck(): Uint8Array {
  const zip = unzipSync(read('fixtures/generated/chart-deck.pptx'))
  const slide = 'ppt/slides/slide1.xml'
  const xml = strFromU8(zip[slide]!)
  const chart = /<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/
    .exec(xml)![0]
    .replace(/<p:xfrm>[\s\S]*?<\/p:xfrm>/, xfrm('p:xfrm', 3657600, 0, 7315200, 5486400))
  const group =
    '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="20" name="Group 20"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    `<p:grpSpPr>${GROUP}</p:grpSpPr>${SVG_PICTURE}${chart}${OLE_OBJECT}${CAPTION}</p:grpSp>`
  zip[slide] = strToU8(xml.replace(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/, group))
  const rels = 'ppt/slides/_rels/slide1.xml.rels'
  zip[rels] = strToU8(
    strFromU8(zip[rels]!).replace(
      '</Relationships>',
      rel('rId3', 'image', '../media/image1.png') +
        rel('rId4', 'image', '../media/image2.svg') +
        rel('rId5', 'oleObject', '../embeddings/oleObject1.bin') +
        '</Relationships>',
    ),
  )
  zip['ppt/media/image1.png'] = read('apps/web/public/icon-192.png')
  zip['ppt/media/image2.svg'] = strToU8(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#c00"/></svg>',
  )
  zip['ppt/embeddings/oleObject1.bin'] = strToU8('not really a workbook')
  const types = '[Content_Types].xml'
  zip[types] = strToU8(
    strFromU8(zip[types]!).replace(
      '<Default Extension="xml"',
      '<Default Extension="png" ContentType="image/png"/>' +
        '<Default Extension="svg" ContentType="image/svg+xml"/>' +
        '<Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.oleObject"/>' +
        '<Default Extension="xml"',
    ),
  )
  return zipSync(zip)
}

async function open(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  const group = doc.pages[0]!.elements.find((el) => el.type === 'group') as GroupElement
  return { doc, base, group }
}

const slideOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
/** the group's direct children, by shape id */
const childrenOf = (slide: string) => {
  const group = /<p:grpSp>[\s\S]*<\/p:grpSp>/.exec(slide)![0]
  return new Map(groupChildSlices(group).map((s) => [s.nvId, s.xml]))
}

/** resize a group as the editor does: its children scale with it, text sizes too */
function scaleGroup(group: GroupElement, f: number) {
  group.width *= f
  group.height *= f
  const scale = (c: CanvasElement) => {
    c.x *= f
    c.y *= f
    c.width *= f
    c.height *= f
    if (c.type === 'text') {
      c.fontSize = Math.max(2, c.fontSize * f)
      scaleRunSizes(c, f, 2)
    }
    if (c.type === 'group') c.children.forEach(scale)
  }
  group.children.forEach(scale)
}
/** replace a text element's text (and drop its runs, which would win otherwise) */
function setText(el: TextElement, text: string) {
  el.text = text
  delete el.paragraphs
}
const caption = (group: GroupElement) =>
  group.children.find((c) => c.type === 'text') as TextElement
/** the SVG picture, the chart and the OLE object, by shape id */
const OBJECTS = ['10', '3', '11']
const media = (bytes: Uint8Array) => {
  const zip = unzipSync(bytes)
  return Object.keys(zip)
    .filter((n) => /^ppt\/(media|charts|embeddings)\/./.test(n))
    .sort()
    .map((n) => [n, Buffer.from(zip[n]!).toString('base64')])
}

describe('a changed group saved onto the original pptx', () => {
  it('the group deck imports its SVG picture, chart, OLE object and text as group children', async () => {
    const bytes = groupDeck()
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const { group } = await open(bytes)
    expect(group.children.map((c: CanvasElement) => c.type)).toEqual([
      'image',
      'image',
      'image',
      'text',
    ])
  })

  it('a scaled group keeps its SVG picture, chart and OLE object, only its frame changes', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    scaleGroup(group, 1.5)
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const slide = slideOf(saved.bytes)
    const before = childrenOf(slideOf(original))
    const after = childrenOf(slide)
    for (const id of OBJECTS) expect(after.get(id), id).toBe(before.get(id))
    expect(slide).toContain(
      '<a:off x="914400" y="1828800"/><a:ext cx="10972800" cy="4114800"/>' +
        '<a:chOff x="0" y="0"/><a:chExt cx="14630400" cy="5486400"/>',
    )
    // the text is larger: only it is written again, in the group's child space
    expect(after.has('12')).toBe(false)
    const text = [...after.values()].find((xml) => xml.includes('Caption'))!
    expect(text).toContain('<a:off x="0" y="3657600"/>')
    expect(text).toContain('sz="3000"')
    expect(media(saved.bytes)).toEqual(media(original))
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it('changing one child of a group keeps the others, only that child is written again', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    setText(caption(group), 'Revenue by region')
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const slide = slideOf(saved.bytes)
    const before = childrenOf(slideOf(original))
    const after = childrenOf(slide)
    for (const id of OBJECTS) expect(after.get(id), id).toBe(before.get(id))
    expect(slide).toContain(`<p:grpSpPr>${GROUP}</p:grpSpPr>`)
    const text = [...after.values()].find((xml) => xml.includes('Revenue by region'))!
    expect(text).toContain('<a:off x="0" y="3657600"/>')
    expect(text).toContain('cx="3657600"')
    expect(after.has('12')).toBe(false)
    expect(media(saved.bytes)).toEqual(media(original))
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it('a child moved in its group keeps its object, only its frame changes', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    const svg = group.children[0]!
    svg.x += 20
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const before = childrenOf(slideOf(original))
    const after = childrenOf(slideOf(saved.bytes))
    // half size in the group: 20 px is 40 px of child space
    expect(after.get('10')).toBe(
      before.get('10')!.replace('<a:off x="0" y="0"/>', `<a:off x="${40 * 6350}" y="0"/>`),
    )
    for (const id of ['3', '11', '12']) expect(after.get(id), id).toBe(before.get(id))
  })

  it('a group changed again after a save keeps its objects', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    setText(caption(group), 'Revenue by region')
    const first = await savePptxOnto(doc, base)
    const next: PptxBase = {
      bytes: first.bytes,
      source: first.source,
      snapshot: structuredClone(doc),
    }
    scaleGroup(group, 2)
    const saved = await savePptxOnto(doc, next)
    expect(saved.notice).toEqual([])
    const before = childrenOf(slideOf(original))
    const after = childrenOf(slideOf(saved.bytes))
    for (const id of OBJECTS) expect(after.get(id), id).toBe(before.get(id))
    expect([...after.values()].filter((xml) => xml.includes('Revenue by region'))).toHaveLength(1)
  })
})
