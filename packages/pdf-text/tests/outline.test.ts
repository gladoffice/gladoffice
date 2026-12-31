// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef } from 'pdf-lib'
import { addOutline, addPdfLink, outlineTree } from '../src/index'

/** the outline's titles as nested [title, page index, children] from a saved PDF */
async function readOutline(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes)
  const pages = pdf.getPages().map((p) => p.ref)
  const outlines = pdf.catalog.lookup(PDFName.of('Outlines'), PDFDict)
  const walk = (first: PDFRef | undefined): unknown[] => {
    const out: unknown[] = []
    for (let ref = first; ref;) {
      const item = pdf.context.lookup(ref, PDFDict)
      const dest = item.lookup(PDFName.of('Dest'), PDFArray)
      const page = pages.findIndex((p) => p === dest.get(0))
      const y = (dest.get(3) as PDFNumber).asNumber()
      out.push([
        (item.lookup(PDFName.of('Title')) as PDFHexString).decodeText(),
        page,
        y,
        walk(item.get(PDFName.of('First')) as PDFRef | undefined),
      ])
      ref = item.get(PDFName.of('Next')) as PDFRef | undefined
    }
    return out
  }
  return {
    mode: pdf.catalog.get(PDFName.of('PageMode'))?.toString(),
    items: walk(outlines.get(PDFName.of('First')) as PDFRef),
  }
}

describe('PDF bookmarks', () => {
  it('the outline nests the headings by level and points at where each starts', async () => {
    const pdf = await PDFDocument.create()
    const [one, two] = [pdf.addPage([600, 800]), pdf.addPage([600, 800])]
    addOutline(pdf, [
      { title: 'Introduction', level: 1, page: one, top: 72 },
      { title: '  Scope\n of work ', level: 2, page: one, top: 300 },
      { title: 'Details', level: 8, page: two, top: 100 },
      { title: 'Results', level: 1, page: two, top: 400 },
      { title: ' ', level: 2, page: two, top: 500 },
    ])
    const outline = await readOutline(await pdf.save())
    expect(outline.mode).toBe('/UseOutlines')
    expect(outline.items).toEqual([
      ['Introduction', 0, 728, [['Scope of work', 0, 500, [['Details', 1, 700, []]]]]],
      ['Results', 1, 400, []],
    ])
  })

  it('a document without headings gets no outline', async () => {
    const pdf = await PDFDocument.create()
    pdf.addPage()
    addOutline(pdf, [])
    expect(pdf.catalog.get(PDFName.of('Outlines'))).toBeUndefined()
    expect(outlineTree([])).toEqual([])
  })
})

it('a link to a place keeps the zoom and points at the requested height on the target page', async () => {
  const pdf = await PDFDocument.create()
  const from = pdf.addPage([600, 800])
  const to = pdf.addPage([400, 500])
  addPdfLink(from, { page: to, top: 72.5 }, [10, 20, 30, 40])
  const saved = await PDFDocument.load(await pdf.save())
  const link = saved.getPage(0).node.Annots()!.lookup(0, PDFDict)
  expect(link.has(PDFName.of('A'))).toBe(false)
  const dest = link.lookup(PDFName.of('Dest'), PDFArray)
  expect(dest.get(0)).toBe(saved.getPage(1).ref)
  expect(dest.asArray().slice(1).map(String)).toEqual(['/XYZ', 'null', '427.5', 'null'])
})
