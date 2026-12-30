// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { checkDocument } from '../src/formats/docx-check'
import { closeDocument, openDocument } from '../src/formats/docx'
import { run, tempDir } from './helpers'

const chart = (afterBlockIndex: number) => ({
  op: 'insert_chart',
  kind: 'bar',
  title: 'Revenue',
  categories: ['North', 'South'],
  series: [{ name: 'Q3', values: [1, 2] }],
  afterBlockIndex,
})

/** blocks: 0 Report, 1 intro, 2 One, 3 one, 4 Two, 5 two, 6 Three, 7 three */
async function report(dir: string): Promise<string> {
  const md = join(dir, 'r.md')
  writeFileSync(md, '# Report\n\nIntro.\n\n## One\n\none\n\n## Two\n\ntwo\n\n## Three\n\nthree\n')
  const docx = join(dir, 'r.docx')
  expect((await run(['create', '--type', 'docx', '--from', md, '--out', docx])).code).toBe(0)
  return docx
}

function opsFile(dir: string, ops: unknown[]): string {
  const path = join(dir, 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return path
}

it('afterText finds the text of one cell, not of two side by side', async () => {
  const dir = tempDir()
  const md = join(dir, 't.md')
  writeFileSync(md, '| a | b |\n| --- | --- |\n| 3 | 0 |\n| 7 | 30 |\n')
  const docx = join(dir, 't.docx')
  expect((await run(['convert', md, '--to', 'docx', '--out', docx])).code).toBe(0)
  const ops = opsFile(dir, [{ op: 'insertFootnote', blockIndex: 0, afterText: '30', text: 'Why.' }])
  const r = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
  expect(r.code, r.stdout).toBe(0)
  const xml = strFromU8(unzipSync(readFileSync(docx))['word/document.xml']!)
  const cells = xml.split('</w:tc>').map((cell) => cell.includes('<w:footnoteReference'))
  expect(cells.indexOf(true)).toBe(5)
})

describe('docs apply and fields that span blocks', () => {
  it('refuses an insert that would land inside a table of contents field', async () => {
    const dir = tempDir()
    const docx = await report(dir)
    // the TOC after block 1 is blocks 2-5 (four headings); index 3 is inside it
    const r = await run([
      'docs',
      'apply',
      docx,
      '--ops',
      opsFile(dir, [{ op: 'insertToc', afterBlockIndex: 1 }, chart(3)]),
      '--json',
    ])
    expect(r.code).toBe(1)
    const json = r.json()
    expect(json.detail.failures[0].index).toBe(1)
    expect(json.message).toMatch(/inside the TOC field \(blocks 2-5\)/)
    expect(json.message).toMatch(/after block 1 or after block 5/)
  })

  it('reports how an op moved the block indexes the later ops see', async () => {
    const dir = tempDir()
    const docx = await report(dir)
    const r = await run([
      'docs',
      'apply',
      docx,
      '--ops',
      opsFile(dir, [{ op: 'insertToc', afterBlockIndex: 1 }, chart(5)]),
      '--json',
    ])
    expect(r.code).toBe(0)
    const [toc, inserted] = r.json().detail.results as { output: string }[]
    expect(toc!.output).toContain(
      'blocks 8 → 12: 4 added at block 2; later ops see block 2 and after moved by +4',
    )
    expect(inserted!.output).toContain('13')
    const read = await run(['docs', 'read', docx, '--json'])
    expect(JSON.stringify(read.json())).toContain('Revenue')
  })

  it('docs check flags a block inside a field', async () => {
    const dir = tempDir()
    const docx = await report(dir)
    const toc = opsFile(dir, [{ op: 'insertToc', afterBlockIndex: 1 }])
    expect((await run(['docs', 'apply', docx, '--ops', toc])).code).toBe(0)
    const doc = await openDocument(readFileSync(docx))
    try {
      // a paragraph between the TOC's first and last line, as an older batch could leave it
      const { state } = doc.editor
      let pos = 0
      for (let i = 0; i < 3; i++) pos += state.doc.child(i).nodeSize
      const para = state.schema.nodes.docParagraph!.create(null, state.schema.text('Stray'))
      doc.editor.view.dispatch(state.tr.insert(pos, para))
      const issues = checkDocument(doc).filter((i) => i.code === 'content_inside_field')
      expect(issues).toEqual([expect.objectContaining({ level: 'error', blockIndex: 3 })])
      expect(issues[0]!.message).toMatch(/inside the TOC field \(blocks 2-6\)/)
    } finally {
      closeDocument(doc)
    }
  })
})
