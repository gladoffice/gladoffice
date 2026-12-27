// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { PDFDocument, PDFName, PDFDict, PDFOperatorNames, PDFOperator, type PDFRef } from 'pdf-lib'
import { expect, it } from 'vitest'
import { convertPdfToXlsx } from '../../src'
import { loadPdfium } from '../helpers/wasm'

it('PDF to Excel separates tagged prices and totals and keeps multiword cells', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  const ctx = doc.context
  const root = ctx.register(ctx.obj({ Type: 'StructTreeRoot' }))
  doc.catalog.set(PDFName.of('StructTreeRoot'), root)
  doc.catalog.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true }))
  page.node.set(PDFName.of('StructParents'), ctx.obj(0))
  const table = ctx.register(ctx.obj({ Type: 'StructElem', S: 'Table', P: root }))
  const parents: PDFRef[] = []
  const rows = []
  for (let r = 0; r < 8; r++) {
    const row = ctx.register(ctx.obj({ Type: 'StructElem', S: 'TR', P: table, Pg: page.ref }))
    rows.push(row)
    const cells = (
      r
        ? ['North West', 'Blue', '8', '$431', '$3,448']
        : ['Sales area', 'Item', 'Qty', 'Unit Price', 'Total']
    ).map((text, c) => {
      const id = parents.length
      const cell = ctx.register(
        ctx.obj({ Type: 'StructElem', S: 'TD', K: id, P: row, Pg: page.ref }),
      )
      parents.push(cell)
      page.pushOperators(
        PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
          PDFName.of('TD'),
          ctx.obj({ MCID: id }).toString(),
        ]),
      )
      page.drawText(text, {
        x: (r ? [50, 160, 240, 327, 371] : [50, 160, 240, 300, 352])[c]!,
        y: 720 - r * 20,
        size: 10,
      })
      page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent))
      return cell
    })
    ctx.lookup(row, PDFDict).set(PDFName.of('K'), ctx.obj(cells))
  }
  ctx.lookup(table, PDFDict).set(PDFName.of('K'), ctx.obj(rows))
  ctx.lookup(root, PDFDict).set(PDFName.of('K'), table)
  ctx
    .lookup(root, PDFDict)
    .set(PDFName.of('ParentTree'), ctx.register(ctx.obj({ Nums: [0, parents] })))
  const { xlsx } = await convertPdfToXlsx(await doc.save(), { pdfium: await loadPdfium() })
  const zip = await JSZip.loadAsync(xlsx)
  const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
  expect(xml).toContain('North West')
  expect(xml).toContain('Unit Price')
  expect(xml).toMatch(/r="D2"[^>]*><v>431<\/v>/)
  expect(xml).toMatch(/r="E2"[^>]*><v>3448<\/v>/)
})
