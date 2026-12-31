// SPDX-License-Identifier: Apache-2.0
// Word and Excel to PDF from the CLI and MCP (docs/spec/conversions.md, Word and Excel to
// PDF): the Docs and Sheets editors' own Export PDF, run in a local browser. The tests that
// need the browser skip without one, as tests/render.test.ts does.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import JSZip from 'jszip'
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { findBrowser } from '../src/formats/diagrams'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { officePdf, pageImages } from '../src/exports/office'
import { withEngineValues } from '../src/formats/xlsx-formulas'
import { CliError, EXIT } from '../src/result'
import { makeWorkbook, run, tempDir } from './helpers'
import { withoutStoredResults } from './xlsx-helpers'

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

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const calibri = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>'
const wordRun = (text: string, props = '') =>
  `<w:r><w:rPr>${calibri}${props}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
const cell = (text: string, header: boolean) =>
  `<w:tc><w:tcPr><w:tcW w:w="4500" w:type="dxa"/>${header ? '<w:shd w:val="clear" w:color="auto" w:fill="1F4E79"/>' : ''}</w:tcPr>` +
  `<w:p>${wordRun(text, header ? '<w:b/><w:color w:val="FFFFFF"/>' : '')}</w:p></w:tc>`
const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="9DC3E6"/>`

/**
 * A Word file with a paragraph that wraps over several lines, a commented paragraph, a
 * table with a filled header row after it, and a tracked deletion and insertion.
 */
async function writeMarkedDocx(path: string): Promise<void> {
  const intro =
    'Revenue, costs and margins improved in every season of the year, and the table below shows the figures in thousands of euros for each season, with the margin of every location the network runs along the coast.'
  const body =
    // a dozen lines: drawn in a wider face they take a line more
    `<w:p>${wordRun(`${intro} `.repeat(4))}</w:p>` +
    `<w:p><w:commentRangeStart w:id="1"/>${wordRun('Commented paragraph about the figures.')}<w:commentRangeEnd w:id="1"/>` +
    `<w:r><w:commentReference w:id="1"/></w:r></w:p>` +
    `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders></w:tblPr>` +
    `<w:tblGrid><w:gridCol w:w="4500"/><w:gridCol w:w="4500"/></w:tblGrid>` +
    `<w:tr>${cell('Quarter', true)}${cell('Revenue', true)}</w:tr>` +
    `<w:tr>${cell('Q1', false)}${cell('1,120', false)}</w:tr></w:tbl>` +
    `<w:p>${wordRun('Plain words stay unchanged, ')}` +
    `<w:del w:id="2" w:author="Ann" w:date="2026-12-01T00:00:00Z"><w:r><w:rPr>${calibri}</w:rPr><w:delText xml:space="preserve">removed text </w:delText></w:r></w:del>` +
    `<w:ins w:id="3" w:author="Ann" w:date="2026-12-01T00:00:00Z">${wordRun('added text ')}</w:ins>` +
    `${wordRun('before the ending.')}</w:p>`
  await writeWordFile(path, body, {
    comments: `<w:comments xmlns:w="${W}"><w:comment w:id="1" w:author="Ann" w:date="2026-12-01T00:00:00Z" w:initials="A"><w:p>${wordRun('Check these figures')}</w:p></w:comment></w:comments>`,
  })
}

/** A Word file of `body` on A4, with parts such as comments or styles (`word/<type>.xml`). */
async function writeWordFile(
  path: string,
  body: string,
  parts: Record<string, string> = {},
): Promise<void> {
  const head = '<?xml version="1.0" encoding="UTF-8"?>'
  const types = Object.keys(parts)
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      types
        .map(
          (type) =>
            `<Override PartName="/word/${type}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/>`,
        )
        .join('') +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
  )
  zip.file(
    'word/_rels/document.xml.rels',
    `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      types
        .map(
          (type, i) =>
            `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${type}.xml"/>`,
        )
        .join('') +
      '</Relationships>',
  )
  for (const type of types) zip.file(`word/${type}.xml`, head + parts[type])
  zip.file(
    'word/document.xml',
    `${head}<w:document xmlns:w="${W}" xmlns:r="${REL}"><w:body>${body}` +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>',
  )
  writeFileSync(path, await zip.generateAsync({ type: 'uint8array' }))
}

/** A box on the first page in points from its top left. */
interface Box {
  left: number
  top: number
  right: number
  bottom: number
  middle: number
  size: number
}

interface MarkedPdf {
  text: string
  pages: { width: number; height: number }[]
  /** where the first page draws `text` as PDF text */
  word(text: string): Box
  /**
   * the pixels of the first page's picture (everything but its text) in `box` that are not
   * paper: dark ones, or with `tinted` any coloured ones (a light shading)
   */
  ink(box: Pick<Box, 'left' | 'top' | 'right' | 'bottom'>, tinted?: boolean): number
  /** the vertical run of picture pixels through (x, y) that pass `test`, in points */
  run(x: number, y: number, test: (rgb: number[]) => boolean): { top: number; bottom: number }
}

const WORDS = [
  'Quarter',
  'Q1',
  'removed',
  'added',
  'Plain',
  'unchanged',
  'ending',
  'paragraph',
  'Check',
]
const markedPdfs = new Map<string, Promise<MarkedPdf>>()

/** The marked Word file's PDF from `convert` (with `--markup` when given), read back. */
function markedPdf(markup?: 'none'): Promise<MarkedPdf> {
  const key = markup ?? ''
  let made = markedPdfs.get(key)
  if (!made) markedPdfs.set(key, (made = makeMarkedPdf(markup)))
  return made
}

async function makeMarkedPdf(markup?: 'none'): Promise<MarkedPdf> {
  const dir = tempDir()
  const docx = join(dir, 'marked.docx')
  await writeMarkedDocx(docx)
  const out = join(dir, 'marked.pdf')
  const r = await run([
    'convert',
    docx,
    '--to',
    'pdf',
    '--out',
    out,
    ...(markup ? ['--markup', markup] : []),
    '--json',
  ])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const read = await readPdf(out)
  const height = read.pages[0]!.height_pt
  const boxes = new Map<string, Box>()
  for (const word of WORDS) {
    const found = await run(['pdf', 'read', out, '--page', '1', '--find', word, '--json'])
    const rect = (
      found.json().detail.matches as { rects: Record<string, number>[] }[] | undefined
    )?.[0]?.rects[0]
    if (rect) {
      const top = height - rect.top!
      const bottom = height - rect.bottom!
      boxes.set(word, {
        left: rect.left!,
        right: rect.right!,
        top,
        bottom,
        middle: (top + bottom) / 2,
        size: bottom - top,
      })
    }
  }
  // the page picture alone, without the text drawn over it
  const pdf = await PDFDocument.load(readFileSync(out))
  const xobjects = pdf.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  const jpeg = [...xobjects.entries()]
    .map(([, ref]) => pdf.context.lookup(ref))
    .find((stream) => stream instanceof PDFRawStream) as PDFRawStream
  writeFileSync(join(dir, 'picture.jpg'), jpeg.contents)
  const converted = await run([
    'convert',
    join(dir, 'picture.jpg'),
    '--to',
    'png',
    '--out',
    join(dir, 'picture.png'),
  ])
  expect(converted.code, converted.stderr).toBe(0)
  const png = PNG.sync.read(readFileSync(join(dir, 'picture.png')))
  const scale = png.width / read.pages[0]!.width_pt
  const pixel = (x: number, y: number) => {
    const at = (y * png.width + x) * 4
    return [png.data[at]!, png.data[at + 1]!, png.data[at + 2]!]
  }
  return {
    text: read.pages.map((page) => page.text).join('\n'),
    pages: read.pages.map((page) => ({ width: page.width_pt, height: page.height_pt })),
    word(text) {
      const box = boxes.get(text)
      expect(box, `${text} is drawn on page 1`).toBeDefined()
      return box!
    },
    ink(box, tinted) {
      // a JPEG's paper stays within a few levels of grey
      const marked = tinted
        ? (p: number[]) => Math.max(...p) - Math.min(...p) > 16
        : (p: number[]) => Math.min(...p) < 170
      let count = 0
      for (let y = Math.ceil(box.top * scale); y < Math.floor(box.bottom * scale); y++)
        for (let x = Math.ceil(box.left * scale); x < Math.floor(box.right * scale); x++)
          if (marked(pixel(x, y))) count++
      return count
    },
    run(x, y, test) {
      const px = Math.round(x * scale)
      let top = Math.round(y * scale)
      let bottom = top
      while (top > 0 && test(pixel(px, top - 1))) top--
      while (bottom < png.height - 1 && test(pixel(px, bottom + 1))) bottom++
      return { top: top / scale, bottom: (bottom + 1) / scale }
    },
  }
}

const HEADINGS = ['Introduction', 'Costs', 'Outlook']
const CLAUSES = Array.from({ length: 120 }, (_, i) => String(i + 1).padStart(3, '0'))
let fieldPdf: Promise<{ path: string; pages: string[] }> | undefined

/**
 * A Word file's PDF and its pages' text (trial 2, 2026-12-11): a table of contents as
 * insertToc writes it (entry text and a tab, no page numbers), then the headings it lists,
 * the first over a paragraph of several pages whose lines all have footnote marks, each
 * right after a word of its own: r017, then the mark 17.
 */
function fieldsPdf(): Promise<{ path: string; pages: string[] }> {
  return (fieldPdf ??= makeFieldsPdf())
}

async function makeFieldsPdf(): Promise<{ path: string; pages: string[] }> {
  const dir = tempDir()
  const docx = join(dir, 'fields.docx')
  // as Word writes a footnote reference: a raised run around the mark
  const clause = (n: string) =>
    wordRun(`Clause ${n} under rule r${n}`) +
    `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${Number(n)}"/></w:r>` +
    wordRun(' holds. ')
  const note = (n: string) =>
    `<w:footnote w:id="${Number(n)}"><w:p><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>${wordRun(` Note on clause ${n}.`)}</w:p></w:footnote>`
  const heading = (text: string, props = '') =>
    `<w:p><w:pPr><w:pStyle w:val="Heading1"/>${props}</w:pPr>${wordRun(text)}</w:p>`
  const toc = HEADINGS.map(
    (text, i) =>
      '<w:p><w:pPr><w:pStyle w:val="TOC1"/><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9350"/></w:tabs></w:pPr>' +
      (i === 0
        ? '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-1" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'
        : '') +
      `${wordRun(text)}<w:r><w:tab/></w:r>` +
      (i === HEADINGS.length - 1 ? '<w:r><w:fldChar w:fldCharType="end"/></w:r>' : '') +
      '</w:p>',
  ).join('')
  const body =
    `<w:p>${wordRun('Contents', '<w:b/>')}</w:p>${toc}` +
    heading(HEADINGS[0]!, '<w:pageBreakBefore/>') +
    `<w:p>${CLAUSES.map(clause).join('')}</w:p>` +
    heading(HEADINGS[1]!) +
    `<w:p>${wordRun('A short paragraph on the figures.')}</w:p>` +
    heading(HEADINGS[2]!) +
    `<w:p>${wordRun('The last words.')}</w:p>`
  await writeWordFile(docx, body, {
    footnotes:
      `<w:footnotes xmlns:w="${W}">` +
      '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
      '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>' +
      `${CLAUSES.map(note).join('')}</w:footnotes>`,
    styles:
      `<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr>${calibri}<w:sz w:val="22"/></w:rPr></w:rPrDefault>` +
      '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>' +
      '<w:pPr><w:keepNext/><w:spacing w:before="240" w:line="360" w:lineRule="auto"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:sz w:val="32"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/></w:style>' +
      '</w:styles>',
  })
  const out = join(dir, 'fields.pdf')
  const r = await run(['convert', docx, '--to', 'pdf', '--out', out, '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const pages = (await readPdf(out)).pages.map((page) => page.text.replace(/\s+/g, ' '))
  return { path: out, pages }
}

/** the pages (1-based) whose text holds `pattern` once or more, and how often in all */
function pagesOf(pages: string[], pattern: RegExp): { pages: number[]; count: number } {
  const found = pages.map((text) => text.match(new RegExp(pattern, 'g'))?.length ?? 0)
  return {
    pages: found.flatMap((count, i) => (count ? [i + 1] : [])),
    count: found.reduce((a, b) => a + b, 0),
  }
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
      // a sheet that names no paper prints on the machine's region's (spreadsheet.md)
      const ops = join(dir, 'ops.json')
      writeFileSync(ops, JSON.stringify([{ op: 'setPageSetup', paperSize: 9 }]))
      const set = await run(['sheet', 'apply', book, '--ops', ops])
      expect(set.code, set.stderr).toBe(0)
      const out = join(dir, 'book.pdf')
      const r = await run(['convert', book, '--to', 'pdf', '--out', out, '--json'])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      const pdf = await readPdf(out)
      // the Sales sheet, then the Notes sheet (Which sheets)
      expect(pdf.pageCount).toBe(2)
      expect(r.json().detail.pages).toBe(2)
      // the sheet's own A4, portrait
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
    'an Excel PDF prints the fill of a conditional format, though the grid behind never drew',
    async () => {
      const dir = tempDir()
      const book = await makeWorkbook(dir)
      const ops = join(dir, 'cf.json')
      // on the first sheet, Sales, B2 is 3 and B3 is 5: only B2 is filled
      writeFileSync(
        ops,
        JSON.stringify([
          {
            op: 'addConditionalFormat',
            range: 'B2:B3',
            rule: {
              kind: 'number',
              operator: 'lessThan',
              value: 4,
              format: { fillColor: '#FF00FF' },
            },
          },
        ]),
      )
      const applied = await run(['sheet', 'apply', book, '--ops', ops, '--json'])
      expect(applied.code, applied.stdout + applied.stderr).toBe(0)
      const shots = join(dir, 'shots')
      const r = await run(['render', book, '--out', shots, '--page', '1', '--json'])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
      let magenta = 0
      for (let at = 0; at < png.data.length; at += 4)
        if (png.data[at]! > 200 && png.data[at + 1]! < 80 && png.data[at + 2]! > 200) magenta++
      // one cell's fill, not two
      const cell = (png.width / 595) * 48 * ((png.width / 595) * 15)
      expect(magenta).toBeGreaterThan(cell / 4)
      expect(magenta).toBeLessThan(cell * 1.5)
    },
    SLOW,
  )

  it.skipIf(!browser)(
    'an Excel PDF has the charts of every sheet and no notice',
    async () => {
      const dir = tempDir()
      /** The coloured pixels of each page; the cells of these workbooks are black on white. */
      const coloured = async (fixture: string) => {
        const book = resolve(__dirname, '../../../fixtures/sheets', `${fixture}.xlsx`)
        const pdf = join(dir, `${fixture}.pdf`)
        const r = await run(['convert', book, '--to', 'pdf', '--out', pdf, '--json'])
        expect(r.code, r.stdout + r.stderr).toBe(0)
        const warnings = (r.json().warnings ?? []) as { code: string }[]
        expect(warnings.filter(({ code }) => code !== 'text_in_picture')).toEqual([])
        const drawn = await run(['render', pdf, '--out', join(dir, fixture), '--json'])
        expect(drawn.code, drawn.stdout + drawn.stderr).toBe(0)
        return (drawn.json().detail.files as { path: string }[]).map(({ path }) => {
          const { data } = PNG.sync.read(readFileSync(path))
          let count = 0
          for (let at = 0; at < data.length; at += 4) {
            const rgb = data.subarray(at, at + 3)
            if (Math.max(...rgb) - Math.min(...rgb) > 60) count++
          }
          return count
        })
      }
      const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0)
      // five column and bar charts on the only sheet
      expect(sum(await coloured('19-charts-column-bar'))).toBeGreaterThan(20_000)
      // a chart beside the table of Data (two pages), then one on Daily
      const pages = await coloured('21-charts-combo-chartsheet')
      expect(sum(pages.slice(0, 2))).toBeGreaterThan(2000)
      expect(sum(pages.slice(2))).toBeGreaterThan(200)
    },
    SLOW * 2,
  )

  it.skipIf(!browser)(
    "the words of a chart that another sheet's cells have are not named as missing",
    async () => {
      const dir = tempDir()
      const table = join(dir, 'table.json')
      const sheets = [
        {
          name: 'Goals',
          rows: [
            ['kind', 'goal'],
            ...[
              ['Plum', 4],
              ['Fig', 2],
            ],
          ],
        },
        {
          name: 'Sales',
          rows: [
            ['item', 'qty'],
            ...[
              ['Plum', 3],
              ['Pear', 5],
            ],
          ],
        },
      ]
      writeFileSync(table, JSON.stringify({ sheets }))
      const book = join(dir, 'book.xlsx')
      expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', book])).code).toBe(0)
      const ops = join(dir, 'ops.json')
      const chart = { chartType: 'bar', dataRange: 'A1:B3', anchorCell: 'A5' }
      // the chart prints without the cells it is made from
      const list = [
        { op: 'addChart', sheet: 'Goals', ...chart },
        { op: 'setPageSetup', sheet: 'Goals', printArea: 'A5:H30' },
      ]
      writeFileSync(ops, JSON.stringify(list))
      const set = await run(['sheet', 'apply', book, '--ops', ops])
      expect(set.code, set.stdout + set.stderr).toBe(0)
      const r = await run(['convert', book, '--to', 'pdf', '--json'])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      const warnings = r.json().warnings as { code: string; message: string }[]
      const { message } = warnings.find(({ code }) => code === 'text_in_picture')!
      expect(message).toContain('"Fig"')
      expect(message).not.toContain('Plum')
    },
    SLOW,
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

  it("Word pages as pictures are a PNG a page under the app's names", async () => {
    const pdf = await PDFDocument.create()
    pdf.addPage([144, 72])
    pdf.addPage([72, 72])
    const { bytes, detail } = await pageImages('/x/report.docx', await pdf.save())
    expect(detail).toMatchObject({ format: 'zip', pages: 2, dpi: 192 })
    const zip = await JSZip.loadAsync(bytes!)
    expect(Object.keys(zip.files)).toEqual(['report-01.png', 'report-02.png'])
    const first = PNG.sync.read(await zip.file('report-01.png')!.async('nodebuffer'))
    expect([first.width, first.height]).toEqual([384, 192])
  })

  it.skipIf(!browser)(
    'convert docx→zip writes a picture of every page',
    async () => {
      const dir = tempDir()
      const out = join(dir, 'report.zip')
      const r = await run(['convert', await makeReport(dir), '--to', 'zip', '--out', out, '--json'])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      const { pages } = r.json().detail
      expect(pages).toBeGreaterThan(1)
      const zip = await JSZip.loadAsync(readFileSync(out))
      expect(Object.keys(zip.files)).toHaveLength(pages)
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

  it.skipIf(!browser)(
    "a table's header fill lies behind its header text",
    async () => {
      const pdf = await markedPdf()
      // the paragraph above wraps over several lines: a face the page lacks moved the table
      const quarter = pdf.word('Quarter')
      const fill = pdf.run(quarter.left - 3, quarter.middle, (p) => p[2] > 90 && p[0] < 60)
      expect(fill.top).toBeLessThanOrEqual(quarter.top)
      expect(fill.bottom).toBeGreaterThanOrEqual(quarter.bottom)
      // the table after the commented paragraph: its rule lies below the header text
      const q1 = pdf.word('Q1')
      expect(q1.top).toBeGreaterThan(fill.bottom - 1)
      expect(pdf.ink(q1)).toBe(0)
    },
    SLOW,
  )

  it.skipIf(!browser)(
    'revision and comment marks fall on the changed words',
    async () => {
      const pdf = await markedPdf()
      const under = (box: Box) => pdf.ink({ ...box, top: box.middle, bottom: box.bottom + 3 })
      // the picture under the text holds only the marks: a line under the inserted and the
      // commented words, nothing over the words nobody changed
      expect(under(pdf.word('added'))).toBeGreaterThan(0)
      expect(under(pdf.word('paragraph'))).toBeGreaterThan(0)
      for (const word of ['Plain', 'unchanged', 'ending'])
        expect(pdf.ink(pdf.word(word)), word).toBe(0)
      // All Markup prints the deletion and the comment as balloons level with their lines
      const plain = pdf.word('Plain')
      const removed = pdf.word('removed')
      expect(removed.left).toBeGreaterThan(pdf.word('ending').right)
      expect(Math.abs(removed.middle - plain.middle)).toBeLessThan(plain.size)
      expect(Math.abs(pdf.word('Check').middle - pdf.word('paragraph').middle)).toBeLessThan(
        plain.size,
      )
    },
    SLOW,
  )

  it.skipIf(!browser)(
    'convert --markup none writes the final text without the comment pane',
    async () => {
      const marked = await markedPdf()
      const plain = await markedPdf('none')
      const page = (pdf: MarkedPdf) => pdf.pages[0]!
      // the comment pane widens the laid-out page, which the paper then scales down
      expect(marked.word('Plain').size).toBeLessThan(plain.word('Plain').size - 1)
      expect(marked.text).toContain('removed')
      expect(marked.text).toContain('Check these figures')
      expect(plain.text).not.toContain('removed')
      expect(plain.text).toContain('added')
      expect(plain.text).not.toContain('Check these figures')
      expect(page(plain).width).toBeCloseTo(page(marked).width, 0)
      expect(plain.ink(plain.word('added'))).toBe(0)
    },
    SLOW,
  )

  it.skipIf(!browser)(
    'convert --markup none shades no commented text',
    async () => {
      const marked = await markedPdf()
      const plain = await markedPdf('none')
      // the commented words and the comment's underline just below them
      const shading = (pdf: MarkedPdf) => {
        const word = pdf.word('paragraph')
        return pdf.ink({ ...word, top: word.top - 1, bottom: word.bottom + 3 }, true)
      }
      expect(shading(marked)).toBeGreaterThan(0)
      expect(shading(plain)).toBe(0)
    },
    SLOW,
  )

  it.skipIf(!browser)(
    "a Word PDF's table of contents prints the page each heading prints on",
    async () => {
      const { pages } = await fieldsPdf()
      for (const title of HEADINGS) {
        const entry = new RegExp(`${title}\\D*?(\\d+)`).exec(pages[0]!)
        expect(entry, `${title} has a page number in the contents`).not.toBeNull()
        const printed = pagesOf(pages.slice(1), new RegExp(title)).pages.map((p) => p + 1)
        expect(printed, title).toHaveLength(1)
        expect(Number(entry![1]), title).toBe(printed[0])
      }
    },
    SLOW,
  )

  it.skipIf(!browser)(
    'a footnote mark prints whole, on the page of the word before it',
    async () => {
      const { path, pages } = await fieldsPdf()
      // the paragraph turns at least two pages, each between lines with marks
      expect(pagesOf(pages, /Clause 001 /).pages[0]).toBe(2)
      expect(pagesOf(pages, new RegExp(`Clause ${CLAUSES.at(-1)} `)).pages[0]).toBeGreaterThan(3)
      const misplaced: string[] = []
      for (const n of CLAUSES) {
        // a mark the page turn cuts in half prints on neither page, or on the page before
        // its word
        if (pagesOf(pages, new RegExp(`r${n}${Number(n)}(?!\\d)`)).count !== 1)
          misplaced.push(`${n}: r${n} on ${pagesOf(pages, new RegExp(`r${n}`)).pages}`)
      }
      expect(misplaced).toEqual([])
      // the marks on a page's first lines lie below its top margin (1 inch), not cut by it
      const cut: string[] = []
      for (let page = 3; page <= pages.length; page++) {
        const first = [...pages[page - 1]!.matchAll(/Clause (\d{3}) /g)].slice(0, 4)
        for (const [, n] of first) {
          const find = await run([
            'pdf',
            'read',
            path,
            '--page',
            String(page),
            '--find',
            `r${n}${Number(n)}`,
            '--json',
          ])
          const rects = (find.json().detail.matches as { rects: { top: number }[] }[])[0]!.rects
          // PDF y runs up from the foot of the A4 page
          const top = 841.9 - Math.max(...rects.map((rect) => rect.top))
          if (top < 72 - 0.5) cut.push(`${n} on page ${page}: ${top.toFixed(1)} pt`)
        }
      }
      expect(cut).toEqual([])
    },
    SLOW,
  )

  // build-26 coordinator decision: a workbook saved without formula values (Formula results
  // in the saved file) still prints its results; the file on disk keeps none
  it('a workbook saved without formula values goes to the editor with the engine values', async () => {
    const dir = tempDir()
    const book = await makeWorkbook(dir)
    await withoutStoredResults(book)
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

  // The engine leaves a calculated array in AGGREGATE's functions 1 to 13 to Excel.
  it('a formula the engine cannot compute, and what rests on it, prints without a value', async () => {
    const dir = tempDir()
    const table = join(dir, 'table.json')
    const book = join(dir, 'gap.xlsx')
    const rows = [
      ['Apple', 3],
      ['Pear', 5],
      ['gap', '=IFERROR(AGGREGATE(9,0,B1:B2*1),0)'],
      ['rests on it', '=B3+1'],
      ['total', '=SUM(B1:B2)'],
    ]
    writeFileSync(table, JSON.stringify({ sheets: [{ name: 'Sales', rows }] }))
    const made = await run(['create', '--type', 'xlsx', '--from', table, '--out', book])
    expect(made.code, made.stderr).toBe(0)
    const zip = await JSZip.loadAsync(await withEngineValues(book, readFileSync(book)))
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    expect(sheet).toContain('<f>B3+1</f></c>')
    expect(sheet).toMatch(/AGGREGATE\(9,0,B1:B2\*1\),0\)<\/f><\/c>/)
    expect(sheet).toContain('<f>SUM(B1:B2)</f><v>8</v></c>')
  })
})
