// SPDX-License-Identifier: Apache-2.0
// Word and Excel to PDF from the CLI and MCP (docs/spec/conversions.md, Word and Excel to
// PDF): the Docs and Sheets editors' own Export PDF, run in a local browser. The tests that
// need the browser skip without one, as tests/render.test.ts does.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { findBrowser } from '../src/formats/diagrams'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { officePdf } from '../src/exports/office'
import { withEngineValues } from '../src/formats/xlsx-formulas'
import { CliError, EXIT } from '../src/result'
import { makeWorkbook, run, tempDir } from './helpers'

const browser = !!findBrowser()
/** the editor loads and lays the file out: well over the default 5 s */
const SLOW = 180_000

/** A Word document of a heading and enough paragraphs for more than one page. */
async function makeReport(dir: string): Promise<string> {
  const md = join(dir, 'report.md')
  const para =
    'Revenue grew in every region this quarter, driven by the northern sales team and steady costs.'
  writeFileSync(
    md,
    `# Quarterly report\n\n${Array.from({ length: 70 }, (_, i) => `Paragraph ${i + 1}: ${para}`).join('\n\n')}\n`,
  )
  const out = join(dir, 'report.docx')
  const r = await run(['create', '--type', 'docx', '--from', md, '--out', out])
  if (r.code !== 0) throw new Error(`create docx failed: ${r.stderr}`)
  return out
}

/** The paper size of the document's last section, in points. */
async function docxPaper(path: string): Promise<{ width: number; height: number }> {
  const xml = await (
    await JSZip.loadAsync(readFileSync(path))
  )
    .file('word/document.xml')!
    .async('string')
  const size = [...xml.matchAll(/<w:pgSz\b[^>]*>/g)].pop()![0]
  const twips = (name: string) => Number(new RegExp(`w:${name}="(\\d+)"`).exec(size)![1])
  return { width: twips('w') / 20, height: twips('h') / 20 }
}

/** `pdf read` of every page: its count, sizes and text */
async function readPdf(path: string) {
  const r = await run(['pdf', 'read', path, '--full', '--json'])
  expect(r.code, r.stdout).toBe(0)
  const detail = r.json().detail as {
    pages: number
    pages_read: { page: number; width_pt: number; height_pt: number; text: string }[]
  }
  return { pageCount: detail.pages, pages: detail.pages_read }
}

describe('Word and Excel to PDF', () => {
  it.skipIf(!browser)(
    "convert docx→pdf writes the Docs editor's PDF with its pages and text",
    async () => {
      const dir = tempDir()
      const docx = await makeReport(dir)
      const out = join(dir, 'report.pdf')
      const r = await run(['convert', docx, '--to', 'pdf', '--out', out, '--json'])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      const detail = r.json().detail
      expect(detail.via).toBe('browser')
      const pdf = await readPdf(out)
      expect(pdf.pageCount).toBeGreaterThan(1)
      expect(detail.pages).toBe(pdf.pageCount)
      const paper = await docxPaper(docx)
      expect(pdf.pages[0]!.width_pt).toBeCloseTo(paper.width, 0)
      expect(pdf.pages[0]!.height_pt).toBeCloseTo(paper.height, 0)
      expect(detail.pageSizes).toEqual([
        { width: Math.round(paper.width), height: Math.round(paper.height) },
      ])
      expect(pdf.pages[0]!.text).toContain('Quarterly report')
      expect(pdf.pages.at(-1)!.text).toContain('Paragraph 70:')
    },
    SLOW,
  )

  it.skipIf(!browser)(
    "convert xlsx→pdf writes the Sheets editor's PDF with its page size and cells",
    async () => {
      const dir = tempDir()
      const book = await makeWorkbook(dir)
      const out = join(dir, 'book.pdf')
      const r = await run(['convert', book, '--to', 'pdf', '--out', out, '--json'])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      const pdf = await readPdf(out)
      // the Sales sheet, then the Notes sheet (Which sheets)
      expect(pdf.pageCount).toBe(2)
      expect(r.json().detail.pages).toBe(2)
      // a new workbook prints on A4 portrait
      expect(pdf.pages[0]!.width_pt).toBeCloseTo(595.3, 0)
      expect(pdf.pages[0]!.height_pt).toBeCloseTo(841.9, 0)
      // the active sheet's cells, the formula's value included
      for (const text of ['item', 'Apple', 'Pear', 'total', '8'])
        expect(pdf.pages[0]!.text).toContain(text)
    },
    SLOW,
  )

  it.skipIf(!browser)(
    'an Excel PDF holds every visible sheet in order, and --sheet one',
    async () => {
      const dir = tempDir()
      const book = await makeWorkbook(dir)
      const all = await run(['convert', book, '--to', 'pdf', '--json'])
      expect(all.code, all.stdout + all.stderr).toBe(0)
      expect(all.json().detail.sheets).toEqual(['Sales', 'Notes'])
      const pages = (await readPdf(join(dir, 'book.pdf'))).pages
      expect(pages.map((p) => p.text.includes('Apple'))).toEqual([true, false])
      expect(pages.map((p) => p.text.includes('hello'))).toEqual([false, true])
      const missing = await run([
        'convert',
        book,
        '--to',
        'pdf',
        '--sheet',
        'Nope',
        '--out',
        join(dir, 'nope.pdf'),
        '--json',
      ])
      expect(missing.code).not.toBe(0)
      expect(missing.json().detail.sheets).toEqual(['Sales', 'Notes'])
      // the MCP tool takes the sheet too
      const ctx = createContext({
        cwd: dir,
        env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
        log: () => {},
      })
      const server = await createMcpServer(ctx, { registry: defaultRegistry() })
      const [a, b] = InMemoryTransport.createLinkedPair()
      await server.connect(a)
      const client = new Client({ name: 'office-export', version: '0' })
      await client.connect(b)
      try {
        const r = await client.callTool({
          name: 'convert',
          arguments: { file: 'book.xlsx', to: 'pdf', sheet: 'Notes', out: 'notes.pdf' },
        })
        const text = (r.content as { type: string; text?: string }[])[0]!.text!
        expect(r.isError, text).not.toBe(true)
        const notes = await readPdf(join(dir, 'notes.pdf'))
        expect(notes.pageCount).toBe(1)
        expect(notes.pages[0]!.text).toContain('hello')
      } finally {
        await client.close()
        disposeContext(ctx)
      }
    },
    SLOW * 2,
  )

  it.skipIf(!browser)(
    'an Excel PDF exported twice prints the same formula results',
    async () => {
      const dir = tempDir()
      const table = join(dir, 'variance.json')
      const rows: (string | number)[][] = [['item', 'planned', 'actual', 'variance']]
      for (let i = 2; i <= 30; i += 1)
        rows.push([`row ${i}`, 1000 + i, 990 + 2 * i, `=C${i}-B${i}`])
      rows.push(['total', '=SUM(B2:B30)', '=SUM(C2:C30)', '=C31-B31'])
      writeFileSync(table, JSON.stringify(rows))
      const book = join(dir, 'variance.xlsx')
      expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', book])).code).toBe(0)
      const texts: string[] = []
      for (const name of ['one.pdf', 'two.pdf']) {
        const r = await run(['convert', book, '--to', 'pdf', '--out', join(dir, name), '--json'])
        expect(r.code, r.stdout + r.stderr).toBe(0)
        texts.push((await readPdf(join(dir, name))).pages.map((p) => p.text).join('\n'))
      }
      expect(texts[1]).toBe(texts[0])
      // row 2: 994 - 1002; the total: 29 rows of (i - 10)
      expect(texts[0]).toContain('-8')
      expect(texts[0]).toContain('174')
    },
    SLOW * 2,
  )

  it.skipIf(!browser)(
    'render draws a Word and an Excel file through their PDF',
    async () => {
      const dir = tempDir()
      const docx = await makeReport(dir)
      const book = await makeWorkbook(dir)
      const shots = join(dir, 'shots')
      const word = await run(['render', docx, '--out', shots, '--page', '1', '--json'])
      expect(word.code, word.stdout + word.stderr).toBe(0)
      expect(word.json().detail.via).toBe('browser')
      const paper = await docxPaper(docx)
      expect(word.json().detail.files).toEqual([
        {
          page: 1,
          path: join(shots, 'report-01.png'),
          width: Math.round(paper.width),
          height: Math.round(paper.height),
        },
      ])
      const excel = await run(['render', book, '--out', shots, '--json'])
      expect(excel.code, excel.stdout + excel.stderr).toBe(0)
      expect(excel.json().detail.files.map((f: { path: string }) => f.path)).toEqual([
        join(shots, 'book-01.png'),
        join(shots, 'book-02.png'),
      ])
      expect(Array.from(readFileSync(join(shots, 'book-01.png')).subarray(0, 4))).toEqual([
        0x89, 0x50, 0x4e, 0x47,
      ])
    },
    SLOW,
  )

  it.skipIf(!browser)(
    'the MCP convert tool writes a PDF from a Word file',
    async () => {
      const dir = tempDir()
      await makeReport(dir)
      const ctx = createContext({
        cwd: dir,
        env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
        log: () => {},
      })
      const server = await createMcpServer(ctx, { registry: defaultRegistry() })
      const [a, b] = InMemoryTransport.createLinkedPair()
      await server.connect(a)
      const client = new Client({ name: 'office-export', version: '0' })
      await client.connect(b)
      try {
        const r = await client.callTool({
          name: 'convert',
          arguments: { file: 'report.docx', to: 'pdf' },
        })
        const text = (r.content as { type: string; text?: string }[])[0]!.text!
        expect(r.isError, text).not.toBe(true)
        expect(text).toContain('report.pdf')
        const pdf = await readPdf(join(dir, 'report.pdf'))
        expect(pdf.pages[0]!.text).toContain('Quarterly report')
      } finally {
        await client.close()
        disposeContext(ctx)
      }
    },
    SLOW,
  )

  it('docx→pdf without a browser answers unavailable, needing a browser, naming Chrome', async () => {
    const dir = tempDir()
    const docx = join(dir, 'report.docx')
    writeFileSync(docx, 'x')
    const err = await officePdf(docx, { cwd: dir, env: process.env }, {}, () => null).catch(
      (e: unknown) => e,
    )
    expect(err).toBeInstanceOf(CliError)
    const refusal = err as CliError
    expect(refusal.exitCode).toBe(EXIT.unavailable)
    expect(refusal.message).toContain('Chrome, Chromium or Edge')
    expect(refusal.code).toBe('unavailable')
    expect(refusal.detail).toMatchObject({ needs: 'browser' })
    expect(refusal.suggestion).toContain('CHROME_PATH')
  })

  // build-26 coordinator decision: a workbook saved without formula values (Formula results
  // in the saved file) still prints its results; the file on disk keeps none
  it('a workbook saved without formula values goes to the editor with the engine values', async () => {
    const dir = tempDir()
    const book = await makeWorkbook(dir)
    const sheet = async (bytes: Uint8Array) =>
      (await JSZip.loadAsync(bytes)).file('xl/worksheets/sheet1.xml')!.async('string')
    const stored = readFileSync(book)
    expect(await sheet(stored)).toContain('<c r="B4"><f>SUM(B2:B3)</f></c>')
    const printed = await withEngineValues(book, stored)
    expect(await sheet(printed)).toContain('<c r="B4"><f>SUM(B2:B3)</f><v>8</v></c>')
    expect(readFileSync(book).equals(stored)).toBe(true)
    // a workbook whose values are all stored goes as it is
    const full = join(dir, 'full.xlsx')
    writeFileSync(full, printed)
    expect(await withEngineValues(full, printed)).toBe(printed)
  })
})
