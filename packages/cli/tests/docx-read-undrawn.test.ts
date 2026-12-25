// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, Docs block ids, Read: a command that only reads draws no page.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { ensureDom } from '../src/dom'
import { run, tempDir } from './helpers'

it('docs read, docs check and convert to text draw none of the paragraphs', async () => {
  const dir = tempDir()
  const [md, docx, txt] = ['a.md', 'a.docx', 'a.txt'].map((name) => join(dir, name)) as [
    string,
    string,
    string,
  ]
  const rows = Array.from({ length: 60 }, (_, i) => `| item ${i} | ${i * 5} |`)
  writeFileSync(md, ['# Stock', '', '| Name | Count |', '| --- | --- |', ...rows, ''].join('\n'))
  expect((await run(['convert', md, '--to', 'docx', '--out', docx])).code).toBe(0)
  await ensureDom()
  const drawn = vi.spyOn(document, 'createElement')
  const read = await run(['docs', 'read', docx, '--json'])
  const { items } = read.json().detail
  expect(items[1].table.rows).toBe(61)
  // docs apply counts the paragraph the editor puts below a last table
  expect(items.slice(2)).toEqual([expect.objectContaining({ index: 2, type: 'paragraph' })])
  expect((await run(['docs', 'check', docx, '--json'])).code).toBe(0)
  expect((await run(['convert', docx, '--to', 'txt', '--out', txt])).code).toBe(0)
  expect(drawn.mock.calls.filter(([tag]) => tag === 'p' || tag === 'td')).toEqual([])
})
