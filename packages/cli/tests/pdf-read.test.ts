// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { run, tempDir, writeMinimalPdf } from './helpers'
import { noCopyPdf } from './pdf-helpers'

const REPO = resolve(__dirname, '../../..')
const ENCRYPTED = join(REPO, 'fixtures/pdf/testPassword4Spaces.pdf')

describe('gladoffice pdf read', () => {
  it('returns page count, metadata and per-page text with page sizes', async () => {
    const pdf = writeMinimalPdf(
      join(tempDir(), 'three.pdf'),
      ['Alpha page', 'Beta page', 'Gamma page'],
      { title: 'Quarterly notes', author: 'GladOffice' },
    )
    const r = await run(['pdf', 'read', pdf, '--json'])
    expect(r.code).toBe(0)
    const { detail, summary } = r.json()
    expect(summary).toContain('3 pages')
    expect(detail).toMatchObject({
      pages: 3,
      encrypted: false,
      title: 'Quarterly notes',
      author: 'GladOffice',
      range: '1-3',
    })
    expect(detail.truncated).toBeUndefined()
    expect(detail.pages_read).toHaveLength(3)
    expect(detail.pages_read[1]).toMatchObject({
      page: 2,
      width_pt: 612,
      height_pt: 792,
      text: 'Beta page',
      truncated: false,
    })
  })

  it('narrows to one page or a range and refuses both together', async () => {
    const pdf = writeMinimalPdf(join(tempDir(), 'three.pdf'), ['One', 'Two', 'Three'])
    const one = await run(['pdf', 'read', pdf, '--page', '2', '--json'])
    expect(one.json().detail.pages_read.map((p: { text: string }) => p.text)).toEqual(['Two'])
    const span = await run(['pdf', 'read', pdf, '--range', '2-3', '--json'])
    expect(span.json().detail.range).toBe('2-3')
    expect(span.json().detail.pages_read.map((p: { page: number }) => p.page)).toEqual([2, 3])
    const both = await run(['pdf', 'read', pdf, '--page', '1', '--range', '1-2', '--json'])
    expect(both.code).toBe(1)
    expect(both.json().code).toBe('invalid_argument')
  })

  it('reports out-of-range and malformed spans as usage errors with the valid range', async () => {
    const pdf = writeMinimalPdf(join(tempDir(), 'two.pdf'), ['One', 'Two'])
    const beyond = await run(['pdf', 'read', pdf, '--page', '9', '--json'])
    expect(beyond.code).toBe(1)
    expect(beyond.json()).toMatchObject({
      code: 'out_of_range',
      detail: { valid_range: [1, 2] },
    })
    const zero = await run(['pdf', 'read', pdf, '--range', '0-1', '--json'])
    expect(zero.json().code).toBe('out_of_range')
    const garbage = await run(['pdf', 'read', pdf, '--range', 'a-b', '--json'])
    expect(garbage.json().code).toBe('invalid_argument')
  })

  it('reads the first 20 pages by default and says how to get the rest', async () => {
    const texts = Array.from({ length: 25 }, (_, i) => `Page ${i + 1}`)
    const pdf = writeMinimalPdf(join(tempDir(), 'long.pdf'), texts)
    const r = await run(['pdf', 'read', pdf, '--json'])
    const detail = r.json().detail
    expect(detail.pages).toBe(25)
    expect(detail.pages_read).toHaveLength(20)
    expect(detail.range).toBe('1-20')
    expect(detail.truncated).toContain('--range 21-25')
    expect(detail.truncated).toContain('--full')

    const rest = await run(['pdf', 'read', pdf, '--range', '21-25', '--json'])
    expect(rest.json().detail.pages_read.map((p: { text: string }) => p.text)).toEqual(
      texts.slice(20),
    )
    expect(rest.json().detail.truncated).toBeUndefined()

    const full = await run(['pdf', 'read', pdf, '--full', '--json'])
    expect(full.json().detail.pages_read).toHaveLength(25)
    expect(full.json().detail.truncated).toBeUndefined()
  })

  it('clips page text to --max-chars and marks the page truncated', async () => {
    const pdf = writeMinimalPdf(join(tempDir(), 'one.pdf'), 'Hello gladoffice readers')
    const r = await run(['pdf', 'read', pdf, '--max-chars', '5', '--json'])
    expect(r.json().detail.pages_read[0]).toMatchObject({
      text: 'Hello…(+19 chars)',
      truncated: true,
    })
    const full = await run(['pdf', 'read', pdf, '--full', '--json'])
    expect(full.json().detail.pages_read[0].text).toBe('Hello gladoffice readers')
  })

  it('needs the right password for an encrypted PDF and reports it as encrypted', async () => {
    const locked = await run(['pdf', 'read', ENCRYPTED, '--json'])
    expect(locked.code).toBe(1)
    expect(locked.json()).toMatchObject({ code: 'missing_argument' })
    expect(locked.json().suggestion).toContain('--password')

    const wrong = await run(['pdf', 'read', ENCRYPTED, '--password', 'nope', '--json'])
    expect(wrong.code).toBe(1)
    expect(wrong.json().code).toBe('invalid_argument')

    const ok = await run(['pdf', 'read', ENCRYPTED, '--password', '    ', '--json'])
    expect(ok.code).toBe(0)
    expect(ok.json().detail).toMatchObject({ encrypted: true })
    expect(ok.json().detail.pages).toBeGreaterThan(0)
  })

  it('convert of an encrypted PDF asks for the password as pdf read does', async () => {
    const dir = tempDir()
    for (const to of ['docx', 'pptx', 'xlsx']) {
      const out = join(dir, `locked.${to}`)
      const locked = await run(['convert', ENCRYPTED, '--to', to, '--out', out, '--json'])
      expect(locked.code, to).toBe(1)
      expect(locked.json(), to).toMatchObject({ code: 'missing_argument' })
      expect(locked.json().suggestion, to).toContain('--password')
    }
    const wrong = await run([
      'convert',
      ENCRYPTED,
      '--to',
      'docx',
      '--out',
      join(dir, 'w.docx'),
      '--password',
      'nope',
      '--json',
    ])
    expect(wrong.json()).toMatchObject({ code: 'invalid_argument' })
    const ok = await run([
      'convert',
      ENCRYPTED,
      '--to',
      'docx',
      '--out',
      join(dir, 'ok.docx'),
      '--password',
      '    ',
      '--json',
    ])
    expect(ok.code, ok.stdout).toBe(0)
  })

  it('render of a PDF that does not allow copying is refused, as convert is', async () => {
    const pdf = await noCopyPdf(undefined, '')
    const r = await run(['render', pdf, '--out', join(tempDir(), 'shots'), '--json'])
    expect(r.json()).toMatchObject({
      code: 'unsupported',
      message: expect.stringMatching(/copying/),
    })
  })

  it('a fill of a missing field lists no field names when the PDF does not allow copying', async () => {
    const pdf = await noCopyPdf(async (doc) => {
      doc.getForm().createTextField('SecretField').addToPage(doc.getPage(0), { x: 72, y: 600 })
    }, '')
    const ops = join(tempDir(), 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'pdf_fields_set', page: 1, fieldIndex: 0, name: 'Wrong', value: 'x' }]),
    )
    const r = await run(['pdf', 'apply', pdf, '--ops', ops, '--dry-run', '--json'])
    expect(r.code).not.toBe(0)
    expect(r.stdout).not.toContain('SecretField')
  })

  it('convert of a PDF that does not allow copying needs its owner password', async () => {
    const pdf = await noCopyPdf()
    const dir = tempDir()
    for (const to of ['docx', 'txt']) {
      const out = join(dir, `user.${to}`)
      const r = await run([
        'convert',
        pdf,
        '--to',
        to,
        '--out',
        out,
        '--password',
        'user',
        '--json',
      ])
      expect(r.json(), to).toMatchObject({
        code: 'unsupported',
        message: expect.stringMatching(/copying/),
      })
    }
    const owner = await run([
      'convert',
      pdf,
      '--to',
      'docx',
      '--out',
      join(dir, 'owner.docx'),
      '--password',
      'owner',
      '--json',
    ])
    expect(owner.code, owner.stdout).toBe(0)
  })

  it('rejects a missing file, a non-PDF and an unknown verb with the documented reasons', async () => {
    const dir = tempDir()
    const missing = await run(['pdf', 'read', join(dir, 'none.pdf'), '--json'])
    expect(missing.code).toBe(2)
    expect(missing.json().code).toBe('file_not_found')

    const txt = join(dir, 'notes.txt')
    writeFileSync(txt, 'plain text')
    const notPdf = await run(['pdf', 'read', txt, '--json'])
    expect(notPdf.code).toBe(1)
    expect(notPdf.json().code).toBe('unsupported')

    const fake = join(dir, 'fake.pdf')
    writeFileSync(fake, 'not really a pdf')
    const corrupt = await run(['pdf', 'read', fake, '--json'])
    expect(corrupt.code).toBe(2)
    expect(corrupt.json().code).toBe('invalid_file')

    const verb = await run(['pdf', 'count', fake, '--json'])
    expect(verb.json().code).toBe('invalid_argument')
    const none = await run(['pdf', '--json'])
    expect(none.json().code).toBe('missing_argument')
  })

  it('info shows the same metadata for a PDF', async () => {
    const pdf = writeMinimalPdf(join(tempDir(), 'meta.pdf'), 'Hi', { title: 'Titled' })
    const r = await run(['info', pdf, '--json'])
    expect(r.json().detail).toMatchObject({ pages: 1, encrypted: false, title: 'Titled' })
  })
})

describe('what a PDF conversion loses', () => {
  it('a PDF conversion warns about the annotations and form fields it drops', async () => {
    const dir = tempDir()
    const doc = await PDFDocument.create()
    const page = doc.addPage([612, 792])
    page.drawText('Minutes of the meeting', { x: 72, y: 700 })
    doc.getForm().createTextField('Name').addToPage(page, { x: 72, y: 600, width: 200, height: 20 })
    const pdf = join(dir, 'minutes.pdf')
    writeFileSync(pdf, await doc.save())
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'pdf_markup_add', pages: [1], query: 'meeting', type: 'highlight' },
        {
          op: 'pdf_notes_add',
          page: 1,
          rect: { left: 400, bottom: 700, right: 420, top: 720 },
          contents: 'Approved?',
        },
      ]),
    )
    expect((await run(['pdf', 'apply', pdf, '--ops', ops, '--json'])).code).toBe(0)
    for (const to of ['docx', 'pptx']) {
      const out = join(dir, `minutes.${to}`)
      const r = await run(['convert', pdf, '--to', to, '--out', out, '--json'])
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().warnings).toEqual(
        expect.arrayContaining([
          {
            code: 'annotations_dropped',
            message: '2 annotation(s) are not kept: 1 Highlight, 1 Text',
          },
          { code: 'form_fields_flattened', message: expect.stringContaining('1 form field') },
        ]),
      )
    }
  })

  it("a PDF conversion keeps a dropdown's choice as text, to Word and to text", async () => {
    const dir = tempDir()
    const doc = await PDFDocument.create()
    const page = doc.addPage([612, 792])
    page.drawText('Application', { x: 72, y: 700 })
    const form = doc.getForm()
    form.createTextField('Name').addToPage(page, { x: 72, y: 600, width: 200, height: 20 })
    const country = form.createDropdown('Country')
    country.addOptions(['France', 'Japan'])
    country.select('Japan')
    country.addToPage(page, { x: 72, y: 560, width: 120, height: 20 })
    const pdf = join(dir, 'application.pdf')
    writeFileSync(pdf, await doc.save())
    const word = join(dir, 'a.docx')
    const r = await run(['convert', pdf, '--to', 'docx', '--out', word, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().warnings).toContainEqual({
      code: 'form_fields_flattened',
      message: '2 form field(s) become plain text: their values stay, without their field names',
    })
    expect((await run(['docs', 'read', word, '--json'])).stdout).toContain('Japan')
    const text = join(dir, 'a.txt')
    expect((await run(['convert', pdf, '--to', 'txt', '--out', text, '--json'])).code).toBe(0)
    expect(readFileSync(text, 'utf8')).toContain('Japan')
  })

  it('a scanned PDF to text warns that its pages have no text layer', async () => {
    const dir = tempDir()
    const picture = new PNG({ width: 8, height: 8 })
    picture.data.fill(128)
    const doc = await PDFDocument.create()
    const page = doc.addPage([612, 792])
    page.drawImage(await doc.embedPng(PNG.sync.write(picture)), {
      x: 0,
      y: 0,
      width: 612,
      height: 792,
    })
    const pdf = join(dir, 'scan.pdf')
    writeFileSync(pdf, await doc.save())
    const r = await run(['convert', pdf, '--to', 'txt', '--out', join(dir, 'scan.txt'), '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().warnings).toEqual([
      {
        code: 'no_text_layer',
        message: expect.stringContaining('page 1 has no text layer'),
        suggestion: expect.stringContaining('guide pdf ocr'),
      },
    ])
  })

  it('a scan placed inside a form XObject also warns that it has no text layer', async () => {
    const dir = tempDir()
    const picture = new PNG({ width: 8, height: 8 })
    picture.data.fill(128)
    const source = await PDFDocument.create()
    source.addPage([612, 792]).drawImage(await source.embedPng(PNG.sync.write(picture)), {
      x: 0,
      y: 0,
      width: 612,
      height: 792,
    })
    // an imposition tool's page: the scanned page drawn as a form XObject
    const doc = await PDFDocument.create()
    const [placed] = await doc.embedPdf(await source.save())
    doc.addPage([612, 792]).drawPage(placed!)
    const pdf = join(dir, 'imposed.pdf')
    writeFileSync(pdf, await doc.save())
    const r = await run([
      'convert',
      pdf,
      '--to',
      'txt',
      '--out',
      join(dir, 'imposed.txt'),
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().warnings).toEqual([
      expect.objectContaining({
        code: 'no_text_layer',
        message: expect.stringContaining('page 1 has no text layer'),
      }),
    ])
  })
})
