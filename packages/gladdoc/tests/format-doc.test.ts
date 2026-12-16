// SPDX-License-Identifier: Apache-2.0
// docs/format/gladdoc.md is read by the real reader: its examples are put in packages and
// decoded, and its tables are compared with the code, so the page cannot drift from it.
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseDocx } from '@gladoffice/docx-engine'
import { DOCUMENT_FIELDS, PART_FIELDS } from '../src/document'
import { BLOCK_ATTRS } from '../src/gdt'
import { ATOMS, RUN_KEYS } from '../src/inline'
import { KNOWN_NAMESPACES, KNOWN_REL_TYPES, MIMETYPE } from '../src/known'
import {
  checkGladdoc,
  docxToGladdoc,
  gladdocToDocx,
  packGladdoc,
  unpackGladdoc,
  type GladdocFiles,
} from '../src/index'

const page = readFileSync(new URL('../../../docs/format/gladdoc.md', import.meta.url), 'utf8')
const fenced = (lang: string) =>
  [...page.matchAll(new RegExp('```' + lang + '\\n([\\s\\S]*?)```', 'g'))].map((m) => m[1]!)
/** the rows (cells) of the first table after `marker` */
function table(marker: string): string[][] {
  const at = page.indexOf(marker)
  expect(at).toBeGreaterThanOrEqual(0)
  const lines = page.slice(at).split('\n')
  const start = lines.findIndex((l) => l.startsWith('|'))
  const rows: string[][] = []
  for (const l of lines.slice(start + 2)) {
    if (!l.startsWith('|')) break
    rows.push(
      l
        .slice(1, -1)
        .split(' | ')
        .map((c) => c.trim()),
    )
  }
  return rows
}
const code = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]!)

const [minimalJson, workedJson] = fenced('json') as [string, string]
const [minimalGdt, workedDoc, workedNote, workedComment] = fenced('gdt') as [
  string,
  string,
  string,
  string,
]
const files = (entries: Record<string, string>): GladdocFiles =>
  new Map(Object.entries({ mimetype: MIMETYPE, ...entries }).map(([k, v]) => [k, strToU8(v)]))
const textOf = async (docx: Uint8Array) =>
  (await parseDocx(docx)).blocks.map((b) => JSON.stringify(b))

describe('docs/format/gladdoc.md', () => {
  it('the minimal example opens with the real reader', async () => {
    const f = files({ 'document.json': minimalJson, 'text/document.gdt': minimalGdt })
    expect(checkGladdoc(f)).toEqual([])
    const docx = gladdocToDocx(unpackGladdoc(packGladdoc(f)))
    const xml = strFromU8(unzipSync(docx)['word/document.xml']!)
    expect(xml).toContain('<w:b/>')
    expect((await textOf(docx)).join()).toContain('world')
  })

  it('the worked example opens with the real reader and keeps its parts', async () => {
    const f = files({
      'document.json': workedJson,
      'text/document.gdt': workedDoc,
      'footnotes/5cb6f2fd.gdt': workedNote,
      'comments/48fb8ce5.gdt': workedComment,
    })
    expect(checkGladdoc(f)).toEqual([])
    const docx = gladdocToDocx(f)
    const parsed = await parseDocx(docx)
    expect(parsed.footnotes.map((n) => JSON.stringify(n)).join()).toContain('Unaudited figures.')
    expect(parsed.comments.map((c) => c.author)).toEqual(['Maria Lopez'])
    const all = parsed.blocks.map((b) => JSON.stringify(b)).join()
    for (const s of [
      'Quarterly report',
      'helped by',
      'ISO/IEC 29500',
      'Questions go to',
      'Leeds',
      '41.5',
    ])
      expect(all).toContain(s)
    const xml = strFromU8(unzipSync(docx)['word/document.xml']!)
    expect(xml).toContain('the third quarter')
    expect(xml).toMatch(
      /quarter<\/w:t><\/w:r><w:r><w:rPr><w:rStyle w:val="FootnoteReference"\/><\/w:rPr><w:footnoteReference w:id="1"\/>/,
    )
    // the metadata Word holds is in core.xml, the rest stays in info
    const core = strFromU8(unzipSync(docx)['docProps/core.xml']!)
    expect(core).toContain('<dc:creator>Maria Lopez; Tom Berg</dc:creator>')
    expect(core).toContain('<cp:keywords>finance; Q3</cp:keywords>')
    expect(core).toContain('<dc:language>en-GB</dc:language>')
    // and encoding the decoded document again keeps the extensions, the info and the text
    const again = docxToGladdoc(docx, { previous: f })
    expect(strFromU8(again.get('document.json')!)).toContain('com.example.review')
    expect(JSON.parse(strFromU8(again.get('document.json')!)).info).toEqual(
      JSON.parse(workedJson).info,
    )
    expect(strFromU8(again.get('text/document.gdt')!)).toContain(
      'helped by {color=C00000}the new plant{-color}.',
    )
  })

  it('the tables match the code', () => {
    expect(page).toContain('`' + MIMETYPE + '`')
    expect(table('## document.json').map((r) => code(r[0]!)[0])).toEqual([...DOCUMENT_FIELDS])
    expect(table('An entry of `parts`').map((r) => code(r[0]!)[0])).toEqual([...PART_FIELDS])
    const kinds = table('| Kind | Attributes')
    const expected = Object.entries(BLOCK_ATTRS)
    const listed = kinds.flatMap((r) => {
      const names =
        r[0] === '`h1` … `h9`' ? Array.from({ length: 9 }, (_, i) => `h${i + 1}`) : code(r[0]!)
      const attrs = r[1] === 'the same' ? undefined : code(r[1]!)[0]!.split(' ')
      return names.map((n) => [n, attrs] as const)
    })
    let last: readonly string[] = []
    const resolved = listed.map(([n, a]) => {
      last = a ?? last
      return [n, last]
    })
    expect(resolved).toEqual(expected.map(([k, v]) => [k, [...v]]))
    const documented = new Set(
      table('| Attribute | Meaning').flatMap((r) => code(r[0]!)[0]!.split(' ')),
    )
    for (const [, keys] of expected) for (const k of keys) expect(documented).toContain(k)
    expect(table('| Run key | Meaning').map((r) => code(r[0]!)[0])).toEqual([...RUN_KEYS])
    expect(table('| Atom | Meaning').map((r) => code(r[0]!)[0])).toEqual([...ATOMS])
    const relRow = table('## document.json').find((r) => r[0] === '`relTypes`')!
    expect(code(relRow[2]!).sort()).toEqual(Object.keys(KNOWN_REL_TYPES).sort())
    // the prefixes a reader declares when a part's root does not
    expect(
      Object.fromEntries(
        table('| Prefix | Namespace').map((r) => [code(r[0]!)[0], code(r[1]!)[0]]),
      ),
    ).toEqual(KNOWN_NAMESPACES)
  })

  it('says what the writer publishes and how to keep the files LF in git', () => {
    expect(workedJson).toContain('"minor": 0')
    expect(page).toContain('gladoffice.com/schema/gladdoc.json')
    expect(page).toContain('gladoffice.com/schema/gladdoc-1.0.json')
    expect(fenced('gitattributes')).toEqual([
      '**/*.gladdoc/** text=auto eol=lf\n**/*.gladdoc/media/** binary\n',
    ])
    // the writer's own envelope has what the page's tables list, minor 0 and info included
    const docx = new Uint8Array(
      readFileSync(new URL('../../../fixtures/docs/13-comments.docx', import.meta.url)),
    )
    const written = JSON.parse(strFromU8(docxToGladdoc(docx).get('document.json')!))
    expect(Object.keys(written)).toEqual([
      'format',
      'schema',
      'minor',
      'info',
      'wrap',
      'parts',
      'relTypes',
    ])
    expect(written).toMatchObject({ schema: 1, minor: 0, info: { title: 'Comments' } })
  })
})
