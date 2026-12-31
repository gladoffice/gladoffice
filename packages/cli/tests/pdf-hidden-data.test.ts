// SPDX-License-Identifier: Apache-2.0
// `pdf read --with/--find` (docs/spec/pdf-agent.md, Command line and MCP).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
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
      'sizes,attachments,security,accessibility',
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
    expect(detail.accessibility).toEqual({
      tagged: false,
      title: true,
      language: false,
      pages_without_text: [],
      fields_without_tooltip: [],
      pages_without_tab_order: [],
      figures_without_alt: [],
    })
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
