// SPDX-License-Identifier: Apache-2.0
// A slide pasted into a deck of another page size (docs/spec/ai.md, Slides from another deck).
import { expect, it } from 'vitest'
import { copySlide, listLayouts, openPptx, pasteSlide, savePptx } from '../../src/glad/index'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const deck = () =>
  openPptx(readFileSync(join(import.meta.dirname, '../fixtures/01_standard_business.pptx')))
const box = (id: number, x: number, y: number, cx: number, cy: number, rest = '') =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="b${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:ln w="12700"/></p:spPr>${rest}</p:sp>`
const typed = (runs: string) => `<p:txBody><a:bodyPr/><a:lstStyle/><a:p>${runs}</a:p></p:txBody>`

/** a slide twice as wide as the target's and as high, with `shapes` on it */
async function wideDeck(shapes: string, timing = '', from?: Awaited<ReturnType<typeof deck>>) {
  const source = from ?? (await deck())
  const { cx, cy } = source.deck.size
  const slide = source.deck.slides[0]!
  const xml = source.archive.readText(slide.path)!
  const open =
    '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
  const head = xml.slice(0, xml.indexOf('<p:spTree>')) + open
  const own = `${head}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${timing}</p:sld>`
  const bundle = copySlide(source, 0)!
  return { bundle: { ...bundle, slideXml: own, slideSize: { cx: cx * 2, cy } }, cx, cy }
}

it('a slide pasted into a deck of another page size is scaled to fit and centred', async () => {
  const target = await deck()
  const { cx: W, cy: H } = target.deck.size
  const group = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="5" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2000" cy="2000"/><a:chOff x="0" y="0"/><a:chExt cx="2000" cy="2000"/></a:xfrm></p:grpSpPr>${box(6, 1000, 1000, 500, 500)}</p:grpSp>`
  const { bundle } = await wideDeck(
    box(2, 0, 0, W * 2, H) +
      box(
        3,
        W * 2 - 4000,
        4000,
        4000,
        2000,
        typed('<a:r><a:t>a</a:t></a:r><a:r><a:rPr sz="2400"/><a:t>b</a:t></a:r>'),
      ) +
      group,
  )
  const pasted = pasteSlide(target, 0, bundle)!
  const [page, right, grp] = pasted.elements.map((e) => e.transform.offset)
  expect(page).toEqual({ x: 0, y: 0, cx: W, cy: H })
  expect(right).toEqual({ x: W - 2000, y: 2000 + H / 4, cx: 2000, cy: 1000 })
  expect(grp).toEqual({ x: 0, y: H / 4, cx: 1000, cy: 1000 })
  const xml = target.archive.readText(pasted.path)!
  expect(xml).toContain('<a:off x="1000" y="1000"/><a:ext cx="500" cy="500"/>')
  expect(xml).toContain('<a:rPr sz="900"/><a:t>a')
  expect(xml).toContain('<a:rPr sz="1200"/><a:t>b')
  expect(xml).toContain('<a:ln w="6350"/>')
  const again = await openPptx(await savePptx(target))
  expect(again.deck.slides[1]!.elements[1]!.transform.offset).toEqual(right)
})

it('a motion path pasted into a deck of another page size keeps its length on the slide', async () => {
  const target = await deck()
  const motion =
    '<p:timing><p:tnLst><p:animMotion origin="layout" path="M 0 0 L 0.25 0.5 E" pathEditMode="relative"><p:rCtr x="12500" y="25000"/></p:animMotion></p:tnLst></p:timing>'
  const { bundle } = await wideDeck(box(3, 0, 0, 4000, 2000), motion)
  const xml = target.archive.readText(pasteSlide(target, 0, bundle)!.path)!
  expect(xml).toContain('path="M 0 0 L 0.25 0.25 E"')
  expect(xml).toContain('<p:rCtr x="12500" y="12500"/>')
})

it('a full-page picture is cut for the new page, not stretched', async () => {
  const target = await deck()
  const { cx: W, cy: H } = target.deck.size
  const pic = `<p:pic><p:nvPicPr><p:cNvPr id="4" name="p"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip/><a:srcRect l="20000"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${W * 2}" cy="${H}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  const { bundle } = await wideDeck(pic)
  const xml = target.archive.readText(pasteSlide(target, 0, bundle)!.path)!
  expect(xml).toContain('<a:srcRect l="40000" r="20000"/>')
  expect(xml).toContain(`<a:ext cx="${W}" cy="${H}"/>`)
})

it('a picture larger than the page is cut from its own frame, not from the page’s', async () => {
  const target = await deck()
  const { cx: W, cy: H } = target.deck.size
  const pic = `<p:pic><p:nvPicPr><p:cNvPr id="4" name="p"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="${H / 2 - W}"/><a:ext cx="${W * 2}" cy="${W * 2}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  const { bundle } = await wideDeck(pic)
  const xml = target.archive.readText(pasteSlide(target, 0, bundle)!.path)!
  const cut = Math.round(((1 - H / W) / 2) * 100000)
  expect(xml).toContain(`<a:srcRect t="${cut}" b="${cut}"/>`)
})

it('a full-page box that says it is not turned covers the new page', async () => {
  const target = await deck()
  const { cx: W, cy: H } = target.deck.size
  const page = box(2, 0, 0, W * 2, H)
  const at = async (rot: string) => {
    const { bundle } = await wideDeck(page.replace('<a:xfrm>', `<a:xfrm rot="${rot}">`))
    return pasteSlide(target, 0, bundle)!.elements[0]!.transform.offset
  }
  expect(await at('0')).toEqual({ x: 0, y: 0, cx: W, cy: H })
  expect(await at('5400000')).toEqual({ x: 0, y: H / 4, cx: W, cy: H / 2 })
})

it('each paragraph of a pasted box is scaled from the size it inherits', async () => {
  const target = await deck()
  const run = (text: string) => `<a:r><a:t>${text}</a:t></a:r>`
  const { bundle } = await wideDeck(
    box(
      3,
      0,
      0,
      4000,
      2000,
      '<p:txBody><a:bodyPr/><a:lstStyle><a:lvl2pPr><a:defRPr sz="2000"/></a:lvl2pPr></a:lstStyle>' +
        `<a:p><a:pPr><a:defRPr sz="3200"/></a:pPr>${run('a')}</a:p>` +
        `<a:p>${run('b')}</a:p>` +
        `<a:p><a:pPr lvl="1"/>${run('c')}</a:p>` +
        `<a:p><a:pPr lvl="2"/><a:fld id="{1}" type="slidenum"><a:t>d</a:t></a:fld></a:p></p:txBody>`,
    ),
  )
  const [el] = pasteSlide(target, 0, bundle)!.elements
  if (!el || !('text' in el)) throw new Error('no text')
  const sizes = el.text!.paragraphs.map((p) => p.runs[0]!.fontSize)
  expect(sizes).toEqual([16, 9, 10, 9])
})

it('text of no size of its own keeps its deck’s default with source formatting, else takes the new deck’s', async () => {
  const [source, target] = [await deck(), await deck()]
  const path = 'ppt/presentation.xml'
  const plain = source.archive
    .readText(path)!
    .replace(/<p:defaultTextStyle[\s\S]*?<\/p:defaultTextStyle>/, '')
  source.archive.entries.set(
    path,
    Buffer.from(
      plain.replace(
        '</p:presentation>',
        '<p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="2400"/></a:lvl1pPr></p:defaultTextStyle></p:presentation>',
      ),
    ),
  )
  const { bundle } = await wideDeck(
    box(3, 0, 0, 4000, 2000, typed('<a:r><a:t>a</a:t></a:r>')),
    '',
    source,
  )
  const pasted = (keepSourceFormatting: boolean) =>
    target.archive.readText(pasteSlide(target, 0, bundle, { keepSourceFormatting })!.path)!
  expect(pasted(true)).toContain('<a:rPr sz="1200"/><a:t>a')
  expect(pasted(false)).toContain('<a:rPr sz="900"/><a:t>a')
})

it('two slides pasted with their own look share one fitted layout and master', async () => {
  const target = await deck()
  const { bundle } = await wideDeck(box(3, 0, 0, 4000, 2000))
  const paste = () => pasteSlide(target, 0, bundle, { keepSourceFormatting: true })
  paste()
  const layouts = listLayouts(target.archive)
  paste()
  expect(listLayouts(target.archive)).toEqual(layouts)
  const sizeOf = (master: number) =>
    /<p:titleStyle>[\s\S]*?\ssz="(\d+)"/.exec(
      target.archive.readText(`ppt/slideMasters/slideMaster${master}.xml`)!,
    )![1]
  expect(Number(sizeOf(2))).toBe(Number(sizeOf(1)) / 2)
})

it('SmartArt pasted into a deck of another page size is drawn to its new frame', async () => {
  const smartArt = join(import.meta.dirname, '../../../../fixtures/slides/06-smartart.pptx')
  const [source, target] = [await openPptx(readFileSync(smartArt)), await deck()]
  const bundle = copySlide(source, 0)!
  const { cx, cy } = target.deck.size
  pasteSlide(target, 0, { ...bundle, slideSize: { cx: cx * 2, cy: cy * 2 } })
  const width = (xml: string) => Number(/<a:ext cx="([1-9]\d*)"/.exec(xml)![1])
  const drawn = (o: typeof target) =>
    o.archive.readText([...o.archive.entries.keys()].find((k) => /diagrams\/drawing/.test(k))!)!
  expect(Math.abs(width(drawn(target)) - width(drawn(source)) / 2)).toBeLessThan(1)
})

it('a table in a group is scaled once, with the group', async () => {
  const target = await deck()
  const table = (id: number) =>
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="t"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="4000" cy="2000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="4000"/></a:tblGrid><a:tr h="2000"><a:tc><a:txBody><a:bodyPr/><a:p/></a:txBody><a:tcPr marL="100"/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
  const group = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="5" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4000" cy="2000"/><a:chOff x="0" y="0"/><a:chExt cx="4000" cy="2000"/></a:xfrm></p:grpSpPr>${table(6)}</p:grpSp>`
  const { bundle } = await wideDeck(table(3) + group)
  const xml = target.archive.readText(pasteSlide(target, 0, bundle)!.path)!
  expect(xml.match(/<a:gridCol w="\d+"/g)).toEqual(['<a:gridCol w="2000"', '<a:gridCol w="4000"'])
  expect(xml.match(/<a:tr h="\d+"/g)).toEqual(['<a:tr h="1000"', '<a:tr h="2000"'])
  expect(xml.match(/marL="\d+"/g)).toEqual(['marL="50"', 'marL="50"'])
})

it('the type of a chart is scaled with its frame', async () => {
  const charts = join(import.meta.dirname, '../../../../fixtures/slides/05-charts.pptx')
  const [source, target] = [await openPptx(readFileSync(charts)), await deck()]
  const bundle = copySlide(source, 0)!
  const { cx, cy } = target.deck.size
  pasteSlide(target, 0, { ...bundle, slideSize: { cx: cx * 2, cy: cy * 2 } })
  const sizes = (o: typeof target, path: RegExp) =>
    [
      ...o.archive
        .readText([...o.archive.entries.keys()].find((k) => path.test(k))!)!
        .matchAll(/\ssz="(\d+)"/g),
    ].map((m) => Number(m[1]))
  const was = sizes(
    { ...source },
    new RegExp(Object.keys(bundle.parts).find((k) => /charts\/chart[^/]*\.xml$/.test(k))!),
  )
  expect(was.length).toBeGreaterThan(0)
  expect(sizes(target, /charts\/chart[^/]*\.xml$/)).toEqual(was.map((v) => Math.round(v / 2)))
})
