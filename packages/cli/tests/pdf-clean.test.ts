// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean` of a PDF and the copy permission of `pdf read` and `pdf apply`,
// through the commands (docs/spec/pdf-agent.md, Command line and MCP: Hidden data): what
// clean removes is gone from the written bytes, read back whole.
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

/** One page with every kind of hidden data, written by another program (pdf-lib). */
async function hiddenDataPdf(extra?: (pdf: PDFDocument) => void): Promise<string> {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const page = pdf.addPage([612, 792])
  page.drawText('Private pay', { x: 72, y: 700, font, size: 12 })
  pdf.setAuthor('SECRET-AUTHOR')
  const ctx = pdf.context
  const xmp = ctx.stream('<x:xmpmeta>SECRET-XMP</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' })
  pdf.catalog.set(PDFName.of('Metadata'), ctx.register(xmp))
  await pdf.attach(Buffer.from('SECRET-PAYLOAD'), 'data.csv', { mimeType: 'text/csv' })
  // a note whose popup points back only through /Parent, and a structure tree that refers
  // to the note: neither may keep it in the file
  const noteRef = ctx.register(
    ctx.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [40, 300, 60, 320],
      Contents: text('SECRET-NOTE'),
      T: text('Ada'),
    }),
  )
  const popupRef = ctx.register(
    ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [60, 300, 200, 400], Parent: noteRef }),
  )
  page.node.addAnnot(noteRef)
  page.node.addAnnot(popupRef)
  const objr = ctx.obj({ Type: 'OBJR', Obj: noteRef, Pg: page.ref })
  pdf.catalog.set(
    PDFName.of('StructTreeRoot'),
    ctx.register(ctx.obj({ Type: 'StructTreeRoot', K: ctx.obj({ S: 'Annot', K: objr }) })),
  )
  // a Redact mark over the text and a textless square: no comments
  page.node.addAnnot(
    ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Redact', Rect: [70, 695, 140, 715] })),
  )
  page.node.addAnnot(
    ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [300, 300, 400, 400] })),
  )
  // a picture drawn under the resource names AF, Metadata and DV
  const image = await pdf.embedPng(pngBytes())
  const xobjects = ctx.obj({ AF: image.ref, Metadata: image.ref, DV: image.ref })
  const resources = page.node.Resources()!
  resources.set(PDFName.of('XObject'), xobjects)
  for (const [name, y] of [
    ['AF', 100],
    ['Metadata', 200],
    ['DV', 300],
  ] as const)
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(50, 0, 0, 50, 400, y),
      drawObject(name),
      popGraphicsState(),
    )
  // a field value with a default, a text field holding "Off", and a field with no widget
  const form = pdf.getForm()
  const salary = form.createTextField('Salary')
  salary.setText('SECRET-VALUE')
  salary.addToPage(page, { x: 72, y: 600, width: 200, height: 20 })
  salary.acroField.dict.set(PDFName.of('DV'), PDFHexString.fromText('SECRET-DEFAULT'))
  const code = form.createTextField('Code')
  code.setText('Off')
  code.addToPage(page, { x: 72, y: 560, width: 200, height: 20 })
  const workflow = ctx.register(ctx.obj({ FT: 'Tx', T: text('Workflow'), V: text('SECRET-DRAFT') }))
  form.acroForm.addField(workflow)
  extra?.(pdf)
  const path = join(tempDir(), 'hidden.pdf')
  // no object streams: a replaced object stays readable in the raw bytes of its revision
  // (and no appearances by pdf-lib, which takes the widgetless field for a widget)
  writeFileSync(path, await pdf.save({ useObjectStreams: false, updateFieldAppearances: false }))
  return path
}

const SECRETS = [
  'SECRET-AUTHOR',
  'SECRET-XMP',
  'SECRET-NOTE',
  'SECRET-PAYLOAD',
  'SECRET-VALUE',
  'SECRET-DEFAULT',
  'SECRET-DRAFT',
]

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
  it('inspect lists every hidden datum and clean leaves none of it in the file', async () => {
    const pdf = await hiddenDataPdf()
    const before = await recoverable(readFileSync(pdf))
    for (const secret of SECRETS) expect(before, secret).toContain(secret)
    const found = (await run(['inspect', pdf, '--json'])).json().detail.categories
    expect(found.map((c: { id: string }) => c.id)).toEqual([
      'properties',
      'comments',
      'attachments',
      'form-data',
    ])
    expect(found[3].items).toEqual(['Salary', 'Code', 'Workflow'])
    const out = join(tempDir(), 'clean.pdf')
    const r = await run(['clean', pdf, '--remove', 'all', '--out', out, '--json'])
    expect(r.code).toBe(0)
    const after = readFileSync(out)
    const left = await recoverable(after)
    for (const secret of SECRETS) expect(left, secret).not.toContain(secret)
    expect(xrefComplete(after)).toBe(true)
    expect((await run(['inspect', out, '--json'])).json().detail.categories).toEqual([])
    // the page keeps its text, its three pictures, the Redact mark and the square
    const read = (await run(['pdf', 'read', out, '--with', 'images', '--json'])).json().detail
    expect(read.pages_read[0].text).toContain('Private pay')
    expect(read.images).toHaveLength(3)
    expect(left).toContain('/Redact')
    expect(left).toContain('/Square')
  })

  it('clean --remove properties takes XMP the Info does not point to', async () => {
    const pdf = await hiddenDataPdf((doc) => {
      const xmp = doc.context.register(
        doc.context.stream('<x:xmpmeta>SECRET-PAGE-XMP</x:xmpmeta>', {
          Type: 'Metadata',
          Subtype: 'XML',
        }),
      )
      doc.getPage(0).node.Resources()!.set(PDFName.of('Metadata'), xmp)
    })
    const out = join(tempDir(), 'clean.pdf')
    expect((await run(['clean', pdf, '--remove', 'properties', '--out', out, '--json'])).code).toBe(
      0,
    )
    const left = await recoverable(readFileSync(out))
    expect(left).not.toContain('SECRET-PAGE-XMP')
    expect(left).not.toContain('SECRET-XMP')
  })

  it('clean rewrites earlier revisions away, even when the category asked for is absent', async () => {
    const pdf = await hiddenDataPdf()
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
    const out = join(tempDir(), 'share.pdf')
    const r = await run(['clean', pdf, '--remove', 'personal-info', '--out', out, '--json'])
    expect(r.json()).toMatchObject({ code: 'invalid_argument' })
    expect((await run(['clean', pdf, '--remove', 'properties', '--out', out, '--json'])).code).toBe(
      0,
    )
    expect(await recoverable(readFileSync(out))).not.toContain('SECRET-AUTHOR')
  })
})

/** A PDF encrypted with a user password that may modify but not copy (PDFium, raw). */
async function noCopyPdf(): Promise<string> {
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
