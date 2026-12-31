// SPDX-License-Identifier: Apache-2.0
// textToOutlines in the CLI (docs/spec/editors/design-formatting.md, Convert to outlines)
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

it('the CLI turns a text into shapes', async () => {
  const dir = tempDir()
  const file = join(dir, 'poster.glad')
  const made = await run(['design', 'create', '--blank', '1920x1080', '--out', file, '--json'])
  expect(made.code, made.stdout).toBe(0)
  const apply = async (ops: unknown[]) => {
    const list = join(dir, 'ops.json')
    writeFileSync(list, JSON.stringify(ops))
    return run(['design', 'apply', file, '--ops', list, '--json'])
  }
  const added = await apply([
    {
      op: 'addElement',
      page: 0,
      element: { type: 'text', id: 'title', text: 'Hill', x: 40, y: 40, width: 400, fontSize: 80 },
    },
  ])
  expect(added.code, added.stdout).toBe(0)
  const r = await apply([{ op: 'textToOutlines', id: 'title' }])
  expect(r.code, r.stdout).toBe(0)
  const read = (await run(['design', 'read', file, '--json'])).stdout
  expect(read).toMatch(/"id":\s*"title"/)
  expect(read).not.toContain('Hill')
})
