// SPDX-License-Identifier: Apache-2.0
// What `docs apply` writes into a .docx beside the edit itself (docs/spec/docs-source-roundtrip.md,
// Writer hygiene): every list it writes is defined, note ids follow the reference order, parts
// and table cells the edit did not touch keep their bytes, and new pictures get names and ids
// that two separate edits do not both take.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { solidPng } from '@gladoffice/pptx-engine'
import { run, tempDir } from './helpers'

const REPO = resolve(__dirname, '../../..')
const LONG = join(REPO, 'fixtures/docs/27-long-document.docx')
const NOTES = join(REPO, 'fixtures/docs/12-footnotes-endnotes.docx')
const TABLES = join(REPO, 'fixtures/docs/03-tables-basic.docx')
/** no numbering part, no notes, no pictures */
const PLAIN = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')

async function apply(source: string, ops: unknown[], name = 'out.docx'): Promise<string> {
  const dir = tempDir()
  const doc = join(dir, name)
  writeFileSync(doc, readFileSync(source))
  const opsFile = join(dir, 'ops.json')
  writeFileSync(opsFile, JSON.stringify(ops))
  const r = await run(['docs', 'apply', doc, '--ops', opsFile, '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  return doc
}

const zipOf = async (path: string) => JSZip.loadAsync(readFileSync(path))
const part = async (path: string, name: string) =>
  (await (await zipOf(path)).file(name)?.async('string'))?.replace(/ w14:paraId="[0-9A-F]{8}"/g, '')
const partBytes = async (path: string, name: string) =>
  (await zipOf(path)).file(name)?.async('uint8array')

/** numIds the body uses that numbering.xml does not define */
async function undefinedNumIds(path: string): Promise<string[]> {
  const doc = (await part(path, 'word/document.xml'))!
  const numbering = (await part(path, 'word/numbering.xml')) ?? ''
  const defined = new Set([...numbering.matchAll(/<w:num w:numId="(\d+)"/g)].map((m) => m[1]))
  const used = new Set([...doc.matchAll(/<w:numId w:val="(\d+)"/g)].map((m) => m[1]))
  const nums = [...numbering.matchAll(/<w:num w:numId="(\d+)"/g)].map((m) => m[1])
  expect(new Set(nums).size, 'each w:num once').toBe(nums.length)
  return [...used].filter((id) => id !== '0' && !defined.has(id))
}

describe('docs apply: lists are defined', () => {
  it('setList on a document without a numbering part creates the part and defines the list', async () => {
    const out = await apply(PLAIN, [
      { op: 'setList', target: { blockIndexes: [1] }, kind: 'number' },
    ])
    expect(await undefinedNumIds(out)).toEqual([])
    const numbering = (await part(out, 'word/numbering.xml'))!
    expect(numbering).toMatch(/<w:abstractNum\b/)
    expect(await part(out, '[Content_Types].xml')).toContain('/word/numbering.xml')
    expect(await part(out, 'word/_rels/document.xml.rels')).toMatch(/Target="numbering.xml"/)
  })

  it('a numbered list in a document with only bullet lists gets its own definition', async () => {
    const out = await apply(LONG, [
      { op: 'setList', target: { blockIndexes: [72] }, kind: 'number' },
    ])
    expect(await undefinedNumIds(out)).toEqual([])
    const numbering = (await part(out, 'word/numbering.xml'))!
    const doc = (await part(out, 'word/document.xml'))!
    const used = [...doc.matchAll(/<w:numId w:val="(\d+)"/g)].map((m) => m[1])
    const fresh = used.find((id) => id !== '1')!
    const abs = new RegExp(`<w:num w:numId="${fresh}"><w:abstractNumId w:val="(\\d+)"`).exec(
      numbering,
    )![1]
    const level0 = new RegExp(
      `<w:abstractNum [^>]*w:abstractNumId="${abs}"[\\s\\S]*?<w:numFmt w:val="([^"]+)"`,
    ).exec(numbering)![1]
    expect(level0).toBe('decimal')
  })

  it('an inserted ordered or bullet list defines the numIds it writes', async () => {
    const out = await apply(PLAIN, [
      { op: 'insertContent', html: '<ol><li>First</li><li>Second</li></ol>', afterBlockIndex: 1 },
      { op: 'insertContent', html: '<ul><li>Alpha</li><li>Beta</li></ul>', afterBlockIndex: 0 },
    ])
    expect(await undefinedNumIds(out)).toEqual([])
    const doc = (await part(out, 'word/document.xml'))!
    expect(new Set([...doc.matchAll(/<w:numId w:val="(\d+)"/g)].map((m) => m[1])).size).toBe(2)
  })
})

describe('docs apply: notes', () => {
  const refIds = (xml: string, kind: 'footnote' | 'endnote') =>
    [...xml.matchAll(new RegExp(`<w:${kind}Reference [^>]*w:id="(-?\\d+)"`, 'g'))].map((m) => m[1])

  it('a footnote inserted before older ones takes the first id and the older ones move up', async () => {
    const out = await apply(NOTES, [
      { op: 'insertFootnote', blockIndex: 0, text: 'NEW EARLY NOTE inserted before the others.' },
    ])
    const doc = (await part(out, 'word/document.xml'))!
    const notes = (await part(out, 'word/footnotes.xml'))!
    expect(refIds(doc, 'footnote')).toEqual(['1', '2', '3', '4', '5', '6', '7'])
    const ids = [...notes.matchAll(/<w:footnote\b([^>]*)>/g)].map((m) => m[1])
    expect(ids[0]).toContain('w:id="-1"')
    expect(ids[1]).toContain('w:id="0"')
    const textOf = (id: string) =>
      new RegExp(`<w:footnote w:id="${id}">([\\s\\S]*?)</w:footnote>`)
        .exec(notes)![1]
        .replace(/<[^>]+>/g, '')
    expect(textOf('1')).toContain('NEW EARLY NOTE')
    expect(textOf('2')).toContain('Output figures are net of rejects')
  })

  it('inserting a footnote leaves the endnotes part byte-identical', async () => {
    const out = await apply(NOTES, [{ op: 'insertFootnote', blockIndex: 0, text: 'Early.' }])
    expect(await partBytes(out, 'word/endnotes.xml')).toEqual(
      await partBytes(NOTES, 'word/endnotes.xml'),
    )
  })

  it('a footnote added after the others keeps every existing reference', async () => {
    const before = (await part(NOTES, 'word/document.xml'))!
    const out = await apply(NOTES, [{ op: 'insertFootnote', blockIndex: 12, text: 'Late.' }])
    const doc = (await part(out, 'word/document.xml'))!
    expect(refIds(doc, 'footnote')).toEqual(['1', '2', '3', '4', '5', '6', '7'])
    expect(refIds(doc, 'endnote')).toEqual(refIds(before, 'endnote'))
    // ids already in reference order: the older notes keep their bytes
    const older = /<w:footnote w:id="1">[\s\S]*?<\/w:footnote>/.exec(
      (await part(NOTES, 'word/footnotes.xml'))!,
    )![0]
    expect(await part(out, 'word/footnotes.xml')).toContain(older)
  })
})

describe('docs apply: untouched bytes', () => {
  it('insertTableRow leaves the existing rows as written', async () => {
    const before = (await part(TABLES, 'word/document.xml'))!
    const out = await apply(TABLES, [
      { op: 'insertTableRow', target: { blockIndexes: [3] }, row: 1, position: 'after' },
    ])
    const after = (await part(out, 'word/document.xml'))!
    const firstTable = /<w:tbl>[\s\S]*?<\/w:tbl>/.exec(before)![0]
    const rows = firstTable.match(/<w:tr\b[\s\S]*?<\/w:tr>/g)!
    for (const row of rows) expect(after).toContain(row)
    const afterTable = /<w:tbl>[\s\S]*?<\/w:tbl>/.exec(after)![0]
    expect(afterTable.match(/<w:tr\b/g)!.length).toBe(rows.length + 1)
  })

  it('a batch that changes nothing writes the original bytes, docProps/core.xml included', async () => {
    const read = await run(['docs', 'read', LONG, '--json'])
    const bullet = read
      .json()
      .detail.items.find((b: { list?: { kind: string } }) => b.list?.kind === 'bullet').index
    const out = await apply(LONG, [
      { op: 'setList', target: { blockIndexes: [bullet] }, kind: 'bullet' },
    ])
    expect(new Uint8Array(readFileSync(out))).toEqual(new Uint8Array(readFileSync(LONG)))
  })

  it('a real edit updates dcterms:modified and cp:revision', async () => {
    const out = await apply(LONG, [{ op: 'insertContent', html: '<p>A new closing line.</p>' }])
    const core = (await part(out, 'docProps/core.xml'))!
    const original = (await part(LONG, 'docProps/core.xml'))!
    const field = (xml: string, tag: string) => new RegExp(`<${tag}[^>]*>([^<]*)<`).exec(xml)![1]
    expect(field(core, 'dcterms:modified')).not.toBe(field(original, 'dcterms:modified'))
    expect(Number(field(core, 'cp:revision'))).toBe(Number(field(original, 'cp:revision')) + 1)
    expect(field(core, 'dcterms:created')).toBe(field(original, 'dcterms:created'))
  })
})

describe('docs apply: new pictures', () => {
  it('a new picture is stored under a name made from its bytes, and the same bytes once', async () => {
    const dir = tempDir()
    const red = join(dir, 'red.png')
    writeFileSync(red, solidPng(40, 20, [200, 20, 20]))
    const out = await apply(PLAIN, [
      { op: 'insertImage', url: red, afterBlockIndex: 0, maxWidthPx: 100 },
      { op: 'insertImage', url: red, afterBlockIndex: 2, maxWidthPx: 100 },
    ])
    const media = Object.keys((await zipOf(out)).files).filter((n) => /^word\/media\/./.test(n))
    expect(media).toHaveLength(1)
    expect(media[0]).toMatch(/^word\/media\/image-[0-9a-f]{12}\.png$/)
    const doc = (await part(out, 'word/document.xml'))!
    const ids = [...doc.matchAll(/<wp:docPr [^>]*id="(\d+)"/g)].map((m) => Number(m[1]))
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
    for (const id of ids) expect(id).toBeGreaterThan(0)
    for (const id of ids) expect(id).toBeLessThan(2 ** 31)
  })

  it('two separate edits that add different pictures take different names and docPr ids', async () => {
    const dir = tempDir()
    const red = join(dir, 'red.png')
    const blue = join(dir, 'blue.png')
    writeFileSync(red, solidPng(40, 20, [200, 20, 20]))
    writeFileSync(blue, solidPng(40, 20, [20, 20, 200]))
    const a = await apply(PLAIN, [{ op: 'insertImage', url: red, afterBlockIndex: 0 }], 'a.docx')
    const b = await apply(PLAIN, [{ op: 'insertImage', url: blue, afterBlockIndex: 0 }], 'b.docx')
    const mediaOf = async (p: string) =>
      Object.keys((await zipOf(p)).files).filter((n) => /^word\/media\/./.test(n))
    expect(await mediaOf(a)).not.toEqual(await mediaOf(b))
    const idOf = async (p: string) =>
      /<wp:docPr [^>]*id="(\d+)"/.exec((await part(p, 'word/document.xml'))!)![1]
    expect(await idOf(a)).not.toBe(await idOf(b))
  })
})
