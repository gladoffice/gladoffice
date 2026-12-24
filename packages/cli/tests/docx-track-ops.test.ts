// SPDX-License-Identifier: Apache-2.0
// What docs apply does to a Word file's notes, comments and tracked changes, and what docs read
// shows of them (docs/spec/docs-shared-agent.md, Track changes and the agent's edits).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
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

async function contract(body = BODY + TEXT_BOX): Promise<string> {
  const { buildDocx } = await import(HELPERS)
  const path = join(tempDir(), 'contract.docx')
  const rel = (id: string, type: string) =>
    `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${type === 'header' ? 'header1' : type}.xml"/>`
  writeFileSync(
    path,
    await buildDocx({
      bodyXml: body,
      sectPrExtra: '<w:headerReference w:type="default" r:id="rId30"/>',
      extraRels: rel('rId30', 'header') + rel('rId31', 'footnotes') + rel('rId32', 'comments'),
      extraParts: [
        part('header1', 'hdr', p(run_('Contract Acme'))),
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
      const rewrite = (n: number) => ({
        op: 'replaceBlocks',
        startBlockIndex: n,
        endBlockIndex: n,
        html: '<p>Rewritten.</p>',
      })
      for (const [n, held] of ['footnote 2', 'tracked changes by Anna', 'comment 0'].entries()) {
        const r = await apply(docx, [rewrite(n)])
        expect(r.code, r.stdout).not.toBe(0)
        const said = r.stdout + r.stderr
        expect(said).toContain(`block ${n}: ${held}`)
        expect(said).toContain('findReplace')
        expect(said).toContain('deleteNote')
        expect(said).not.toContain('delete_note')
      }
      expect(documentXml(docx)).toBe(before)
      // a block without them is rewritten as before, and a tracked rewrite keeps them struck through
      expect((await apply(docx, [rewrite(4)])).code).toBe(0)
      expect((await apply(docx, [rewrite(0), rewrite(2)], ...TRACK)).code).toBe(0)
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
      const op = { op: 'replaceBlocks', startBlockIndex: 1, endBlockIndex: 1, html: '<p>New.</p>' }
      expect((await apply(docx, [op], ...TRACK)).code).toBe(0)
      expect(documentXml(docx)).toMatch(
        /<w:del [^>]*w:author="Anna"[^>]*>(?:(?!<\/w:del>).)*30 days/,
      )
    },
    T,
  )
})

it(
  'findReplace over the whole document names where matches remain',
  async () => {
    const docx = await contract()
    const op = { op: 'findReplace', find: 'Acme', replace: 'Apex' }
    const r = await apply(docx, [op])
    expect(r.code, r.stdout).toBe(0)
    const { output } = r.json().detail.results[0]
    expect(output).toContain(
      'matches remain where findReplace does not reach: header, footnote 2, comment 0, block 5',
    )
    expect(output).toContain('setHeaderFooter')
    // nothing left in the body: the warning, or the refusal, still says where the text is
    expect((await apply(docx, [op])).stdout).toMatch(/matches remain where .*reach: header, foot/)
    const headerOnly = await apply(await contract(BODY), [{ ...op, find: 'Contract' }])
    expect(headerOnly.code).not.toBe(0)
    expect(headerOnly.stdout).toMatch(
      /No matching text: .* Matches remain where .*reach: header \(/,
    )
    const target = { blockIndexes: [4] }
    const scoped = await apply(docx, [{ ...op, find: 'Plain', target }])
    expect(scoped.stdout).not.toContain('matches remain')
  },
  T,
)
