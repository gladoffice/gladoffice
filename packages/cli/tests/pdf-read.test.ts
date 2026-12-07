// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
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
