// SPDX-License-Identifier: Apache-2.0
// PDF fixtures more than one test file needs. Test-only.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { expect } from 'vitest'
import { loadPdfium } from '../src/formats/pdf'
import { tempDir } from './helpers'

/** A PDF encrypted with a user password that may modify but not copy (PDFium, raw). */
export async function noCopyPdf(): Promise<string> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const page = pdf.addPage([612, 792])
  page.drawText('Private pay', { x: 72, y: 700, font, size: 12 })
  const field = pdf.getForm().createTextField('Salary')
  field.setText('SECRET-VALUE')
  field.addToPage(page, { x: 72, y: 600, width: 200, height: 20 })
  const plain = await pdf.save()
  await loadPdfium()
  const { getPdfium } = await import('@gladoffice/pdf/pdfium')
  const m = (await getPdfium()) as unknown as Record<string, (...a: unknown[]) => number> & {
    pdfium: {
      wasmExports: { malloc(n: number): number; free(p: number): void; memory: WebAssembly.Memory }
    }
  }
  const heap = () => new Uint8Array(m.pdfium.wasmExports.memory.buffer)
  const input = m.pdfium.wasmExports.malloc(plain.length)
  heap().set(plain, input)
  const doc = m.FPDF_LoadMemDocument64!(input, plain.length, '')
  // every permission but copy (bit 5) and accessibility extraction (bit 10)
  const permissions = (0xfffff0fc & ~(1 << 4) & ~(1 << 9)) | 0
  expect(m.EPDF_SetEncryption!(doc, 'user', 'owner', permissions)).toBeTruthy()
  const writer = m.PDFiumExt_OpenFileWriter!()
  expect(m.FPDF_SaveAsCopy!(doc, writer, 2)).toBeTruthy()
  const size = m.PDFiumExt_GetFileWriterSize!(writer)
  const out = m.pdfium.wasmExports.malloc(size)
  m.PDFiumExt_GetFileWriterData!(writer, out, size)
  const bytes = heap().slice(out, out + size)
  m.pdfium.wasmExports.free(out)
  m.PDFiumExt_CloseFileWriter!(writer)
  m.FPDF_CloseDocument!(doc)
  m.pdfium.wasmExports.free(input)
  const path = join(tempDir(), 'no-copy.pdf')
  writeFileSync(path, bytes)
  return path
}
