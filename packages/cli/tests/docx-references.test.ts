// SPDX-License-Identifier: Apache-2.0
// The References tab headless (docs/spec/docs-shared-agent.md, References): sources,
// citations, bibliography, table of contents refresh and index as docs apply ops.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { closeDocument, openDocument } from '../src/formats/docx'
import { run, tempDir } from './helpers'

const T = 60_000

/** blocks: 0 Report, 1 intro, 2 One, 3 one, 4 Two, 5 two */
async function report(dir: string): Promise<string> {
  const md = join(dir, 'r.md')
  writeFileSync(md, '# Report\n\nTidal output rises.\n\n## One\n\none\n\n## Two\n\ntwo\n')
  const docx = join(dir, 'r.docx')
  expect((await run(['create', '--type', 'docx', '--from', md, '--out', docx])).code).toBe(0)
  return docx
}

async function apply(dir: string, docx: string, ops: unknown[]) {
  const path = join(dir, 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run(['docs', 'apply', docx, '--ops', path, '--json'])
}

async function blockTexts(docx: string): Promise<string[]> {
  const doc = await openDocument(new Uint8Array(readFileSync(docx)))
  const texts: string[] = []
  doc.editor.state.doc.forEach((node) =>
    texts.push(node.textContent || String(node.attrs.fieldDisplay?.left ?? '')),
  )
  closeDocument(doc)
  return texts
}

const documentXml = (docx: string) =>
  strFromU8(unzipSync(new Uint8Array(readFileSync(docx)))['word/document.xml']!)

describe('docs apply References ops', () => {
  it(
    'adds a source, cites it in a block and inserts the bibliography',
    async () => {
      const dir = tempDir()
      const docx = await report(dir)
      const r = await apply(dir, docx, [
        {
          op: 'addSource',
          type: 'JournalArticle',
          title: 'Tidal energy',
          author: 'Lee, Ana',
          year: '2024',
        },
        { op: 'insertCitation', tag: 'LeeAna2024', blockIndex: 1, afterText: 'output' },
        { op: 'insertBibliography' },
      ])
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail.results[0].output).toContain('LeeAna2024')
      const texts = await blockTexts(docx)
      expect(texts[1]).toBe('Tidal output(Lee, Ana, 2024) rises.')
      expect(texts.slice(-2)).toEqual(['References', 'Lee, Ana. (2024). Tidal energy.'])
      // the source is saved with the file, and a later batch lists and cites it
      const listed = await apply(dir, docx, [{ op: 'listSources' }])
      expect(JSON.parse(listed.json().detail.results[0].output)).toEqual({
        sources: [{ tag: 'LeeAna2024', title: 'Tidal energy' }],
        total: 1,
      })
    },
    T,
  )

  it(
    'listSources returns tags as stored and writes nothing back',
    async () => {
      const dir = tempDir()
      const docx = await report(dir)
      // the tag is author + year: a source stored as "add_source", an op's in-app tool name
      const added = await apply(dir, docx, [
        { op: 'addSource', type: 'Book', title: 'Snake case', author: 'add', year: '_source' },
      ])
      expect(added.code, added.stdout).toBe(0)
      expect(JSON.parse(added.json().detail.results[0].output)).toEqual({ tag: 'add_source' })
      const before = readFileSync(docx)
      const listed = await apply(dir, docx, [{ op: 'listSources' }])
      expect(listed.code, listed.stdout).toBe(0)
      expect(JSON.parse(listed.json().detail.results[0].output).sources[0].tag).toBe('add_source')
      expect(readFileSync(docx)).toEqual(before)
    },
    T,
  )

  it(
    'refuses an unknown tag and names the ops that give one',
    async () => {
      const dir = tempDir()
      const docx = await report(dir)
      const r = await apply(dir, docx, [{ op: 'insertCitation', tag: 'Nope', blockIndex: 1 }])
      expect(r.code).toBe(1)
      expect(r.json().message).toContain('Use listSources or addSource first')
      const empty = await apply(dir, docx, [{ op: 'insertBibliography', afterBlockIndex: 0 }])
      expect(empty.code).toBe(1)
    },
    T,
  )

  it(
    'refreshes an existing table of contents with the current headings',
    async () => {
      const dir = tempDir()
      const docx = await report(dir)
      expect((await apply(dir, docx, [{ op: 'updateToc' }])).code).toBe(1)
      const r = await apply(dir, docx, [
        { op: 'insertToc', afterBlockIndex: 1 },
        { op: 'insertContent', html: '<h2>Three</h2>' },
        { op: 'updateToc' },
      ])
      expect(r.code, r.stdout).toBe(0)
      // the TOC after block 1: Report, One, Two, and now Three; the numbers are Word's
      expect((await blockTexts(docx)).slice(2, 6)).toEqual(['Report', 'One', 'Two', 'Three'])
      expect(documentXml(docx)).toMatch(/w:fldCharType="begin" w:dirty="true"/)
    },
    T,
  )

  it(
    'marks index entries and inserts the sorted index',
    async () => {
      const dir = tempDir()
      const docx = await report(dir)
      const r = await apply(dir, docx, [
        { op: 'markIndexEntry', term: 'tides', blockIndex: 1, afterText: 'Tidal' },
        { op: 'markIndexEntry', term: 'output', blockIndex: 3 },
        { op: 'insertIndex' },
      ])
      expect(r.code, r.stdout).toBe(0)
      expect((await blockTexts(docx)).slice(-2)).toEqual(['output', 'tides'])
      const xml = documentXml(docx)
      expect(xml).toMatch(/XE "tides"/)
      expect(xml).toMatch(/INDEX/)
    },
    T,
  )

  it(
    'lists the References ops in the docs guide',
    async () => {
      const r = await run(['guide', 'docs', 'references'])
      expect(r.code).toBe(0)
      for (const op of [
        'updateToc',
        'addSource',
        'insertCitation',
        'insertBibliography',
        'markIndexEntry',
        'insertIndex',
      ])
        expect(r.stdout).toContain(op)
      expect(r.stdout).not.toMatch(/\b(list_sources|add_source|insert_citation)\b/)
    },
    T,
  )
})
