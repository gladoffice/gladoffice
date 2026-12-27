// SPDX-License-Identifier: Apache-2.0
// List definitions, tab stops and row heights through `docs apply` (docs/spec/docs-shared-agent.md,
// List numbering): the command line keeps its own pending numbering and its save writes it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { parseDocx } from '@gladoffice/docx-engine'
import { run, tempDir } from './helpers'

/** a heading, three paragraphs (blocks 1-3) and a two-row table (block 4) */
async function created(): Promise<string> {
  const dir = tempDir()
  const md = join(dir, 'in.md')
  writeFileSync(md, '# Title\n\nFirst\n\nSecond\n\nThird\n\n| A | B |\n| - | - |\n| 1 | 2 |\n')
  const out = join(dir, 'doc.docx')
  expect((await run(['create', '--type', 'docx', '--from', md, '--out', out])).code).toBe(0)
  return out
}

async function apply(doc: string, ops: unknown[]): Promise<void> {
  const opsFile = join(tempDir(), 'ops.json')
  writeFileSync(opsFile, JSON.stringify(ops))
  const r = await run(['docs', 'apply', doc, '--ops', opsFile, '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
}

it('docs apply writes defineList, setNumberingValue and editListLevel into numbering.xml', async () => {
  const doc = await created()
  await apply(doc, [
    { op: 'defineList', target: { blockIndexes: [1, 2, 3] }, levels: [{ format: 'upperRoman' }] },
    { op: 'setNumberingValue', target: { blockIndexes: [3] }, mode: 'restart', value: 5 },
    { op: 'editListLevel', target: { blockIndexes: [1] }, text: '%1)' },
  ])
  const parsed = await parseDocx(new Uint8Array(readFileSync(doc)))
  const lists = parsed.blocks.filter((b) => b.list).map((b) => b.list!.numId)
  expect(lists).toHaveLength(3)
  const [made, , restarted] = lists
  expect(lists[1]).toBe(made)
  expect(restarted).not.toBe(made)
  const def = parsed.numbering.get(made)!
  expect(def.levels[0]).toMatchObject({ numFmt: 'upperRoman', lvlText: '%1)' })
  const restart = parsed.numbering.get(restarted)!
  expect(restart.abstractNumId).toBe(def.abstractNumId)
  expect(restart.startOverrides).toEqual({ 0: 5 })
})

it('docs apply writes tab stops and row heights', async () => {
  const doc = await created()
  await apply(doc, [
    {
      op: 'setTabStops',
      target: { blockIndexes: [1] },
      set: [{ position: '8cm', alignment: 'right', leader: 'dot' }],
    },
    { op: 'setTableRowHeight', target: { nodeType: 'table' }, height: '1cm', rule: 'exact' },
  ])
  const zip = await JSZip.loadAsync(readFileSync(doc))
  const xml = await zip.file('word/document.xml')!.async('string')
  expect(xml).toMatch(/<w:tabs><w:tab w:val="right" w:pos="4535" w:leader="dot"\/><\/w:tabs>/)
  expect(xml.match(/<w:trHeight w:val="567" w:hRule="exact"\/>/g)).toHaveLength(2)
})

it('a Markdown list keeps the number it starts at in Word', async () => {
  const dir = tempDir()
  const input = join(dir, 'steps.md')
  const doc = join(dir, 'steps.docx')
  writeFileSync(input, '4. Sign\n5. Pay\n\nThen\n\n8. Ship\n')
  expect((await run(['create', '--type', 'docx', '--from', input, '--out', doc])).code).toBe(0)
  const zip = await JSZip.loadAsync(readFileSync(doc))
  const xml = await zip.file('word/numbering.xml')!.async('string')
  for (const n of [4, 8]) expect(xml).toContain(`<w:startOverride w:val="${n}"/>`)
})
