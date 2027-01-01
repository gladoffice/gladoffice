// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-shared-agent.md, Text in tables: an inserted table fits the page and keeps its
// cells' alignment, and setFont and setParagraphFormat reach a table's cells.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const HTML =
  '<table><tr><th>Item</th><th align="right">Cost</th></tr>' +
  '<tr><td>Rent</td><td style="text-align: right">1,400</td></tr></table>'

/** a document with the table as block 2, and a way to run ops on it */
async function document() {
  const dir = tempDir()
  const md = join(dir, 'a.md')
  const out = join(dir, 'a.docx')
  writeFileSync(md, '# Costs\n\nThe flat.\n')
  expect((await run(['create', '--type', 'docx', '--from', md, '--out', out])).code).toBe(0)
  const apply = async (ops: unknown[]) => {
    const file = join(dir, 'ops.json')
    writeFileSync(file, JSON.stringify(ops))
    return run(['docs', 'apply', out, '--ops', file, '--json'])
  }
  const added = await apply([{ op: 'insertContent', afterBlockIndex: 1, html: HTML }])
  expect(added.code, added.stdout).toBe(0)
  const xml = () => strFromU8(unzipSync(readFileSync(out))['word/document.xml']!)
  const cells = () => xml().match(/<w:tc>[\s\S]*?<\/w:tc>/g)!
  return { apply, xml, cells }
}
const target = { nodeType: 'table' }
const jc = (cell: string) => /<w:jc w:val="(\w+)"/.exec(cell)?.[1]

it('an inserted table is as wide as the text and keeps the alignment of its cells', async () => {
  const { xml, cells } = await document()
  expect(xml()).toMatch(/<w:tblW (?=[^>]*w:w="5000")(?=[^>]*w:type="pct")/)
  expect(cells().map(jc)).toEqual([undefined, 'right', undefined, 'right'])
})

it('setFont and setParagraphFormat on a table reach the cells the target names', async () => {
  const { apply, cells } = await document()
  const done = await apply([
    {
      op: 'setFont',
      target: { ...target, cells: { row: 0, col: 0, colEnd: 1 } },
      color: '#AA0000',
    },
    {
      op: 'setParagraphFormat',
      target: { ...target, cells: { row: 0, col: 1, rowEnd: 1 } },
      align: 'center',
    },
  ])
  expect(done.code, done.stdout).toBe(0)
  expect(cells().map((cell) => cell.includes('AA0000'))).toEqual([true, true, false, false])
  expect(cells().map(jc)).toEqual([undefined, 'center', undefined, 'center'])
  // without cells, the whole table
  expect((await apply([{ op: 'setFont', target, fontSize: 9 }])).code).toBe(0)
  expect(cells().every((cell) => cell.includes('<w:sz w:val="18"/>'))).toBe(true)
})

it('a target field that does not exist, and cells no op takes, are refused', async () => {
  const { apply } = await document()
  const odd = await apply([{ op: 'setFont', target: { ...target, row: 0 }, bold: true }])
  expect(odd.code).toBe(1)
  expect(odd.stdout).toContain('unknown target field(s) row; allowed: nodeType')
  const cells = { row: 0, col: 0 }
  const fill = { op: 'setTableCellFormat', target: { ...target, cells }, fill: '#EEEEEE' }
  expect((await apply([fill])).stdout).toContain('the table ops take \\"range\\"')
  const far = { op: 'setFont', target: { ...target, cells: { row: 7, col: 0 } }, bold: true }
  expect((await apply([far])).stdout).toContain('row 7 out of range (0-1)')
})
