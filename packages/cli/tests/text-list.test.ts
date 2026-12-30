// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/code-text.md, Project folder
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

describe('gladoffice text list', () => {
  it('text list shows a folder like the editor', async () => {
    const root = tempDir()
    for (const dir of ['src', '.git', 'node_modules']) mkdirSync(join(root, dir))
    writeFileSync(join(root, 'b.md'), 'b')
    writeFileSync(join(root, 'a.ts'), 'aa')
    writeFileSync(join(root, 'src', 'main.ts'), 'main')
    const r = await run(['text', 'list', root, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail).toEqual({
      entries: [
        { name: 'src', path: 'src', kind: 'directory' },
        { name: 'a.ts', path: 'a.ts', kind: 'file', size: 2 },
        { name: 'b.md', path: 'b.md', kind: 'file', size: 1 },
      ],
      hidden: 0,
    })
    expect((await run(['text', 'list', root, '--path', 'src'])).stdout).toContain('src/main.ts')
    expect((await run(['text', 'list', root, '--path', '../x', '--json'])).code).not.toBe(0)
  })
})
