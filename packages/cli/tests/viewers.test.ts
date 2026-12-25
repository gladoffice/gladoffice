// SPDX-License-Identifier: Apache-2.0
// The viewers' read tools and conversions in the CLI and MCP server (docs/spec/viewers.md, AI ›
// CLI and MCP). Every fixture is made here; the font is one the repository ships, the DjVu
// file one of the decoder's own fixtures. Built with the Beta formats switch on, so DjVu, XPS
// and DXF are read too (tests/beta-formats.test.ts checks the Alpha build without them).
import { existsSync, linkSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { writeEpub, xhtmlDocument, type Book } from '@gladoffice/ebook/epub-write'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { fontCollection, run, tempDir } from './helpers'

vi.mock(import('@gladoffice/platform/features'), async (original) => ({
  ...(await original()),
  FEATURE_BETA_FORMATS: true,
}))

const REPO = resolve(__dirname, '../../..')
const FONT = join(REPO, 'packages/ui/src/fonts/Carlito-Regular.ttf')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
)

const DJVU = join(REPO, 'packages/djvu/tests/fixtures/bundle.djvu')

/** an XPS package of pages, each with its Glyphs' strings */
function sampleXps(pages: string[][]): Uint8Array {
  const ns = 'http://schemas.microsoft.com/xps/2005/06'
  const files: Record<string, Uint8Array> = {
    '_rels/.rels': strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="R0" Type="${ns}/fixedrepresentation" Target="/FixedDocSeq.fdseq"/></Relationships>`,
    ),
    'FixedDocSeq.fdseq': strToU8(
      `<FixedDocumentSequence xmlns="${ns}"><DocumentReference Source="Documents/1/FixedDoc.fdoc"/></FixedDocumentSequence>`,
    ),
    'Documents/1/FixedDoc.fdoc': strToU8(
      `<FixedDocument xmlns="${ns}">${pages.map((_, i) => `<PageContent Source="Pages/${i + 1}.fpage"/>`).join('')}</FixedDocument>`,
    ),
  }
  pages.forEach((lines, i) => {
    const glyphs = lines
      .map(
        (text, n) =>
          `<Glyphs Fill="#FF000000" FontRenderingEmSize="12" OriginX="96" OriginY="${100 + n * 20}" UnicodeString="${text}"/>`,
      )
      .join('')
    files[`Documents/1/Pages/${i + 1}.fpage`] = strToU8(
      `<FixedPage xmlns="${ns}" Width="816" Height="1056">${glyphs}</FixedPage>`,
    )
  })
  return zipSync(files)
}

/** an ASCII DXF: two layers, a line, a circle and two texts */
const DXF = [
  [0, 'SECTION'],
  [2, 'HEADER'],
  [9, '$ACADVER'],
  [1, 'AC1015'],
  [9, '$INSUNITS'],
  [70, 4],
  [0, 'ENDSEC'],
  [0, 'SECTION'],
  [2, 'TABLES'],
  [0, 'TABLE'],
  [2, 'LAYER'],
  [0, 'LAYER'],
  [2, 'WALLS'],
  [70, 0],
  [62, 1],
  [0, 'LAYER'],
  [2, 'NOTES'],
  [70, 0],
  [62, 3],
  [0, 'ENDTAB'],
  [0, 'ENDSEC'],
  [0, 'SECTION'],
  [2, 'ENTITIES'],
  [0, 'LINE'],
  [8, 'WALLS'],
  [10, 0],
  [20, 0],
  [11, 100],
  [21, 50],
  [0, 'CIRCLE'],
  [8, 'WALLS'],
  [10, 50],
  [20, 25],
  [40, 10],
  [0, 'TEXT'],
  [8, 'NOTES'],
  [10, 10],
  [20, 20],
  [40, 5],
  [1, 'Kitchen'],
  [0, 'TEXT'],
  [8, 'NOTES'],
  [10, 60],
  [20, 20],
  [40, 5],
  [1, 'Hall'],
  [0, 'ENDSEC'],
  [0, 'EOF'],
]
  .map(([code, value]) => `${code}\n${value}\n`)
  .join('')

const long = Array.from({ length: 400 }, (_, i) => `<p>Line ${i} of the long chapter.</p>`).join('')

function sampleBook(): Book {
  const chapter = (title: string, body: string) => xhtmlDocument(title, body, { lang: 'en' })
  return {
    metadata: {
      title: 'The Test Book',
      authors: ['Ada Writer'],
      language: 'en',
      identifier: 'urn:uuid:0b6f3c4e-2c1f-4c33-9a59-6a0b9d6c1e01',
      publisher: 'GladOffice Tests',
    },
    cover: { href: 'images/cover.png', mediaType: 'image/png', bytes: PNG },
    chapters: [
      {
        href: 'chapter-1.xhtml',
        title: 'Beginnings',
        xhtml: chapter(
          'Beginnings',
          '<h1>Beginnings</h1><p>It all starts &amp; goes on.</p><script>alert(1)</script>',
        ),
      },
      { href: 'chapter-2.xhtml', title: 'Long Road', xhtml: chapter('Long Road', long) },
    ],
    files: [{ href: 'images/cover.png', mediaType: 'image/png', bytes: PNG }],
    toc: [
      { label: 'Beginnings', href: 'chapter-1.xhtml' },
      { label: 'Long Road', href: 'chapter-2.xhtml' },
    ],
  }
}

const FB2 = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
<description><title-info><author><first-name>Lev</first-name><last-name>Test</last-name></author>
<book-title>A Short Tale</book-title><lang>en</lang></title-info></description>
<body><section><title><p>First</p></title><p>The fox ran.</p></section>
<section><title><p>Second</p></title><p>The fox &amp; the hound slept.</p></section></body>
</FictionBook>`

const EML = [
  'From: Ada <ada@example.com>',
  'To: Bo <bo@example.com>',
  'Subject: =?utf-8?B?UXVhcnRlcmx5IHJlcG9ydA==?=',
  'Date: Tue, 10 Nov 2026 09:30:00 +0100',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="b1"',
  '',
  '--b1',
  'Content-Type: text/plain; charset=utf-8',
  '',
  'Hello Bo, the figures are attached.',
  '--b1',
  'Content-Type: application/pdf; name="figures.pdf"',
  'Content-Disposition: attachment; filename="figures.pdf"',
  'Content-Transfer-Encoding: base64',
  '',
  Buffer.from('%PDF-1.4 not really').toString('base64'),
  '--b1--',
  '',
].join('\r\n')

const NOTEBOOK = JSON.stringify({
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { language: 'python', name: 'python3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Analysis\n', 'Some words.'] },
    {
      cell_type: 'code',
      metadata: {},
      execution_count: 1,
      source: ['print("hi")\n', 'x = 2'],
      outputs: [
        { output_type: 'stream', name: 'stdout', text: ['hi\n'] },
        {
          output_type: 'display_data',
          metadata: {},
          data: { 'image/png': PNG.toString('base64'), 'text/plain': ['<Figure>'] },
        },
      ],
    },
  ],
})

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:1@test',
  'SUMMARY:Team meeting',
  'LOCATION:Room 4',
  'DTSTART:20261116T090000Z',
  'DTEND:20261116T100000Z',
  'RRULE:FREQ=WEEKLY;COUNT=4',
  'END:VEVENT',
  'END:VCALENDAR',
  '',
].join('\r\n')

const VCF = [
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Ada Writer',
  'ORG:GladOffice Tests',
  'TEL;TYPE=CELL:+1 555 0100',
  'EMAIL:ada@example.com',
  'END:VCARD',
  '',
].join('\r\n')

/** a ustar archive of text files */
function tar(files: Record<string, string>): Uint8Array {
  const blocks: Buffer[] = []
  for (const [name, text] of Object.entries(files)) {
    const body = Buffer.from(text)
    const header = Buffer.alloc(512)
    header.write(name, 0)
    header.write('0000644\0', 100)
    header.write('0000000\0', 108)
    header.write('0000000\0', 116)
    header.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124)
    header.write('00000000000\0', 136)
    header.write('        ', 148)
    header.write('0', 156)
    header.write('ustar\u000000', 257)
    let sum = 0
    for (const byte of header) sum += byte
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
    blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512))
  }
  blocks.push(Buffer.alloc(1024))
  return Buffer.concat(blocks)
}

let ctx: McpContext
let client: Client
let dir: string
const file = (name: string, bytes: Uint8Array | string) => {
  const path = join(dir, name)
  writeFileSync(path, bytes)
  return path
}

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
  client = new Client({ name: 'viewers', version: '0' })
  await client.connect(b)
})

afterAll(async () => {
  await client.close()
  disposeContext(ctx)
})

async function call(name: string, args: Record<string, unknown>) {
  const r = await client.callTool({ name, arguments: args })
  const content = r.content as { type: string; text?: string }[]
  const text = content.find((c) => c.type === 'text')?.text ?? ''
  return { isError: r.isError === true, text, json: () => JSON.parse(text) }
}
async function ok(name: string, args: Record<string, unknown>) {
  const r = await call(name, args)
  expect(r.isError, `${name}: ${r.text.slice(0, 600)}`).toBe(false)
  return r.json()
}

describe('viewer read tools', () => {
  it('ebook_read gives the contents and a chapter of an EPUB', async () => {
    const path = file('book.epub', writeEpub(sampleBook()))
    const info = (await ok('ebook_read', { file: path })).detail
    expect(info).toMatchObject({
      format: 'epub',
      title: 'The Test Book',
      authors: ['Ada Writer'],
      language: 'en',
      chapters: 2,
    })
    expect(info.toc).toEqual([
      { label: 'Beginnings', chapter: 1 },
      { label: 'Long Road', chapter: 2 },
    ])
    const first = (await ok('ebook_read', { file: path, part: 'chapter:1' })).detail
    expect(first.title).toBe('Beginnings')
    expect(first.text).toContain('It all starts & goes on.')
    expect(first.text).not.toContain('alert')
    expect(first.next).toBeUndefined()

    // a long chapter is cut at the cap and says how to continue
    const cut = (await ok('ebook_read', { file: path, part: 'chapter:2', limit: 1000 })).detail
    expect(cut.text.length).toBe(1000)
    expect(cut.next).toBe(1000)
    expect(cut.truncated).toContain('offset 1000')
    const rest = (await ok('ebook_read', { file: path, part: 'chapter:2', offset: 1000 })).detail
    expect(rest.text).toContain('Line 399')

    const missing = await call('ebook_read', { file: path, part: 'chapter:9' })
    expect(missing.isError).toBe(true)
    expect(missing.json().code).toBe('out_of_range')
  })

  it('ebook_read reads an FB2 book and says MOBI needs the app', async () => {
    const fb2 = file('tale.fb2', FB2)
    const info = (await ok('ebook_read', { file: fb2 })).detail
    expect(info).toMatchObject({ format: 'fb2', title: 'A Short Tale', authors: ['Lev Test'] })
    expect(info.toc).toEqual([
      { label: 'First', chapter: 1 },
      { label: 'Second', chapter: 2 },
    ])
    const second = (await ok('ebook_read', { file: fb2, part: 'chapter:2' })).detail
    expect(second.text).toContain('The fox & the hound slept.')

    const mobi = Buffer.alloc(128)
    mobi.write('BOOKMOBI', 60)
    const r = await call('ebook_read', { file: file('old.mobi', mobi) })
    expect(r.isError).toBe(true)
    expect(r.json()).toMatchObject({ code: 'unavailable', exit_code: 4, detail: { needs: 'app' } })
    expect(r.json().message).toContain('GladOffice app')
  })

  it('ebook_read reads the FB2 inside an FBZ', async () => {
    const fbz = file('TALE.FBZ', zipSync({ 'tale.FB2': strToU8(FB2) }))
    const info = (await ok('ebook_read', { file: fbz })).detail
    expect(info).toMatchObject({ format: 'fb2', title: 'A Short Tale', chapters: 2 })
    const first = (await ok('ebook_read', { file: fbz, part: 'chapter:1' })).detail
    expect(first.text).toContain('The fox ran.')
    const empty = await call('ebook_read', {
      file: file('empty.fbz', zipSync({ 'a.txt': strToU8('x') })),
    })
    expect(empty.isError).toBe(true)
    expect(empty.json().message).toContain('not a readable book')
  })

  it('email_read gives headers, body and the attachment list', async () => {
    const path = file('report.eml', EML)
    const detail = (await ok('email_read', { file: path })).detail
    expect(detail.headers).toMatchObject({
      subject: 'Quarterly report',
      from: 'Ada <ada@example.com>',
      to: 'Bo <bo@example.com>',
    })
    expect(detail.attachments).toEqual([{ name: 'figures.pdf', type: 'application/pdf', size: 19 }])
    expect(detail.text).toContain('the figures are attached')
    // never the bytes
    expect(JSON.stringify(detail)).not.toContain(Buffer.from('%PDF').toString('base64'))
    const body = (await ok('email_read', { file: path, part: 'body' })).detail
    expect(body.text).toContain('Hello Bo')
    const list = (await ok('email_read', { file: path, part: 'attachments' })).detail
    expect(list.data).toHaveLength(1)
  })

  it('notebook_read gives the cells', async () => {
    const path = file('analysis.ipynb', NOTEBOOK)
    const detail = (await ok('notebook_read', { file: path })).detail
    expect(detail).toMatchObject({ language: 'python', cells: 2 })
    expect(detail.data[0]).toMatchObject({ index: 0, type: 'markdown' })
    expect(detail.data[1]).toMatchObject({
      index: 1,
      type: 'code',
      execution_count: 1,
      source: 'print("hi")\nx = 2',
    })
    expect(detail.data[1].outputs).toEqual(['hi\n', '[picture: image/png]'])
    const second = (await ok('notebook_read', { file: path, part: 'cells', offset: 1 })).detail
    expect(second.data.map((c: { index: number }) => c.index)).toEqual([1])
  })

  it('calendar_read gives events and contacts', async () => {
    const events = (await ok('calendar_read', { file: file('team.ics', ICS) })).detail
    expect(events).toMatchObject({ kind: 'calendar', entries: 1 })
    expect(events.data[0]).toMatchObject({
      title: 'Team meeting',
      location: 'Room 4',
      start: '2026-11-16T09:00:00.000Z',
      all_day: false,
    })
    expect(events.data[0].repeats).toBeTruthy()
    expect(events).not.toHaveProperty('todos_left_out')
    const todo = 'BEGIN:VTODO\r\nSUMMARY:Pay\r\nEND:VTODO\r\nEND:VCALENDAR'
    const tasks = file('tasks.ics', ICS.replace('END:VCALENDAR', todo))
    const left = (await ok('calendar_read', { file: tasks })).detail
    expect(left).toMatchObject({ entries: 1, todos_left_out: 1 })
    const contacts = (await ok('calendar_read', { file: file('people.vcf', VCF) })).detail
    expect(contacts).toMatchObject({ kind: 'contacts', entries: 1 })
    expect(contacts.data[0]).toMatchObject({
      name: 'Ada Writer',
      organization: 'GladOffice Tests',
      phones: ['+1 555 0100'],
      emails: ['ada@example.com'],
    })
  })

  it('archive_read lists a zip and a tar.gz', async () => {
    const zip = file(
      'bundle.zip',
      zipSync({ 'notes.txt': strToU8('zip text'), 'pics/dot.png': new Uint8Array(PNG) }),
    )
    const listed = (await ok('archive_read', { file: zip })).detail
    expect(listed).toMatchObject({ format: 'zip', files: 2 })
    expect(listed.data.map((e: { path: string }) => e.path)).toEqual(
      expect.arrayContaining(['notes.txt', 'pics/dot.png']),
    )
    const entry = (await ok('archive_read', { file: zip, part: 'entry:notes.txt' })).detail
    expect(entry.text).toBe('zip text')
    const binary = await call('archive_read', { file: zip, part: 'entry:pics/dot.png' })
    expect(binary.isError).toBe(true)

    const tgz = file('src.tar.gz', gzipSync(tar({ 'src/a.txt': 'alpha', 'src/b.txt': 'beta' })))
    const tarred = (await ok('archive_read', { file: tgz })).detail
    expect(tarred.format).toBe('tar')
    expect(tarred.data.map((e: { path: string }) => e.path)).toEqual(['src/a.txt', 'src/b.txt'])
    expect((await ok('archive_read', { file: tgz, part: 'entry:src/b.txt' })).detail.text).toBe(
      'beta',
    )
  })

  it('archive_read with out extracts every file, or one binary entry to a file', async () => {
    const zip = file(
      'pack.zip',
      zipSync({ 'notes.txt': strToU8('zip text'), 'pics/dot.png': new Uint8Array(PNG) }),
    )
    const all = await ok('archive_read', { file: zip, out: 'unpacked' })
    expect(all.detail).toMatchObject({ written: 2 })
    expect(readFileSync(join(dir, 'unpacked/pics/dot.png'))).toEqual(PNG)
    expect(readFileSync(join(dir, 'unpacked/notes.txt'), 'utf8')).toBe('zip text')
    // a folder that is not empty needs force
    expect((await call('archive_read', { file: zip, out: 'unpacked' })).isError).toBe(true)
    expect(
      (await ok('archive_read', { file: zip, out: 'unpacked', force: true })).detail.written,
    ).toBe(2)
    const one = await ok('archive_read', { file: zip, part: 'entry:pics/dot.png', out: 'dot.png' })
    expect(one.detail).toMatchObject({ written: 1, size: PNG.length })
    expect(readFileSync(join(dir, 'dot.png'))).toEqual(PNG)
    // the archive itself is untouched, and nothing lands outside the folder
    const evil = file('evil.tar', tar({ '../escape.txt': 'no', 'ok.txt': 'yes' }))
    await ok('archive_read', { file: evil, out: 'evil' })
    expect(existsSync(join(dir, 'escape.txt'))).toBe(false)
    expect(readFileSync(join(dir, 'evil/escape.txt'), 'utf8')).toBe('no')
  })

  it('archive_read with out writes only inside the folder, never over the archive or its own files', async () => {
    // a link in the folder that leads out of it is refused, even with force
    mkdirSync(join(dir, 'linked'))
    mkdirSync(join(dir, 'elsewhere'))
    symlinkSync(join(dir, 'elsewhere'), join(dir, 'linked/sub'), 'junction')
    const linked = file('linked.tar', tar({ 'sub/x.txt': 'x' }))
    expect((await call('archive_read', { file: linked, out: 'linked', force: true })).isError).toBe(
      true,
    )
    expect(existsSync(join(dir, 'elsewhere/x.txt'))).toBe(false)
    // names that sanitize to one name each get their own file
    const clash = file('clash.tar', tar({ 'a?.txt': 'one', 'a*.txt': 'two' }))
    const both = await ok('archive_read', { file: clash, out: 'clash' })
    expect(both.detail.written).toBe(2)
    expect(both.detail.files).toHaveLength(2)
    expect(readFileSync(join(dir, 'clash/a_.txt'), 'utf8')).toBe('one')
    expect(readFileSync(join(dir, 'clash/a_ (2).txt'), 'utf8')).toBe('two')
    // the archive is never written over: an entry of its own name, or --out naming it
    mkdirSync(join(dir, 'inbox'))
    const inbox = join(dir, 'inbox/inbox.zip')
    writeFileSync(inbox, zipSync({ 'inbox.zip': strToU8('not the archive') }))
    const before = readFileSync(inbox)
    expect((await call('archive_read', { file: inbox, out: 'inbox', force: true })).isError).toBe(
      true,
    )
    const self = await call('archive_read', {
      file: inbox,
      part: 'entry:inbox.zip',
      out: 'inbox/inbox.zip',
      force: true,
    })
    expect(self.isError).toBe(true)
    expect(readFileSync(inbox)).toEqual(before)
    // the same file under another name (a hard link here; another case on a case-insensitive volume)
    linkSync(inbox, join(dir, 'inbox/alias.zip'))
    const alias = await call('archive_read', {
      file: inbox,
      part: 'entry:inbox.zip',
      out: 'inbox/alias.zip',
      force: true,
    })
    expect(alias.isError).toBe(true)
    expect(readFileSync(inbox)).toEqual(before)
    // an empty --out is no folder
    const empty = await run(['archive', 'read', clash, '--out=', '--force', '--json'], { cwd: dir })
    expect(empty.json().code).toBe('missing_argument')
  })

  it('email_read with out numbers a name that comes twice, past a real numbered name', async () => {
    const attachment = (name: string, text: string) =>
      [
        '--b1',
        `Content-Type: image/jpeg; name="${name}"`,
        `Content-Disposition: attachment; filename="${name}"`,
        'Content-Transfer-Encoding: base64',
        '',
        Buffer.from(text).toString('base64'),
      ].join('\r\n')
    const mail = file(
      'photos.eml',
      [
        'From: a@example.com',
        'Subject: photos',
        'MIME-Version: 1.0',
        'Content-Type: multipart/mixed; boundary="b1"',
        '',
        attachment('photo.jpg', 'first'),
        attachment('photo.jpg', 'second'),
        attachment('photo (2).jpg', 'third'),
        '--b1--',
        '',
      ].join('\r\n'),
    )
    const saved = await ok('email_read', { file: mail, out: 'photos' })
    expect(saved.detail.written).toBe(3)
    expect(new Set(saved.detail.files).size).toBe(3)
    const texts = (saved.detail.files as string[]).map((f) => readFileSync(f, 'utf8')).sort()
    expect(texts).toEqual(['first', 'second', 'third'])
  })

  it('email_read with out saves the attachments', async () => {
    const path = file('mail.eml', EML)
    const saved = await ok('email_read', { file: path, out: 'attachments' })
    expect(saved.detail).toMatchObject({ written: 1 })
    expect(readFileSync(join(dir, 'attachments/figures.pdf'), 'latin1')).toBe('%PDF-1.4 not really')
    const cli = await run(['email', 'read', path, '--out', 'again', '--json'], { cwd: dir })
    expect(cli.code, cli.stdout).toBe(0)
    expect(existsSync(join(dir, 'again/figures.pdf'))).toBe(true)
    // one attachment by its place, as the app's Save attachment
    const one = await run(
      ['email', 'read', path, '--part', 'attachment:1', '--out', 'one.pdf', '--json'],
      { cwd: dir },
    )
    expect(one.code, one.stdout).toBe(0)
    expect(readFileSync(join(dir, 'one.pdf'), 'latin1')).toBe('%PDF-1.4 not really')
    const none = await run(
      ['email', 'read', path, '--part', 'attachment:2', '--out', 'two.pdf', '--json'],
      { cwd: dir },
    )
    expect(none.code).not.toBe(0)
  })

  it('font_read gives the names and the glyph count', async () => {
    const detail = (await ok('font_read', { file: FONT })).detail
    expect(detail).toMatchObject({ family: 'Carlito GO', style: 'Regular', format: 'sfnt' })
    expect(detail.glyphs).toBeGreaterThan(1000)
    expect(detail.scripts).toContain('Latin')
    const coverage = (await ok('font_read', { file: FONT, part: 'coverage' })).detail
    expect(coverage.data[0]).toMatchObject({ block: 'Basic Latin' })
  })

  it('font_info reads a collection as its first face and lists the faces', async () => {
    const ttc = fontCollection(new Uint8Array(readFileSync(FONT)))
    const detail = (await ok('font_read', { file: file('Pair.ttc', ttc) })).detail
    expect(detail).toMatchObject({
      family: 'Carlito GO',
      format: 'collection',
      faces: [
        { family: 'Carlito GO', style: 'Regular' },
        { family: 'Carlito GO', style: 'Regular' },
      ],
    })
    expect(detail.glyphs).toBeGreaterThan(1000)
  })
})

describe('Beta viewer read tools', () => {
  it("paged_read gives the pages and a page's text of a DjVu and an XPS file", async () => {
    const djvu = file('scan.djvu', readFileSync(DJVU))
    const info = (await ok('paged_read', { file: djvu })).detail
    expect(info).toMatchObject({ format: 'DjVu', pages: 2, hasText: true, part: 'page:1' })
    expect(info.pageSizes).toEqual([
      { pages: '1', width: 0.52, height: 0.31 },
      { pages: '2', width: 0.31, height: 0.52 },
    ])
    expect(info.text).toBe('HELLO WORLD.\nAGAIN')
    const second = (await ok('paged_read', { file: djvu, part: 'page:2' })).detail
    expect(second.text).toBe('')

    const xps = file('report.xps', sampleXps([['Title page'], ['Second', 'page text']]))
    const pages = (await ok('paged_read', { file: xps, part: 'info' })).detail
    expect(pages.data[0]).toMatchObject({ format: 'XPS', pages: 2, hasText: true })
    const page = (await ok('paged_read', { file: xps, part: 'page:2', limit: 6 })).detail
    expect(page.text).toBe('Second')
    expect(page.next).toBe(6)
    const missing = await call('paged_read', { file: xps, part: 'page:9' })
    expect(missing.isError).toBe(true)
    expect(missing.json().message).toContain('no page 9')
    const indirect = await call('paged_read', {
      file: file(
        'indirect.djvu',
        readFileSync(join(REPO, 'packages/djvu/tests/fixtures/indirect.djvu')),
      ),
    })
    expect(indirect.json()).toMatchObject({ code: 'unsupported' })
    expect(indirect.json().message).toContain('other files')
  })

  it('cad_read gives the layers and texts of a DXF', async () => {
    const path = file('plan.dxf', DXF)
    const detail = (await ok('cad_read', { file: path })).detail
    expect(detail).toMatchObject({ format: 'DXF', release: '2000', layers: 2, texts: 2 })
    expect(detail.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'WALLS', color: '#ff0000', visible: true }),
        expect.objectContaining({ name: 'NOTES', color: '#00ff00' }),
      ]),
    )
    const texts = (await ok('cad_read', { file: path, part: 'texts' })).detail
    expect(texts.data).toEqual([
      expect.objectContaining({ text: 'Kitchen', layer: 'NOTES', x: 10, y: 20 }),
      expect.objectContaining({ text: 'Hall', layer: 'NOTES', x: 60, y: 20 }),
    ])
    const next = (await ok('cad_read', { file: path, part: 'texts', offset: 1 })).detail
    expect(next.data.map((t: { text: string }) => t.text)).toEqual(['Hall'])
    const bad = await call('cad_read', { file: file('bad.dxf', 'not a drawing') })
    expect(bad.isError).toBe(true)
  })
})

describe('viewer conversions', () => {
  it('convert makes an AZW3 from an EPUB', async () => {
    const epub = file('kindle.epub', writeEpub(sampleBook()))
    const out = (await ok('convert', { file: epub, to: 'azw3' })).output_path as string
    const bytes = readFileSync(out)
    expect(bytes.subarray(60, 68).toString('latin1')).toBe('BOOKMOBI')
    expect(bytes.includes(Buffer.from('The Test Book'))).toBe(true)
  })

  it('convert turns calendars, notebooks and archives into CSV, PY, HTML and ZIP', async () => {
    const csv = readFileSync(
      (await ok('convert', { file: file('c.ics', ICS), to: 'csv' })).output_path,
      'utf8',
    )
    expect(csv).toContain('Team meeting')
    const vcf = readFileSync(
      (await ok('convert', { file: file('p.vcf', VCF), to: 'csv' })).output_path,
      'utf8',
    )
    expect(vcf).toContain('Ada Writer')
    const nb = file('n.ipynb', NOTEBOOK)
    expect(readFileSync((await ok('convert', { file: nb, to: 'py' })).output_path, 'utf8')).toBe(
      '# %% [markdown]\n# # Analysis\n# Some words.\n\n# %%\nprint("hi")\nx = 2\n',
    )
    const html = readFileSync((await ok('convert', { file: nb, to: 'html' })).output_path, 'utf8')
    expect(html).toContain('<h1')
    expect(html).toContain('data:image/png;base64')
    const tgz = file('t.tgz', gzipSync(tar({ 'a.txt': 'alpha' })))
    const zipped = unzipSync(
      readFileSync((await ok('convert', { file: tgz, to: 'zip' })).output_path),
    )
    expect(new TextDecoder().decode(zipped['a.txt'])).toBe('alpha')
  })

  it('convert makes a PDF of an email and a notebook and a workbook of a calendar', async () => {
    const pdfText = (path: string) => readFileSync(path).subarray(0, 5).toString('latin1')
    const mail = await ok('convert', { file: file('memo.eml', EML), to: 'pdf' })
    expect(pdfText(mail.output_path)).toBe('%PDF-')
    expect(mail.detail).toMatchObject({ attachments: 1 })
    const nb = await ok('convert', { file: file('nb.ipynb', NOTEBOOK), to: 'pdf' })
    expect(pdfText(nb.output_path)).toBe('%PDF-')
    for (const [name, body, sheet, cell] of [
      ['events.ics', ICS, 'Events', 'Team meeting'],
      ['people.vcf', VCF, 'Contacts', 'Ada Writer'],
    ] as const) {
      const book = unzipSync(
        readFileSync((await ok('convert', { file: file(name, body), to: 'xlsx' })).output_path),
      )
      expect(new TextDecoder().decode(book['xl/workbook.xml'])).toContain(`name="${sheet}"`)
      expect(new TextDecoder().decode(book['xl/worksheets/sheet1.xml'])).toContain(cell)
    }
  })

  it('convert saves a font as TTF, OTF and WOFF2 as the Font viewer does', async () => {
    const ttf = file('Carlito.ttf', readFileSync(FONT))
    const woff2 = await ok('convert', { file: ttf, to: 'woff2' })
    expect(readFileSync(woff2.output_path).subarray(0, 4).toString('latin1')).toBe('wOF2')
    expect(woff2.detail).toMatchObject({ outlines: 'truetype', faces: 1 })
    // and back: the same font, read again
    const back = await ok('convert', { file: woff2.output_path, to: 'ttf', out: 'back.ttf' })
    expect((await ok('font_read', { file: back.output_path })).detail).toMatchObject({
      family: 'Carlito GO',
    })
    const otf = await ok('convert', { file: ttf, to: 'otf' })
    expect(readFileSync(otf.output_path)).toEqual(readFileSync(FONT))
  })

  it('convert makes an SVG from a DXF', async () => {
    const result = await ok('convert', { file: file('plan.dxf', DXF), to: 'svg' })
    const svg = readFileSync(result.output_path, 'utf8')
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
    expect(svg).toContain('Kitchen')
    expect(result.detail.layers).toBe(2)
  })

  it('convert to ZIP leaves out an entry it cannot unpack and warns', async () => {
    const seven = file(
      'mixed.7z',
      readFileSync(join(REPO, 'packages/viewer-archive/tests/fixtures/mixed.7z')),
    )
    const result = await ok('convert', { file: seven, to: 'zip' })
    const zipped = unzipSync(readFileSync(result.output_path))
    expect(Object.keys(zipped).filter((k) => !k.endsWith('/'))).toEqual(['docs/readme.txt'])
    expect(result.detail.skipped).toEqual(['docs/ppmd.txt'])
    expect(result.warnings).toEqual([
      expect.objectContaining({
        code: 'entries_skipped',
        message: expect.stringContaining('docs/ppmd.txt'),
      }),
    ])
  })

  it('convert makes an EPUB from Markdown and from a Word document', async () => {
    const md = file('notes.md', '# One\n\nFirst part.\n\n# Two\n\nSecond part.\n')
    const fromMd = unzipSync(
      readFileSync((await ok('convert', { file: md, to: 'epub' })).output_path),
    )
    expect(new TextDecoder().decode(fromMd.mimetype)).toBe('application/epub+zip')
    const chapters = Object.keys(fromMd).filter((name) => /chapter-\d+\.xhtml$/.test(name))
    expect(chapters).toHaveLength(2)

    const docx = join(dir, 'simple.docx')
    writeFileSync(docx, readFileSync(DOCX))
    const fromDocx = (await run(['convert', docx, '--to', 'epub', '--json'], { cwd: dir })).json()
    expect(fromDocx.status).toBe('ok')
    const zip = unzipSync(readFileSync(fromDocx.output_path))
    expect(Object.keys(zip).some((name) => name.endsWith('.opf'))).toBe(true)
  })

  it('convert md→epub titles the book with the first heading, else the file name', async () => {
    const opf = (out: string) => {
      const zip = unzipSync(readFileSync(out))
      const name = Object.keys(zip).find((n) => n.endsWith('.opf'))!
      return /<dc:title[^>]*>([^<]*)</.exec(new TextDecoder().decode(zip[name]))?.[1]
    }
    const md = file('story.md', 'Intro line.\n\n# The Lighthouse Keeper\n\nText.\n')
    expect(opf((await ok('convert', { file: md, to: 'epub' })).output_path)).toBe(
      'The Lighthouse Keeper',
    )
    const plain = file('plain.md', 'No heading here.\n')
    expect(opf((await ok('convert', { file: plain, to: 'epub' })).output_path)).toBe('plain')
  })

  it('convert md→epub embeds a picture beside the Markdown file and warns about one it cannot read', async () => {
    file('dot.png', PNG)
    const md = file('pictures.md', '# Pics\n\nText\n\n![A dot](dot.png)\n\n![Gone](missing.png)\n')
    const r = (await run(['convert', md, '--to', 'epub', '--json', '--force'], { cwd: dir })).json()
    expect(r.status).toBe('ok')
    const zip = unzipSync(readFileSync(r.output_path))
    const images = Object.keys(zip).filter((name) => name.includes('/images/'))
    expect(images).toHaveLength(1)
    expect(Buffer.from(zip[images[0]!]!)).toEqual(PNG)
    expect(r.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'pictures_dropped',
          message: expect.stringContaining('missing.png'),
        }),
      ]),
    )
  })

  it('convert md→epub writes the language of the text, else English', async () => {
    const opf = (out: string) => {
      const zip = unzipSync(readFileSync(out))
      return new TextDecoder().decode(zip[Object.keys(zip).find((n) => n.endsWith('.opf'))!])
    }
    const german = file(
      'haus.md',
      'Vorwort.\n\n# Das Haus am Fluss\n\nDas Haus steht seit vielen Jahren am Ufer des Flusses, und die Kinder spielen jeden Tag auf der Wiese hinter dem Garten.\n',
    )
    const book = opf((await ok('convert', { file: german, to: 'epub' })).output_path)
    expect(book).toContain('<dc:language>de</dc:language>')
    expect(book).toMatch(/<dc:title[^>]*>Das Haus am Fluss</)
    const short = file('short.md', 'Hi.\n')
    expect(opf((await ok('convert', { file: short, to: 'epub' })).output_path)).toContain(
      '<dc:language>en</dc:language>',
    )
  })

  it('the viewers guide lists every viewer tool', async () => {
    const r = await call('guide', { domain: 'viewers' })
    expect(r.isError).toBe(false)
    for (const tool of [
      'ebook_read',
      'email_read',
      'notebook_read',
      'calendar_read',
      'archive_read',
      'font_read',
      'paged_read',
      'cad_read',
    ])
      expect(r.text).toContain(tool)
    expect(r.text).not.toMatch(/`gladoffice /)
    const cli = await run(['guide', 'viewers'], { cwd: dir })
    expect(cli.stdout).toContain('gladoffice ebook read')
  })

  it('every viewer reads with read; archive list and font info stay as the same reads', async () => {
    const zip = join(dir, 'verbs.zip')
    writeFileSync(zip, zipSync({ 'a.txt': strToU8('a') }))
    for (const verb of ['read', 'list']) {
      const r = await run(['archive', verb, zip, '--json'], { cwd: dir })
      expect(r.code).toBe(0)
      expect(r.json().detail).toMatchObject({ format: 'zip', files: 1 })
    }
    for (const verb of ['read', 'info'])
      expect((await run(['font', verb, FONT, '--json'], { cwd: dir })).code).toBe(0)
    expect((await run(['help', 'archive'], { cwd: dir })).stdout).toContain('archive read <file>')
  })
})
