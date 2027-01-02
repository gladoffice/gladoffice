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

it('docs apply insertSmartArt fits the diagram in the text column of a narrower page', async () => {
  const dir = tempDir()
  const [md, docx, ops] = ['a.md', 'a.docx', 'ops.json'].map((name) => join(dir, name))
  writeFileSync(md!, 'Body.\n')
  expect((await run(['create', '--type', 'docx', '--from', md!, '--out', docx!])).code).toBe(0)
  writeFileSync(
    ops!,
    JSON.stringify([
      { op: 'setPageSetup', paper: 'A5', margins: { left: '1in', right: '1in' } },
      { op: 'insertSmartArt', layout: 'basic-process', items: [{ text: 'Plan' }] },
    ]),
  )
  const r = await run(['docs', 'apply', docx!, '--ops', ops!, '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const parsed = await parseDocx(new Uint8Array(readFileSync(docx!)))
  const display = parsed.blocks.find((b) => b.diagramDisplay)!.diagramDisplay!
  // A5 is 148 mm wide, 97.2 mm between margins of 1 in
  expect(display.widthPx).toBe(367)
  expect(display.heightPx).toBe(212)
})

it('docs apply setDesign gives a flowchart of the file the new theme’s colours', async () => {
  const dir = tempDir()
  const docx = join(dir, 'a.docx')
  const md = join(dir, 'a.md')
  writeFileSync(md, 'Body.\n')
  expect((await run(['create', '--type', 'docx', '--from', md, '--out', docx])).code).toBe(0)
  const ops = join(dir, 'ops.json')
  const fills = async (op: object) => {
    writeFileSync(ops, JSON.stringify([op]))
    const r = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const parsed = await parseDocx(new Uint8Array(readFileSync(docx)))
    const display = parsed.blocks.find((b) => b.diagramDisplay)!.diagramDisplay!
    return display.shapes.map((s) => s.fillHex)
  }
  const flow = { op: 'insertSmartArt', layout: 'flowchart-down', outline: '(Start)\n(End)' }
  expect(await fills(flow)).not.toContain('90C226')
  expect(await fills({ op: 'setDesign', theme: 'Facet' })).toContain('90C226')
})
