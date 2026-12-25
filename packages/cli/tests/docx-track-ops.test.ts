// SPDX-License-Identifier: Apache-2.0
// What docs apply does to a Word file's notes, comments and tracked changes, and what docs read
// shows of them (docs/spec/docs-shared-agent.md, Track changes and the agent's edits).
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { openDocument } from '../src/formats/docx'
import { run, tempDir } from './helpers'

const HELPERS = join(__dirname, '../../docx-engine/tests/helpers/build-docx')

// the first test also loads the Docs modules, which takes long on a busy machine
const T = 120_000

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'
const run_ = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
const p = (inner: string) => `<w:p>${inner}</w:p>`
const by = (id: number, author: string) =>
  `w:id="${id}" w:author="${author}" w:date="2026-12-01T10:00:00Z"`
const cell = (inner: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="4500" w:type="dxa"/></w:tcPr>${inner}</w:tc>`

/** 0 footnote, 1 Anna's redline, 2 comment, 3 table, 4 plain, 5 text box */
const BODY =
  p(`${run_('Between Acme and us.')}<w:r><w:footnoteReference w:id="2"/></w:r>`) +
  p(
    `${run_('Notice: ')}<w:del ${by(101, 'Anna')}><w:r><w:delText>30 days</w:delText></w:r></w:del>` +
      `<w:ins ${by(102, 'Anna')}>${run_('90 days')}</w:ins>${run_(' in writing.')}`,
  ) +
  p(
    `<w:commentRangeStart w:id="0"/>${run_('Liability is limited.')}<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>`,
  ) +
  '<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4500"/><w:gridCol w:w="4500"/></w:tblGrid>' +
  `<w:tr>${cell(p(run_('Party')))}${cell(p(run_('City')))}</w:tr>` +
  `<w:tr>${cell(p(run_('Seller')))}${cell(p(run_('Berlin')))}</w:tr></w:tbl>` +
  p(run_('Plain words.'))
const TEXT_BOX = p(
  `<w:r><w:drawing><wp:inline><wp:extent cx="2000000" cy="600000"/><wp:docPr id="7" name="Box"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2000000" cy="600000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent>${p(run_('Box of Acme'))}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`,
)

const part = (name: string, root: string, inner: string) => ({
  path: `word/${name}.xml`,
  xml: `<w:${root} ${NS}>${inner}</w:${root}>`,
  contentType: `${TYPE}${name.replace(/\d+$/, '')}+xml`,
})

async function contract(body = BODY + TEXT_BOX, header = run_('Contract Acme')): Promise<string> {
  const { buildDocx } = await import(HELPERS)
  const path = join(tempDir(), 'contract.docx')
  const rel = (id: string, type: string) =>
    `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${type === 'header' ? 'header1' : type}.xml"/>`
  writeFileSync(
    path,
    await buildDocx({
      bodyXml: body,
      withImage: true,
      sectPrExtra: '<w:headerReference w:type="default" r:id="rId30"/>',
      extraRels: rel('rId30', 'header') + rel('rId31', 'footnotes') + rel('rId32', 'comments'),
      extraParts: [
        part('header1', 'hdr', p(header)),
        part(
          'footnotes',
          'footnotes',
          `<w:footnote w:id="2">${p(run_('Acme, registered in Berlin.'))}</w:footnote>`,
        ),
        part(
          'comments',
          'comments',
          `<w:comment ${by(0, 'Anna')} w:initials="A">${p(run_('Ask Acme'))}</w:comment>`,
        ),
      ],
    }),
  )
  return path
}

async function apply(docx: string, ops: unknown[], ...flags: string[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run(['docs', 'apply', docx, '--ops', path, '--json', ...flags])
}

const documentXml = (docx: string) =>
  strFromU8(unzipSync(new Uint8Array(readFileSync(docx)))['word/document.xml']!)

interface ReadBlock {
  text: string
  holds?: string[]
}
async function blocks(docx: string): Promise<ReadBlock[]> {
  return (await run(['docs', 'read', docx, '--json'])).json().detail.items
}

const TRACK = ['--track', '--author', 'Agent']

/** The file after every tracked change (or one author's) is accepted or rejected, as docs read shows it. */
async function settled(docx: string, op: string, author?: string): Promise<string[]> {
  const copy = join(tempDir(), 'settled.docx')
  copyFileSync(docx, copy)
  const r = await apply(copy, [author ? { op, author } : { op, all: true }])
  expect(r.code, r.stdout).toBe(0)
  return (await blocks(copy)).map((b) => b.text)
}

const rewrite = (n: number, html: string) => ({
  op: 'replaceBlocks',
  startBlockIndex: n,
  endBlockIndex: n,
  html,
})
const comment = (inner: string) =>
  `<w:commentRangeStart w:id="0"/>${inner}<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>`
/** One table: `cells` two in a row, between two plain paragraphs. */
const tableBody = (cells: string[]) => {
  const rows = cells.flatMap((c, i) =>
    i % 2 ? [] : [`<w:tr>${cell(p(c))}${cell(p(cells[i + 1]!))}</w:tr>`],
  )
  const grid = '<w:tblGrid><w:gridCol w:w="4500"/><w:gridCol w:w="4500"/></w:tblGrid>'
  return `${p(run_('Head.'))}<w:tbl><w:tblPr/>${grid}${rows.join('')}</w:tbl>${p(run_('Tail.'))}`
}
const added = (id: number, text: string) => `<w:ins ${by(id, 'Anna')}>${run_(text)}</w:ins>`

describe('changeCase', () => {
  it(
    'keeps notes, comments, bookmarks and struck text, and with tracking can be rejected',
    async () => {
      const marked = p(
        `<w:bookmarkStart w:id="9" w:name="Mark"/>${run_('Straße ')}<w:bookmarkEnd w:id="9"/>` +
          '<w:r><w:rPr><w:lang w:val="tr-TR"/></w:rPr><w:t>izmir</w:t></w:r>',
      )
      const op = { op: 'changeCase', target: { blockIndexes: [0, 1, 2, 3, 5] }, mode: 'upper' }
      const texts = async (docx: string) => (await blocks(docx)).map((b) => b.text)
      const changed = async (...flags: string[]) => {
        const docx = await contract(BODY + marked)
        const before = await texts(docx)
        const r = await apply(docx, [op], ...flags)
        expect(r.code, r.stdout).toBe(0)
        const xml = documentXml(docx)
        for (const kept of [
          '<w:footnoteReference w:id="2"/>',
          '<w:commentRangeStart w:id="0"/>',
          '<w:commentReference w:id="0"/>',
          'w:name="Mark"',
          '>30 days</w:delText>',
        ])
          expect(xml.split(kept), kept).toHaveLength(2)
        return { docx, before }
      }
      const untracked = (await changed()).docx
      const plain = await texts(untracked)
      expect(plain[2]).toContain('LIABILITY IS LIMITED.')
      expect(plain.slice(3)).toEqual([
        'PARTY | CITY\nSELLER | BERLIN',
        'Plain words.',
        'STRASSE İZMİR',
      ])
      const tracked = await changed(...TRACK)
      expect(await settled(tracked.docx, 'acceptChanges')).toEqual(
        await settled(untracked, 'acceptChanges'),
      )
      expect(await settled(tracked.docx, 'rejectChanges', 'Agent')).toEqual(tracked.before)
    },
    T,
  )
})

it(
  'a tracked change in a header is named, never called settled',
  async () => {
    const docx = await contract(p(run_('Text ') + added(1, 'one')), added(2, 'two'))
    const first = await apply(docx, [{ op: 'acceptChanges', author: 'Anna' }])
    expect(first.code, first.stdout).toBe(0)
    expect(first.stdout).toContain('stay in: header (1)')
    expect(first.stdout).not.toContain('No tracked changes remain')
    const read = await run(['docs', 'read', docx, '--revisions', '--json'])
    expect(read.json().detail.revisions_elsewhere).toEqual(['header (1)'])
    const check = await run(['docs', 'check', docx, '--json'])
    expect(check.stdout).toContain('tracked changes stay in: header (1)')
    const all = await apply(docx, [{ op: 'acceptChanges', all: true }])
    expect(all.stdout).toContain('The changes outside the text')
    expect(all.stdout).not.toContain('stay in')
  },
  T,
)

it(
  'a new section break holds the changes it was cut with, and they are named',
  async () => {
    const docx = await contract(p(run_('Text ') + added(1, 'one')), added(2, 'two'))
    const ops = [
      { op: 'insert_section_break', afterBlockIndex: 0, type: 'nextPage' },
      { op: 'setHeaderFooter', kind: 'header', section: 1, linkToPrevious: false },
      { op: 'acceptChanges', all: true },
    ]
    const r = await apply(docx, ops)
    expect(r.code, r.stdout).toBe(0)
    expect(r.stdout).toContain('stay in: header (1)')
  },
  T,
)

describe('a tracked table', () => {
  it(
    'a table inserted or deleted with tracking is saved with marks on its rows',
    async () => {
      const docx = await contract()
      const table = '<table><tr><td>New</td><td>Row</td></tr></table>'
      const r = await apply(
        docx,
        [
          { op: 'insertContent', afterBlockIndex: 4, html: table },
          { op: 'replaceBlocks', startBlockIndex: 3, endBlockIndex: 3, html: '<p>No table.</p>' },
        ],
        ...TRACK,
      )
      expect(r.code, r.stdout).toBe(0)
      const xml = documentXml(docx)
      expect(xml).not.toMatch(/<w:(?:ins|del)\b[^>]*><w:tbl>/)
      expect(xml.match(/<w:trPr>(?:(?!<\/w:trPr>).)*<w:del [^>]*w:author="Agent"/g)).toHaveLength(2)
      expect(xml.match(/<w:trPr>(?:(?!<\/w:trPr>).)*<w:ins [^>]*w:author="Agent"/g)).toHaveLength(1)
      const read = (await blocks(docx)).map((b) => b.text)
      expect(read).toContain('[-Party | City\nSeller | Berlin-]')
      expect(read).toContain('[+New | Row+]')
    },
    T,
  )

  it(
    'setTableCell with tracking records the old and the new text',
    async () => {
      const docx = await contract()
      const op = { op: 'setTableCell', target: { blockIndexes: [3] }, row: 1, col: 1, text: 'Bonn' }
      const r = await apply(docx, [op], ...TRACK)
      expect(r.code, r.stdout).toBe(0)
      expect(r.stdout).not.toContain('Not recorded by Track Changes')
      const xml = documentXml(docx)
      expect(xml).toMatch(/<w:del [^>]*w:author="Agent"[^>]*>(?:(?!<\/w:del>).)*Berlin/)
      expect(xml).toMatch(/<w:ins [^>]*w:author="Agent"[^>]*>(?:(?!<\/w:ins>).)*Bonn/)
    },
    T,
  )

  it(
    'rewriting a table the same author inserted leaves nothing of the first draft on reject',
    async () => {
      const docx = await contract(p(run_('Head.')) + p(run_('Tail.')))
      const table = (text: string) =>
        `<p>${text}</p><table><tr><td>${text}</td><td>x</td></tr></table>`
      const ops = [{ op: 'insertContent', afterBlockIndex: 0, html: table('Draft') }]
      const r = await apply(
        docx,
        [...ops, { ...rewrite(1, table('Better')), endBlockIndex: 2 }],
        ...TRACK,
      )
      expect(r.code, r.stdout).toBe(0)
      expect(documentXml(docx)).not.toContain('Draft')
      expect(await settled(docx, 'rejectChanges')).toEqual(['Head.', 'Tail.'])
      expect(await settled(docx, 'acceptChanges')).toEqual([
        'Head.',
        'Better',
        'Better | x',
        'Tail.',
      ])
    },
    T,
  )

  it(
    'a tracked table rewrite leaves comments and changes with the old table',
    async () => {
      const cells = [comment(run_('said')), added(1, 'one'), run_('c'), run_('d')]
      const docx = await contract(tableBody(cells))
      const html =
        '<table><tr><td>said</td><td>one</td></tr><tr><td>new</td><td>d</td></tr></table>'
      const r = await apply(docx, [rewrite(1, html)], ...TRACK)
      expect(r.code, r.stdout).toBe(0)
      const xml = documentXml(docx)
      const ids = [...xml.matchAll(/<w:(?:ins|del) [^>]*w:id="(\d+)"/g)].map((m) => m[1])
      expect(new Set(ids).size).toBe(ids.length)
      expect(xml.match(/<w:commentRangeStart /g)).toHaveLength(1)
      // the new table stands before the struck one
      expect(xml.indexOf('commentRangeStart')).toBeGreaterThan(xml.indexOf('</w:tbl>'))
      expect(await settled(docx, 'acceptChanges')).toEqual([
        'Head.',
        'said | one\nnew | d',
        'Tail.',
      ])
      expect((await settled(docx, 'rejectChanges', 'Agent'))[1]).toBe('said | [+one+]\nc | d')
    },
    T,
  )

  it(
    "setTableCell without tracking refuses a cell with someone's tracked change",
    async () => {
      const docx = await contract(
        tableBody([run_('a ') + added(1, 'one'), `${run_('b')}</w:p><w:p>${run_('c')}`]),
      )
      const paragraphs = documentXml(docx).match(/<w:p[ >]/g)!.length
      const set = (col: number) => ({
        op: 'setTableCell',
        target: { blockIndexes: [1] },
        row: 0,
        col,
        text: 'New',
      })
      const r = await apply(docx, [set(0)])
      expect(r.code).not.toBe(0)
      expect(r.stdout).toContain('tracked changes by Anna')
      expect((await apply(docx, [set(1)])).code).toBe(0)
      expect(documentXml(docx).match(/<w:p[ >]/g)).toHaveLength(paragraphs - 1)
      expect((await apply(docx, [set(0)], ...TRACK)).code).toBe(0)
      expect((await blocks(docx))[1]!.text).toContain('| New')
    },
    T,
  )

  it(
    'in one call, only the ops Track Changes cannot record are named',
    async () => {
      const doc = await openDocument(new Uint8Array(readFileSync(await contract())))
      const target = { blockIndexes: [3] }
      const ops = [
        { op: 'setTableCell', target, row: 1, col: 1, text: 'Bonn' },
        { op: 'setTableCellFormat', target, fill: '#FF0000' },
      ]
      const call = { id: '1', name: 'apply_ops', input: { ops } }
      const track = { author: 'Agent' }
      const { output } = await doc.mods.tools.executeTool(doc.editor, call, doc.numIds, track)
      expect(output).toMatch(/\nop #1 setTableCellFormat: Not recorded by Track Changes/)
    },
    T,
  )
})

it(
  'an edit Track Changes cannot record says so',
  async () => {
    const docx = await contract()
    const ops = [
      { op: 'setHeaderFooter', kind: 'header', text: 'New header' },
      { op: 'editNote', kind: 'footnote', id: 2, find: 'Berlin', replace: 'Bonn' },
      { op: 'findReplace', find: 'Plain', replace: 'Simple' },
      { op: 'resolveComment', id: '0' },
    ]
    const r = await apply(docx, ops, ...TRACK)
    expect(r.code, r.stdout).toBe(0)
    const noted = r
      .json()
      .detail.results.map((x: { output: string }) => x.output.includes('Not recorded by'))
    expect(noted).toEqual([true, true, false, false])
    expect((await apply(docx, ops.slice(0, 1))).stdout).not.toContain('Not recorded by')
  },
  T,
)

describe('replaceBlocks over notes, comments and tracked changes', () => {
  it(
    'docs read names what a block holds',
    async () => {
      const read = await blocks(await contract())
      expect(read[0]!.text).toBe('Between Acme and us.[footnote 2]')
      expect(read.map((b) => b.holds)).toEqual([
        ['footnote 2'],
        ['tracked changes by Anna'],
        ['comment 0'],
        undefined,
        undefined,
        undefined,
      ])
    },
    T,
  )

  it(
    'replaceBlocks refuses to drop a note, a comment or a tracked change, and names them',
    async () => {
      const docx = await contract()
      const before = documentXml(docx)
      const html = '<p>Rewritten.</p>'
      for (const [n, held] of ['footnote 2', 'tracked changes by Anna', 'comment 0'].entries()) {
        const r = await apply(docx, [rewrite(n, html)])
        expect(r.code, r.stdout).not.toBe(0)
        const said = r.stdout + r.stderr
        expect(said).toContain(`block ${n}: ${held}`)
        expect(said).toContain('findReplace')
        expect(said).toContain('deleteNote')
        expect(said).not.toContain('delete_note')
      }
      expect(documentXml(docx)).toBe(before)
      // a block without them is rewritten as before, and a tracked rewrite keeps them struck through
      expect((await apply(docx, [rewrite(4, html)])).code).toBe(0)
      expect((await apply(docx, [rewrite(0, html), rewrite(2, html)], ...TRACK)).code).toBe(0)
      const xml = documentXml(docx)
      expect(xml).toContain('<w:footnoteReference w:id="2"/>')
      expect(xml).toContain('Anna')
    },
    T,
  )

  it(
    "a tracked rewrite leaves another author's deletion theirs",
    async () => {
      const docx = await contract()
      expect((await apply(docx, [rewrite(1, '<p>New.</p>')], ...TRACK)).code).toBe(0)
      expect(documentXml(docx)).toMatch(
        /<w:del [^>]*w:author="Anna"[^>]*>(?:(?!<\/w:del>).)*30 days/,
      )
    },
    T,
  )

  it(
    'an untracked table rewrite refuses when one of two changes by one author would go',
    async () => {
      const docx = await contract(
        tableBody([added(1, 'one'), run_('b'), added(2, 'two'), run_('d')]),
      )
      const html = (last: string) =>
        `<table><tr><td>one</td><td>b</td></tr><tr><td>two</td><td>${last}</td></tr></table>`
      const r = await apply(docx, [rewrite(1, html('d').replace('two', 'changed'))])
      expect(r.code).not.toBe(0)
      expect(r.stdout).toContain('block 1: tracked changes by Anna')
      expect((await apply(docx, [rewrite(1, html('new'))])).code).toBe(0)
      expect((await blocks(docx))[1]!.text).toBe('[+one+] | b\n[+two+] | new')
    },
    T,
  )

  it(
    'a tracked rewrite of a paragraph with only a note or pictures strikes them through',
    async () => {
      const picture = (id: number) =>
        `<w:r><w:drawing><wp:inline><wp:extent cx="900000" cy="600000"/><wp:docPr id="${id}" name="P${id}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="i"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId10"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="900000" cy="600000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
      const note = '<w:r><w:footnoteReference w:id="2"/></w:r>'
      const body = p(run_('Head.')) + p(note) + p(picture(11) + picture(12))
      const docx = await contract(body + p(run_('Tail.')))
      const r = await apply(docx, [rewrite(2, '<p>B.</p>'), rewrite(1, '<p>A.</p>')], ...TRACK)
      expect(r.code, r.stdout).toBe(0)
      const xml = documentXml(docx)
      expect(xml.match(/<w:drawing>/g)).toHaveLength(2)
      expect(
        xml.match(/<w:del [^>]*>(?:(?!<\/w:del>).)*<w:(?:drawing|footnoteReference)/g),
      ).not.toBeNull()
      expect((await settled(docx, 'rejectChanges'))[1]).toBe('[footnote 2]')
      expect(await settled(docx, 'acceptChanges')).toEqual(['Head.', 'A.', 'B.', 'Tail.'])
    },
    T,
  )

  it(
    "rejecting one author's deletion of another's inserted text leaves the insertion pending",
    async () => {
      const docx = await contract(p(run_('Notice ') + added(1, '90 days') + run_('.')))
      const op = { op: 'findReplace', find: '90 days', replace: '60 days' }
      expect((await apply(docx, [op], ...TRACK)).code).toBe(0)
      expect(await settled(docx, 'rejectChanges', 'Agent')).toEqual(['Notice [+90 days+].'])
      expect(await settled(docx, 'rejectChanges')).toEqual(['Notice .'])
    },
    T,
  )
})

it(
  'acceptChanges and rejectChanges with all settle every place, and no other part changes',
  async () => {
    const { buildDocx } = await import(HELPERS)
    const { PLACES } = await import(HELPERS.replace('build-docx', 'tracked-places'))
    for (const [name, options] of Object.entries(PLACES))
      for (const op of ['acceptChanges', 'rejectChanges']) {
        const docx = join(tempDir(), 'places.docx')
        writeFileSync(docx, await buildDocx(options))
        const before = unzipSync(readFileSync(docx))
        const r = await apply(docx, [{ op, all: true }])
        expect(r.code, r.stdout).toBe(0)
        const { categories } = (await run(['inspect', docx, '--json'])).json().detail
        expect(JSON.stringify(categories), `${op}: ${name}`).not.toContain('"revisions"')
        const after = unzipSync(readFileSync(docx))
        const changed = Object.keys(before).filter(
          (part) => !part.endsWith('/') && strFromU8(before[part]!) !== strFromU8(after[part]!),
        )
        const held = Object.keys(before).filter((part) =>
          /<w:(?:ins|\w+Change) /.test(strFromU8(before[part]!)),
        )
        expect(changed, `${op}: ${name}`).toEqual(held)
      }
  },
  T,
)

it(
  'struck words of a header and a note are no text to read, and an edit keeps the tracked changes',
  async () => {
    const { buildDocx } = await import(HELPERS)
    const { PLACES } = await import(HELPERS.replace('build-docx', 'tracked-places'))
    const docx = join(tempDir(), 'struck.docx')
    writeFileSync(docx, await buildDocx({ ...PLACES.footnote, headerXml: PLACES.header.headerXml }))
    const part = (name: string) => strFromU8(unzipSync(readFileSync(docx))[`word/${name}.xml`]!)
    const read = async (...flags: string[]) =>
      (await run(['docs', 'read', docx, ...flags, '--json'])).json().detail
    expect((await read('--header-footer')).headerFooter.header).toBe('Keptnew')
    expect((await read('--notes')).notes[0].text).toBe('Keptnew')

    const header = (text: string) => ({ op: 'setHeaderFooter', kind: 'header', text })
    const before = part('header1')
    const refused = await apply(docx, [header('Other')])
    expect(refused.code).not.toBe(0)
    expect(refused.stdout).toContain('holds tracked changes an edit would lose')
    expect(part('header1')).toBe(before)

    const note = { op: 'editNote', id: '2', find: 'Kept', replace: 'Held' }
    const edited = await apply(docx, [header('Keptnew\nMine'), note])
    expect(edited.code, edited.stdout).toBe(0)
    for (const xml of [part('header1'), part('footnotes')]) {
      expect(xml).toMatch(/<w:ins [^>]*>(?:(?!<\/w:ins>).)*new</)
      expect(xml).toMatch(/<w:del [^>]*>(?:(?!<\/w:del>).)*old</)
    }
    expect(part('footnotes')).toContain('Held')
    // the added line is live text of its own, not part of the change it stands under
    expect(part('header1')).toContain('Mine')
    const struck = `<w:del ${by(9, 'Bob')}><w:r><w:delText>old</w:delText></w:r></w:del>`
    const headerXml = p(struck + run_('Kept'))
    writeFileSync(docx, await buildDocx({ bodyXml: p(''), headerXml }))
    expect((await apply(docx, [header('Kept\nMine')])).code).toBe(0)
    expect(part('header1').match(/<w:del /g)).toHaveLength(1)
    expect(part('header1')).toMatch(/<w:t[ >][^<]*Mine</)
  },
  T,
)

it(
  'findReplace over the whole document also changes headers, notes and text boxes, and names what stays',
  async () => {
    const docx = await contract()
    const op = { op: 'findReplace', find: 'Acme', replace: 'Apex' }
    const r = await apply(docx, [op])
    expect(r.code, r.stdout).toBe(0)
    const { output } = r.json().detail.results[0]
    expect(output).not.toContain('skipped')
    expect(output).toContain('3 replaced in headers, footers, notes and text boxes')
    expect(output).toContain('matches remain where findReplace does not reach: comment 0 (')
    const text = () =>
      Object.entries(unzipSync(readFileSync(docx)))
        .filter(([name]) => /^word\/(?:document|header1|footnotes)\.xml$/.test(name))
        .map(([, bytes]) => strFromU8(bytes))
        .join('')
    expect(text()).not.toContain('Acme')
    // only the comment holds it now: the refusal still says so
    const again = await apply(docx, [op])
    expect(again.code).not.toBe(0)
    expect(again.stdout).toMatch(/No matching text: .* Matches remain where .*reach: comment 0 \(/)
    // only the header holds it: that is a change
    const headerOnly = await contract(BODY)
    const first = await apply(headerOnly, [{ ...op, find: 'Contract' }])
    expect(first.code, first.stdout).toBe(0)
    const target = { blockIndexes: [4] }
    const scoped = await apply(docx, [{ ...op, find: 'Plain', target }])
    expect(scoped.stdout).not.toContain('matches remain')
  },
  T,
)
