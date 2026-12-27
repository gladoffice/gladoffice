// SPDX-License-Identifier: Apache-2.0
// List definitions, tab stops and row heights through `docs apply` (docs/spec/docs-shared-agent.md,
// List numbering): the command line keeps its own pending numbering and its save writes it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { computeListMarkerInfos, parseDocx } from '@gladoffice/docx-engine'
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

it('docs apply and create keep the start and the item values of an HTML list', async () => {
  const numbers = async (doc: string) => {
    const { blocks, numbering } = await parseDocx(new Uint8Array(readFileSync(doc)))
    const items = blocks.flatMap(({ list }) => (list ? [list] : []))
    return computeListMarkerInfos(items, numbering).map((marker) => marker?.value)
  }
  const html = '<ol start="5"><li>Five</li><li>Six</li><li value="9">Nine</li></ol>'
  const doc = await created()
  await apply(doc, [
    { op: 'insertContent', afterBlockIndex: 3, html },
    {
      op: 'replaceBlocks',
      startBlockIndex: 5,
      endBlockIndex: 5,
      html: '<ol start="6"><li>A</li><li>B</li></ol>',
    },
  ])
  expect(await numbers(doc)).toEqual([5, 6, 7, 9])
  await apply(doc, [
    {
      op: 'replaceBlocks',
      startBlockIndex: 5,
      endBlockIndex: 6,
      html: '<ol start="6"><li>Joined</li></ol>',
    },
  ])
  expect(await numbers(doc)).toEqual([5, 6, 9])
  const page = join(tempDir(), 'in.html')
  writeFileSync(page, html)
  const out = join(tempDir(), 'page.docx')
  expect((await run(['create', '--type', 'docx', '--from', page, '--out', out])).code).toBe(0)
  expect(await numbers(out)).toEqual([5, 6, 9])
})
