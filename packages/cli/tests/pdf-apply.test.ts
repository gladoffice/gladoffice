// SPDX-License-Identifier: Apache-2.0
// PDF forms and pages on the command line and over MCP (docs/spec/pdf-agent.md, Command line
// and MCP): pdf read lists form fields, pdf apply runs the in-app PDF agent's ops on a file.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib'
import { extract } from '@gladoffice/pdf2docx'
import { concat, pngChunk } from '@gladoffice/platform/png'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { loadPdfium } from '../src/formats/pdf'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { run, tempDir, writeMinimalPdf } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const FORM_SCRIPTS = resolve(__dirname, '../../../e2e/web/fixtures/pdf/form-scripts.pdf')
const cli = (argv: string[]) => run([...argv, '--json'], { env })

interface Field {
  page: number
  fieldIndex: number
  name: string
  type: string
  value?: string
  checked?: boolean
  exportValue?: string
  options?: { label: string; selected: boolean }[]
  rect: { left: number; bottom: number; right: number; top: number }
}

/**
 * Four pages: 1 a form with no text (a text field, a checkbox, a radio group, a dropdown and
 * a list), 2 a picture only (a scan), 3 blank, 4 text.
 */
async function formPdf(dir: string, name = 'form.pdf'): Promise<string> {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([612, 792])
  const form = pdf.getForm()
  form.createTextField('FullName').addToPage(page, { x: 72, y: 700, width: 200, height: 20 })
  form.createCheckBox('Agree').addToPage(page, { x: 72, y: 660, width: 14, height: 14 })
  const size = form.createRadioGroup('Size')
  size.addOptionToPage('S', page, { x: 72, y: 620, width: 14, height: 14 })
  size.addOptionToPage('L', page, { x: 100, y: 620, width: 14, height: 14 })
  const country = form.createDropdown('Country')
  country.addOptions(['France', 'Japan'])
  country.addToPage(page, { x: 72, y: 580, width: 120, height: 20 })
  const colours = form.createOptionList('Colours')
  colours.addOptions(['Red', 'Green', 'Blue'])
  colours.addToPage(page, { x: 72, y: 500, width: 120, height: 60 })
  const scan = pdf.addPage([612, 792])
  const png = new PNG({ width: 4, height: 4 })
  png.data.fill(128)
  scan.drawImage(await pdf.embedPng(PNG.sync.write(png)), { x: 0, y: 0, width: 612, height: 792 })
  pdf.addPage([612, 792])
  const text = pdf.addPage([612, 792])
  text.drawText('Notes', { x: 72, y: 700, font: await pdf.embedFont(StandardFonts.Helvetica) })
  const path = join(dir, name)
  writeFileSync(path, await pdf.save())
  return path
}

const ops = (dir: string, list: unknown[], name = 'ops.json') => {
  const path = join(dir, name)
  writeFileSync(path, JSON.stringify(list))
  return path
}

const fields = async (pdf: string): Promise<Field[]> =>
  (await cli(['pdf', 'read', pdf])).json().detail.fields ?? []

const texts = async (pdf: string): Promise<string[]> =>
  (await cli(['pdf', 'read', pdf])).json().detail.pages_read.map((p: { text: string }) => p.text)

const byName = (list: Field[], name: string, exportValue?: string) =>
  list.find((f) => f.name === name && (exportValue === undefined || f.exportValue === exportValue))!

describe('gladoffice pdf read and apply', () => {
  it('pdf apply numbers rotated pages in their visible footer', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'numbered.pdf'), ['One', 'Two', 'Three'])
    const result = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [
        { op: 'pdf_pages_rotate', pages: [2], quarterTurns: 1 },
        { op: 'pdf_pages_add_numbers', start: 17, position: 'bottom-center' },
      ]),
    ])
    expect(result.code, result.stdout).toBe(0)
    expect(await texts(pdf)).toEqual([
      expect.stringContaining('17'),
      expect.stringContaining('18'),
      expect.stringContaining('19'),
    ])
    const saved = await PDFDocument.load(readFileSync(pdf))
    expect(saved.getPages().map((page) => page.getRotation().angle)).toEqual([0, 90, 0])
    const pdfium = await loadPdfium()
    const page = extract.withPdfDocument(pdfium, readFileSync(pdf), (doc) =>
      extract.extractPage(pdfium, doc, 1),
    )
    const digits = page.chars.filter((char) => char.text === '1' || char.text === '8')
    expect(digits.map((char) => char.text).join('')).toBe('18')
    const middle = (digits[0]!.box.x0 + digits[1]!.box.x1) / 2
    expect(Math.abs(middle - page.widthPt / 2)).toBeLessThan(2)
    expect(digits[0]!.box.y0).toBeLessThan(50)
  })

  it('pdf apply numbers the later file of a repeated N-up and takes a page listed twice once', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'deck.pdf'), ['One', 'Two', 'Three', 'Four'])
    const result = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [
        { op: 'pdf_pages_add_numbers', pages: [1, 1] },
        { op: 'pdf_pages_nup', perSheet: 2, direction: 'horizontal', separator: false },
        { op: 'pdf_pages_nup', perSheet: 4, direction: 'horizontal', separator: false },
      ]),
    ])
    expect(result.code, result.stdout).toBe(0)
    const outputs = result.json().detail.outputs as { path: string }[]
    expect(outputs.map((o) => o.path)).toEqual([
      join(dir, 'deck-nup.pdf'),
      join(dir, 'deck-nup-2.pdf'),
    ])
    const sheets = await Promise.all(
      outputs.map(async (o) => (await PDFDocument.load(readFileSync(o.path))).getPageCount()),
    )
    expect(sheets).toEqual([2, 1])
    expect((await texts(pdf))[0]!.match(/1/g)).toHaveLength(1)
  })

  it('convert keeps every pixel of a large picture on its PDF page', async () => {
    const dir = tempDir()
    const png = new PNG({ width: 5000, height: 20 })
    png.data.fill(120)
    writeFileSync(join(dir, 'wide.png'), PNG.sync.write(png))
    const out = join(dir, 'wide.pdf')
    const result = await cli(['convert', join(dir, 'wide.png'), '--to', 'pdf', '--out', out])
    expect(result.code, result.stdout).toBe(0)
    expect(result.json().detail).toMatchObject({ width: 5000, height: 20 })
    const page = (await PDFDocument.load(readFileSync(out))).getPage(0)
    // 96 dpi, as Images → PDF starts
    expect(page.getWidth()).toBeCloseTo(3750, 0)
  })

  it('pdf apply makes a new PDF and accepts the former decoration names', async () => {
    const dir = tempDir()
    const pdf = join(dir, 'new.pdf')
    const sign = join(dir, 'sign.png')
    const png = new PNG({ width: 4, height: 2 })
    png.data.fill(90)
    writeFileSync(sign, PNG.sync.write(png))
    const result = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [
        {
          op: 'pdf_pages_insert_blank',
          beforePage: 1,
          count: 2,
          paper: { width: 612, height: 792 },
        },
        { op: 'pdf_pages_add_numbers', fontSizePt: 12 },
        {
          op: 'pdf_signature_place',
          file: sign,
          page: 2,
          rect: { left: 72, bottom: 72, right: 272, top: 172 },
        },
      ]),
    ])
    expect(result.code, result.stdout).toBe(0)
    expect(result.json().detail).toMatchObject({
      pages: 2,
      aliased: [{ index: 1, sent: 'pdf_pages_add_numbers', op: 'pdf_page_numbers_add' }],
    })
    expect(await texts(pdf)).toEqual([expect.stringContaining('1'), expect.stringContaining('2')])
    // a missing path is a new PDF only when the batch starts by adding pages
    const empty = await cli([
      'pdf',
      'apply',
      join(dir, 'empty.pdf'),
      '--ops',
      ops(dir, [{ op: 'pdf_metadata_set', title: 'Nothing' }], 'empty.json'),
    ])
    expect(empty.json()).toMatchObject({ code: 'file_not_found' })
    expect(existsSync(join(dir, 'empty.pdf'))).toBe(false)
  })

  it('a PNG its Exif turns goes into a PDF as it is seen', async () => {
    const dir = tempDir()
    const png = new PNG({ width: 2, height: 1 })
    png.data.set([255, 0, 0, 255, 0, 0, 255, 255]) // red, blue
    const bytes = PNG.sync.write(png)
    const exif = [77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]
    const file = join(dir, 'turned.png')
    // after the signature and the header
    writeFileSync(file, concat([bytes.subarray(0, 33), pngChunk('eXIf', exif), bytes.subarray(33)]))
    const pdf = join(dir, 'new.pdf')
    const result = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [
        {
          op: 'pdf_pages_insert_blank',
          beforePage: 1,
          count: 1,
          paper: { width: 612, height: 792 },
        },
        {
          op: 'pdf_signature_place',
          file,
          page: 1,
          rect: { left: 72, bottom: 72, right: 172, top: 272 },
        },
      ]),
    ])
    expect(result.code, result.stdout).toBe(0)
    const pictures = (await PDFDocument.load(readFileSync(pdf))).context
      .enumerateIndirectObjects()
      .flatMap(([, object]) => (object instanceof PDFRawStream ? [object.dict] : []))
      .filter((dict) => dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
    // a quarter turn clockwise: one wide, two high
    expect(pictures.length).toBeGreaterThan(0)
    for (const dict of pictures)
      expect([dict.get(PDFName.of('Width')), dict.get(PDFName.of('Height'))].map(String)).toEqual([
        '1',
        '2',
      ])
  })

  it('pdf apply writes a single extracted PDF to --out exactly and returns its path', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'source.pdf'), ['One', 'Two'])
    const extract = ops(dir, [{ op: 'pdf_pages_extract', pages: [2] }])
    const path = join(dir, 'last.pdf')
    const result = await cli(['pdf', 'apply', pdf, '--out', path, '--ops', extract])
    expect(result.json()).toMatchObject({
      output_path: path,
      detail: { outputs: [{ path, pages: [2] }] },
    })
    expect(existsSync(join(dir, 'last-pages.pdf'))).toBe(false)
    expect(await texts(path)).toEqual(['Two'])
    expect(await texts(pdf)).toEqual(['One', 'Two'])
    // without --out the part goes beside the input
    const beside = await cli(['pdf', 'apply', pdf, '--ops', extract])
    expect(beside.json()).toMatchObject({ output_path: join(dir, 'source-pages.pdf') })
  })

  it('pdf apply never writes an extract over its own input given as --out', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'report.pdf'), ['One', 'Two'])
    const extract = ops(dir, [{ op: 'pdf_pages_extract', pages: [2] }])
    const result = await cli(['pdf', 'apply', pdf, '--out', pdf, '--force', '--ops', extract])
    expect(result.json()).toMatchObject({ output_path: join(dir, 'report-pages.pdf') })
    expect(await texts(pdf)).toEqual(['One', 'Two'])
    expect(await texts(join(dir, 'report-pages.pdf'))).toEqual(['Two'])
    // the input by another spelling
    const again = await cli([
      'pdf',
      'apply',
      pdf,
      '--out',
      `${dir}${sep}.${sep}report.pdf`,
      '--force',
      '--ops',
      extract,
    ])
    expect(again.json()).toMatchObject({ output_path: join(dir, 'report-pages.pdf') })
    expect(await texts(pdf)).toEqual(['One', 'Two'])
    // a part named after --out that is the input is refused
    const part = writeMinimalPdf(join(dir, 'a-pages.pdf'), ['One', 'Two'])
    const both = ops(dir, [
      { op: 'pdf_pages_rotate', pages: [1], quarterTurns: 1 },
      { op: 'pdf_pages_extract', pages: [2] },
    ])
    const refused = await cli([
      'pdf',
      'apply',
      part,
      '--out',
      join(dir, 'a.pdf'),
      '--force',
      '--ops',
      both,
    ])
    expect(refused.json()).toMatchObject({ code: 'output_exists' })
    expect(await texts(part)).toEqual(['One', 'Two'])
  })

  it('pdf apply --author names the author of new notes', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'source.pdf'), ['One'])
    const note = ops(dir, [
      {
        op: 'pdf_notes_add',
        page: 1,
        rect: { left: 72, bottom: 700, right: 92, top: 720 },
        contents: 'Why?',
      },
    ])
    const result = await cli(['pdf', 'apply', pdf, '--ops', note, '--author', 'Ada Lovelace'])
    expect(result.code, JSON.stringify(result.json())).toBe(0)
    const read = await cli(['pdf', 'read', pdf, '--with', 'notes'])
    expect(read.json()).toMatchObject({
      detail: { notes: [{ subtype: 'Text', author: 'Ada Lovelace', contents: 'Why?' }] },
    })
  })

  it('pdf apply writes attached files as they are, each under its own name', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'source.pdf'), ['One'])
    // not a real deck: an Office repair on the way out would refuse or change it
    writeFileSync(join(dir, 'report.pptx'), 'not a zip')
    writeFileSync(join(dir, 'b.pptx'), 'second')
    await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [
        { op: 'pdf_attachment_add', file: join(dir, 'report.pptx') },
        { op: 'pdf_attachment_add', file: join(dir, 'b.pptx'), name: 'Report.pptx' },
        { op: 'pdf_attachment_add', file: join(dir, 'b.pptx'), name: 'report-2.pptx' },
      ]),
    ])
    const saved = await cli([
      'pdf',
      'apply',
      pdf,
      '--out',
      join(dir, 'out.pdf'),
      '--ops',
      ops(dir, [
        { op: 'pdf_extract', what: 'attachment', name: 'report.pptx' },
        { op: 'pdf_extract', what: 'attachment', name: 'Report.pptx' },
        { op: 'pdf_extract', what: 'attachment', name: 'report-2.pptx' },
      ]),
    ])
    const paths = saved.json().detail.outputs.map((o: { path: string }) => o.path)
    expect(new Set(paths.map((p: string) => p.toLowerCase())).size).toBe(3)
    expect(readFileSync(paths[0], 'utf8')).toBe('not a zip')
  })

  it('guide pdf says that passwords and signing are done by the user in the app, and that page labels are read only', async () => {
    const { stdout } = await cli(['guide', 'pdf'])
    expect(stdout).toMatch(/password and digital signing are the user's own steps in the app/)
    expect(stdout).toMatch(/Page labels have no op/)
  })

  it('pdf apply points a single unknown op to the PDF guide', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'source.pdf'), ['One'])
    const result = await cli(['pdf', 'apply', pdf, '--ops', ops(dir, [{ op: 'unknown' }])])
    expect(result.json()).toMatchObject({
      code: 'unknown_op',
      suggestion: 'No supported op with this name. See `guide pdf` for valid operations.',
    })
  })

  it('pdf read lists form fields with page, index, type, value, options and rect', async () => {
    const pdf = await formPdf(tempDir())
    const r = await cli(['pdf', 'read', pdf])
    expect(r.code).toBe(0)
    const list: Field[] = r.json().detail.fields
    expect(list.map((f) => [f.page, f.name, f.type])).toEqual([
      [1, 'FullName', 'text'],
      [1, 'Agree', 'checkbox'],
      [1, 'Size', 'radio'],
      [1, 'Size', 'radio'],
      [1, 'Country', 'dropdown'],
      [1, 'Colours', 'list'],
    ])
    expect(new Set(list.map((f) => f.fieldIndex)).size).toBe(6)
    expect(byName(list, 'FullName')).toMatchObject({
      value: '',
      readOnly: false,
      required: false,
    })
    // pdf-lib draws a 1 pt border around the 200 × 20 pt box
    expect(byName(list, 'FullName').rect).toEqual({
      left: 71.5,
      bottom: 699.5,
      right: 272.5,
      top: 720.5,
    })
    expect(byName(list, 'Agree')).toMatchObject({ checked: false })
    // pdf-lib names a radio button's states by their place in the group
    expect(list.filter((f) => f.name === 'Size').map((f) => f.exportValue)).toEqual(['0', '1'])
    expect(byName(list, 'Country').options?.map((o) => o.label)).toEqual(['France', 'Japan'])
    // a PDF without a form has no fields entry
    const plain = writeMinimalPdf(join(tempDir(), 'plain.pdf'), ['One'])
    expect((await cli(['pdf', 'read', plain])).json().detail.fields).toBeUndefined()
  })

  it('pdf read lists a password field without its value', async () => {
    const pdf = await PDFDocument.create()
    const page = pdf.addPage([612, 792])
    const form = pdf.getForm()
    const pin = form.createTextField('Pin')
    pin.setText('secret-pin-4711')
    pin.enablePassword()
    pin.addToPage(page, { x: 72, y: 700, width: 200, height: 20 })
    const user = form.createTextField('User')
    user.setText('ada')
    user.addToPage(page, { x: 72, y: 650, width: 200, height: 20 })
    const path = join(tempDir(), 'password.pdf')
    writeFileSync(path, await pdf.save())
    const r = await cli(['pdf', 'read', path])
    expect(r.code).toBe(0)
    const list: Field[] = r.json().detail.fields
    expect(byName(list, 'User').value).toBe('ada')
    expect(byName(list, 'Pin')).toBeDefined()
    expect(byName(list, 'Pin').value).toBeUndefined()
    expect(r.stdout).not.toContain('secret-pin-4711')
  })

  it('pdf read says why a page has no text: a form or a scan', async () => {
    const pdf = await formPdf(tempDir())
    const { detail, summary } = (await cli(['pdf', 'read', pdf])).json()
    expect(detail.pages_read.map((p: { empty_reason?: string }) => p.empty_reason)).toEqual([
      'form',
      'scan',
      'blank',
      undefined,
    ])
    expect(summary).toContain('1 form page')
    expect(summary).toContain('1 scanned page')
  })

  it('pdf apply fills text, checkbox, radio and choice fields and flattens them', async () => {
    const dir = tempDir()
    const pdf = await formPdf(dir)
    const list = await fields(pdf)
    const set = (f: Field, value: unknown) => ({
      op: 'pdf_fields_set',
      page: f.page,
      fieldIndex: f.fieldIndex,
      name: f.name,
      value,
    })
    const filled = join(dir, 'filled.pdf')
    const r = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [
        set(byName(list, 'FullName'), 'Ada Lovelace'),
        set(byName(list, 'Agree'), true),
        set(byName(list, 'Size', '1'), true),
        set(byName(list, 'Country'), 'Japan'),
        set(byName(list, 'Colours'), ['Green']),
      ]),
      '--out',
      filled,
    ])
    expect(r.code, JSON.stringify(r.json())).toBe(0)
    expect(r.json().output_path).toBe(filled)
    const after = await fields(filled)
    expect(byName(after, 'FullName').value).toBe('Ada Lovelace')
    expect(byName(after, 'Agree').checked).toBe(true)
    expect(byName(after, 'Size', '1').checked).toBe(true)
    expect(byName(after, 'Size', '0').checked).toBe(false)
    expect(byName(after, 'Country').value).toBe('Japan')
    expect(byName(after, 'Colours').options?.find((o) => o.selected)?.label).toBe('Green')
    // flattened: no fields left
    const flat = await cli([
      'pdf',
      'apply',
      filled,
      '--ops',
      ops(dir, [{ op: 'pdf_fields_flatten' }], 'flat.json'),
    ])
    expect(flat.code).toBe(0)
    expect(await fields(filled)).toEqual([])
    // a filled value becomes page content (a form written by hand, as other tools write them)
    const scripts = join(dir, 'scripts.pdf')
    writeFileSync(scripts, readFileSync(FORM_SCRIPTS))
    const age = byName(await fields(scripts), 'age')
    // reset clears a filled value again
    const reset = join(dir, 'reset.pdf')
    const cleared = await cli([
      'pdf',
      'apply',
      scripts,
      '--ops',
      ops(dir, [set(age, '42'), { op: 'pdf_fields_reset' }], 'reset.json'),
      '--out',
      reset,
    ])
    expect(cleared.code, JSON.stringify(cleared.json())).toBe(0)
    // the form's scripts did not run: the answer names them
    expect(cleared.json().warnings).toContainEqual({
      code: 'form_scripts_not_run',
      message: expect.stringContaining('age (validation)'),
    })
    expect(byName(await fields(reset), 'age').value).toBe('')
    const baked = await cli([
      'pdf',
      'apply',
      scripts,
      '--ops',
      ops(dir, [set(age, 'Ada Lovelace'), { op: 'pdf_fields_flatten' }], 'baked.json'),
    ])
    expect(baked.code).toBe(0)
    expect(await fields(scripts)).toEqual([])
    expect((await texts(scripts))[0]).toContain('Ada Lovelace')
  })

  it('pdf apply refuses a field that is not at that page, index and name, writing nothing', async () => {
    const dir = tempDir()
    const pdf = await formPdf(dir)
    const before = readFileSync(pdf)
    const f = byName(await fields(pdf), 'FullName')
    const wrong = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [
        { op: 'pdf_pages_rotate', pages: [1], quarterTurns: 1 },
        { op: 'pdf_fields_set', page: 1, fieldIndex: f.fieldIndex, name: 'Nobody', value: 'x' },
      ]),
    ])
    expect(wrong.code).toBe(1)
    expect(wrong.json()).toMatchObject({
      code: 'target_not_found',
      detail: { failures: [{ index: 1, op: 'pdf_fields_set', code: 'target_not_found' }] },
    })
    expect(readFileSync(pdf).equals(before)).toBe(true)
    // a value of the wrong kind names the op's usage
    const kind = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(
        dir,
        [{ op: 'pdf_fields_set', page: 1, fieldIndex: f.fieldIndex, name: f.name, value: true }],
        'kind.json',
      ),
    ])
    expect(kind.code).toBe(1)
    expect(kind.json().detail.failures[0]).toMatchObject({ code: 'op_rejected' })
    expect(kind.json().detail.failures[0].usage).toContain(
      'pdf_fields_set {page, fieldIndex, name, value}',
    )
    // the usage shows what an object field holds
    const blank = { op: 'pdf_pages_insert_blank', beforePage: 1, count: 1, paper: 'A4' }
    const paper = await cli(['pdf', 'apply', pdf, '--ops', ops(dir, [blank], 'paper.json')])
    expect(paper.json().detail.failures[0].usage).toContain('"paper":{"width":')
    // a page past the end
    const past = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [{ op: 'pdf_pages_delete', pages: [9] }], 'past.json'),
    ])
    expect(past.json()).toMatchObject({
      code: 'out_of_range',
      detail: { failures: [{ valid_range: [1, 4] }] },
    })
    // a typo
    const typo = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [{ op: 'pdf_fields_flaten' }], 'typo.json'),
    ])
    expect(typo.json().detail.failures[0]).toMatchObject({
      code: 'unknown_op',
      did_you_mean: 'pdf_fields_flatten',
    })
    expect(readFileSync(pdf).equals(before)).toBe(true)
  })

  it('pdf apply merges pages of another PDF at a position and deletes, rotates and reorders pages', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'main.pdf'), ['One', 'Two', 'Three'])
    const other = writeMinimalPdf(join(dir, 'other.pdf'), ['Ex', 'Why'])
    const r = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [
        { op: 'pdf_pages_insert_file', file: other, after: 1 },
        { op: 'pdf_pages_delete', pages: [5] },
        { op: 'pdf_pages_rotate', pages: [1], quarterTurns: 1 },
        { op: 'pdf_pages_reorder', order: [4, 1, 2, 3] },
      ]),
    ])
    expect(r.code, JSON.stringify(r.json())).toBe(0)
    expect(r.json().detail).toMatchObject({ pages: 4 })
    expect(await texts(pdf)).toEqual(['Two', 'One', 'Ex', 'Why'])
    const pages = (await cli(['pdf', 'read', pdf])).json().detail.pages_read
    expect(pages[1]).toMatchObject({ width_pt: 792, height_pt: 612 })
    // pages of the other PDF, picked and placed first
    const picked = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [{ op: 'pdf_pages_insert_file', file: other, after: 0, pages: [2] }], 'pick.json'),
    ])
    expect(picked.code).toBe(0)
    expect((await texts(pdf))[0]).toBe('Why')
  })

  it('pdf apply splits by ranges into files next to the output and leaves the source alone', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'three.pdf'), ['One', 'Two', 'Three'])
    const before = statSync(pdf).mtimeMs
    const split = ops(dir, [
      {
        op: 'pdf_pages_split',
        ranges: [
          { first: 1, last: 1 },
          { first: 2, last: 3 },
        ],
      },
    ])
    const r = await cli(['pdf', 'apply', pdf, '--ops', split])
    expect(r.code, JSON.stringify(r.json())).toBe(0)
    const outputs = r.json().detail.outputs
    expect(outputs).toEqual([
      { path: join(dir, 'three-1-1.pdf'), pages: [1] },
      { path: join(dir, 'three-2-3.pdf'), pages: [2, 3] },
    ])
    expect(await texts(join(dir, 'three-2-3.pdf'))).toEqual(['Two', 'Three'])
    expect(statSync(pdf).mtimeMs).toBe(before)
    expect(r.json().output_path).toBeUndefined()
    // an existing part needs --force
    const again = await cli(['pdf', 'apply', pdf, '--ops', split])
    expect(again.code).toBe(2)
    expect(again.json().code).toBe('output_exists')
    expect((await cli(['pdf', 'apply', pdf, '--ops', split, '--force'])).code).toBe(0)
  })

  it('pdf apply refuses a split when one part exists, leaving it as it was and writing no other part', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'three.pdf'), ['One', 'Two', 'Three'])
    const split = ops(dir, [
      {
        op: 'pdf_pages_split',
        ranges: [
          { first: 1, last: 1 },
          { first: 2, last: 3 },
        ],
      },
    ])
    const existing = join(dir, 'three-2-3.pdf')
    const edited = writeMinimalPdf(existing, ['My edited copy'])
    const kept = readFileSync(edited)
    const refused = await cli(['pdf', 'apply', pdf, '--ops', split])
    expect(refused.code).toBe(2)
    expect(refused.json().code).toBe('output_exists')
    expect(readFileSync(existing)).toEqual(kept)
    expect(existsSync(join(dir, 'three-1-1.pdf'))).toBe(false)
    const forced = await cli(['pdf', 'apply', pdf, '--ops', split, '--force'])
    expect(forced.code).toBe(0)
    expect(await texts(existing)).toEqual(['Two', 'Three'])
    expect(await texts(join(dir, 'three-1-1.pdf'))).toEqual(['One'])
  })

  it('pdf apply --dry-run validates the whole batch and writes nothing', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'two.pdf'), ['One', 'Two'])
    const before = readFileSync(pdf)
    const r = await cli([
      'pdf',
      'apply',
      pdf,
      '--ops',
      ops(dir, [
        { op: 'pdf_pages_delete', pages: [1] },
        { op: 'pdf_pages_extract', pages: [1] },
      ]),
      '--dry-run',
    ])
    expect(r.code).toBe(0)
    expect(r.json().summary).toContain('dry run')
    expect(readFileSync(pdf).equals(before)).toBe(true)
    expect(existsSync(join(dir, 'two-pages.pdf'))).toBe(false)
  })

  it('pdf apply reports every rejected op at once and applies around them with --mode best-effort', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'four.pdf'), ['One', 'Two', 'Three', 'Four'])
    const batch = ops(dir, [
      { op: 'pdf_pages_delete', pages: [9] },
      { op: 'pdf_pages_rotate', pages: [1], quarterTurns: 1 },
      { op: 'pdf_pages_nope' },
      { op: 'pdf_pages_delete', pages: [4] },
    ])
    const atomic = await cli(['pdf', 'apply', pdf, '--ops', batch])
    expect(atomic.code).toBe(1)
    expect(atomic.json().detail.failures.map((f: { index: number }) => f.index)).toEqual([0, 2])
    expect(await texts(pdf)).toEqual(['One', 'Two', 'Three', 'Four'])
    const best = await cli(['pdf', 'apply', pdf, '--ops', batch, '--mode', 'best-effort'])
    expect(best.code, JSON.stringify(best.json())).toBe(0)
    expect(best.json()).toMatchObject({
      status: 'partial',
      detail: { batch: { total: 4, applied: 2, failed: 2 }, retry: { indexes: [0, 2] } },
    })
    expect(await texts(pdf)).toEqual(['One', 'Two', 'Three'])
  })
})

describe('mcp pdf tools', () => {
  let ctx: McpContext
  let client: Client
  let dir: string

  beforeAll(async () => {
    dir = tempDir()
    ctx = createContext({ cwd: dir, env, log: () => {} })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    client = new Client({ name: 'test', version: '0' })
    await client.connect(b)
  })

  afterAll(async () => {
    await client.close()
    disposeContext(ctx)
  })

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args })
    const content = r.content as { type: string; text?: string }[]
    return { isError: r.isError === true, text: content.find((c) => c.type === 'text')?.text ?? '' }
  }

  it('pdf apply --region writes the dates of a footer and of page numbers as that region does', async () => {
    const dir = tempDir()
    const file = writeMinimalPdf(join(dir, 'one.pdf'), ['One'])
    const dates = ops(
      dir,
      [
        {
          op: 'pdf_header_footer_add',
          pages: [1],
          header: '',
          footer: '{date}',
          margin: 30,
          size: 10,
        },
        { op: 'pdf_page_numbers_add', position: 'top-center', format: '{page} of {date}' },
      ],
      'dates.json',
    )
    const written = async (region: string) => {
      const out = join(dir, `${region}.pdf`)
      const r = await cli(['pdf', 'apply', file, '--ops', dates, '--out', out, '--region', region])
      expect(r.code, r.stdout).toBe(0)
      return (await texts(out))[0]!
    }
    const [german, american] = await Promise.all([written('de'), written('US')])
    expect(german.match(/\b\d{1,2}\.\d{1,2}\.\d{4}\b/g)).toHaveLength(2)
    expect(american.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/g)).toHaveLength(2)
    const bad = await cli(['pdf', 'apply', file, '--ops', dates, '--region', 'Germany'])
    expect(bad.stdout + bad.stderr).toContain('not a two-letter region')
  })

  it('pdf_apply adds a Unicode text watermark to all pages', async () => {
    const file = writeMinimalPdf(join(dir, 'watermark.pdf'), ['One', 'Two'])
    const out = join(dir, 'watermarked.pdf')
    const result = await call('pdf_apply', {
      file,
      out,
      ops: [{ op: 'pdf_pages_add_watermark', text: '内部资料', opacity: 0.25, rotation: 45 }],
    })
    expect(result.isError, result.text).toBe(false)
    const pages = await texts(out)
    expect(pages).toHaveLength(2)
    expect(pages[0]?.replace(/\s/g, '')).toContain('One内部资料')
    expect(pages[1]?.replace(/\s/g, '')).toContain('Two内部资料')
    expect(await texts(file)).toEqual(['One', 'Two'])
  })

  it('pdf_apply over MCP edits a PDF with the same ops', async () => {
    const pdf = await formPdf(dir, 'mcp.pdf')
    const read = await call('pdf_read', { file: pdf })
    expect(read.isError, read.text).toBe(false)
    const f = (JSON.parse(read.text).detail.fields as Field[]).find((x) => x.name === 'FullName')!
    const applied = await call('pdf_apply', {
      file: pdf,
      ops: [
        {
          op: 'pdf_fields_set',
          page: 1,
          fieldIndex: f.fieldIndex,
          name: 'FullName',
          value: 'Grace',
        },
        { op: 'pdf_pages_delete', pages: [3] },
      ],
    })
    expect(applied.isError, applied.text).toBe(false)
    const again = JSON.parse((await call('pdf_read', { file: pdf })).text).detail
    expect(again.pages).toBe(3)
    expect(again.fields.find((x: Field) => x.name === 'FullName').value).toBe('Grace')
    const guide = await call('guide', { domain: 'pdf', topic: 'forms' })
    expect(guide.text).toContain('pdf_fields_set')
  })
})
