// SPDX-License-Identifier: Apache-2.0
// Objects of a slide pasted into another deck (docs/spec/pptx-mapping.md, Objects of a pasted slide).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import type { ArtboardDocument, ChartElement, Page } from '@gladoffice/artboard/model'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import { clonePageWithNewIds, copiedIds } from '@gladoffice/artboard/utils/resize'
import { slideObjects } from '../src/carried'
import { exportLosses, exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'

const repo = resolve(import.meta.dirname, '../../..')
const read = (path: string) => new Uint8Array(readFileSync(resolve(repo, path)))
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PNG = read('apps/web/public/icon-192.png')

const OBJECT =
  '<p:oleObj name="Worksheet" r:id="rId905" imgW="914400" imgH="914400" progId="Excel.Sheet.12"><p:embed/>' +
  '<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId903"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
  '<p:spPr><a:xfrm><a:off x="7315200" y="1828800"/><a:ext cx="1828800" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj>'
/** as PowerPoint writes it, with the drawing of old versions first */
const WITH_VML =
  '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:v="urn:schemas-microsoft-com:vml" Requires="v">' +
  '<p:oleObj spid="_x0000_s1026" name="Worksheet" r:id="rId905" imgW="914400" imgH="914400" progId="Excel.Sheet.12"><p:embed/></p:oleObj></mc:Choice>' +
  `<mc:Fallback>${OBJECT}</mc:Fallback></mc:AlternateContent>`
const frame = (object: string) =>
  '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="911" name="Object 11"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
  '<p:xfrm><a:off x="7315200" y="1828800"/><a:ext cx="1828800" cy="914400"/></p:xfrm>' +
  `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">${object}</a:graphicData></a:graphic></p:graphicFrame>`

/** a chart that is drawn, one that is editable and an embedded workbook on slide 1 */
function deck(object = OBJECT, book = strToU8('the embedded workbook')): Uint8Array {
  const zip = unzipSync(read('fixtures/slides/05-charts.pptx'))
  const before = (path: string, mark: string, more: string) =>
    (zip[path] = strToU8(strFromU8(zip[path]!).replace(mark, () => more + mark)))
  before('ppt/slides/slide1.xml', '</p:spTree>', frame(object))
  before(
    'ppt/slides/_rels/slide1.xml.rels',
    '</Relationships>',
    `<Relationship Id="rId903" Type="${REL}/image" Target="../media/preview.png"/>` +
      `<Relationship Id="rId905" Type="${REL}/package" Target="../embeddings/own.xlsx"/>`,
  )
  zip['ppt/media/preview.png'] = PNG
  zip['ppt/embeddings/own.xlsx'] = book
  if (!strFromU8(zip['[Content_Types].xml']!).includes('Extension="png"'))
    before('[Content_Types].xml', '<Override', '<Default Extension="png" ContentType="image/png"/>')
  return zipSync(zip)
}
async function open(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  return { doc, base: { bytes, source, snapshot: structuredClone(doc) } satisfies PptxBase }
}
const loadImage = async () => ({ bytes: PNG, ext: 'png' })
const options = { copied: copiedIds, loadImage }
/** the slide as another tab gets and pastes it: JSON, and new ids */
async function pasted(page: Page, base: PptxBase): Promise<Page> {
  const objects = JSON.parse(JSON.stringify(await slideObjects([page], base, copiedIds)))
  const copy = clonePageWithNewIds(page)
  forEachElement(copy, (el) => {
    const extensions = objects[copiedIds.get(el.id)!]
    if (extensions) el.extensions = extensions
  })
  return copy
}
const objectOf = (page: Page) => page.elements.filter((e) => e.type === 'image').at(-1)!
const chartOf = (page: Page) => page.elements.find((e) => e.type === 'chart') as ChartElement

/** the last slide's XML and the file's workbooks, as text, by the slide's objects */
async function written(bytes: Uint8Array) {
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
  const zip = unzipSync(bytes)
  const text = (path: string) => strFromU8(zip[path]!, true)
  const slides = Object.keys(zip).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
  const path = slides.sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).at(-1)!
  const at = (part: string) => part.replace(/([^/]+)$/, '_rels/$1.rels')
  const targets = (part: string) =>
    [...text(at(part)).matchAll(/Target="\.\.\/([^"]+)"/g)].map((m) => `ppt/${m[1]}`)
  const charts = targets(path).filter((p) => p.includes('/charts/'))
  return {
    xml: text(path),
    embedded: targets(path)
      .filter((p) => p.includes('/embeddings/'))
      .map(text),
    books: charts.flatMap(targets).map(text),
    charts: charts.map(text),
  }
}
const blank = () => open(read('fixtures/blank/blank.pptx'))
const sourceBook = (n: number) =>
  strFromU8(unzipSync(deck())[`ppt/embeddings/Microsoft_Excel_Sheet${n}.xlsx`]!, true)

it('a slide pasted into another deck keeps its embedded workbook, its drawn chart and the workbook of its editable chart', async () => {
  const from = await open(deck())
  const { doc, base } = await blank()
  const page = await pasted(from.doc.pages[0]!, from.base)
  const object = objectOf(page)
  Object.assign(object, { x: 96, y: 192, width: 960, height: 480 })
  doc.pages.push(page)
  const saved = await savePptxOnto(structuredClone(doc), base, options)
  expect(saved.notice).toEqual([])
  const now = await written(saved.bytes)
  expect(now.embedded).toEqual(['the embedded workbook'])
  expect(now.xml.match(/<c:chart\b/g)).toHaveLength(2)
  expect([...now.books].sort()).toEqual([sourceBook(1), sourceBook(2)].sort())
  expect(now.xml).toMatch(/name="Object 11"[\s\S]*?<p:xfrm><a:off x="609600" y="1219200"\/>/)

  // the next save finds each in the file, also moved
  const next = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
  object.x += 96
  const again = await savePptxOnto(doc, next, options)
  expect(again.notice).toEqual([])
  expect((await written(again.bytes)).embedded).toEqual(['the embedded workbook'])
})

it('a pasted chart whose value was changed has it in the cells of its own workbook', async () => {
  const from = await open(deck())
  const { doc, base } = await blank()
  const page = await pasted(from.doc.pages[0]!, from.base)
  chartOf(page).chart.series[0]!.values[0] = 4321
  doc.pages.push(page)
  const saved = await savePptxOnto(doc, base, options)
  expect(saved.notice).toEqual([])
  const zip = unzipSync(saved.bytes)
  const cells = Object.entries(zip)
    .filter(([p]) => p.endsWith('.xlsx') && !p.includes('own'))
    .map(([, b]) => strFromU8(unzipSync(b)['xl/worksheets/sheet1.xml']!))
  expect(cells.some((xml) => xml.includes('<v>4321</v>'))).toBe(true)
})

it('a slide cut, saved and pasted back keeps its objects', async () => {
  const { doc, base } = await open(deck())
  const cut = doc.pages.shift()!
  const page = await pasted(cut, base)
  const saved = await savePptxOnto(doc, base, options)
  const next = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
  doc.pages.push(page)
  const back = await savePptxOnto(doc, next, options)
  expect(back.notice).toEqual([])
  expect((await written(back.bytes)).embedded).toEqual(['the embedded workbook'])
})

it('an object pasted into a new design is in its PowerPoint export', async () => {
  const from = await open(deck())
  const doc: ArtboardDocument = { ...from.doc, id: 'new', masters: undefined, layouts: undefined }
  doc.pages = [await pasted(from.doc.pages[0]!, from.base)]
  const made = await exportPptx(doc, { loadImage })
  expect(made.notice).toEqual([])
  const now = await written(made.bytes)
  expect(now.embedded).toEqual(['the embedded workbook'])
  expect(now.books).toContain(sourceBook(2))
})

it('an object is written by its fallback markup, without the drawing of old versions', async () => {
  const from = await open(deck(WITH_VML))
  const { doc, base } = await blank()
  doc.pages.push(await pasted(from.doc.pages[0]!, from.base))
  const { xml, embedded } = await written((await savePptxOnto(doc, base, options)).bytes)
  expect(embedded).toEqual(['the embedded workbook'])
  expect(xml).toContain('<p:oleObj')
  expect(xml).not.toMatch(/Requires="v"|_x0000_s1026/)
})

it('an object pasted without its parts, or changed since, is a picture, and the save says so', async () => {
  const from = await open(deck())
  const { doc, base } = await blank()
  const bare = clonePageWithNewIds(from.doc.pages[0]!)
  const changed = await pasted(from.doc.pages[0]!, from.base)
  objectOf(changed).opacity = 0.5
  for (const [page, pictures, workbooks] of [
    [bare, 2, 1],
    [changed, 1, 0],
  ] as const) {
    const target = { ...structuredClone(doc), pages: [...structuredClone(doc.pages), page] }
    const saved = await savePptxOnto(target, base, options)
    expect(exportLosses(saved.notice)).toMatchObject({ lost: [], pictures, workbooks })
    expect((await written(saved.bytes)).embedded).toEqual([])
    const made = await exportPptx({ ...target, pages: [page] }, { loadImage })
    expect(exportLosses(made.notice)).toMatchObject({ lost: [], pictures, workbooks })
  }
})

it('a slide whose objects have over 20 MB takes none along', async () => {
  const from = await open(deck(OBJECT, new Uint8Array(20 * 1024 * 1024 + 1)))
  const [first, second] = from.doc.pages
  const found = await slideObjects([first!, second!], from.base, copiedIds)
  const on = (page: Page) => page.elements.filter((e) => found[e.id])
  expect(on(first!)).toEqual([])
  expect(on(second!).length).toBeGreaterThan(0)
})
