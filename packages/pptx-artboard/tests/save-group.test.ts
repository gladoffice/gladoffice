// SPDX-License-Identifier: Apache-2.0
// Saving a changed group onto the original package keeps every child the user did not
// change (docs/spec/pptx-mapping.md, Saving onto the original).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createChart,
  createDocument,
  createImage,
  createLine,
  createShape,
  createText,
  type CanvasElement,
  type GroupElement,
  type ImageRecolor,
  type MediaElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { ungroupElements } from '@gladoffice/artboard/utils/arrange'
import {
  addChart,
  addElement,
  addMedia,
  appendRawElements,
  createBlankPptx,
  elementSpid,
  getSlideAnimations,
  getSlideLinks,
  groupChildSlices,
  groupElements,
  openPptx,
  savePptx,
  type GroupElement as PptxGroup,
} from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { scaleRunSizes } from '../../artboard/src/text/runs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'
import { patchMediaTimingXml } from '../src/media-timing'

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
const FLIPPED = GROUP.replace('<a:xfrm>', '<a:xfrm flipH="1">')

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

const BAR =
  '<p:sp><p:nvSpPr><p:cNvPr id="13" name="Rectangle 13"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
  `<p:spPr>${xfrm('a:xfrm', 3657600, 3657600, 3657600, 1828800)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
  '<a:solidFill><a:srgbClr val="2E75B6"/></a:solidFill></p:spPr></p:sp>'

/**
 * The chart deck with its chart moved into a group beside an SVG picture (with its PNG
 * fallback), an OLE object (with its preview), a text box and a rectangle.
 */
function groupDeck(frame = GROUP): Uint8Array {
  const zip = unzipSync(read('fixtures/generated/chart-deck.pptx'))
  const slide = 'ppt/slides/slide1.xml'
  const xml = strFromU8(zip[slide]!)
  const chart = /<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/
    .exec(xml)![0]
    .replace(/<p:xfrm>[\s\S]*?<\/p:xfrm>/, xfrm('p:xfrm', 3657600, 0, 7315200, 5486400))
  const group =
    '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="20" name="Group 20"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    `<p:grpSpPr>${frame}</p:grpSpPr>${SVG_PICTURE}${chart}${OLE_OBJECT}${CAPTION}${BAR}</p:grpSp>`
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

/** The group deck with a looping, muted video in the group, after the rectangle. */
async function videoGroupDeck(): Promise<Uint8Array> {
  const opened = await openPptx(groupDeck())
  const added = addMedia(opened, 0, {
    kind: 'video',
    bytes: new Uint8Array([0, 1, 2, 3]),
    ext: 'mp4',
    offset: { x: 7315200, y: 3657600, cx: 3657600, cy: 1828800 },
    name: 'Clip',
  })!
  const slide = opened.deck.slides[0]!
  const spid = elementSpid(slide.elements.find((e) => e.id === added.elementId)!)!
  slide.bodySuffix = patchMediaTimingXml(slide.bodySuffix, [
    { spid, kind: 'video', loop: true },
  ]).replace('<p:cMediaNode vol="80000">', '<p:cMediaNode vol="80000" mute="1">')
  slide.structureDirty = true
  const zip = unzipSync(await savePptx(opened))
  const path = 'ppt/slides/slide1.xml'
  const xml = strFromU8(zip[path]!)
  const start = xml.lastIndexOf('<p:pic>')
  const end = xml.indexOf('</p:pic>', start) + '</p:pic>'.length
  const pic = xml.slice(start, end)
  const out = xml.slice(0, start) + xml.slice(end)
  zip[path] = strToU8(out.replace('</p:grpSp>', `${pic}</p:grpSp>`))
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
/** the group's own shape: everything before its first child */
const groupHead = (slide: string) => {
  const group = /<p:grpSp>[\s\S]*<\/p:grpSp>/.exec(slide)![0]
  return group.slice(0, groupChildSlices(group)[0]!.start)
}
/** the creation id a save gives a shape that has none */
const withoutCreationId = (xml: string) =>
  xml.replace(
    /><a:extLst><a:ext uri="\{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236\}">[\s\S]*?<\/a:extLst><\/p:cNvPr>/,
    '/>',
  )
const relsOf = (bytes: Uint8Array) =>
  strFromU8(unzipSync(bytes)['ppt/slides/_rels/slide1.xml.rels']!)
const valid = async (bytes: Uint8Array) => {
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
}
/** the next base after a save, as the editor keeps it */
const rebase = (
  saved: { bytes: Uint8Array; source: PptxBase['source'] },
  doc: PptxBase['snapshot'],
) =>
  ({ bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }) satisfies PptxBase
const media = (bytes: Uint8Array) => {
  const zip = unzipSync(bytes)
  return Object.keys(zip)
    .filter((n) => /^ppt\/(media|charts|embeddings)\/./.test(n))
    .sort()
    .map((n) => [n, Buffer.from(zip[n]!).toString('base64')])
}

describe('a changed group saved onto the original pptx', () => {
  it('group children keep the same properties as on the slide through an edit and ungroup', async () => {
    const src = `data:image/png;base64,${Buffer.from(read('apps/web/public/icon-192.png')).toString('base64')}`
    const effects: ImageRecolor[] = [
      { kind: 'grayscale' },
      { kind: 'duotone', colors: ['#002244', '#ffffff'] },
      { kind: 'biLevel', threshold: 0.4 },
      { kind: 'clrChange', from: '#ffffff', to: '#112233', useA: false },
    ]
    const deck = createDocument({ width: 1920, height: 1080 })
    deck.pages[0]!.elements = [
      createText({ x: 0, y: 0, text: 'Draft', link: { url: 'https://example.org/draft' } }),
      createText({ text: 'Open', fontWeight: 700, link: { url: 'https://example.org/open' } }),
      createShape({ id: 'a', x: 100, y: 200, height: 100, fillImage: { src, mode: 'fill' } }),
      createShape({ id: 'b', x: 900, y: 600, height: 100 }),
      createLine({
        x: 300,
        y: 250,
        width: 600,
        height: 400,
        endCap: 'arrow',
        connector: { kind: 'elbow', start: { id: 'a', site: 3 }, end: { id: 'b', site: 1 } },
      }),
      ...effects.map((recolor, i) => createImage({ src, recolor, alt: '', x: i * 400, y: 700 })),
      createChart({ type: 'column' }),
    ]
    const { bytes } = await exportPptx(deck)
    const alone = (await importPptx(bytes)).doc.pages[0]!.elements
    const pptx = await openPptx(bytes)
    groupElements(
      pptx,
      0,
      pptx.deck.slides[0]!.elements.map((e) => e.id),
    )
    const original = await savePptx(pptx)
    const { doc, base, group } = await open(original)
    const properties = (els: CanvasElement[]) =>
      JSON.parse(
        JSON.stringify(els, (key, value) => {
          if (key === 'extensions') return
          return key === 'id' ? els.findIndex((e) => e.id === value) : value
        }),
      )
    expect(properties(group.children)).toEqual(properties(alone))
    expect(group.link).toBeUndefined()
    expect((await savePptxOnto(doc, base)).bytes).toEqual(original)

    for (const els of [group.children, alone])
      Object.assign(els[0]!, { hidden: true, text: 'Revised' })
    const saved = await savePptxOnto(doc, base)
    const again = await open(saved.bytes)
    expect(properties(again.group.children)).toEqual(properties(alone))
    const cli = await openPptx(saved.bytes)
    const visible = cli.deck.slides[0]!.elements[0] as PptxGroup
    expect(getSlideLinks(cli, 0)).toEqual([
      {
        elementId: visible.children[0]!.id,
        target: { kind: 'url', url: 'https://example.org/open' },
      },
    ])
    ungroupElements(again.doc, again.doc.pages[0]!, [again.group.id])
    const loose = await savePptxOnto(again.doc, again.base)
    expect(properties((await importPptx(loose.bytes)).doc.pages[0]!.elements)).toEqual(
      properties(alone),
    )
  })

  it('the group deck imports its SVG picture, chart, OLE object and text as group children', async () => {
    const bytes = groupDeck()
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const { group } = await open(bytes)
    expect(group.children.map((c: CanvasElement) => c.type)).toEqual([
      'image',
      'image',
      'image',
      'text',
      'shape',
    ])
  })

  it('a table of a scaled group keeps its drawn columns and rows through Ungroup and a save', async () => {
    const pptx = await openPptx(await createBlankPptx())
    const cell = '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>'
    const table =
      '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="14" name="Table 14"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
      xfrm('p:xfrm', 0, 0, 7315200, 1828800) +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/>' +
      '<a:tblGrid><a:gridCol w="1828800"/><a:gridCol w="5486400"/></a:tblGrid>' +
      `<a:tr h="1828800">${cell}${cell}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
    appendRawElements(pptx, 0, [
      '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="20" name="Group 20"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
        `<p:grpSpPr>${GROUP}</p:grpSpPr>${table}${BAR}</p:grpSp>`,
    ])
    const { doc, base, group } = await open(await savePptx(pptx))
    ungroupElements(doc, doc.pages[0]!, [group.id])
    const saved = await savePptxOnto(doc, base)
    await valid(saved.bytes)
    const slide = slideOf(saved.bytes)
    expect(slide).not.toContain('<p:grpSp>')
    const columns = [...slide.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => Number(m[1]))
    expect(columns).toEqual([914400, 2743200])
    expect(slide).toContain('<a:tr h="914400">')
  })

  it('a chart changed in a group keeps its workbook', async () => {
    const opened = await openPptx(await createBlankPptx())
    const offset = { x: 914400, y: 914400, cx: 4572000, cy: 2743200 }
    const series = [{ name: 'North', values: [1, 2] }]
    addChart(opened, 0, { kind: 'bar', categories: ['A', 'B'], series, offset })
    addElement(opened.deck.slides[0]!, { kind: 'rect', offset })
    const shapes = opened.deck.slides[0]!.elements.map((e) => e.id)
    expect(groupElements(opened, 0, shapes)).not.toBeNull()
    const original = await savePptx(opened)
    const { doc, base, group } = await open(original)
    const chart = group.children.find((el) => el.type === 'chart')!
    chart.chart.title = 'Another title'
    const book = (bytes: Uint8Array) =>
      media(bytes).flatMap(([name, part]) => (/embeddings\/.*\.xlsx$/.test(name!) ? [part] : []))
    const titled = await savePptxOnto(structuredClone(doc), base)
    expect(titled.notice).toEqual([])
    expect(book(titled.bytes)).toEqual(book(original))
    chart.chart.series[0]!.values[0] = 4321
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    expect(book(saved.bytes)).toHaveLength(book(original).length)
    expect(book(saved.bytes)).not.toEqual(book(original))
  })

  it('a group that was shown and scaled keeps its objects, nested ones too', async () => {
    const zip = unzipSync(groupDeck())
    const path = 'ppt/slides/slide1.xml'
    // the caption fits its box to the text, in a group of its own with the worksheet
    zip[path] = strToU8(
      strFromU8(zip[path]!)
        .replace(CAPTION, '')
        .replace(OLE_OBJECT, () => {
          const frame = xfrm('a:xfrm', 0, 0, 14630400, 5486400).replace(
            '</a:xfrm>',
            '<a:chOff x="0" y="0"/><a:chExt cx="14630400" cy="5486400"/></a:xfrm>',
          )
          const text = CAPTION.replace('rtlCol="0"/>', 'rtlCol="0"><a:spAutoFit/></a:bodyPr>')
          return (
            '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="14" name="Inner"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
            `<p:grpSpPr>${frame}</p:grpSpPr>${OLE_OBJECT}${text}</p:grpSp>`
          )
        }),
    )
    const original = zipSync(zip)
    const { doc, base, group } = await open(original)
    const inner = group.children.find((c) => c.type === 'group') as GroupElement
    expect(caption(inner).autoHeight).toBe(true)
    caption(inner).height += 7
    for (const c of [...group.children, ...inner.children])
      if (c.type === 'image') c.naturalAspect = 3.476
    group.width *= 1.5
    group.height *= 1.5
    for (const c of [...group.children, ...inner.children])
      for (const key of ['x', 'y', 'width', 'height'] as const) c[key] *= 1.5
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const [was, now] = [original, saved.bytes].map((b) => childrenOf(slideOf(b)))
    expect([...now!]).toEqual([...was!])
    expect(slideOf(saved.bytes)).toContain('<a:ext cx="10972800" cy="4114800"/>')
    // a copy of the group holds the pictures only of its object and its drawn chart, and the save
    // says so
    const ids = new Set([group, ...group.children, ...inner.children].map((el) => el.id))
    const copy = JSON.stringify(group, (_key, v) => (ids.has(v as string) ? `${v}-copy` : v))
    doc.pages[0]!.elements.push(JSON.parse(copy) as GroupElement)
    const { notice } = await savePptxOnto(doc, base)
    const pictures = notice.flatMap((n) => (n.kind === 'ole' ? [n.element] : []))
    const worksheet = inner.children.find((c) => c.type === 'image')!
    expect(pictures).toEqual(['Chart 3', `${worksheet.id}-copy`])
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
    // the text is larger, in the shape it has
    const text = after.get('12')!
    expect(text).toContain('<a:off x="0" y="3657600"/>')
    expect(text).toContain('sz="3000"')
    expect(media(saved.bytes)).toEqual(media(original))
    if (xmllintAvailable()) expect(await validatePptx(saved.bytes)).toEqual([])
  })

  it('changing one child of a group keeps the others, only that child changes', async () => {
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
    expect(after.get('12')).toBe(before.get('12')!.replace('Caption', 'Revenue by region'))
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
    for (const id of ['3', '11', '12', '13']) expect(after.get(id), id).toBe(before.get(id))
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

  it('a flipped group keeps its objects, a child moved in it moves in mirrored child space', async () => {
    const original = groupDeck(FLIPPED)
    await valid(original)
    const { doc, base, group } = await open(original)
    group.children[0]!.x += 20
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const slide = slideOf(saved.bytes)
    const before = childrenOf(slideOf(original))
    const after = childrenOf(slide)
    // moved right on the slide is moved left in the flipped child space
    expect(after.get('10')).toBe(
      before.get('10')!.replace('<a:off x="0" y="0"/>', `<a:off x="${-40 * 6350}" y="0"/>`),
    )
    for (const id of ['3', '11', '12', '13']) expect(after.get(id), id).toBe(before.get(id))
    expect(slide).toContain(`<p:grpSpPr>${FLIPPED}</p:grpSpPr>`)
    expect(media(saved.bytes)).toEqual(media(original))
    await valid(saved.bytes)
  })

  it('a changed child of a flipped group is written mirrored back', async () => {
    const original = groupDeck(FLIPPED)
    const { doc, base, group } = await open(original)
    setText(caption(group), 'Revenue by region')
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const before = childrenOf(slideOf(original))
    const after = childrenOf(slideOf(saved.bytes))
    for (const id of [...OBJECTS, '13']) expect(after.get(id), id).toBe(before.get(id))
    const text = [...after.values()].find((xml) => xml.includes('Revenue by region'))!
    expect(text).toContain('<a:off x="0" y="3657600"/>')
    expect(text).not.toContain('flipH')
    const again = await open(saved.bytes)
    expect(caption(again.group)).toMatchObject({ x: caption(group).x, y: caption(group).y })
    await valid(saved.bytes)
  })

  it('renaming a group writes only its name', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    group.name = 'Sales & regions'
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const slide = slideOf(saved.bytes)
    expect(withoutCreationId(groupHead(slide))).toBe(
      groupHead(slideOf(original)).replace('name="Group 20"', 'name="Sales &amp; regions"'),
    )
    expect(childrenOf(slide)).toEqual(childrenOf(slideOf(original)))
    expect((await open(saved.bytes)).group.name).toBe('Sales & regions')
    await valid(saved.bytes)
  })

  it('a link on a group is written on the group, and removed again', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    group.link = { url: 'https://example.com/sales' }
    const linked = await savePptxOnto(doc, base)
    expect(linked.notice).toEqual([])
    const head = groupHead(slideOf(linked.bytes))
    const rid = /<a:hlinkClick\b[^>]*r:id="(rId\d+)"/.exec(head)?.[1]
    expect(rid).toBeDefined()
    expect(relsOf(linked.bytes)).toContain(`Id="${rid}"`)
    expect(relsOf(linked.bytes)).toContain('https://example.com/sales')
    expect(childrenOf(slideOf(linked.bytes))).toEqual(childrenOf(slideOf(original)))
    expect((await open(linked.bytes)).group.link).toEqual({ url: 'https://example.com/sales' })
    await valid(linked.bytes)

    const next = rebase(linked, doc)
    delete group.link
    const unlinked = await savePptxOnto(doc, next)
    expect(groupHead(slideOf(unlinked.bytes))).not.toContain('hlinkClick')
    expect(relsOf(unlinked.bytes)).not.toContain('https://example.com/sales')
    expect(childrenOf(slideOf(unlinked.bytes))).toEqual(childrenOf(slideOf(original)))
    await valid(unlinked.bytes)
  })

  it('a changed child of a group keeps its animation', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    const fade = {
      effect: 'fade' as const,
      trigger: 'click' as const,
      duration: 500,
      delay: 0,
      order: 1,
    }
    caption(group).animation = fade
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const after = childrenOf(slideOf(saved.bytes))
    for (const id of [...OBJECTS, '13'])
      expect(after.get(id), id).toBe(childrenOf(slideOf(original)).get(id))
    const again = await open(saved.bytes)
    expect(caption(again.group).animation).toEqual(fade)
    await valid(saved.bytes)
  })

  it('an animation on a group targets the group, its children keep theirs', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    const fade = {
      effect: 'fade' as const,
      trigger: 'click' as const,
      duration: 500,
      delay: 0,
      order: 1,
    }
    caption(group).animation = fade
    const first = await savePptxOnto(doc, base)
    const next = rebase(first, doc)
    const zoom = {
      effect: 'zoom' as const,
      trigger: 'click' as const,
      duration: 400,
      delay: 0,
      order: 2,
    }
    group.animation = zoom
    const saved = await savePptxOnto(doc, next)
    expect(saved.notice).toEqual([])
    const slide = slideOf(saved.bytes)
    expect(slide).toContain('<p:spTgt spid="20"/>')
    expect(childrenOf(slide)).toEqual(childrenOf(slideOf(first.bytes)))
    const again = await open(saved.bytes)
    expect(again.group.animation).toEqual(zoom)
    expect(caption(again.group).animation).toEqual(fade)
    await valid(saved.bytes)
  })

  it("changing a group's opacity keeps its SVG picture, chart and OLE object", async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    group.opacity = 0.5
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const slide = slideOf(saved.bytes)
    const before = childrenOf(slideOf(original))
    const after = childrenOf(slide)
    // what fades keeps the rest of its XML
    const half = /<a:alphaModFix amt="50000"\/>/
    expect(after.get('10')!.replace(half, '')).toBe(before.get('10'))
    expect(after.get('10')).toMatch(half)
    expect(after.get('12')).toMatch(/<a:alpha val="50\d{3}"\/>/)
    for (const id of ['3', '11']) expect(after.get(id), id).toBe(before.get(id))
    expect(slide).toContain(`<p:grpSpPr>${GROUP}</p:grpSpPr>`)
    // the rectangle takes the opacity in its fill, as Export writes it
    expect(after.get('13')).toMatch(/2E75B6/i)
    expect(after.get('13')).toMatch(/<a:alpha val="50\d{3}"\/>/)
    expect(media(saved.bytes)).toEqual(media(original))
    await valid(saved.bytes)
  })

  it('removing a child from a group removes only it and what only it used', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    group.children.splice(2, 1)
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const slide = slideOf(saved.bytes)
    const before = childrenOf(slideOf(original))
    const after = childrenOf(slide)
    expect([...after.keys()]).toEqual(['10', '3', '12', '13'])
    for (const id of after.keys()) expect(after.get(id), id).toBe(before.get(id))
    expect(slide).toContain(`<p:grpSpPr>${GROUP}</p:grpSpPr>`)
    const zip = unzipSync(saved.bytes)
    expect(zip['ppt/embeddings/oleObject1.bin']).toBeUndefined()
    expect(relsOf(saved.bytes)).not.toContain('oleObject1.bin')
    // the PNG stays: the SVG picture's fallback uses it too
    expect(zip['ppt/media/image1.png']).toBeDefined()
    await valid(saved.bytes)
  })

  it("adding a child to a group writes only that child, in the group's child space", async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    const added = createShape({
      shapeId: 'rect',
      fill: '#00b050',
      x: 10,
      y: 20,
      width: 50,
      height: 30,
    })
    group.children.splice(1, 0, added)
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const slide = slideOf(saved.bytes)
    const before = childrenOf(slideOf(original))
    const after = childrenOf(slide)
    const ids = [...after.keys()]
    expect(ids).toHaveLength(6)
    expect(ids.filter((id) => id !== ids[1])).toEqual(['10', '3', '11', '12', '13'])
    for (const id of before.keys()) expect(after.get(id), id).toBe(before.get(id))
    // half size in the group: the new shape is written at twice its size in child space
    expect(after.get(ids[1]!)).toContain(
      `<a:off x="${20 * 6350}" y="${40 * 6350}"/><a:ext cx="${100 * 6350}" cy="${60 * 6350}"/>`,
    )
    expect(new Set(ids).size).toBe(ids.length)
    expect(media(saved.bytes)).toEqual(media(original))
    const again = await open(saved.bytes)
    expect(again.group.children[1]).toMatchObject({
      type: 'shape',
      x: 10,
      y: 20,
      width: 50,
      height: 30,
    })
    await valid(saved.bytes)
  })

  it('a new empty frame in a kept group is written', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    group.children.push(
      createImage({ role: 'picture', radius: 'circle', x: 10, y: 20, width: 50, height: 30 }),
    )
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const before = childrenOf(slideOf(original))
    const after = childrenOf(slideOf(saved.bytes))
    for (const id of before.keys()) expect(after.get(id), id).toBe(before.get(id))
    const added = [...after.entries()].find(([id]) => !before.has(id))?.[1]
    expect(added).toContain('descr="gladoffice:frame')
    expect(added).toContain('prst="ellipse"')
    const again = await open(saved.bytes)
    expect(again.group.children.at(-1)).toMatchObject({
      type: 'image',
      src: '',
      role: 'picture',
      radius: 'circle',
      x: 10,
      y: 20,
      width: 50,
      height: 30,
    })
    await valid(saved.bytes)
  })

  it('undoing mute after a save restores the volume of a grouped video', async () => {
    const zip = unzipSync(await videoGroupDeck())
    zip['ppt/slides/slide1.xml'] = strToU8(
      strFromU8(zip['ppt/slides/slide1.xml']!).replace('vol="80000" mute="1"', 'vol="70%"'),
    )
    const { doc, base, group } = await open(zipSync(zip))
    const clip = group.children.find((c) => c.type === 'media') as MediaElement
    clip.volume = 0
    const first = await savePptxOnto(doc, base)
    expect(slideOf(first.bytes)).toContain('vol="0"')
    const saved = await savePptxOnto(base.snapshot, { ...first, snapshot: doc })
    expect(slideOf(saved.bytes)).toMatch(/vol="(70%|70000)"/)
  })

  it('a changed video in a group keeps the other children and its playback options', async () => {
    const original = await videoGroupDeck()
    await valid(original)
    const { doc, base, group } = await open(original)
    const clip = group.children.find((c) => c.type === 'media') as MediaElement
    expect(clip).toMatchObject({ kind: 'video', loop: true })
    clip.loop = false
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const slide = slideOf(saved.bytes)
    const before = childrenOf(slideOf(original))
    const after = childrenOf(slide)
    for (const id of [...OBJECTS, '12', '13']) expect(after.get(id), id).toBe(before.get(id))
    // the new clip is in the group, and its timing node keeps the mute
    const spid = [...after.keys()].find((id) => !before.has(id))!
    expect(after.get(spid)).toContain('<a:videoFile')
    const node = /<p:video>[\s\S]*?<\/p:video>/.exec(slide)?.[0]
    expect(node).toContain('mute="1"')
    expect(node).toContain(`<p:spTgt spid="${spid}"/>`)
    expect(node).not.toContain('repeatCount')
    const again = await open(saved.bytes)
    const back = again.group.children.find((c) => c.type === 'media') as MediaElement
    expect(back.loop).toBeFalsy()
    await valid(saved.bytes)
  })

  it('a video in a nested group stays where it is through a change of it or beside it', async () => {
    const deck = unzipSync(await videoGroupDeck())
    const path = 'ppt/slides/slide1.xml'
    const nest = (xml: string) =>
      '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="30" name="Group 30"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>' +
      '<a:xfrm><a:off x="0" y="0"/><a:ext cx="14630400" cy="5486400"/><a:chOff x="0" y="0"/><a:chExt cx="14630400" cy="5486400"/></a:xfrm>' +
      `</p:grpSpPr>${xml}</p:grpSp>`
    const flat = strFromU8(deck[path]!)
    const inside = flat.slice(
      flat.indexOf('<p:sp><p:nvSpPr><p:cNvPr id="12"'),
      flat.indexOf('</p:grpSp>'),
    )
    deck[path] = strToU8(flat.replace(inside, () => nest(inside)))
    const original = zipSync(deck)
    await valid(original)
    const { doc, base, group } = await open(original)
    const inner = group.children.find((c) => c.type === 'group') as GroupElement
    const nestedOf = (bytes: Uint8Array) => childrenOf(childrenOf(slideOf(bytes)).get('30')!)
    const video = (bytes: Uint8Array) => /<p:video>[\s\S]*?<\/p:video>/.exec(slideOf(bytes))?.[0]
    const [clipId] = [...nestedOf(original).keys()].slice(-1)
    setText(caption(inner), 'Beside it')
    const beside = await savePptxOnto(doc, base)
    expect(beside.notice).toEqual([])
    for (const id of OBJECTS)
      expect(childrenOf(slideOf(beside.bytes)).get(id), id).toBe(
        childrenOf(slideOf(original)).get(id),
      )
    expect(nestedOf(beside.bytes).get('13')).toBe(nestedOf(original).get('13'))
    expect(nestedOf(beside.bytes).get(clipId)).toBe(nestedOf(original).get(clipId))
    expect(video(beside.bytes)).toBe(video(original))

    const next = rebase(beside, doc)
    const clip = inner.children.find((c) => c.type === 'media') as MediaElement
    clip.loop = false
    clip.volume = 0.25
    const saved = await savePptxOnto(doc, next)
    expect(saved.notice).toEqual([])
    expect(video(saved.bytes)).toContain('mute="1"')
    expect(video(saved.bytes)).toContain('vol="25000"')
    expect(video(saved.bytes)).not.toContain('repeatCount')
    const clipNow = [...nestedOf(saved.bytes)].find(([, xml]) => xml.includes('<a:videoFile'))![0]
    expect(video(saved.bytes)).toContain(`<p:spTgt spid="${clipNow}"/>`)
    expect(nestedOf(saved.bytes).get('13')).toBe(nestedOf(original).get('13'))
    await valid(saved.bytes)
  })

  it('locking a group, or hiding a child in it, keeps its objects', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    group.locked = true
    caption(group).hidden = true
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const slide = slideOf(saved.bytes)
    const want = childrenOf(slideOf(original).replace('name="TextBox 12"', '$& hidden="1"'))
    expect(childrenOf(slide)).toEqual(want)
    expect(slide).toContain(`<p:grpSpPr>${GROUP}</p:grpSpPr>`)
    // and the next save still keeps the group
    const next = rebase(saved, doc)
    group.name = 'Locked'
    const again = await savePptxOnto(doc, next)
    expect(childrenOf(slideOf(again.bytes))).toEqual(want)
    await valid(again.bytes)
  })

  it('auto layout and a depth on a group, which no .pptx has, keep its objects', async () => {
    const original = groupDeck()
    const { doc, base, group } = await open(original)
    group.depth = 0.5
    group.autoLayout = {
      ...{ direction: 'row', gap: 10, padding: { t: 0, r: 0, b: 0, l: 0 } },
      ...{ align: 'start', justify: 'start' },
    }
    // the caption goes where the row has it
    caption(group).y -= 20
    for (const c of group.children) c.layout = { width: 'fixed', height: 'fixed' }
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const [now, was] = [saved.bytes, original].map((bytes) => childrenOf(slideOf(bytes)))
    for (const id of OBJECTS) expect(now!.get(id), id).toBe(was!.get(id))
    expect(now!.get('13')).toBe(was!.get('13'))
    expect(now!.get('12')).not.toBe(was!.get('12'))
    expect(slideOf(saved.bytes)).toContain(`<p:grpSpPr>${GROUP}</p:grpSpPr>`)
    await valid(saved.bytes)
  })

  it('a changed child of a nested group keeps the nested group and its other children', async () => {
    // tdf131082.pptx: a flipped group in a group, with a text box beside it
    const rect = (id: number, x: number, y: number, color: string) =>
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Rectangle ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr>${xfrm('a:xfrm', x, y, 914400, 457200)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
      `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill></p:spPr></p:sp>`
    const nested =
      '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="21" name="Group 21"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm flipV="1"><a:off x="0" y="0"/><a:ext cx="2743200" cy="914400"/>' +
      '<a:chOff x="6035151" y="1964828"/><a:chExt cx="2743200" cy="914400"/></a:xfrm></p:grpSpPr>' +
      `${rect(22, 6035151, 1964828, 'C00000')}${rect(23, 6949551, 2422028, '0070C0')}` +
      `${CAPTION.replace('id="12"', 'id="24"')}</p:grpSp>`
    const zip = unzipSync(read('fixtures/generated/chart-deck.pptx'))
    const path = 'ppt/slides/slide1.xml'
    const outer =
      '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="20" name="Group 20"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="914400" y="3657600"/><a:ext cx="5486400" cy="1828800"/>' +
      '<a:chOff x="0" y="0"/><a:chExt cx="5486400" cy="1828800"/></a:xfrm></p:grpSpPr>' +
      `${nested}${BAR.replace(/id="13" name="Rectangle 13"/, 'id="25" name="Rectangle 25"')}</p:grpSp>`
    zip[path] = strToU8(strFromU8(zip[path]!).replace('</p:spTree>', `${outer}</p:spTree>`))
    const original = zipSync(zip)
    await valid(original)
    const nestedOf = (bytes: Uint8Array) => {
      const group = /<p:grpSp>[\s\S]*<\/p:grpSp>/.exec(slideOf(bytes))![0]
      const inner = groupChildSlices(group).find((s) => s.nvId === '21')!.xml
      return {
        group,
        inner,
        children: new Map(groupChildSlices(inner).map((s) => [s.nvId, s.xml])),
      }
    }
    const before = nestedOf(original)

    // a new colour on a rectangle in the nested group: only that rectangle changes
    const { doc, base, group } = await open(original)
    const inner = group.children.find((c) => c.type === 'group') as GroupElement
    const red = inner.children.find((c) => c.type === 'shape' && c.fill === '#c00000')
    expect(red?.type).toBe('shape')
    if (red?.type === 'shape') red.fill = '#ffc000'
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const after = nestedOf(saved.bytes)
    expect(slideOf(saved.bytes).split('<p:grpSp>')).toHaveLength(3)
    const head = (xml: string) => xml.slice(0, groupChildSlices(xml)[0]!.start)
    expect(head(after.inner)).toBe(head(before.inner))
    for (const id of ['23', '24'])
      expect(after.children.get(id), `shape ${id}`).toBe(before.children.get(id))
    expect(after.children.get('22')).toBe(before.children.get('22')!.replace('C00000', 'FFC000'))
    expect(groupChildSlices(after.group).find((s) => s.nvId === '25')?.xml).toBe(
      groupChildSlices(before.group).find((s) => s.nvId === '25')?.xml,
    )
    await valid(saved.bytes)
    // the nested children keep their shape ids in the source map, for the next save
    const children = saved.source.pages[doc.pages[0]!.id]!.children
    for (const c of inner.children) expect(children?.[c.id], c.name).toHaveLength(1)
    const next = rebase(saved, doc)
    const blue = inner.children.find((c) => c.type === 'shape' && c.fill === '#0070c0')
    expect(blue?.type).toBe('shape')
    if (blue?.type === 'shape') blue.fill = '#00b050'
    const again = nestedOf((await savePptxOnto(doc, next)).bytes)
    for (const id of ['22', '24'])
      expect(again.children.get(id), `shape ${id}`).toBe(after.children.get(id))
    expect(again.children.get('23')).toBe(before.children.get('23')!.replace('0070C0', '00B050'))
  })

  it('a group written in one save keeps its own animation on every shape in the next', async () => {
    const fade = { effect: 'fade' as const, trigger: 'click' as const, duration: 500, delay: 0 }
    const doc = createDocument({ width: 1920, height: 1080 })
    const title = createText({ text: 'Title' })
    doc.pages[0]!.elements = [title]
    const made = await exportPptx(doc)
    const { doc: opened, source } = await importPptx(made.bytes)
    const base = { bytes: made.bytes, source, snapshot: structuredClone(opened) }
    const child = (x: number) => ({ ...createShape({ shapeId: 'rect' }), x, y: 0 })
    const group: GroupElement = {
      id: 'grp',
      type: 'group',
      x: 100,
      y: 500,
      width: 800,
      height: 300,
      rotation: 0,
      opacity: 1,
      children: [child(0), child(300), child(600)],
      animation: { ...fade, order: 1 },
    }
    group.children[1]!.animation = { ...fade, effect: 'zoom', order: 2 }
    opened.pages[0]!.elements.push(group)
    const first = await savePptxOnto(opened, base)
    const snapshot = structuredClone(opened)
    opened.pages[0]!.elements[0]!.animation = { ...fade, order: 0 }
    const second = await savePptxOnto(opened, { ...first, snapshot })
    const played = async (bytes: Uint8Array) =>
      getSlideAnimations((await openPptx(bytes)).deck.slides[0]!)
        .map((a) => a.effect)
        .sort()
    expect(await played(first.bytes)).toEqual(['fade', 'fade', 'fade', 'zoom'])
    expect(await played(second.bytes)).toEqual(['fade', 'fade', 'fade', 'fade', 'zoom'])
  })

  it('a child of a nested group keeps its animation when a sibling is changed', async () => {
    const rect = (id: number, x: number, color: string) =>
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Rectangle ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr>${xfrm('a:xfrm', x, 0, 914400, 457200)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
      `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill></p:spPr></p:sp>`
    const frame = (id: number, x: number, cx: number) =>
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="Group ${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
      `<p:grpSpPr><a:xfrm><a:off x="${x}" y="0"/><a:ext cx="${cx}" cy="457200"/>` +
      `<a:chOff x="${x}" y="0"/><a:chExt cx="${cx}" cy="457200"/></a:xfrm></p:grpSpPr>`
    const zip = unzipSync(read('fixtures/generated/chart-deck.pptx'))
    const path = 'ppt/slides/slide1.xml'
    const outer =
      `${frame(20, 0, 2743200)}${frame(21, 0, 1828800)}${rect(22, 0, 'C00000')}` +
      `${rect(23, 914400, '0070C0')}</p:grpSp>${rect(24, 1828800, '00B050')}</p:grpSp>`
    zip[path] = strToU8(strFromU8(zip[path]!).replace('</p:spTree>', `${outer}</p:spTree>`))
    const fade = { effect: 'fade' as const, trigger: 'click' as const, duration: 500, delay: 0 }
    const nested = (group: GroupElement) => {
      const inner = group.children.find((c) => c.type === 'group') as GroupElement
      const [red, blue] = inner.children
      return { red: red!, blue: blue! }
    }
    // a fade on the blue rectangle, saved
    const first = await open(zipSync(zip))
    nested(first.group).blue.animation = { ...fade, order: 1 }
    const faded = await savePptxOnto(first.doc, first.base)
    expect(faded.notice).toEqual([])
    // then only the red one changes
    const { doc, base, group } = await open(faded.bytes)
    expect(nested(group).blue.animation).toMatchObject(fade)
    const red = nested(group).red
    if (red.type === 'shape') red.fill = '#ffc000'
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    expect(nested((await open(saved.bytes)).group).blue.animation).toMatchObject(fade)
    await valid(saved.bytes)
    // a fade on the nested group itself, its children untouched
    const last = await open(saved.bytes)
    const inner = last.group.children.find((c) => c.type === 'group') as GroupElement
    inner.animation = { ...fade, order: 2 }
    const grouped = await savePptxOnto(last.doc, last.base)
    const back = (await open(grouped.bytes)).group.children.find((c) => c.type === 'group')
    expect(back?.animation).toMatchObject(fade)
    expect(nested((await open(grouped.bytes)).group).blue.animation).toMatchObject(fade)
  })
})
