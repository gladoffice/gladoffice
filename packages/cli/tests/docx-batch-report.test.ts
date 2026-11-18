// SPDX-License-Identifier: Apache-2.0
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

async function document(dir: string): Promise<string> {
  const md = join(dir, 'a.md')
  writeFileSync(md, '# Title\n\nBody.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nMore.\n')
  const docx = join(dir, 'a.docx')
  expect((await run(['create', '--type', 'docx', '--from', md, '--out', docx])).code).toBe(0)
  return docx
}

function opsFile(dir: string, ops: unknown[]): string {
  const path = join(dir, 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return path
}

describe('docs apply reports what each op did', () => {
  it('an op that changes nothing is a warning with its index, not an applied op', async () => {
    const dir = tempDir()
    const docx = await document(dir)
    // a table of contents is protected blocks: nothing a paragraph format can change
    const toc = opsFile(dir, [{ op: 'insertToc', afterBlockIndex: -1 }])
    expect((await run(['docs', 'apply', docx, '--ops', toc])).code).toBe(0)
    const ops = opsFile(dir, [
      { op: 'setFont', target: { blockIndexes: [2] }, bold: true },
      { op: 'setParagraphFormat', target: { blockIndexes: [0] }, pageBreakBefore: true },
    ])
    const r = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    expect(r.code).toBe(0)
    const json = r.json()
    expect(json.detail.batch).toEqual({ total: 2, applied: 1, failed: 0, skipped: 0, noop: 1 })
    expect(json.summary).toContain('applied 1 of 2 ops')
    expect(json.summary).toContain('1 changed nothing')
    expect(json.detail.results.map((x: { index: number }) => x.index)).toEqual([0])
    expect(json.warnings).toEqual([
      expect.objectContaining({ code: 'op_no_change', message: expect.stringMatching(/^op 1 \(setParagraphFormat\): /) }),
    ])
    expect(JSON.stringify(json)).not.toContain('the document was not changed')
  })

  it('names the batch index in each output, never "op #0"', async () => {
    const dir = tempDir()
    const docx = await document(dir)
    const ops = opsFile(dir, [
      { op: 'setFont', target: { blockIndexes: [1] }, bold: true },
      { op: 'setFont', target: { blockIndexes: [0] }, italic: true },
    ])
    const r = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    expect(r.code).toBe(0)
    const outputs = r.json().detail.results.map((x: { output: string }) => x.output).join('\n')
    expect(outputs).toContain('op #1 setFont')
    expect(outputs).not.toContain('op #0 setFont changed blocks 0')
  })

  it('names docs read, not the app-only get_document_context, after insert_content', async () => {
    const dir = tempDir()
    const docx = await document(dir)
    const ops = opsFile(dir, [
      { op: 'insert_content', afterBlockIndex: 0, html: '<p>New.</p>' },
      { op: 'replace_blocks', startBlockIndex: 0, endBlockIndex: 0, html: '<h1>Renamed</h1>' },
    ])
    const r = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    expect(r.code).toBe(0)
    const text = JSON.stringify(r.json())
    expect(text).not.toContain('get_document_context')
    expect(text).toContain('`gladoffice docs read`')
  })
})
