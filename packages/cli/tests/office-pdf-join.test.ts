// SPDX-License-Identifier: Apache-2.0
import { PDFDocument, PDFName } from 'pdf-lib'
import { expect, it } from 'vitest'
import { joinPdfs } from '../src/exports/office'

const CREATED = new Date('2026-12-01T10:00:00Z')
const MODIFIED = new Date('2026-12-02T11:00:00Z')

async function part(title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([595, 842])
  doc.setTitle(title)
  doc.setAuthor('Ana Ruiz')
  doc.setSubject('Budget')
  doc.setKeywords(['plan', '2027'])
  doc.setCreator('GladOffice Sheets')
  doc.setProducer('GladOffice')
  doc.setCreationDate(CREATED)
  doc.setModificationDate(MODIFIED)
  doc.setLanguage('en-GB')
  return doc.save()
}

it("the joined PDF of several sheets keeps the editor's document properties", async () => {
  const first = await part('Budget 2027')
  const second = await part('Other')
  const bytes = new Uint8Array(first.length + second.length)
  bytes.set(first)
  bytes.set(second, first.length)
  const joined = await PDFDocument.load(await joinPdfs(bytes, [first.length, second.length]), {
    updateMetadata: false,
  })
  expect(joined.getPageCount()).toBe(2)
  expect(joined.getTitle()).toBe('Budget 2027')
  expect(joined.getAuthor()).toBe('Ana Ruiz')
  expect(joined.getSubject()).toBe('Budget')
  expect(joined.getKeywords()).toBe('plan 2027')
  expect(joined.getCreator()).toBe('GladOffice Sheets')
  expect(joined.getProducer()).toBe('GladOffice')
  expect(joined.getCreationDate()).toEqual(CREATED)
  expect(joined.getModificationDate()).toEqual(MODIFIED)
  expect(joined.catalog.lookup(PDFName.of('Lang'))?.toString()).toContain('en-GB')
})
