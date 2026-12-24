// SPDX-License-Identifier: Apache-2.0
/**
 * One end-to-end Docs workflow through the real MCP server, as an outside agent
 * drives it (the calls of the 2026-10-28 MCP test pass): create_docx → docs_read →
 * docs_apply (edits, then tracked changes) → docs_check → convert to Markdown, HTML
 * and PDF → read back. Fixed inputs; assertions on the read-back content only.
 */
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { tempDir } from './helpers'

const REPORT_MD = [
  '# Quarterly Report',
  '',
  'Opening paragraph with **bold** and *italic* text and a [link](https://example.com).',
  '',
  '## Results',
  '',
  '- First point',
  '- Second point',
  '  - Nested point',
  '',
  '1. Step one',
  '2. Step two',
  '',
  '| Region | Sales | Growth |',
  '| --- | --- | --- |',
  '| North | 120 | 5% |',
  '| South | 95 | -2% |',
  '',
  'The formula $E = mc^2$ is inline.',
  '',
  '## Outlook',
  '',
  'Closing paragraph.',
  '',
  '## Appendix',
  '',
  'Extra text for the appendix.',
  '',
  '> A quoted remark.',
  '',
].join('\n')

interface Block {
  index: number
  type: string
  text: string
  level?: number
  list?: { kind: string; level: number }
}

describe('mcp workflow: Docs', () => {
  let ctx: McpContext
  let client: Client
  let dir: string

  beforeAll(async () => {
    dir = tempDir()
    ctx = createContext({
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    client = new Client({ name: 'workflow-docs', version: '0' })
    await client.connect(b)
  })

  afterAll(async () => {
    await client.close()
    disposeContext(ctx)
  })

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args })
    const content = r.content as { type: string; text?: string }[]
    const text = content.find((c) => c.type === 'text')?.text ?? ''
    return { isError: r.isError === true, text, json: () => JSON.parse(text) }
  }
  const ok = async (name: string, args: Record<string, unknown>) => {
    const r = await call(name, args)
    expect(r.isError, r.text).toBe(false)
    return r.json()
  }
  const blocks = async (file: string): Promise<Block[]> =>
    (await ok('docs_read', { file, full: true })).detail.items
  const indexOf = (items: Block[], text: string): number => {
    const found = items.find((b) => b.text === text)
    expect(found, `no block "${text}"`).toBeDefined()
    return found!.index
  }

  it('fills a newly inserted native Word table cell through docs_apply', async () => {
    const file = join(dir, 'table.docx')
    await ok('create_docx', { markdown: REPORT_MD, out: file })
    const original = (await blocks(file)).find((block) => block.type === 'table')!
    const target = { blockIndexes: [original.index] }
    await ok('docs_apply', {
      file,
      ops: [
        { op: 'insertTableRow', target, row: 2 },
        { op: 'setTableCell', target, row: 3, col: 0, text: 'Zone pilote' },
      ],
    })
    expect((await blocks(file))[original.index]).toMatchObject({
      type: 'table',
      text: `${original.text}\nZone pilote |  | `,
    })
    await ok('docs_apply', {
      file,
      ops: [{ op: 'findReplace', target, find: 'Zone pilote', replace: 'Zone test' }],
    })
    expect((await blocks(file))[original.index]?.text).toBe(`${original.text}\nZone test |  | `)
  })

  it('docs_read marks tracked changes in a caption kept as Word wrote it', async () => {
    const file = join(dir, 'tracked-caption.docx')
    await ok('create_docx', { markdown: 'Seed', out: file })
    const parts = unzipSync(readFileSync(file))
    parts['word/document.xml'] = strToU8(
      strFromU8(parts['word/document.xml']!).replace(
        '<w:body>',
        '<w:body><w:p><w:r><w:t xml:space="preserve">Figure </w:t></w:r>' +
          '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> SEQ Figure </w:instrText></w:r>' +
          '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>' +
          '<w:r><w:t xml:space="preserve"> </w:t></w:r>' +
          '<w:del w:id="11" w:author="Carol"><w:r><w:delText>old</w:delText></w:r></w:del>' +
          '<w:ins w:id="12" w:author="Carol"><w:r><w:t>new</w:t></w:r></w:ins></w:p>',
      ),
    )
    writeFileSync(file, zipSync(parts))
    expect((await blocks(file))[0]?.text).toBe('Figure 1 [-old-][+new+]')
  })

  it('keeps nested content when replacing a cell caption and rejects a display-only slot', async () => {
    const file = join(dir, 'caption.docx')
    await ok('create_docx', { markdown: 'Seed', out: file })
    const parts = unzipSync(readFileSync(file))
    const xml = strFromU8(parts['word/document.xml']!)
    const caption =
      '<w:hyperlink w:anchor="mark"><w:r><w:rPr><w:b/></w:rPr><w:t>Caption</w:t></w:r></w:hyperlink>'
    const equation =
      '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>x+y</m:t></m:r></m:oMath>'
    const nested =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>Nested</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
    const table =
      '<w:tbl><w:tblGrid><w:gridCol w:w="1000"/><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>' +
      `<w:tc><w:p>${equation}${caption}</w:p>${nested}<w:p/></w:tc></w:tr></w:tbl>`
    parts['word/document.xml'] = strToU8(xml.replace('<w:body>', '<w:body>' + table))
    writeFileSync(file, zipSync(parts))
    const op = {
      op: 'setTableCell',
      target: { blockIndexes: [0] },
      row: 0,
      col: 1,
      text: 'New caption',
    }
    await ok('docs_apply', { file, ops: [op] })
    const saved = readFileSync(file)
    const savedXml = strFromU8(unzipSync(saved)['word/document.xml']!)
    expect.soft(savedXml).toContain('Nested')
    expect.soft(savedXml).toContain('x+y')
    expect.soft(savedXml).toMatch(/<w:b\b[^>]*\/>[^<]*<\/w:rPr>\s*<w:t[^>]*>New caption/)
    expect.soft(savedXml).not.toContain('<w:hyperlink')
    const gap = await call('docs_apply', { file, ops: [{ ...op, col: 0 }] })
    expect(gap.isError, gap.text).toBe(true)
    expect(gap.text).toMatch(/row 0.*col(?:umn)? 0/)
    expect(readFileSync(file)).toEqual(saved)
  })

  it('creates, reads, edits, tracks, checks and converts a report', async () => {
    const report = join(dir, 'report.docx')
    await ok('create_docx', { markdown: REPORT_MD, out: report })

    // docs_read: readable text for tables and equations, list kind and level
    let items = await blocks(report)
    expect(items[0]).toMatchObject({ type: 'heading', level: 1, text: 'Quarterly Report' })
    expect(items.find((b) => b.text === 'Nested point')?.list).toEqual({
      kind: 'bullet',
      level: 1,
    })
    expect(items.find((b) => b.text === 'Step two')?.list).toEqual({ kind: 'ordered', level: 0 })
    expect(items.find((b) => b.type === 'table')?.text).toBe(
      'Region | Sales | Growth\nNorth | 120 | 5%\nSouth | 95 | -2%',
    )
    expect(items.map((b) => b.text)).toContain('The formula $E = mc^2$ is inline.')

    // docs_apply: find and replace across bold/italic runs; a misspelt field is refused
    const edited = join(dir, 'report2.docx')
    await ok('docs_apply', {
      file: report,
      out: edited,
      ops: [
        { op: 'findReplace', find: 'with bold and italic', replace: 'with plain' },
        { op: 'setMatchedFont', text: 'Closing', bold: true },
        { op: 'findReplace', find: 'Closing paragraph', replace: 'Final paragraph' },
        {
          op: 'insert_footnote',
          blockIndex: indexOf(items, 'Closing paragraph.'),
          text: 'Source: the sales ledger.',
        },
      ],
    })
    items = await blocks(edited)
    expect(items.map((b) => b.text)).toEqual(
      expect.arrayContaining([
        'Opening paragraph with plain text and a link.',
        'Final paragraph.[footnote 1]',
      ]),
    )
    const misspelt = await call('docs_apply', {
      file: edited,
      ops: [{ op: 'set_watermark', text: 'DRAFT', colour: 'red' }],
    })
    expect(misspelt.isError).toBe(true)
    expect(misspelt.text).toContain('unknown field \\"colour\\" (did you mean \\"color\\"?)')
    const missing = await call('docs_apply', {
      file: edited,
      ops: [{ op: 'findReplace', find: 'no such words', replace: 'x' }],
    })
    expect(missing.isError).toBe(true)
    expect(missing.text).toContain('does not occur in the document text')

    // tracked: a whole-paragraph deletion before a differently formatted paragraph
    const tracked = join(dir, 'report3-tracked.docx')
    const extra = indexOf(items, 'Extra text for the appendix.')
    await ok('docs_apply', {
      file: edited,
      out: tracked,
      track: true,
      author: 'Reviewer',
      ops: [
        { op: 'deleteBlocks', target: { blockIndexes: [extra] } },
        { op: 'insert_content', html: '<p>Tracked insertion.</p>' },
      ],
    })
    const revisions = (await ok('docs_read', { file: tracked, revisions: true })).detail
      .revisions as Array<{ type: string; kind?: string; author: string; text: string }>
    expect(revisions.map((r) => [r.type, r.author, r.text])).toEqual([
      ['deletion', 'Reviewer', 'Extra text for the appendix.¶'],
      ['insertion', 'Reviewer', 'Tracked insertion.¶'],
    ])
    expect(revisions.some((r) => r.type === 'formatting')).toBe(false)
    // saved as Word writes it: runs and the paragraph mark marked, no w:del around a w:p
    const zip = await (await import('jszip')).default.loadAsync(readFileSync(tracked))
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toMatch(/<w:delText[^>]*>Extra text for the appendix\.<\/w:delText>/)
    expect(xml).not.toMatch(/<w:del [^>]*><w:p[\s>]/)

    const check = await ok('docs_check', { file: tracked })
    expect(check.status).toBe('ok')

    // accept all removes the paragraph; reject all brings it back unchanged
    const accepted = join(dir, 'report4-accepted.docx')
    await ok('docs_apply', {
      file: tracked,
      out: accepted,
      ops: [{ op: 'accept_changes', all: true }],
    })
    const acceptedTexts = (await blocks(accepted)).map((b) => b.text)
    expect(acceptedTexts).not.toContain('Extra text for the appendix.')
    expect(acceptedTexts).toEqual(
      expect.arrayContaining(['A quoted remark.', 'Tracked insertion.']),
    )
    const rejectedCopy = join(dir, 'report4-rejected.docx')
    copyFileSync(tracked, rejectedCopy)
    await ok('docs_apply', { file: rejectedCopy, ops: [{ op: 'reject_changes', all: true }] })
    const rejectedTexts = (await blocks(rejectedCopy)).map((b) => b.text)
    expect(rejectedTexts).toContain('Extra text for the appendix.')
    expect(rejectedTexts).not.toContain('Tracked insertion.')

    // convert: Markdown keeps list levels, math and the footnote
    const md = join(dir, 'report.md')
    const toMd = await ok('convert', { file: accepted, to: 'md', out: md })
    expect(toMd.detail.notes).toBe(1)
    const markdown = readFileSync(md, 'utf-8')
    expect(markdown).toMatch(/^- Second point\n {2,4}- Nested point$/m)
    expect(markdown).toContain('$E = mc^2$')
    // the replacement took the formatting of the run the match started in (bold)
    expect(markdown).toContain('**Final paragraph**.[^1]')
    expect(markdown).toMatch(/^\[\^1\]: Source: the sales ledger\.$/m)
    expect(markdown).not.toContain('Extra text for the appendix')

    // HTML: nested list, MathML a browser shows, the linked footnote
    const html = join(dir, 'report.html')
    await ok('convert', { file: accepted, to: 'html', out: html })
    const page = readFileSync(html, 'utf-8')
    expect(page).toContain('<li>Second point<ul><li>Nested point</li></ul></li>')
    expect(page).toMatch(/data-type="inline-math"[^>]*><span class="katex"><math\b/)
    expect(page).toMatch(/<li id="note-1">.*Source: the sales ledger\./)

    // the Markdown reads back into a document with the same structure
    const roundTrip = join(dir, 'round-trip.docx')
    await ok('create_docx', { from: md, out: roundTrip })
    const back = await blocks(roundTrip)
    expect(back.find((b) => b.text === 'Nested point')?.list?.level).toBe(1)
    expect(back.find((b) => b.type === 'table')?.text).toContain('North | 120 | 5%')

    // PDF is the Docs editor's Export PDF in a local browser; without one, a refusal naming it
    const pdfOut = join(dir, 'report.pdf')
    const pdf = await call('convert', { file: accepted, to: 'pdf', out: pdfOut })
    if (pdf.isError) expect(pdf.text).toMatch(/Chrome|Chromium|Edge/)
    else expect(readFileSync(pdfOut).subarray(0, 5).toString('latin1')).toBe('%PDF-')
  }, 60_000)
})
