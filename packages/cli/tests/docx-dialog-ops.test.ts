// SPDX-License-Identifier: Apache-2.0
// The Word dialogs headless (docs/spec/docs-shared-agent.md, Paragraph format; Find and
// replace): the Paragraph dialog's fields, the direction buttons and the Replace dialog's
// options reach the saved Word file through docs apply.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

// the first test also loads the Docs modules, which takes long on a busy machine
const T = 120_000

async function docxFrom(dir: string, markdown: string): Promise<string> {
  const md = join(dir, 'p.md')
  writeFileSync(md, markdown)
  const docx = join(dir, 'p.docx')
  expect((await run(['create', '--type', 'docx', '--from', md, '--out', docx])).code).toBe(0)
  return docx
}

async function apply(dir: string, docx: string, ops: unknown[]) {
  const path = join(dir, 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run(['docs', 'apply', docx, '--ops', path, '--json'])
}

const documentXml = (docx: string) =>
  strFromU8(unzipSync(new Uint8Array(readFileSync(docx)))['word/document.xml']!)

it(
  'docs read shows ruby bases and edits after them keep the reading',
  async () => {
    const dir = tempDir()
    const file = await docxFrom(dir, 'TOKEN')
    const zip = unzipSync(readFileSync(file))
    const xml = documentXml(file).replace(
      /<w:t[^>]*>TOKEN<\/w:t>/,
      '<w:ruby><w:rt><w:r><w:t>きもん</w:t></w:r></w:rt><w:rubyBase><w:r><w:t>鬼門</w:t></w:r></w:rubyBase></w:ruby></w:r><w:r><w:t>の方角</w:t>',
    )
    zip['word/document.xml'] = strToU8(xml)
    writeFileSync(file, zipSync(zip))
    const read = async () =>
      (await run(['docs', 'read', file, '--json'])).json().detail.items[0].text
    expect(await read()).toBe('鬼門の方角')
    await apply(dir, file, [{ op: 'findReplace', find: '鬼門の', replace: 'X' }])
    expect(await read()).toBe('鬼門の方角')
    expect(
      (await apply(dir, file, [{ op: 'findReplace', find: '方角', replace: '方向' }])).code,
    ).toBe(0)
    expect(await read()).toBe('鬼門の方向')
    expect(documentXml(file)).toContain('きもん')
  },
  T,
)

describe('docs apply dialog fields', () => {
  it(
    'docs apply writes direction, exact line spacing, pagination flags and outline level',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'First paragraph.\n\nSecond paragraph.\n')
      const r = await apply(dir, docx, [
        {
          op: 'setParagraphFormat',
          target: { blockIndexes: [0] },
          direction: 'rtl',
          lineExact: '18pt',
          keepNext: true,
          keepLines: true,
          widowControl: false,
          suppressLineNumbers: true,
        },
        { op: 'setParagraphFormat', target: { blockIndexes: [1] }, outlineLevel: 3 },
      ])
      expect(r.code, r.stdout).toBe(0)
      const [first, second] = documentXml(docx)
        .match(/<w:p\b[\s\S]*?<\/w:p>/g)!
        .filter((p) => /paragraph\./.test(p))
      for (const tag of ['w:keepNext', 'w:keepLines', 'w:suppressLineNumbers', 'w:bidi'])
        expect(first).toMatch(new RegExp(`<${tag}(?: w:val="(?:1|true)")?/>`))
      expect(first).toMatch(/<w:widowControl w:val="(?:0|false)"\/>/)
      expect(first).toMatch(/w:line="360" w:lineRule="exact"/)
      expect(second).toMatch(/<w:outlineLvl w:val="2"\/>/)
    },
    T,
  )

  it(
    'docs apply writes indents in characters and spacing in lines',
    async () => {
      // docs/spec/docs-format-dialogs-ui.md, Indents in characters, spacing in lines
      const dir = tempDir()
      const docx = await docxFrom(dir, 'First paragraph.\n')
      const r = await apply(dir, docx, [
        {
          op: 'setParagraphFormat',
          target: { blockIndexes: [0] },
          indentFirstLine: '2ch',
          spaceAfter: '0.5line',
        },
      ])
      expect(r.code, r.stdout).toBe(0)
      const first = documentXml(docx)
        .match(/<w:p\b[\s\S]*?<\/w:p>/g)!
        .find((p) => /paragraph\./.test(p))!
      expect(first).toContain('w:firstLineChars="200"')
      expect(first).toContain('w:afterLines="50"')
    },
    T,
  )

  it(
    'docs apply findReplace takes whole words and regular expressions',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'cat catalog cat.\n\nDue 2024-12-07.\n')
      const r = await apply(dir, docx, [
        { op: 'findReplace', find: 'cat', replace: 'dog', wholeWord: true },
        { op: 'findReplace', find: '(\\d+)-(\\d+)-(\\d+)', replace: '$3.$2.$1', mode: 'regex' },
      ])
      expect(r.code, r.stdout).toBe(0)
      const xml = documentXml(docx)
      expect(xml).toContain('dog catalog dog.')
      expect(xml).toContain('Due 07.12.2024.')
      const bad = await apply(dir, docx, [
        { op: 'findReplace', find: '(', replace: 'x', mode: 'regex' },
      ])
      expect(bad.code).not.toBe(0)
      expect(bad.stdout + bad.stderr).toMatch(/not a valid regex pattern/)
    },
    T,
  )

  it(
    'docs apply setTableProperties and deleteTableCells write the table dialogs',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'Intro.\n\n| a | b |\n| - | - |\n| c | d |\n')
      const r = await apply(dir, docx, [
        {
          op: 'setTableProperties',
          target: { nodeType: 'table' },
          align: 'center',
          rightToLeft: true,
          cellMargins: { left: '0.3cm', right: '0.3cm' },
          allowRowBreak: false,
        },
      ])
      expect(r.code, r.stdout).toBe(0)
      const xml = documentXml(docx)
      const tblPr = /<w:tblPr>[\s\S]*?<\/w:tblPr>/.exec(xml)![0]
      expect(tblPr).toMatch(/<w:jc w:val="center"\/>/)
      expect(tblPr).toContain('<w:bidiVisual/>')
      expect(tblPr).toMatch(/<w:tblCellMar>[\s\S]*w:w="170"[\s\S]*<\/w:tblCellMar>/)
      expect(xml.match(/<w:cantSplit\/>/g)?.length).toBe(2)
      const cells = await apply(dir, docx, [
        {
          op: 'deleteTableCells',
          target: { nodeType: 'table' },
          range: { row: 1, col: 0 },
          shift: 'left',
        },
      ])
      expect(cells.code, cells.stdout).toBe(0)
      const rows = documentXml(docx).match(/<w:tr\b[\s\S]*?<\/w:tr>/g)!
      expect(rows[1]).not.toMatch(/>c</)
      expect(rows[1]).toMatch(/>d</)
    },
    T,
  )

  it(
    'docs apply arrangeObject stacks floating pictures in the saved file',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'Intro.\n')
      const png =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg=='
      const float = { wrap: 'inFront', x: '1cm', y: '1cm' }
      const r = await apply(dir, docx, [
        { op: 'insertPicture', url: png, width: '3cm', float, afterBlockIndex: 0 },
        { op: 'insertPicture', url: png, width: '3cm', float, afterBlockIndex: 1 },
        { op: 'arrangeObject', target: { blockIndexes: [1] }, order: 'front' },
      ])
      expect(r.code, r.stdout).toBe(0)
      const heights = [...documentXml(docx).matchAll(/relativeHeight="(\d+)"/g)].map((m) =>
        Number(m[1]),
      )
      expect(heights).toHaveLength(2)
      expect(heights[0]).toBeGreaterThan(heights[1]!)
    },
    T,
  )

  it(
    'docs apply deleteBookmark removes the bookmark from the saved file',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'One.\n\nTwo.\n')
      const added = await apply(dir, docx, [
        { op: 'insertBookmark', target: { blockIndexes: [1] }, name: 'Results' },
      ])
      expect(added.code, added.stdout).toBe(0)
      expect(documentXml(docx)).toContain('w:name="Results"')
      const r = await apply(dir, docx, [{ op: 'deleteBookmark', name: 'Results' }])
      expect(r.code, r.stdout).toBe(0)
      expect(documentXml(docx)).not.toContain('w:name="Results"')
    },
    T,
  )

  it(
    'insertBookmark on a caption saves a bookmark around its label and number, and check finds it',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'See table .\n\nTable . Five-year cost.\n')
      const r = await apply(dir, docx, [
        {
          op: 'insertField',
          target: { blockIndexes: [1] },
          type: 'SEQ',
          args: 'Table \\* ARABIC',
          afterText: 'Table ',
        },
        { op: 'insertBookmark', target: { blockIndexes: [1] }, name: 'tbl_costs' },
        {
          op: 'insertField',
          target: { blockIndexes: [0] },
          type: 'REF',
          args: 'tbl_costs \\h',
          afterText: 'See table ',
        },
      ])
      expect(r.code, r.stdout).toBe(0)
      const xml = documentXml(docx)
      const id = /<w:bookmarkStart w:id="(\d+)" w:name="tbl_costs"\/>/.exec(xml)?.[1]
      const inside = xml.slice(
        xml.indexOf('w:name="tbl_costs"'),
        xml.indexOf(`<w:bookmarkEnd w:id="${id}"/>`),
      )
      const text = [...inside.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')
      expect(text).toBe('Table 1')
      expect(xml).toMatch(/REF tbl_costs[\s\S]*?<w:t[^>]*>Table 1<\/w:t>/)
      const check = await run(['docs', 'check', docx, '--json'])
      const codes = (check.json().detail.issues as { code: string }[]).map((i) => i.code)
      expect(codes).not.toContain('broken_ref')
    },
    T,
  )

  it(
    "a REF's saved text is the text its bookmark encloses: Word's _Ref past a visible SEQ, a user bookmark past a hidden one",
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, '# Chapter Results\n\nFigure shows it.\n\nSee  and .\n')
      // Word's own cross-reference bookmark, round the heading's text
      const files = unzipSync(new Uint8Array(readFileSync(docx)))
      const xml = strFromU8(files['word/document.xml']!).replace(
        /(<w:p\b(?:(?!<\/w:p>)[\s\S])*?)(<w:r\b(?:(?!<\/w:p>)[\s\S])*?Chapter Results<\/w:t><\/w:r>)/,
        '$1<w:bookmarkStart w:id="90" w:name="_Ref123"/>$2<w:bookmarkEnd w:id="90"/>',
      )
      expect(xml).toContain('_Ref123')
      files['word/document.xml'] = strToU8(xml)
      writeFileSync(docx, zipSync(files))
      const r = await apply(dir, docx, [
        {
          op: 'insertField',
          target: { blockIndexes: [0] },
          type: 'SEQ',
          args: 'Chapter',
          afterText: 'Chapter ',
        },
        {
          op: 'insertField',
          target: { blockIndexes: [1] },
          type: 'SEQ',
          args: 'Figure \\h',
          afterText: 'Figure ',
        },
        { op: 'insertBookmark', target: { blockIndexes: [1] }, name: 'fig_shows' },
        {
          op: 'insertField',
          target: { blockIndexes: [2] },
          type: 'REF',
          args: '_Ref123 \\h',
          afterText: 'See ',
        },
        {
          op: 'insertField',
          target: { blockIndexes: [2] },
          type: 'REF',
          args: 'fig_shows \\h',
          afterText: ' and ',
        },
      ])
      expect(r.code, r.stdout).toBe(0)
      const saved = documentXml(docx)
      const texts = (part: string) =>
        [...part.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')
      for (const name of ['_Ref123', 'fig_shows']) {
        const id = new RegExp(`<w:bookmarkStart w:id="(\\d+)" w:name="${name}"/>`).exec(saved)?.[1]
        const enclosed = texts(
          saved.slice(
            saved.indexOf(`w:name="${name}"`),
            saved.indexOf(`<w:bookmarkEnd w:id="${id}"/>`),
          ),
        ).trim()
        expect(enclosed.length, name).toBeGreaterThan(0)
        const ref = new RegExp(
          `REF ${name}[\\s\\S]*?separate[\\s\\S]*?<w:t[^>]*>([^<]*)</w:t>`,
        ).exec(saved)?.[1]
        expect(ref, name).toBe(enclosed)
      }
    },
    T,
  )

  it(
    'docs apply setCoverPage writes a gallery cover and removes it',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'Body text.\n')
      const r = await apply(dir, docx, [
        { op: 'setCoverPage', preset: 'banded', title: 'Tidal Report' },
      ])
      expect(r.code, r.stdout).toBe(0)
      const xml = documentXml(docx)
      expect(xml).toContain('Tidal Report')
      expect(xml).toContain('_GladOfficeCoverPage')
      expect(xml.indexOf('Tidal Report')).toBeLessThan(xml.indexOf('Body text.'))
      const removed = await apply(dir, docx, [{ op: 'setCoverPage', preset: null }])
      expect(removed.code, removed.stdout).toBe(0)
      expect(documentXml(docx)).not.toContain('Tidal Report')
      expect(documentXml(docx)).toContain('Body text.')
    },
    T,
  )
})

it(
  'insertBookmark with text bookmarks those words',
  async () => {
    const dir = tempDir()
    const file = await docxFrom(dir, 'one two one.')
    const added = await apply(dir, file, [
      {
        op: 'insertBookmark',
        target: { blockIndexes: [0] },
        name: 'Last',
        text: 'one',
        occurrence: 2,
      },
    ])
    expect(added.code, added.stdout).toBe(0)
    expect(documentXml(file)).toMatch(
      /one two <\/w:t>.*w:name="Last".*>one<.*<w:bookmarkEnd.*>\.</s,
    )
    const ref = await apply(dir, file, [
      { op: 'insertField', target: { blockIndexes: [0] }, type: 'REF', args: 'Last' },
    ])
    expect(ref.code, ref.stdout).toBe(0)
    expect(documentXml(file)).toMatch(/REF Last.*>one</s)
  },
  T,
)
