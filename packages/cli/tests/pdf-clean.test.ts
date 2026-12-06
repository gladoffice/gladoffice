// SPDX-License-Identifier: Apache-2.0
// `inspect` of a PDF, the refusal of `clean`, and the copy permission of `pdf read`,
// `inspect` and `pdf apply`, through the commands (docs/spec/pdf-agent.md, Command line and
// MCP: Hidden data).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { degrees, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { noCopyPdf } from './pdf-helpers'

function pngBytes(): Uint8Array {
  const p = new PNG({ width: 4, height: 4 })
  p.data.fill(200)
  return PNG.sync.write(p)
}

const text = (s: string) => PDFString.of(s)

/** A note, an attachment and a filled field on the first page. */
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
 * Hidden data the way other programs write it (pdf-lib): an Info author, a catalog XMP
 * stream with no /Type, an attachment reached only through the catalog's /AF, a field shown
 * by two widgets and a filled field with no widget.
 */
async function hiddenDataPdf(): Promise<string> {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([612, 792])
  pdf.setAuthor('Ada')
  const ctx = pdf.context
  const xmp = ctx.stream('<x:xmpmeta>creator</x:xmpmeta>', { Subtype: 'XML' })
  pdf.catalog.set(PDFName.of('Metadata'), ctx.register(xmp))
  const file = ctx.register(ctx.stream('<Invoice/>', { Type: 'EmbeddedFile' }))
  const spec = ctx.register(
    ctx.obj({ Type: 'Filespec', F: text('Invoice.xml'), EF: ctx.obj({ F: file }) }),
  )
  pdf.catalog.set(PDFName.of('AF'), ctx.obj([spec]))
  const form = pdf.getForm()
  const claim = form.createTextField('Claim')
  claim.setText('42')
  claim.addToPage(page, { x: 72, y: 600, width: 200, height: 20 })
  claim.addToPage(pdf.addPage([612, 792]), { x: 72, y: 600, width: 200, height: 20 })
  form.acroForm.addField(ctx.register(ctx.obj({ FT: 'Tx', T: text('Workflow'), V: text('Draft') })))
  const path = join(tempDir(), 'hidden.pdf')
  // no appearances by pdf-lib, which takes the widgetless field for a widget
  writeFileSync(path, await pdf.save({ updateFieldAppearances: false }))
  return path
}

describe('gladoffice inspect and clean on a PDF', () => {
  it('inspect lists XMP without a type, /AF attachments and each filled field once', async () => {
    const pdf = await hiddenDataPdf()
    const r = await run(['inspect', pdf, '--json'])
    expect(r.code).toBe(0)
    const found = Object.fromEntries(
      r.json().detail.categories.map((c: { id: string }) => [c.id, c]),
    )
    expect(found.properties.items).toEqual(expect.arrayContaining(['author: Ada', 'XMP metadata']))
    expect(found.attachments).toMatchObject({ count: 1, items: ['embedded file'] })
    expect(found['form-data']).toMatchObject({ count: 2, items: ['Claim', 'Workflow'] })
    expect(r.json().detail.next).toBeUndefined()
    expect(found.properties.default).toBe(false)
  })

  it('inspect counts each attachment entry by its stream and only fields that hold a value', async () => {
    const pdf = await PDFDocument.create()
    const page = pdf.addPage([612, 792])
    const ctx = pdf.context
    const file = (body: string) => ctx.register(ctx.stream(body, { Type: 'EmbeddedFile' }))
    const shared = ctx.register(
      ctx.obj({ Type: 'Filespec', F: text('a.csv'), EF: ctx.obj({ F: file('a') }) }),
    )
    // a named attachment and a page attachment sharing one stream, and one more through /AF
    pdf.catalog.set(
      PDFName.of('Names'),
      ctx.obj({ EmbeddedFiles: ctx.obj({ Names: ctx.obj([text('a.csv'), shared]) }) }),
    )
    page.node.addAnnot(
      ctx.register(
        ctx.obj({ Type: 'Annot', Subtype: 'FileAttachment', Rect: [0, 0, 20, 20], FS: shared }),
      ),
    )
    const other = ctx.obj({ Type: 'Filespec', F: text('b.xml'), EF: ctx.obj({ F: file('b') }) })
    pdf.catalog.set(PDFName.of('AF'), ctx.obj([ctx.register(other)]))
    // empty values, one through a reference, are not filled; an unnamed field with a value is
    const form = pdf.getForm().acroForm
    form.addField(ctx.register(ctx.obj({ FT: 'Tx', T: text('Empty'), V: ctx.register(text('')) })))
    form.addField(ctx.register(ctx.obj({ FT: 'Ch', T: text('Pick'), V: ctx.obj([]) })))
    form.addField(ctx.register(ctx.obj({ FT: 'Tx', V: text('Filled') })))
    const path = join(tempDir(), 'shared.pdf')
    writeFileSync(path, await pdf.save({ updateFieldAppearances: false }))
    const r = await run(['inspect', path, '--json'])
    const found = Object.fromEntries(
      r.json().detail.categories.map((c: { id: string }) => [c.id, c]),
    )
    expect(found.attachments.count).toBe(3)
    expect(found['form-data']).toMatchObject({ count: 1, items: ['a field'] })
  })

  it('clean refuses a PDF before writing anything or making a folder', async () => {
    const pdf = await hiddenDataPdf()
    const before = readFileSync(pdf)
    const dir = join(tempDir(), 'new')
    for (const remove of ['properties', 'all', 'comments']) {
      const r = await run(['clean', pdf, '--remove', remove, '--out', join(dir, 'x.pdf'), '--json'])
      expect(r.json(), remove).toMatchObject({ code: 'unsupported' })
      expect(r.json().message).toContain('not yet available for PDF')
    }
    expect((await run(['clean', pdf, '--remove', 'properties', '--json'])).code).toBe(1)
    expect(existsSync(dir)).toBe(false)
    expect(readFileSync(pdf).equals(before)).toBe(true)
  })
})

describe('the copy permission through the commands', () => {
  it('pdf read withholds text and form values and refuses content parts without copy', async () => {
    const pdf = await noCopyPdf((pdf) => addContent(pdf, 'SECRET'))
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
    const pdf = await noCopyPdf((pdf) => addContent(pdf, 'SECRET'))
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
    const pdf = await noCopyPdf((pdf) => addContent(pdf, 'SECRET'))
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
