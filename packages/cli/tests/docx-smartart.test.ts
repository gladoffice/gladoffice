// SPDX-License-Identifier: Apache-2.0
// Docs SmartArt from the CLI (docs/spec/smartart.md, Editing in Docs): the in-app tools as content ops.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { parseDocx } from '@gladoffice/docx-engine'
import { run, tempDir } from './helpers'

it('docs apply insertSmartArt then editSmartArt saves Word SmartArt with the edited outline', async () => {
  const dir = tempDir()
  const md = join(dir, 'a.md')
  writeFileSync(md, '# Title\n\nBody.\n')
  const docx = join(dir, 'a.docx')
  expect((await run(['create', '--type', 'docx', '--from', md, '--out', docx])).code).toBe(0)
  const ops = join(dir, 'ops.json')
  writeFileSync(
    ops,
    JSON.stringify([
      { op: 'insertSmartArt', layout: 'basic-cycle', items: [{ text: 'Plan' }, { text: 'Do' }] },
      { op: 'editSmartArt', blockIndex: 2, ops: [{ op: 'add', after: 'n2', text: 'Check' }] },
    ]),
  )
  const r = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const parsed = await parseDocx(new Uint8Array(readFileSync(docx)))
  const outline = parsed.blocks.find((b) => b.diagramDisplay)?.diagramDisplay?.diagram
  expect(outline?.layout).toBe('basic-cycle')
  expect(outline?.nodes.map((n) => n.text)).toEqual(['Plan', 'Do', 'Check'])
  // reopened, it is a Word diagram: read still names the node ids editSmartArt takes
  const read = await run(['docs', 'read', docx])
  expect(read.stdout).toContain('n1: Plan; n2: Do; n3: Check')
})
