// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part B: the structure tree over drawn words.
import { JSDOM } from 'jsdom'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFRawStream,
  PDFRef,
  PDFString,
} from 'pdf-lib'
import { expect, it } from 'vitest'
import { asArtifact, type PageRun, PdfTags, type PdfTag } from '../src/tags'
import { addPdfLink, drawWords, embedFaces, loadFontkit, type Word } from '../src'
import { localLoader, pageOperators, subset } from './helpers'

const word = (text: string, x: number, run?: number): Word => ({
  text,
  x,
  top: 10,
  height: 20,
  width: 40,
  size: 16,
  color: [0, 0, 0, 1],
  face: { url: '/Carlito-Regular.ttf', bold: false, italic: false },
  fakeBold: false,
  clip: null,
  run,
})

const name = (key: string) => PDFName.of(key)
/** the structure tree as nested lists: a marked content is its page and number */
function outline(pdf: PDFDocument): unknown {
  const pages = pdf.getPages().map((page) => page.ref)
  const walk = (value: unknown): unknown => {
    const dict = value instanceof PDFRef ? pdf.context.lookup(value, PDFDict) : (value as PDFDict)
    const type = dict.get(name('Type'))
    const page = pages.indexOf(dict.get(name('Pg')) as PDFRef) + 1
    if (type === name('MCR')) return `${page}:${dict.lookup(name('MCID'), PDFNumber).asNumber()}`
    if (type === name('OBJR')) return `${page}:link`
    const held = dict.lookup(name('K'))
    const kids = held instanceof PDFArray ? held.asArray() : [dict.get(name('K'))!]
    return [
      String(dict.get(name('S'))),
      ...kids.map((kid) => (kid instanceof PDFNumber ? `${page}:${kid.asNumber()}` : walk(kid))),
    ]
  }
  return walk(
    pdf.catalog.lookup(name('StructTreeRoot'), PDFDict).get(name('K')) as unknown as PDFRef,
  )
}
it('a paragraph over two pages is one element, in the order of the runs, and the rest is an artifact', async () => {
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.registerFontkit(await loadFontkit())
  const tags = new PdfTags(pdf)
  const heading: PdfTag = { role: 'H1' }
  const paragraph: PdfTag = { role: 'P' }
  const link: PdfTag = { role: 'Link', parent: paragraph }
  const pages: { runs: PageRun[]; words: Word[] }[] = [
    {
      runs: [{ tag: heading }, { tag: paragraph }, { tag: link }],
      words: [word('Title', 0, 0), word('Some', 50, 1), word('text', 100, 1), word('here', 150, 2)],
    },
    { runs: [{ tag: paragraph }], words: [word('Header', 0), word('goes', 50, 0)] },
  ]
  const faces = await embedFaces(
    pdf,
    pages.flatMap((page) => page.words),
    localLoader,
    subset,
  )
  for (const { runs, words } of pages) {
    const page = pdf.addPage([300, 300])
    const open = tags.page(page, runs)
    asArtifact(page, () => page.drawRectangle({ width: 10, height: 10 }))
    if (runs.length > 1)
      tags.link(page, addPdfLink(page, 'https://example.org/', [1, 2, 3, 4])!, link, 'here')
    await drawWords(page, words, 1, faces, open)
  }
  tags.finish({ lang: 'de', title: 'Bericht' })
  const saved = await pdf.save()
  const read = await PDFDocument.load(saved)

  expect(outline(read)).toEqual([
    '/Document',
    ['/H1', '1:0'],
    ['/P', '1:1', ['/Link', '1:2', '1:link'], '2:0'],
  ])
  const first = await pageOperators(saved)
  expect(first.match(/\/\w+ (?:<<[^>]*>> )?B[DM]C|EMC/g)).toEqual([
    '/Artifact BMC',
    'EMC',
    '/H1 <</MCID 0>> BDC',
    'EMC',
    '/P <</MCID 1>> BDC',
    'EMC',
    '/Link <</MCID 2>> BDC',
    'EMC',
  ])
  expect((await pageOperators(saved, 1)).match(/\/\w+ (?:<<[^>]*>> )?B[DM]C/g)).toEqual([
    '/Artifact BMC',
    '/Artifact BMC',
    '/P <</MCID 0>> BDC',
  ])

  expect(read.catalog.lookup(name('Lang'), PDFHexString).decodeText()).toBe('de')
  expect(read.getTitle()).toBe('Bericht')
  // the parent tree leads back from a page's contents and from the link
  const nums = read.catalog
    .lookup(name('StructTreeRoot'), PDFDict)
    .lookup(name('ParentTree'), PDFDict)
    .lookup(name('Nums'), PDFArray)
  const role = (value: unknown) =>
    String(read.context.lookup(value as PDFRef, PDFDict).get(name('S')))
  const at = (key: number) => nums.get(key * 2 + 1)
  const page = read.getPage(0).node
  const own = page.lookup(name('StructParents'), PDFNumber).asNumber()
  expect(read.context.lookup(at(own), PDFArray).asArray().map(role)).toEqual(['/H1', '/P', '/Link'])
  const annotation = page.Annots()!.lookup(0, PDFDict)
  expect(role(at(annotation.lookup(name('StructParent'), PDFNumber).asNumber()))).toBe('/Link')
  expect(annotation.lookup(name('Contents'), PDFHexString).decodeText()).toBe('here')
})

/** a PDF of one page whose structure has an element for each of `tags`, in their order */
async function tagged(tags: PdfTag[], says: Parameters<PdfTags['finish']>[0], link?: PdfTag) {
  const pdf = await PDFDocument.create({ updateMetadata: false })
  const tree = new PdfTags(pdf)
  const page = pdf.addPage([300, 300])
  tree.page(
    page,
    tags.map((tag) => ({ tag })),
  )
  const annotation = addPdfLink(page, 'https://example.org/', [1, 2, 3, 4])!
  if (link) tree.link(page, annotation, link, 'here')
  else page.node.delete(name('Annots'))
  tree.finish(says)
  const read = await PDFDocument.load(await pdf.save())
  const stream = read.catalog.lookup(name('Metadata')) as PDFRawStream | undefined
  return { read, stream, xmp: stream && new TextDecoder().decode(stream.contents) }
}

it('each note has an ID of its own, which leads back to it', async () => {
  const notes = Array.from({ length: 11 }, (): PdfTag => ({ role: 'Note' }))
  const { read } = await tagged([{ role: 'P' }, ...notes], {})
  const names = read.catalog
    .lookup(name('StructTreeRoot'), PDFDict)
    .lookup(name('IDTree'), PDFDict)
    .lookup(name('Names'), PDFArray)
  const ids = notes.map((_, i) => names.lookup(2 * i, PDFString).asString())
  expect(new Set(ids).size).toBe(11)
  // a name tree is searched by halves
  expect([...ids].sort()).toEqual(ids)
  ids.forEach((id, i) => {
    const note = names.lookup(2 * i + 1, PDFDict)
    expect(note.get(name('S'))).toBe(name('Note'))
    expect(note.lookup(name('ID'), PDFString).asString()).toBe(id)
  })
})

it('the title is in the XMP data as it is in the Info', async () => {
  const { stream, xmp } = await tagged([], { title: 'Öl & <Gas>' })
  expect(stream!.dict.get(name('Type'))).toBe(name('Metadata'))
  expect(stream!.dict.get(name('Subtype'))).toBe(name('XML'))
  expect(stream!.dict.has(name('Filter'))).toBe(false)
  const title = new JSDOM(xmp!.replace(/<\?xpacket.*?\?>/g, ''), {
    contentType: 'application/xml',
  }).window.document.getElementsByTagName('dc:title')[0]
  expect(title?.textContent).toBe('Öl & <Gas>')
  expect((await tagged([], { lang: 'de' })).stream).toBeUndefined()
})

it('the PDF/UA mark is only in a file that keeps the rules we can check', async () => {
  const says = { lang: 'de', title: 'Bericht', complete: true }
  const marked = async (tags: PdfTag[], other: Partial<typeof says> = {}, link?: PdfTag) =>
    (await tagged(tags, { ...says, ...other }, link)).xmp?.includes(
      '<pdfuaid:part>1</pdfuaid:part>',
    ) ?? false
  const headings = (...levels: number[]) => levels.map((n): PdfTag => ({ role: `H${n}` }))
  /** the cells of a table, each as the columns and rows it takes, and an `h` for a header */
  const table = (...rows: string[]) => {
    const parent: PdfTag = { role: 'Table' }
    return rows.flatMap((cells) => {
      const row: PdfTag = { role: 'TR', parent }
      return cells.split(' ').map((cell): PdfTag => {
        const [colSpan, rowSpan] = cell.split('x').map((n) => Number.parseInt(n))
        const header = cell.endsWith('h')
        const role = header ? 'TH' : 'TD'
        return { role, parent: row, header, colSpan: colSpan!, rowSpan: rowSpan! }
      })
    })
  }
  const figure: PdfTag = { role: 'Figure', alt: 'The lake' }
  const link: PdfTag = { role: 'Link' }

  expect(await marked([...headings(1, 2, 3, 2, 1, 2), figure, link], {}, link)).toBe(true)
  // what the document lacks
  expect(await marked([figure], { title: ' ' })).toBe(false)
  expect(await marked([figure], { lang: '' })).toBe(false)
  expect(await marked([figure], { lang: 'Deutsch (DE)' })).toBe(false)
  expect(await marked([figure], { complete: false })).toBe(false)
  expect(await marked([figure, { role: 'Figure' }])).toBe(false)
  expect(await marked([{ role: 'Formula', alt: '' }])).toBe(false)
  expect(await marked(headings(2))).toBe(false)
  expect(await marked(headings(1, 3))).toBe(false)
  expect(await marked([figure], { lang: 'en-USA' })).toBe(false)
  // tables whose cells fill their grid, and those with a hole or an overlap
  expect(await marked(table('1x2h 2x1h', '1x1 1x1'))).toBe(true)
  expect(await marked(table('1x1h 1x1h', '1x1'))).toBe(false)
  expect(await marked(table('1x1h 1x2h', '2x1'))).toBe(false)
  expect(await marked(table('1x2h'))).toBe(false)
  // a table whose columns have no names
  expect(await marked(table('1x1 1x1', '1x1 1x1'))).toBe(false)
  expect(await marked(table('1x1h 1x1', '1x1 1x1'))).toBe(false)
  // a link that is in no element, as one in a header
  const outside = await PDFDocument.create({ updateMetadata: false })
  const tree = new PdfTags(outside)
  addPdfLink(outside.addPage(), 'https://example.org/', [1, 2, 3, 4])
  tree.finish(says)
  const held = outside.catalog.lookup(name('Metadata')) as PDFRawStream
  expect(new TextDecoder().decode(held.contents)).not.toContain('pdfuaid')
})

it('words drawn without tags are written as before, with no marked content', async () => {
  const pdf = await PDFDocument.create({ updateMetadata: false })
  pdf.registerFontkit(await loadFontkit())
  const words = [word('Plain', 0)]
  const faces = await embedFaces(pdf, words, localLoader, subset)
  await drawWords(pdf.addPage([300, 300]), words, 1, faces)
  const saved = await pdf.save()
  const read = await PDFDocument.load(saved)
  expect(await pageOperators(saved)).not.toMatch(/BDC|BMC|EMC/)
  expect(read.catalog.get(name('StructTreeRoot'))).toBeUndefined()
})
