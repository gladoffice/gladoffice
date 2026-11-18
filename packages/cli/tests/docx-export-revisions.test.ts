// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

describe('docx to Markdown and HTML with tracked changes', () => {
  it('exports a tracked change in a table cell as the accepted text, never both texts', async () => {
    const dir = tempDir()
    const md = join(dir, 'a.md')
    writeFileSync(md, '# Sales\n\nRevenue was 2,000.\n\n| Region | Q3 |\n|---|---|\n| North | 1,450 |\n')
    const docx = join(dir, 'a.docx')
    expect((await run(['create', '--type', 'docx', '--from', md, '--out', docx])).code).toBe(0)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'findReplace', find: '1,450', replace: '1,470', target: { nodeType: 'table' } },
        { op: 'findReplace', find: '2,000', replace: '2,100' },
      ]),
    )
    const tracked = await run(['docs', 'apply', docx, '--ops', ops, '--track', '--author', 'R'])
    expect(tracked.code).toBe(0)
    for (const to of ['md', 'html']) {
      const out = join(dir, `out.${to}`)
      expect((await run(['convert', docx, '--to', to, '--out', out])).code).toBe(0)
      const text = readFileSync(out, 'utf-8')
      expect(text).toContain('1,470')
      expect(text).not.toContain('1,450')
      expect(text).toContain('2,100')
      expect(text).not.toContain('2,000')
    }
  })
})
