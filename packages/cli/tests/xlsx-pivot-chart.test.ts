// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, PivotCharts, in the CLI and MCP
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const dir = tempDir()
const book = join(dir, 'book.xlsx')
async function apply(ops: unknown[]) {
  const file = join(dir, 'ops.json')
  writeFileSync(file, JSON.stringify(ops))
  const done = await run(['sheet', 'apply', book, '--ops', file, '--json'])
  expect(done.code, done.stdout + done.stderr).toBe(0)
}
const zip = () => JSZip.loadAsync(readFileSync(book))
const chart = async (n: number) => (await zip()).file(`xl/charts/chart${n}.xml`)?.async('string')

it('a chart of a whole PivotTable is its PivotChart, and follows its sheet’s name', async () => {
  const table = join(dir, 'data.json')
  writeFileSync(
    table,
    JSON.stringify([
      ['Region', 'Amount'],
      ['East', 10],
      ['West', 20],
      ['East', 30],
    ]),
  )
  expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', book])).code).toBe(0)
  await apply([{ op: 'addSheet', name: 'Sum & up' }])
  await apply([
    {
      op: 'addPivot',
      sourceRange: 'data!A1:B4',
      targetSheet: 'Sum & up',
      targetCell: 'A3',
      rowFields: 'Region',
      values: [{ field: 'Amount', agg: 'sum' }],
      name: 'By Region',
    },
  ])
  await apply([
    { op: 'addChart', sheet: 'data', chartType: 'column', dataRange: 'A1:B4', anchorCell: 'E1' },
    { op: 'addChart', sheet: 'Sum & up', chartType: 'bar', dataRange: 'A3:B6', anchorCell: 'E1' },
  ])
  expect(await chart(1)).not.toContain('pivot')
  expect(await chart(2)).toContain('<c:name>[]Sum &amp; up!By Region</c:name>')

  await apply([{ op: 'renameSheet', sheet: 'Sum & up', name: 'Totals' }])
  expect(await chart(2)).toContain('<c:name>[]Totals!By Region</c:name>')

  // the PivotChart of another sheet's PivotTable, under a file name of long ago
  const files = await zip()
  const other = (await chart(1))!.replace(
    '<c:chart>',
    '<c:pivotSource><c:name>[Old.xlsx]Totals!By Region</c:name><c:fmtId val="0"/></c:pivotSource><c:chart>',
  )
  files.file('xl/charts/chart1.xml', other)
  writeFileSync(book, await files.generateAsync({ type: 'nodebuffer' }))
  await apply([{ op: 'setCell', sheet: 'data', address: 'D9', value: 'note' }])
  expect(await chart(1)).toBe(other)
})
