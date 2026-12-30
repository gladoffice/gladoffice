// SPDX-License-Identifier: Apache-2.0
// Showing a slide is no edit (docs/spec/pptx-mapping.md, Saving onto the original): what the
// canvas measures goes into the document, and the file keeps its objects.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  routeConnectors,
  type ArtboardDocument,
  type CanvasElement,
  type ImageElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { importPptx, savePptxOnto, type PptxBase } from '../src/index'
import { unrouted } from '../src/save-slides'
import { emu } from '../src/units'

const repo = resolve(import.meta.dirname, '../../..')
const read = (path: string) => new Uint8Array(readFileSync(resolve(repo, path)))
const SLIDE = 'ppt/slides/slide1.xml'
const LAYOUT = 'ppt/slideLayouts/slideLayout1.xml'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const OLE =
  '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="11" name="Object 11"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
  '<p:xfrm><a:off x="7315200" y="1828800"/><a:ext cx="1828800" cy="914400"/></p:xfrm>' +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">' +
  '<p:oleObj name="Worksheet" r:id="rId5" imgW="914400" imgH="914400" progId="Excel.Sheet.12"><p:embed/>' +
  '<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId3"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
  '<p:spPr><a:xfrm><a:off x="7315200" y="1828800"/><a:ext cx="1828800" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj>' +
  '</a:graphicData></a:graphic></p:graphicFrame>'
const TARGET =
  '<p:sp><p:nvSpPr><p:cNvPr id="20" name="Target"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="5029200" y="5486400"/>' +
  '<a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
  '<a:solidFill><a:srgbClr val="2E75B6"/></a:solidFill></p:spPr></p:sp>'
/** from the title's bottom to the target's top */
const CONNECTOR =
  '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="21" name="Connector"/><p:cNvCxnSpPr><a:stCxn id="2" idx="2"/><a:endCxn id="20" idx="0"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>' +
  '<p:spPr><a:xfrm><a:off x="5486400" y="1371600"/><a:ext cx="0" cy="4114800"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="12700"/></p:spPr></p:cxnSp>'
const LAYOUT_TEXT =
  '<p:sp><p:nvSpPr><p:cNvPr id="30" name="Motto"/><p:cNvSpPr txBox="1"/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="6400800"/>' +
  '<a:ext cx="3657600" cy="369332"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"><a:spAutoFit/></a:bodyPr>' +
  '<a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Our motto</a:t></a:r></a:p></p:txBody></p:sp>'

/** the chart deck (its title fits its box to the text) with an embedded worksheet, a
 * connector glued to the title, and a text of the layout's own */
function deck(): Uint8Array {
  const zip = unzipSync(read('fixtures/generated/chart-deck.pptx'))
  const edit = (path: string, from: string, to: string) => {
    const xml = strFromU8(zip[path]!)
    expect(xml).toContain(from)
    zip[path] = strToU8(xml.replace(from, () => to))
  }
  edit(SLIDE, '</p:spTree>', `${OLE}${TARGET}${CONNECTOR}</p:spTree>`)
  edit(LAYOUT, '</p:spTree>', `${LAYOUT_TEXT}</p:spTree>`)
  edit(
    'ppt/slides/_rels/slide1.xml.rels',
    '</Relationships>',
    `<Relationship Id="rId3" Type="${REL}/image" Target="../media/preview.png"/>` +
      `<Relationship Id="rId5" Type="${REL}/oleObject" Target="../embeddings/oleObject1.bin"/></Relationships>`,
  )
  zip['ppt/media/preview.png'] = read('apps/web/public/icon-192.png')
  zip['ppt/embeddings/oleObject1.bin'] = strToU8('a workbook')
  edit(
    '[Content_Types].xml',
    '<Default Extension="xml"',
    '<Default Extension="png" ContentType="image/png"/><Default Extension="bin" ' +
      'ContentType="application/vnd.openxmlformats-officedocument.oleObject"/><Default Extension="xml"',
  )
  return zipSync(zip)
}

/** the canvas shows every page of `doc`: it writes the aspects and heights it measures */
function look(doc: ArtboardDocument) {
  const measure = (el: CanvasElement) => {
    if (el.type === 'image') el.naturalAspect = 3.476
    if (el.type === 'text' && el.autoHeight !== false) el.height += 7
    if (el.type === 'group') el.children.forEach(measure)
  }
  for (const page of doc.pages) {
    page.elements.forEach(measure)
    routeConnectors(page)
  }
}

async function open() {
  const bytes = deck()
  const { doc, source } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  const named = <T extends CanvasElement>(name: string) =>
    doc.pages[0]!.elements.find((e) => e.name === name) as T
  // the import gives an embedded object's picture no name
  const { elements } = source.pages[doc.pages[0]!.id]!
  const object = doc.pages[0]!.elements.find((e) =>
    [elements[e.id]].flat().includes(11),
  ) as ImageElement
  expect(object).toMatchObject({ type: 'image', src: expect.stringMatching(/^data:image\/png/) })
  return { bytes, doc, base, named, object }
}

const partsOf = (bytes: Uint8Array) =>
  Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v, true)]))
const shape = (bytes: Uint8Array, name: string) =>
  [
    ...strFromU8(unzipSync(bytes)[SLIDE]!).matchAll(
      /<p:(sp|graphicFrame|cxnSp|pic)>[\s\S]*?<\/p:\1>/g,
    ),
  ]
    .map((m) => m[0])
    .find((xml) => xml.includes(`name="${name}"`))

describe('saving a slide that was only shown', () => {
  it('showing a slide changes nothing of it in the file', async () => {
    const { bytes, doc, base, named } = await open()
    expect(named<TextElement>('TextBox 2').autoHeight).toBe(true)
    expect(named('Connector')).toMatchObject({
      connector: { start: { site: 2 }, end: { site: 0 } },
    })
    expect(doc.pages[0]!.elements.some((e) => e.type === 'text' && e.master)).toBe(true)
    look(doc)
    expect(doc.pages[0]).not.toEqual(base.snapshot.pages[0])
    doc.pages[0]!.notes = 'Say hello'
    const saved = await savePptxOnto(doc, base)
    const [was, now] = [partsOf(bytes), partsOf(saved.bytes)]
    expect(now[SLIDE]).toBe(was[SLIDE])
    expect(now['ppt/embeddings/oleObject1.bin']).toBe('a workbook')
    expect(saved.notice).toEqual([])
  })

  it('a connector with a free end that followed a box shown at several heights is not edited', async () => {
    const { bytes, doc, base, named } = await open()
    for (const page of [doc.pages[0]!, base.snapshot.pages[0]!])
      for (const el of page.elements)
        if (el.type === 'line') {
          delete el.connector!.end
          Object.assign(el, { width: 123.37, height: 412.53 })
        }
    for (let i = 0; i < 40; i++) {
      named<TextElement>('TextBox 2').height += 0.123456 * i
      routeConnectors(doc.pages[0]!)
    }
    const page = unrouted(doc.pages[0]!, base.snapshot.pages[0]!)
    const line = (p: typeof page) => p.elements.find((e) => e.name === 'Connector')
    expect(line(doc.pages[0]!)).not.toEqual(line(base.snapshot.pages[0]!))
    expect(line(page)).toBe(line(base.snapshot.pages[0]!))
    expect(shape((await savePptxOnto(doc, base)).bytes, 'Connector')).toBe(
      shape(bytes, 'Connector'),
    )
  })

  it('text typed on a slide that was shown leaves its embedded object, and its box takes the new height', async () => {
    const { bytes, doc, base, named } = await open()
    look(doc)
    const title = named<TextElement>('TextBox 2')
    title.text = 'Quarterly numbers of the year'
    title.paragraphs = title.paragraphs?.map((p) => ({
      ...p,
      runs: p.runs.map((r) => ({ ...r, text: title.text })),
    }))
    title.height += 53
    routeConnectors(doc.pages[0]!)
    const saved = await savePptxOnto(doc, base)
    expect(shape(saved.bytes, 'Object 11')).toBe(shape(bytes, 'Object 11'))
    expect(shape(saved.bytes, 'TextBox 2')).toBe(
      shape(bytes, 'TextBox 2')!
        .replace('Quarterly numbers', 'Quarterly numbers of the year')
        .replace('cy="914400"', `cy="${914400 + emu(60)}"`),
    )
    // the connector follows the box that grew: a line written again, still glued to it
    const [connector] = partsOf(saved.bytes)[SLIDE]!.match(/<p:cxnSp>[\s\S]*?<\/p:cxnSp>/)!
    expect(connector).toContain(`y="${1371600 + emu(60)}"`)
    expect(connector).toContain('<a:stCxn id="2"')
    expect(saved.notice).toEqual([])
  })

  it('an embedded object moved after it was shown stays an object', async () => {
    const { bytes, doc, base, object } = await open()
    look(doc)
    object.x += 10
    const saved = await savePptxOnto(doc, base)
    // a shape the save writes to gets a creation id
    const written = shape(saved.bytes, 'Object 11')!
    expect(written.replace(/><a:extLst>[\s\S]*?<\/p:cNvPr>/, '/>')).toBe(
      shape(bytes, 'Object 11')!.replace('<a:off x="7315200"', `<a:off x="${7315200 + emu(10)}"`),
    )
    expect(shape(saved.bytes, 'Connector')).toBe(shape(bytes, 'Connector'))
  })

  it('an embedded object changed in more, or copied, is a picture, and the save says so', async () => {
    const { doc, base, object } = await open()
    look(doc)
    doc.pages[0]!.elements.push({ ...structuredClone(object), id: 'copy', name: 'Copy', y: 0 })
    const copied = await savePptxOnto(doc, base)
    expect(shape(copied.bytes, 'Object 11')).toContain('oleObj')
    expect(copied.notice).toEqual([{ page: 0, kind: 'ole', element: 'Copy' }])
    doc.pages[0]!.elements.pop()
    object.opacity = 0.5
    const saved = await savePptxOnto(doc, base)
    expect(partsOf(saved.bytes)[SLIDE]).not.toContain('oleObj')
    expect(saved.notice).toEqual([{ page: 0, kind: 'ole', element: object.id }])
  })

  it('a slide duplicated after it was shown keeps its embedded object', async () => {
    const { doc, base } = await open()
    look(doc)
    const copy = structuredClone(doc.pages[0]!)
    const ids = new Map(copy.elements.map((e) => [e.id, `${e.id}-2`]))
    const again = JSON.parse(
      JSON.stringify({ ...copy, id: 'again' }, (_k, v) => ids.get(v as string) ?? v),
    ) as typeof copy
    doc.pages.push(again)
    const saved = await savePptxOnto(doc, base)
    const slides = Object.entries(partsOf(saved.bytes)).filter(([n]) => /slides\/[^/]+xml$/.test(n))
    expect(slides).toHaveLength(2)
    for (const [, xml] of slides) {
      expect(xml).toContain('<p:oleObj')
      expect(xml).not.toContain('showMasterSp="0"')
    }
    expect(saved.notice).toEqual([])
  })
})
