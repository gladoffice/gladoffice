// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean` of a PDF and the copy permission of `pdf read`, `inspect` and
// `pdf apply`, through the commands (docs/spec/pdf-agent.md, Command line and MCP: Hidden
// data): what clean removes is gone from the written bytes, read back whole.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  concatTransformationMatrix,
  decodePDFRawStream,
  degrees,
  drawObject,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  StandardFonts,
  type PDFObject,
  type PDFRef,
} from 'pdf-lib'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { loadPdfium } from '../src/formats/pdf'
import { run, tempDir } from './helpers'

/**
 * Everything a reader of the file can recover: the raw bytes with their hex strings decoded,
 * and every object pdf-lib parses from them, its strings decoded and its streams inflated.
 */
async function recoverable(bytes: Uint8Array): Promise<string> {
  const raw = Buffer.from(bytes).toString('latin1')
  const parts = [raw]
  for (const [, hex] of raw.matchAll(/<([0-9A-Fa-f\s]{4,})>/g))
    parts.push(PDFHexString.of(hex!.replace(/\s/g, '')).decodeText())
  const walk = (object: PDFObject | undefined): void => {
    if (object instanceof PDFString || object instanceof PDFHexString)
      parts.push(object.decodeText())
    else if (object instanceof PDFArray) object.asArray().forEach(walk)
    else if (object instanceof PDFDict) for (const [, value] of object.entries()) walk(value)
    else if (object instanceof PDFRawStream) {
      walk(object.dict)
      try {
        parts.push(Buffer.from(decodePDFRawStream(object).decode()).toString('latin1'))
      } catch {
        // a filter pdf-lib does not decode: the raw bytes are in parts[0]
      }
    }
  }
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  for (const [, object] of pdf.context.enumerateIndirectObjects()) walk(object)
  return parts.join('\n')
}

function pngBytes(): Uint8Array {
  const p = new PNG({ width: 4, height: 4 })
  p.data.fill(200)
  return PNG.sync.write(p)
}

const text = (s: string) => PDFString.of(s)

/** A note, an attachment and a filled field on the page (what clean leaves). */
async function addContent(pdf: PDFDocument, secret: string): Promise<void> {
  const page = pdf.getPage(0)
  const ctx = pdf.context
  page.node.addAnnot(
    ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [40, 300, 60, 320],
        Contents: text(`${secret}-NOTE`),
        T: text('Ada'),
      }),
    ),
  )
  await pdf.attach(Buffer.from(`${secret}-PAYLOAD`), `${secret}-FILE.csv`, {
    mimeType: 'text/csv',
  })
  const salary = pdf.getForm().createTextField('Salary')
  salary.setText(`${secret}-VALUE`)
  salary.addToPage(page, { x: 72, y: 600, width: 200, height: 20 })
}

/**
 * A page with properties (an Info author, a catalog XMP stream whose /Type is a reference,
 * an XMP stream in the page's resources) and with what clean leaves: a picture drawn under
 * the name /Metadata, a note, an attachment and a filled field (pdf-lib, as another program
 * writes them).
 */
async function hiddenDataPdf(options: { xmp?: boolean } = { xmp: true }): Promise<string> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const page = pdf.addPage([612, 792])
  page.drawText('Private pay', { x: 72, y: 700, font, size: 12 })
  pdf.setAuthor('SECRET-AUTHOR')
  const ctx = pdf.context
  const resources = page.node.Resources()!
  if (options.xmp) {
    const type = ctx.register(PDFName.of('Metadata'))
    const xmp = ctx.stream('<x:xmpmeta>SECRET-XMP</x:xmpmeta>', { Type: type, Subtype: 'XML' })
    pdf.catalog.set(PDFName.of('Metadata'), ctx.register(xmp))
    const pageXmp = ctx.stream('<x:xmpmeta>SECRET-PAGE-XMP</x:xmpmeta>', {
      Type: 'Metadata',
      Subtype: 'XML',
    })
    resources.set(PDFName.of('Metadata'), ctx.register(pageXmp))
  }
  const image = await pdf.embedPng(pngBytes())
  resources.set(PDFName.of('XObject'), ctx.obj({ Metadata: image.ref }))
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(50, 0, 0, 50, 400, 100),
    drawObject('Metadata'),
    popGraphicsState(),
  )
  await addContent(pdf, 'KEPT')
  const path = join(tempDir(), 'hidden.pdf')
  // no object streams: a replaced object stays readable in the raw bytes of its revision
  writeFileSync(path, await pdf.save({ useObjectStreams: false }))
  return path
}

const PROPERTIES = ['SECRET-AUTHOR', 'SECRET-XMP', 'SECRET-PAGE-XMP']

/** Every object number below /Size has an entry in the only cross-reference table. */
function xrefComplete(bytes: Uint8Array): boolean {
  const raw = Buffer.from(bytes).toString('latin1')
  const table = raw.slice(raw.lastIndexOf('\nxref') + 1)
  const size = Number(/\/Size (\d+)/.exec(table)![1])
  let entries = 0
  for (const [, , count] of table.matchAll(/^(\d+) (\d+)\s*$/gm)) entries += Number(count)
  return entries === size
}

describe('gladoffice inspect and clean on a PDF, read back from the bytes', () => {
  it('inspect lists four categories and clean --remove all takes the properties only', async () => {
    const pdf = await hiddenDataPdf()
    const before = await recoverable(readFileSync(pdf))
    for (const secret of PROPERTIES) expect(before, secret).toContain(secret)
    const found = (await run(['inspect', pdf, '--json'])).json().detail.categories
    expect(found.map((c: { id: string }) => c.id)).toEqual([
      'properties',
      'comments',
      'attachments',
      'form-data',
    ])
    expect(found[0].items).toContain('author: SECRET-AUTHOR')
    expect(found[0].items.filter((i: string) => i === 'XMP metadata')).toHaveLength(2)
    const out = join(tempDir(), 'clean.pdf')
    const r = await run(['clean', pdf, '--remove', 'all', '--out', out, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail).toEqual({ removed: ['properties'], not_found: [] })
    const after = readFileSync(out)
    const left = await recoverable(after)
    for (const secret of PROPERTIES) expect(left, secret).not.toContain(secret)
    expect(xrefComplete(after)).toBe(true)
    // the rest stays, and the picture named /Metadata is still drawn
    for (const kept of ['KEPT-NOTE', 'KEPT-PAYLOAD', 'KEPT-VALUE']) expect(left).toContain(kept)
    const read = (await run(['pdf', 'read', out, '--with', 'images', '--json'])).json().detail
    expect(read.pages_read[0].text).toContain('Private pay')
    expect(read.images).toHaveLength(1)
    const again = (await run(['inspect', out, '--json'])).json().detail.categories
    expect(again.map((c: { id: string }) => c.id)).toEqual(['comments', 'attachments', 'form-data'])
  })

  it('clean refuses comments, attachments and form data of a PDF and writes nothing', async () => {
    const pdf = await hiddenDataPdf()
    for (const id of ['comments', 'attachments', 'form-data', 'properties,comments']) {
      const out = join(tempDir(), 'clean.pdf')
      const r = await run(['clean', pdf, '--remove', id, '--out', out, '--json'])
      expect(r.json(), id).toMatchObject({ code: 'unsupported' })
      expect(r.json().message).toContain('not yet proven')
      expect(() => readFileSync(out)).toThrow()
    }
  })

  it('clean rewrites earlier revisions away, even when the PDF has no properties left', async () => {
    const pdf = await hiddenDataPdf({ xmp: false })
    // an incremental update that replaces the Info: the old author stays in the first revision
    const bytes = readFileSync(pdf)
    const raw = bytes.toString('latin1')
    const loaded = await PDFDocument.load(bytes, { updateMetadata: false })
    const info = loaded.context.trailerInfo.Info as PDFRef
    const root = loaded.context.trailerInfo.Root as PDFRef
    const size = loaded.context.largestObjectNumber + 1
    const prev = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(raw)![1])
    const object = `${info.objectNumber} 0 obj\n<< /Producer (x) >>\nendobj\n`
    const at = bytes.length + 1
    const xref = at + object.length
    const update = `\n${object}xref\n0 1\n0000000000 65535 f \n${info.objectNumber} 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<< /Size ${size} /Root ${root.objectNumber} 0 R /Info ${info.objectNumber} 0 R /Prev ${prev} >>\nstartxref\n${xref}\n%%EOF\n`
    writeFileSync(pdf, Buffer.concat([bytes, Buffer.from(update, 'latin1')]))
    expect(await recoverable(readFileSync(pdf))).toContain('SECRET-AUTHOR')
    const found = (await run(['inspect', pdf, '--json'])).json().detail.categories
    expect(found.map((c: { id: string }) => c.id)).not.toContain('properties')
    const out = join(tempDir(), 'share.pdf')
    const r = await run(['clean', pdf, '--remove', 'properties', '--out', out, '--json'])
    expect(r.json().detail).toEqual({ removed: [], not_found: ['properties'] })
    expect(await recoverable(readFileSync(out))).not.toContain('SECRET-AUTHOR')
  })
})

/** A PDF encrypted with a user password that may modify but not copy (PDFium, raw). */
async function noCopyPdf(): Promise<string> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const page = pdf.addPage([612, 792])
  page.drawText('Private pay', { x: 72, y: 700, font, size: 12 })
  await addContent(pdf, 'SECRET')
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

describe('the copy permission through the commands', () => {
  it('pdf read withholds text and form values and refuses content parts without copy', async () => {
    const pdf = await noCopyPdf()
    const plain = await run([
      'pdf',
      'read',
      pdf,
      '--password',
      'user',
      '--with',
      'security',
      '--json',
    ])
    expect(plain.code).toBe(0)
    const detail = plain.json().detail
    expect(detail.security.permissions.copy).toBe(false)
    expect(detail.pages_read[0]).toMatchObject({ text: '', empty_reason: 'withheld' })
    expect(detail.fields).toBeUndefined()
    expect(JSON.stringify(plain.json())).not.toContain('Private pay')
    expect(JSON.stringify(plain.json())).not.toContain('SECRET-VALUE')
    for (const extra of [
      ['--with', 'notes'],
      ['--find', 'pay'],
      ['--with', 'all'],
    ]) {
      const refused = await run(['pdf', 'read', pdf, '--password', 'user', ...extra, '--json'])
      expect(refused.json(), extra.join(' ')).toMatchObject({ code: 'unsupported' })
    }
    const owner = await run(['pdf', 'read', pdf, '--password', 'owner', '--find', 'pay', '--json'])
    expect(owner.json().detail.pages_read[0].text).toContain('Private pay')
    expect(owner.json().detail.matches).toHaveLength(1)
  })

  it('inspect gives counts without items when copying is not allowed', async () => {
    const pdf = await noCopyPdf()
    const user = await run(['inspect', pdf, '--password', 'user', '--json'])
    expect(user.code).toBe(0)
    const categories = user.json().detail.categories
    expect(categories.map((c: { id: string }) => c.id)).toEqual(
      expect.arrayContaining(['comments', 'attachments', 'form-data']),
    )
    for (const category of categories) {
      expect(category.count).toBeGreaterThan(0)
      expect(category.items).toEqual([])
    }
    expect(JSON.stringify(user.json())).not.toContain('SECRET')
    const owner = await run(['inspect', pdf, '--password', 'owner', '--json'])
    expect(JSON.stringify(owner.json())).toContain('SECRET-NOTE')
  })

  it('pdf apply refuses redaction without copy and redacts with the owner password', async () => {
    const pdf = await noCopyPdf()
    const ops = join(tempDir(), 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'pdf_redact_text', page: 1, find: 'Private pay' }]))
    const refused = await run(['pdf', 'apply', pdf, '--ops', ops, '--password', 'user', '--json'])
    expect(refused.code).toBe(1)
    expect(JSON.stringify(refused.json())).toContain('do not allow redaction')
    const out = join(tempDir(), 'redacted.pdf')
    const ok = await run([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops,
      '--password',
      'owner',
      '--out',
      out,
      '--json',
    ])
    expect(ok.code).toBe(0)
    const read = await run(['pdf', 'read', out, '--password', 'owner', '--json'])
    expect(read.json().detail.pages_read[0].text).not.toContain('Private pay')
  })
})

describe('pdf read --with images', () => {
  it('pdf read gives a rotated picture inside a rotated form its displayed box', async () => {
    const inner = await PDFDocument.create()
    const page = inner.addPage([400, 400])
    const image = await inner.embedPng(pngBytes())
    // 100 x 100 at +45 degrees about (200, 130)
    page.drawImage(image, { x: 200, y: 130, width: 100, height: 100, rotate: degrees(45) })
    const pdf = await PDFDocument.create()
    const [form] = await pdf.embedPdf(await inner.save())
    // the form drawn at -45 degrees: the picture is upright again
    pdf.addPage([612, 792]).drawPage(form!, { x: 100, y: 300, rotate: degrees(-45) })
    const path = join(tempDir(), 'rotated.pdf')
    writeFileSync(path, await pdf.save())
    const { images } = (await run(['pdf', 'read', path, '--with', 'images', '--json'])).json()
      .detail
    expect(images).toHaveLength(1)
    const { left, right, bottom, top } = images[0].rect
    expect(right - left).toBeCloseTo(100, 0)
    expect(top - bottom).toBeCloseTo(100, 0)
    expect(images[0]).toMatchObject({ nested: true, pixels: { width: 4, height: 4 } })
  })
})
