// SPDX-License-Identifier: Apache-2.0
// `pdf read --with/--find` and `inspect`/`clean` of a PDF (docs/spec/pdf-agent.md, Command
// line and MCP).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, PDFString } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { run, tempDir, writeMinimalPdf } from './helpers'

/** Two text pages with an Info title and author and one embedded file. */
async function pdfWithHiddenData(): Promise<string> {
  const path = writeMinimalPdf(join(tempDir(), 'report.pdf'), ['Total due', 'Signed off'], {
    title: 'Secret plan',
    author: 'Ada',
  })
  const doc = await PDFDocument.load(readFileSync(path))
  await doc.attach(new TextEncoder().encode('a,b\n'), 'data.csv', { mimeType: 'text/csv' })
  writeFileSync(path, await doc.save())
  return path
}

describe('gladoffice pdf read --with', () => {
  it('pdf read adds attachments, sizes and security, and finds text on the pages read', async () => {
    const pdf = await pdfWithHiddenData()
    const r = await run([
      'pdf',
      'read',
      pdf,
      '--with',
      'sizes,attachments,security',
      '--find',
      'due',
      '--json',
    ])
    expect(r.code).toBe(0)
    const { detail } = r.json()
    expect(detail.attachments).toEqual([
      { name: 'data.csv', description: '', mimeType: 'text/csv', size: 4 },
    ])
    expect(detail.pages).toBe(2)
    expect(detail.sizes).toEqual([
      expect.objectContaining({ page: 1, width: 612, height: 792, rotation: 0 }),
      expect.objectContaining({ page: 2 }),
    ])
    expect(detail.security).toMatchObject({ encrypted: false, signatures: [] })
    expect(detail.matches).toEqual([expect.objectContaining({ page: 1, count: 3 })])
    expect(detail.notes).toBeUndefined()
  })

  it('pdf read refuses an unknown part, naming the valid ones', async () => {
    const pdf = writeMinimalPdf(join(tempDir(), 'one.pdf'), 'One')
    const r = await run(['pdf', 'read', pdf, '--with', 'notes,colours', '--json'])
    expect(r.code).toBe(1)
    expect(r.json()).toMatchObject({ code: 'invalid_argument' })
    expect(r.json().detail.valid).toContain('bookmarks')
  })
})

describe('gladoffice inspect and clean on a PDF', () => {
  it('inspect lists a PDF hidden data and clean removes the categories picked', async () => {
    const pdf = await pdfWithHiddenData()
    const found = await run(['inspect', pdf, '--json'])
    expect(found.code).toBe(0)
    const categories = found.json().detail.categories
    expect(categories.map((c: { id: string }) => c.id)).toEqual(['properties', 'attachments'])
    expect(categories[0]).toMatchObject({ default: true })
    expect(categories[0].items).toEqual(expect.arrayContaining(['title: Secret plan']))

    const out = join(tempDir(), 'clean.pdf')
    const cleaned = await run([
      'clean',
      pdf,
      '--remove',
      'defaults,attachments',
      '--out',
      out,
      '--json',
    ])
    expect(cleaned.code).toBe(0)
    expect(cleaned.json().detail).toEqual({ removed: ['properties', 'attachments'], not_found: [] })
    const after = await run(['inspect', out, '--json'])
    expect(after.json().detail.categories).toEqual([])
    const unknown = await run(['clean', pdf, '--remove', 'macros', '--json'])
    expect(unknown.json()).toMatchObject({ code: 'invalid_argument' })
  })

  it('clean rewrites a PDF whole even when the categories asked for are not in it', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([612, 792])
    // an object nothing refers to, as an earlier save or another program leaves one
    doc.context.register(doc.context.obj({ Leftover: PDFString.of('SECRET-ORPHAN') }))
    const pdf = join(tempDir(), 'orphan.pdf')
    writeFileSync(pdf, await doc.save({ useObjectStreams: false }))
    expect(readFileSync(pdf, 'latin1')).toContain('SECRET-ORPHAN')
    const out = join(tempDir(), 'share.pdf')
    const r = await run(['clean', pdf, '--remove', 'comments', '--out', out, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail).toEqual({ removed: [], not_found: ['comments'] })
    expect(readFileSync(out, 'latin1')).not.toContain('SECRET-ORPHAN')
  })
})
