// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Tables that grow: sheet apply gives the file the editor gives.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

async function apply(path: string, ops: unknown[]) {
  const file = join(path, '..', 'ops.json')
  writeFileSync(file, JSON.stringify(ops))
  const done = await run(['sheet', 'apply', path, '--ops', file, '--json'])
  expect(done.code, done.stdout + done.stderr).toBe(0)
}
const part = (path: string, name: string) => strFromU8(unzipSync(readFileSync(path))[name]!)

async function book(): Promise<string> {
  const dir = tempDir()
  const table = join(dir, 'sales.json')
  writeFileSync(
    table,
    JSON.stringify([
      ['region', 'q1'],
      ['North', 120],
      ['South', 80],
      ['West', 200],
    ]),
  )
  const out = join(dir, 'sales.xlsx')
  expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
  return out
}

it('addTableRow at the end takes references to the whole column along: cells, names and charts', async () => {
  const out = await book()
  await apply(out, [
    { op: 'addTable', range: 'A1:B4', name: 'Sales' },
    { op: 'setCell', address: 'F1', value: '=SUM(B2:B4)' },
    { op: 'setCell', address: 'F2', value: '=SUM(B2:B3)' },
    { op: 'addDefinedName', name: 'Amounts', ref: 'sales!$B$2:$B$4' },
    { op: 'addChart', chartType: 'column', dataRange: 'A1:B4', anchorCell: 'H2' },
  ])
  await apply(out, [
    { op: 'setCell', address: 'F3', value: '=MAX(B1:B4)' },
    { op: 'addTableRow', tableName: 'Sales' },
    { op: 'addTableRow', tableName: 'Sales' },
    { op: 'setRange', start: 'A5', values: [['East', 7]] },
  ])
  const sheet = part(out, 'xl/worksheets/sheet1.xml')
  expect(sheet).toContain('<f>SUM(B2:B6)</f>')
  expect(sheet).toContain('<f>SUM(B2:B3)</f>')
  expect(sheet).toContain('<f>MAX(B1:B6)</f>')
  expect(part(out, 'xl/workbook.xml')).toContain('$B$2:$B$6<')
  expect(part(out, 'xl/charts/chart1.xml')).toContain('$B$2:$B$6<')
  expect(part(out, 'xl/tables/table1.xml')).toContain('ref="A1:B6"')
})

it('a block moved in from another sheet before the growth is read as part of the column', async () => {
  const out = await book()
  // a new table and a new sheet do not share a batch
  await apply(out, [{ op: 'addTable', range: 'A1:B4', name: 'Sales' }])
  await apply(out, [
    { op: 'addSheet', name: 'Other' },
    { op: 'setRange', sheet: 'Other', start: 'C2', values: [[1], [2], [3]] },
    { op: 'setCell', sheet: 'Other', address: 'F1', value: '=SUM(C2:C4)' },
  ])
  await apply(out, [
    // the sheet has a row op of its own first: the move still comes before the growth
    { op: 'insertRows', sheet: 'sales', row: 20, count: 1 },
    { op: 'moveRange', sourceSheet: 'Other', source: 'C2:C4', sheet: 'sales', target: 'B2' },
    { op: 'addTableRow', tableName: 'Sales' },
  ])
  expect(part(out, 'xl/worksheets/sheet2.xml')).toContain('<f>SUM(sales!B2:B5)</f>')
})

it('so does a table made in the same batch, and a row put in further up does not twice', async () => {
  const out = await book()
  await apply(out, [
    { op: 'setCell', address: 'F1', value: '=SUM(B2:B4)' },
    { op: 'addTable', range: 'A1:B4', name: 'Sales' },
    { op: 'addTableRow', tableName: 'Sales' },
    { op: 'addTableRow', tableName: 'Sales', row: 2 },
  ])
  expect(part(out, 'xl/worksheets/sheet1.xml')).toContain('<f>SUM(B2:B6)</f>')
})
