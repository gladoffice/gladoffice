// SPDX-License-Identifier: Apache-2.0
// Saving onto the original package (docs/spec/pptx-mapping.md, Saving onto the original).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createPage,
  createShape,
  uid,
  type Page,
  type ShapeElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import {
  elementSpid,
  getSlideAnimations,
  openPptx,
  resolveTarget,
  type TextElement as PptxShape,
} from '@gladoffice/pptx-engine'
import { resizePageContent } from '@gladoffice/artboard/utils/resize'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportLosses, exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const read = (path: string) => new Uint8Array(readFileSync(resolve(repo, path)))
const business = () => read('packages/pptx-engine/tests/fixtures/01_standard_business.pptx')

async function open(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  return { doc, base }
}

const parts = (bytes: Uint8Array) => unzipSync(bytes)
const same = (a: Uint8Array | undefined, b: Uint8Array | undefined) =>
  !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i])
/** the slide parts in presentation order */
async function slideXml(bytes: Uint8Array): Promise<string[]> {
  const opened = await openPptx(bytes)
  const zip = parts(bytes)
  return opened.deck.slides.map((s) => strFromU8(zip[s.path]!))
}
/** replace a text element's text (and drop its runs, which would win otherwise) */
function setText(el: TextElement, text: string) {
  el.text = text
  delete el.paragraphs
}
const textOf = (doc: { pages: { elements: unknown[] }[] }, page: number) =>
  (doc.pages[page]!.elements as TextElement[]).filter((e) => e.type === 'text').map((e) => e.text)

describe('saving onto the original pptx', () => {
  it('an unchanged deck saves every part unchanged', async () => {
    const original = business()
    const { doc, base } = await open(original)
    const { bytes } = await savePptxOnto(doc, base)
    const before = parts(original)
    const after = parts(bytes)
    const kept = Object.keys(before).filter((n) =>
      /^ppt\/(slides|slideLayouts|slideMasters|theme|notesSlides|media)\//.test(n),
    )
    expect(kept.length).toBeGreaterThan(10)
    for (const name of kept) expect(same(before[name], after[name]), name).toBe(true)
  })

  it('saving a pptx keeps untouched slides byte-identical', async () => {
    const original = business()
    const { doc, base } = await open(original)
    const agenda = doc.pages[1]!.elements.find(
      (e) => e.type === 'text' && e.text === 'Agenda',
    ) as TextElement
    setText(agenda, 'Plan')
    const { bytes } = await savePptxOnto(doc, base)
    const was = await slideXml(original)
    const now = await slideXml(bytes)
    expect(now).toHaveLength(5)
    for (const i of [0, 2, 3, 4]) expect(now[i], `slide ${i + 1}`).toBe(was[i])
    expect(now[1]).toContain('Plan')
    expect(now[1]).not.toContain('>Agenda<')
    // the bulleted body next to it is untouched
    expect(now[1]).toContain('Financial results')
    const back = (await importPptx(bytes)).doc
    expect(textOf(back, 1)).toContain('Plan')
  })

  // Found by the corpus sweep (LibreOffice's embedded.pptx, an OLE object): an object the
  // editor shows without a picture (src '') was deleted from its slide when it moved,
  // because the picture writer skips frames with nothing to show
  it('a moved object without a picture stays on its slide', async () => {
    const { createImage } = await import('@gladoffice/artboard/model')
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const made = createDocument({ width: 1920, height: 1080, name: 'Object' })
    made.pages[0]!.elements.push(createImage({ src: png, x: 100, y: 100, width: 200, height: 200 }))
    const { doc, base } = await open((await exportPptx(made)).bytes)
    const object = doc.pages[0]!.elements.find((e) => e.type === 'image')!
    // as imported when its preview cannot be shown
    if (object.type === 'image') object.src = ''
    base.snapshot = structuredClone(doc)
    object.x += 40
    const { bytes, notice } = await savePptxOnto(doc, base)
    const [slide] = await slideXml(bytes)
    expect(slide).toContain('<p:pic>')
    // only its frame moved: the original is patched in place, nothing is lost
    expect(notice).toEqual([])
    expect(slide).toContain(`<a:off x="${(100 + 40) * 6350}"`)
  })

  it('a changed object without a picture stays, and the save says its change is lost', async () => {
    const { createImage } = await import('@gladoffice/artboard/model')
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const made = createDocument({ width: 1920, height: 1080, name: 'Object' })
    made.pages[0]!.elements.push(createImage({ src: png, x: 100, y: 100, width: 200, height: 200 }))
    const { doc, base } = await open((await exportPptx(made)).bytes)
    const object = doc.pages[0]!.elements.find((e) => e.type === 'image')!
    if (object.type === 'image') object.src = ''
    base.snapshot = structuredClone(doc)
    // a change its shape cannot take: it would be written again
    if (object.type === 'image') object.radius = 20
    const { bytes, notice } = await savePptxOnto(doc, base)
    expect((await slideXml(bytes))[0]).toContain('<p:pic>')
    expect(notice).toContainEqual({
      page: 0,
      kind: 'image-source',
      element: object.name ?? object.id,
    })
  })

  // A changed picture is removed and written again; when its picture did not load the
  // writer adds nothing (the save's notice is not shown), so it vanished from its slide
  it('all-caps text saves as PowerPoint caps, not as capital letters', async () => {
    const { createText } = await import('@gladoffice/artboard/model')
    const made = createDocument({ width: 1920, height: 1080, name: 'Caps' })
    made.pages[0]!.elements.push(
      createText({ text: 'Quarterly review', x: 100, y: 100, width: 600, height: 80 }),
    )
    const box = made.pages[0]!.elements[0] as TextElement
    box.textTransform = 'uppercase'
    const exported = (await exportPptx(made)).bytes
    const [slide] = await slideXml(exported)
    expect(slide).toContain('cap="all"')
    expect(slide).toContain('>Quarterly review</a:t>')
    // and it opens again as caps over the letters as typed
    const { doc } = await open(exported)
    const back = doc.pages[0]!.elements.find((e) => e.type === 'text') as TextElement
    expect(back.textTransform).toBe('uppercase')
    expect(back.text).toBe('Quarterly review')
  })

  it('all caps on part of the text round-trips as cap="all" on those runs', async () => {
    const { createText } = await import('@gladoffice/artboard/model')
    const made = createDocument({ width: 1920, height: 1080, name: 'Caps' })
    const box = createText({ text: 'Quarterly review', x: 100, y: 100, width: 600, height: 80 })
    box.paragraphs = [
      { runs: [{ text: 'Quarterly ' }, { text: 'review', textTransform: 'uppercase' }] },
    ]
    made.pages[0]!.elements.push(box)
    const exported = (await exportPptx(made)).bytes
    const [slide] = await slideXml(exported)
    expect(slide!.match(/cap="all"/g)).toHaveLength(1)
    expect(slide).toMatch(/cap="all"[^>]*>(?:(?!<\/a:r>)[\s\S])*>review<\/a:t>/)
    const { doc } = await open(exported)
    const back = doc.pages[0]!.elements.find((e) => e.type === 'text') as TextElement
    expect(back.textTransform).toBeUndefined()
    expect(back.paragraphs![0]!.runs).toEqual([
      expect.objectContaining({ text: 'Quarterly ' }),
      expect.objectContaining({ text: 'review', textTransform: 'uppercase' }),
    ])
    expect(back.paragraphs![0]!.runs[0]!.textTransform).toBeUndefined()
  })

  it('a changed picture that cannot be loaded stays on its slide', async () => {
    const { createImage } = await import('@gladoffice/artboard/model')
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const made = createDocument({ width: 1920, height: 1080, name: 'Picture' })
    made.pages[0]!.elements.push(createImage({ src: png, x: 100, y: 100, width: 200, height: 200 }))
    const { doc, base } = await open((await exportPptx(made)).bytes)
    const picture = doc.pages[0]!.elements.find((e) => e.type === 'image')!
    if (picture.type === 'image') picture.src = 'blob:gladoffice/missing'
    base.snapshot = structuredClone(doc)
    // a change its shape cannot take: the picture must be written again
    if (picture.type === 'image') picture.radius = 20
    const { bytes, notice } = await savePptxOnto(doc, base)
    expect(notice.length).toBeGreaterThan(0)
    const [slide] = await slideXml(bytes)
    expect(slide).toContain('<p:pic>')
  })

  it('a moved or resized chart keeps its chart, only its frame changes', async () => {
    const original = read('fixtures/generated/chart-deck.pptx')
    const { doc, base } = await open(original)
    const chart = doc.pages[0]!.elements.find((el) => el.type === 'image')!
    chart.x += 40
    chart.width += 20
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const [slide] = await slideXml(saved.bytes)
    expect(slide).toContain('<c:chart ')
    expect(slide).not.toContain('<p:pic>')
    const frame = /<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/.exec(slide)![0]
    expect(frame).toContain(`<a:off x="${914400 + 40 * 6350}" y="1828800"/>`)
    expect(frame).toContain(`cx="${3657600 + 20 * 6350}"`)
    // the chart's own parts are untouched
    for (const [name, bytes] of Object.entries(parts(original)))
      if (name.includes('/charts/')) expect(same(parts(saved.bytes)[name], bytes)).toBe(true)
  })

  it('a moved, resized or animated Office chart keeps its workbook and its chart part', async () => {
    const original = read('fixtures/slides/05-charts.pptx')
    const { doc, base } = await open(original)
    // the first is shown as a picture, the second is an editable chart
    const [, picture, chart] = doc.pages[0]!.elements
    expect([picture!.type, chart!.type]).toEqual(['image', 'chart'])
    chart!.x += 40
    chart!.width -= 20
    for (const [order, el] of [picture!, chart!].entries())
      el.animation = { effect: 'fade', trigger: 'click', order, duration: 500, delay: 0 }
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const [before, after] = [parts(original), parts(saved.bytes)]
    for (const name of Object.keys(before))
      if (/^ppt\/(charts|embeddings)\//.test(name))
        expect(same(after[name], before[name]), name).toBe(true)
    expect(Object.keys(after).filter((n) => /^ppt\/charts\/chart/.test(n))).toHaveLength(8)
    const slide = (await slideXml(saved.bytes))[0]!
    expect(slide).toContain(`<a:off x="${6217920 + 40 * 6350}" y="1280160"/>`)
    expect(slide).toMatch(/spid="3"[\s\S]*spid="4"/)
  })

  it('deleting a slide others link to leaves no link to it, and keeps the text that was linked', async () => {
    const { doc, base } = await open(read('fixtures/slides/10-notes-sections-links.pptx'))
    const agenda = textOf(doc, 1)
    // the agenda links to it; the last slide goes first, so the slides move too
    doc.pages.splice(4, 1)
    doc.pages.unshift(doc.pages.pop()!)
    const saved = await savePptxOnto(doc, base)
    const { archive } = await openPptx(saved.bytes)
    for (const part of archive.entries.keys())
      for (const rel of archive.readRels(part).values())
        if (rel.targetMode !== 'External')
          expect(archive.has(resolveTarget(part, rel.target)), `${part}: ${rel.target}`).toBe(true)
    const back = (await importPptx(saved.bytes)).doc
    expect(textOf(back, 2)).toEqual(agenda)
    // saved again after an edit there, the other links still lead where they did
    const xml = archive.readText('ppt/slides/slide2.xml')!
    expect(xml.match(/<a:hlinkClick\b/g)).toHaveLength(5)
    expect(saved.notice).toEqual([])
  })

  it('a slide deleted, saved and brought back has the links to it again', async () => {
    const { doc, base } = await open(read('fixtures/slides/10-notes-sections-links.pptx'))
    const full = structuredClone(doc)
    doc.pages.splice(4, 1)
    const first = await savePptxOnto(doc, base)
    const links = async (bytes: Uint8Array) =>
      (await slideXml(bytes))[1]!.match(/hlinksldjump/g)?.length
    expect(await links(first.bytes)).toBe(4)
    // saved again without it, nothing is written again for the links that lead nowhere
    const same = await savePptxOnto(doc, { ...first, snapshot: structuredClone(doc) })
    expect(await slideXml(same.bytes)).toEqual(await slideXml(first.bytes))
    const { bytes, notice } = await savePptxOnto(full, { ...first, snapshot: doc })
    expect(notice).toEqual([])
    expect(await links(bytes)).toBe(5)
    const back = (await importPptx(bytes)).doc
    // a text box and its first run may say the same link, so each target counts once
    const targets = (d: typeof doc) =>
      new Set(
        [...JSON.stringify(d.pages[1]).matchAll(/page"?:"?([\w-]+)/g)].map(([, id]) =>
          d.pages.findIndex((p) => p.id === id),
        ),
      )
    expect(targets(back)).toEqual(targets(full))
    expect(targets(full)).toContain(4)
  })

  it('line breaks in alt text open as such and are written as references, and a decorative picture stays one', async () => {
    const zip = unzipSync(read('fixtures/slides/07-images-crop-rotate-mask.pptx'))
    const name = 'ppt/slides/slide1.xml'
    let n = 0
    zip[name] = strToU8(
      strFromU8(zip[name]!).replace(/ descr="[^"]*"\/>/g, (tag) =>
        ++n === 1
          ? ' descr="A field&#xA;&#xA;by the &quot;sea&quot;"/>'
          : n === 2
            ? ' descr=""><a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst></p:cNvPr>'
            : tag,
      ),
    )
    const { doc, base } = await open(zipSync(zip))
    const pictures = doc.pages[0]!.elements.filter((e) => e.type === 'image')
    expect(pictures.slice(0, 2).map((e) => e.alt)).toEqual(['A field\n\nby the "sea"', ''])
    for (const e of pictures.slice(0, 2)) e.radius = 20
    const { bytes } = await savePptxOnto(doc, base)
    const xml = (await slideXml(bytes))[0]!
    expect(xml).toContain('descr="A field&#10;&#10;by the &quot;sea&quot;"')
    expect(xml.match(/<adec:decorative\b[^>]*val="1"/g)).toHaveLength(1)
    const back = (await importPptx(bytes)).doc.pages[0]!.elements
    expect(back.flatMap((e) => (e.type === 'image' ? [e.alt] : []))).toEqual(
      pictures.map((e) => e.alt),
    )
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
  })

  it("a picture's description is its alt text, kept when it is replaced or its slide is duplicated", async () => {
    const { doc, base } = await open(read('fixtures/slides/07-images-crop-rotate-mask.pptx'))
    const page = doc.pages[0]!
    const pictures = page.elements.filter((e) => e.type === 'image')
    expect(pictures.map((e) => e.alt)).toContain('landscape.jpg')
    const copy = structuredClone(page)
    copy.id = uid()
    for (const e of copy.elements) e.id = uid()
    doc.pages.push(copy)
    pictures[0]!.alt = 'A "quiet" harbour'
    pictures[0]!.src =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const { bytes } = await savePptxOnto(doc, base)
    expect((await slideXml(bytes))[0]).toContain('descr="A &quot;quiet&quot; harbour"')
    const alts = (p: Page) => p.elements.flatMap((e) => (e.type === 'image' ? [e.alt] : []))
    const back = (await importPptx(bytes)).doc.pages
    expect(alts(back[0]!)).toEqual(alts(page))
    expect(alts(back.at(-1)!)).toEqual(alts(copy))
  })

  it('a chart whose data changed gets them in the cells of its workbook, save after save', async () => {
    const original = read('fixtures/slides/05-charts.pptx')
    const { doc, base } = await open(original)
    const chart = doc.pages[0]!.elements.find((el) => el.type === 'chart')!
    if (chart.type === 'chart') chart.chart.series[0]!.values[0] = 123
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const books = (bytes: Uint8Array) =>
      Object.entries(parts(bytes)).filter(([name]) => /^ppt\/embeddings\/./.test(name))
    const before = books(original)
    const after = books(saved.bytes)
    expect(after).toHaveLength(before.length)
    // the other charts keep theirs byte for byte
    const changed = after.filter(([, bytes]) => !before.some(([, old]) => same(old, bytes)))
    expect(changed).toHaveLength(1)
    const workbook = unzipSync(changed[0]![1])
    expect(strFromU8(workbook['xl/worksheets/sheet1.xml']!)).toContain('s="1"><v>123</v>')
    expect(workbook['xl/styles.xml']).toBeDefined()
    const again = structuredClone(doc)
    const next = again.pages[0]!.elements.find((el) => el.type === 'chart')!
    if (next.type === 'chart') next.chart.series[0]!.values[0] = 124
    const second = await savePptxOnto(again, {
      bytes: saved.bytes,
      source: saved.source,
      snapshot: doc,
    })
    expect(second.notice).toEqual([])
    expect(books(second.bytes)).toHaveLength(before.length)
  })

  it('a chart whose title changed keeps its workbook, and an .xlsb is replaced, and that said, only for data', async () => {
    const zip = parts(read('fixtures/slides/05-charts.pptx'))
    const at = 'ppt/embeddings/Microsoft_Excel_Sheet2.xlsx'
    const binary = at.replace(/x$/, 'b')
    zip[binary] = strToU8('BINARY WORKBOOK')
    delete zip[at]
    for (const [name, bytes] of Object.entries(zip))
      if (/^ppt\/charts\/_rels\//.test(name))
        zip[name] = strToU8(strFromU8(bytes).replace('Sheet2.xlsx', 'Sheet2.xlsb'))
    zip['[Content_Types].xml'] = strToU8(
      strFromU8(zip['[Content_Types].xml']!).replace(
        '</Types>',
        '<Default Extension="xlsb" ContentType="application/vnd.ms-excel.sheet.binary.macroEnabled.12"/></Types>',
      ),
    )
    const { doc, base } = await open(zipSync(zip))
    const chart = doc.pages[0]!.elements.find((el) => el.type === 'chart')!
    if (chart.type === 'chart') chart.chart.title = 'Another title'
    const titled = await savePptxOnto(structuredClone(doc), base)
    expect(titled.notice).toEqual([])
    const binaries = (bytes: Uint8Array) =>
      Object.entries(parts(bytes)).flatMap(([name, part]) => (/\.xlsb$/.test(name) ? [part] : []))
    expect(binaries(titled.bytes).map((part) => same(part, zip[binary]!))).toEqual([true])
    if (chart.type === 'chart') chart.chart.series[0]!.values[0] = 123
    const saved = await savePptxOnto(doc, base)
    expect(exportLosses(saved.notice)).toMatchObject({ lost: [], effects: [], workbooks: 1 })
    expect(binaries(saved.bytes)).toEqual([])
  })

  it('a moved or turned group keeps its children, only its frame changes', async () => {
    const original = read('packages/pptx-artboard/tests/fixtures/group-tiff.pptx')
    const { doc, base } = await open(original)
    const group = doc.pages[0]!.elements.find((el) => el.type === 'group')!
    group.x += 40
    group.rotation += 15
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toEqual([])
    const [slide] = await slideXml(saved.bytes)
    const [before] = await slideXml(original)
    const children = (xml: string) =>
      xml.slice(xml.indexOf('<p:pic>'), xml.lastIndexOf('</p:grpSp>'))
    expect(children(slide!)).toBe(children(before!))
    const frame = /<p:grpSpPr>[\s\S]*?<\/p:grpSpPr>/g
    expect([...slide!.matchAll(frame)][1]![0]).toBe(
      '<p:grpSpPr><a:xfrm rot="900000"><a:off x="' +
        (635000 + 40 * 6350) +
        '" y="635000"/><a:ext cx="2540000" cy="1270000"/><a:chOff x="635000" y="635000"/>' +
        '<a:chExt cx="2540000" cy="1270000"/></a:xfrm></p:grpSpPr>',
    )
    expect(parts(saved.bytes)['ppt/media/image1.tiff']).toEqual(
      parts(original)['ppt/media/image1.tiff'],
    )
  })

  it('a changed group keeps unsupported pictures and their media', async () => {
    const original = read('packages/pptx-artboard/tests/fixtures/group-tiff.pptx')
    const { doc, base } = await open(original)
    const group = doc.pages[0]!.elements.find((el) => el.type === 'group')!
    expect(group.children.find((el) => el.type === 'image')).toMatchObject({ src: '' })
    const shape = group.children.find((el) => el.type === 'shape') as ShapeElement
    shape.fill = '#00ff00'
    const saved = await savePptxOnto(doc, base)
    // only the changed shape is written again: the picture stays as it was
    expect(saved.notice).toEqual([])
    const [slide] = await slideXml(saved.bytes)
    expect(slide).toContain('<a:srgbClr val="00FF00"/>')
    const back = await openPptx(saved.bytes)
    const elements = back.deck.slides[0]!.elements
    expect(elements).toHaveLength(1)
    expect(elements[0]).toMatchObject({ type: 'group' })
    if (elements[0]!.type !== 'group') throw new Error('The source group was lost')
    expect(elements[0]!.children.map((el) => el.type)).toEqual(['picture', 'shape'])
    expect(parts(saved.bytes)['ppt/media/image1.tiff']).toEqual(
      parts(original)['ppt/media/image1.tiff'],
    )
    expect(saved.source.pages[doc.pages[0]!.id]!.elements[group.id]).toEqual(
      base.source.pages[doc.pages[0]!.id]!.elements[group.id],
    )
  })

  it('a moved group keeps all children when one picture cannot load', async () => {
    const original = read('packages/pptx-artboard/tests/fixtures/group-tiff.pptx')
    const { doc, base } = await open(original)
    const group = doc.pages[0]!.elements.find((el) => el.type === 'group')!
    const picture = group.children.find((el) => el.type === 'image')!
    // A picture replacement whose browser URL is no longer available at save time.
    picture.src = 'blob:gladoffice/missing'
    group.x += 40
    const saved = await savePptxOnto(doc, base)
    expect(saved.notice).toContainEqual({
      page: 0,
      kind: 'image-source',
      element: picture.name ?? picture.id,
    })
    const back = await openPptx(saved.bytes)
    const elements = back.deck.slides[0]!.elements
    expect(elements).toHaveLength(1)
    expect(elements[0]).toMatchObject({ type: 'group' })
    if (elements[0]!.type !== 'group') throw new Error('The source group was lost')
    expect(elements[0]!.children.map((el) => el.type)).toEqual(['picture', 'shape'])
    expect(parts(saved.bytes)['ppt/media/image1.tiff']).toEqual(
      parts(original)['ppt/media/image1.tiff'],
    )
  })

  it('a chart survives when another element on its slide changes', async () => {
    const original = read('fixtures/generated/chart-deck.pptx')
    const { doc, base } = await open(original)
    const title = doc.pages[0]!.elements.find((e) => e.type === 'text') as TextElement
    setText(title, 'Yearly numbers')
    const { bytes } = await savePptxOnto(doc, base)
    const before = parts(original)
    const after = parts(bytes)
    const charts = Object.keys(before).filter((n) => n.startsWith('ppt/charts/'))
    expect(charts.length).toBeGreaterThan(0)
    for (const name of charts) expect(same(before[name], after[name]), name).toBe(true)
    const [slide] = await slideXml(bytes)
    expect(slide).toContain('graphicFrame')
    expect(slide).toContain('Yearly numbers')
  })

  it('deleting and moving slides edits the original deck', async () => {
    const original = business()
    const { doc, base } = await open(original)
    const was = await slideXml(original)
    // drop slide 2, bring the last slide to the front, add a new one at the end
    const [first, , third, fourth, last] = doc.pages
    const added = createPage()
    added.elements.push(createShape({ shapeId: 'rect', fill: '#ff0000', x: 10, y: 10 }))
    doc.pages = [last!, first!, third!, fourth!, added]
    const { bytes } = await savePptxOnto(doc, base)
    const now = await slideXml(bytes)
    expect(now).toHaveLength(5)
    expect(now.slice(0, 4)).toEqual([was[4], was[0], was[2], was[3]])
    expect(now[4]).toContain('FF0000')
  })

  it('a changed element keeps its place in the stacking order', async () => {
    const deck = createDocument({ width: 1920, height: 1080, name: 'Stack' })
    deck.pages[0]!.elements.push(
      createShape({ shapeId: 'rect', fill: '#111111', x: 0, y: 0, width: 600, height: 400 }),
      createShape({ shapeId: 'circle', fill: '#222222', x: 100, y: 100, width: 300, height: 300 }),
      createShape({
        shapeId: 'triangle',
        fill: '#333333',
        x: 200,
        y: 200,
        width: 300,
        height: 300,
      }),
    )
    const original = (await exportPptx(deck)).bytes
    const { doc, base } = await open(original)
    ;(doc.pages[0]!.elements[0] as ShapeElement).fill = '#abcdef'
    const { bytes } = await savePptxOnto(doc, base)
    const els = (await openPptx(bytes)).deck.slides[0]!.elements as PptxShape[]
    expect(els.map((e) => e.presetGeometry)).toEqual(['rect', 'ellipse', 'triangle'])
    expect(els[0]!.fill).toMatchObject({ type: 'solid', color: '#ABCDEF' })
  })

  /** A one-slide deck of three overlapping shapes, opened as a base. */
  async function stack() {
    const deck = createDocument({ width: 960, height: 540, name: 'Stack' })
    deck.pages[0]!.elements.push(
      createShape({ shapeId: 'rect', fill: '#111111', x: 0, y: 0, width: 600, height: 400 }),
      createShape({ shapeId: 'circle', fill: '#222222', x: 100, y: 100, width: 300, height: 300 }),
      createShape({
        shapeId: 'triangle',
        fill: '#333333',
        x: 200,
        y: 200,
        width: 300,
        height: 300,
      }),
    )
    return open((await exportPptx(deck)).bytes)
  }
  const geometry = async (bytes: Uint8Array) =>
    ((await openPptx(bytes)).deck.slides[0]!.elements as PptxShape[]).map((e) => e.presetGeometry)

  it('bringing an unchanged object to the front survives the save', async () => {
    const { doc, base } = await stack()
    const els = doc.pages[0]!.elements
    els.push(els.shift()!)
    const { bytes } = await savePptxOnto(doc, base)
    expect(await geometry(bytes)).toEqual(['ellipse', 'triangle', 'rect'])
  })

  it('sending an unchanged object to the back survives the save', async () => {
    const { doc, base } = await stack()
    const els = doc.pages[0]!.elements
    els.unshift(els.pop()!)
    const { bytes } = await savePptxOnto(doc, base)
    expect(await geometry(bytes)).toEqual(['triangle', 'rect', 'ellipse'])
    // a second save onto the result keeps it
    const again = await open(bytes)
    expect(await geometry((await savePptxOnto(again.doc, again.base)).bytes)).toEqual([
      'triangle',
      'rect',
      'ellipse',
    ])
  })

  it('a new stacking order and a changed object both survive the save', async () => {
    const { doc, base } = await stack()
    const els = doc.pages[0]!.elements
    els.push(els.shift()!)
    ;(els[0] as ShapeElement).fill = '#abcdef'
    const { bytes } = await savePptxOnto(doc, base)
    const saved = (await openPptx(bytes)).deck.slides[0]!.elements as PptxShape[]
    expect(saved.map((e) => e.presetGeometry)).toEqual(['ellipse', 'triangle', 'rect'])
    expect(saved[0]!.fill).toMatchObject({ type: 'solid', color: '#ABCDEF' })
  })

  it('a new slide size is saved, whether or not the content was scaled', async () => {
    for (const scale of [false, true]) {
      const { doc, base } = await stack()
      const from = { width: doc.width, height: doc.height }
      doc.width = 720
      doc.height = 960
      if (scale) for (const page of doc.pages) resizePageContent(page, from, doc)
      const { bytes } = await savePptxOnto(doc, base)
      const back = (await importPptx(bytes)).doc
      expect([back.width, back.height], `scaled: ${scale}`).toEqual([720, 960])
      const first = back.pages[0]!.elements[0]!
      const expected = doc.pages[0]!.elements[0]!
      expect(Math.round(first.width), `scaled: ${scale}`).toBe(Math.round(expected.width))
    }
  })

  it('animations never point at a replaced shape', async () => {
    const deck = createDocument({ width: 1920, height: 1080, name: 'Animated' })
    const a = createShape({ shapeId: 'rect', fill: '#111111', x: 0, y: 0 })
    const b = createShape({ shapeId: 'circle', fill: '#222222', x: 400, y: 0 })
    a.animation = { effect: 'fade', duration: 500, delay: 0, trigger: 'click', order: 1 }
    b.animation = { effect: 'zoom', duration: 500, delay: 0, trigger: 'click', order: 2 }
    deck.pages[0]!.elements.push(a, b)
    const original = (await exportPptx(deck)).bytes
    const { doc, base } = await open(original)
    ;(doc.pages[0]!.elements[0] as ShapeElement).fill = '#abcdef'
    const { bytes } = await savePptxOnto(doc, base)
    const slide = (await openPptx(bytes)).deck.slides[0]!
    const spids = new Set(slide.elements.map((e) => elementSpid(e)))
    const anims = getSlideAnimations(slide)
    expect(anims.map((x) => x.effect)).toEqual(['fade', 'zoom'])
    for (const anim of anims) expect(spids.has(anim.spid)).toBe(true)
  })

  it('an animation on a new flattened group plays on every shape of it after a save', async () => {
    const deck = createDocument({ width: 1920, height: 1080, name: 'Grouped' })
    deck.pages[0]!.elements.push(
      createShape({ shapeId: 'rect', fill: '#111111', x: 0, y: 0 }),
      createShape({ shapeId: 'circle', fill: '#222222', x: 400, y: 0 }),
    )
    const { doc, base } = await open((await exportPptx(deck)).bytes)
    const children = doc.pages[0]!.elements.splice(0, 2)
    doc.pages[0]!.elements.push({
      ...createShape({ opacity: 0.5 }),
      type: 'group',
      x: 0,
      y: 0,
      width: 600,
      height: 200,
      children,
      animation: { effect: 'fade', duration: 500, delay: 0, trigger: 'click', order: 1 },
    } as never)
    const { bytes } = await savePptxOnto(doc, base)
    const slide = (await openPptx(bytes)).deck.slides[0]!
    const animated = new Set(getSlideAnimations(slide).map((x) => x.spid))
    expect(slide.elements.map((e) => animated.has(elementSpid(e)!))).toEqual([true, true])
  })

  it('a second save starts from the first one', async () => {
    const original = business()
    const { doc, base } = await open(original)
    setText(doc.pages[1]!.elements.find((e) => e.type === 'text') as TextElement, 'Plan')
    const first = await savePptxOnto(doc, base)
    const rebased: PptxBase = {
      bytes: first.bytes,
      source: first.source,
      snapshot: structuredClone(doc),
    }
    const second = await savePptxOnto(doc, rebased)
    expect(await slideXml(second.bytes)).toEqual(await slideXml(first.bytes))
  })

  // notes are written only when they differ from the snapshot: an edit and a clear must reach
  // the file, or deleted confidential notes stay in a deck the user shares
  it('edited or cleared notes on an imported slide are saved', async () => {
    const made = createDocument({ width: 1920, height: 1080, name: 'Notes' })
    made.pages.push(createPage(), createPage())
    made.pages[0]!.notes = 'Old opening'
    made.pages[1]!.notes = 'Confidential: price floor 40'
    made.pages[2]!.notes = 'Keep me'
    const { doc, base } = await open((await exportPptx(made)).bytes)
    expect(doc.pages.map((p) => p.notes)).toEqual([
      'Old opening',
      'Confidential: price floor 40',
      'Keep me',
    ])
    doc.pages[0]!.notes = 'New opening'
    doc.pages[1]!.notes = ''
    const { bytes } = await savePptxOnto(doc, base)
    const back = (await importPptx(bytes)).doc
    expect(back.pages[0]!.notes).toBe('New opening')
    expect(back.pages[1]!.notes ?? '').toBe('')
    expect(back.pages[2]!.notes).toBe('Keep me')
    const notesXml = Object.entries(parts(bytes))
      .filter(([name]) => name.startsWith('ppt/notesSlides/'))
      .map(([, data]) => strFromU8(data))
      .join('')
    expect(notesXml).not.toContain('price floor')
  })

  it('an edit elsewhere on a slide leaves its notes part byte-identical', async () => {
    const made = createDocument({ width: 1920, height: 1080, name: 'Notes' })
    made.pages[0]!.notes = 'Say hello'
    made.pages[0]!.elements.push(createShape({ x: 100, y: 100, fill: '#123456' }))
    const original = (await exportPptx(made)).bytes
    const { doc, base } = await open(original)
    ;(doc.pages[0]!.elements[0] as ShapeElement).x += 50
    const { bytes } = await savePptxOnto(doc, base)
    expect((await slideXml(bytes))[0]).toContain(`<a:off x="${150 * 6350}"`)
    const before = parts(original)
    const after = parts(bytes)
    const notes = Object.keys(before).filter((n) => /^ppt\/notesSlides\/[^/]+\.xml$/.test(n))
    expect(notes).toHaveLength(1)
    for (const name of notes) expect(same(before[name], after[name]), name).toBe(true)
  })
})
