// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, A new PivotTable: a pivot over a table reads the table.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const CACHE = 'xl/pivotCache/pivotCacheDefinition1.xml'
async function apply(path: string, ops: unknown[]) {
  const file = join(path, '..', 'ops.json')
  writeFileSync(file, JSON.stringify(ops))
  const done = await run(['sheet', 'apply', path, '--ops', file, '--json'])
  expect(done.code, done.stdout + done.stderr).toBe(0)
}
const source = (path: string, n = 1) =>
  /<worksheetSource\b[^>]*>/.exec(
    strFromU8(unzipSync(readFileSync(path))[CACHE.replace('1', String(n))]!),
  )?.[0]
const pivot = (sourceRange: string, targetCell: string) => ({
  op: 'addPivot',
  sourceRange,
  targetCell,
  rowFields: 'region',
  values: [{ field: 'q1', agg: 'sum' }],
})

/** Table Sales over A1:B4 of its first sheet. */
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
  await apply(out, [{ op: 'addTable', range: 'A1:B4', name: 'Sales' }])
  return out
}

it('a pivot over a table names it, and one over a part of it does not', async () => {
  const out = await book()
  await apply(out, [pivot('A1:B4', 'F1'), pivot('A1:B3', 'J1')])
  expect(source(out)).toBe('<worksheetSource name="Sales"/>')
  expect(source(out, 2)).toBe('<worksheetSource ref="A1:B3" sheet="sales"/>')
})

it('addTableRow lengthens the source of a file’s pivot', async () => {
  const out = await book()
  // below the table: the new row is one of the whole sheet, and none goes into a PivotTable
  await apply(out, [pivot('A1:B4', 'F7')])
  const files = unzipSync(readFileSync(out))
  const area = '<worksheetSource ref="A1:B4" sheet="sales"/>'
  const cache = strFromU8(files[CACHE]!).replace(/<worksheetSource\b[^>]*>/, area)
  writeFileSync(out, zipSync({ ...files, [CACHE]: strToU8(cache) }))
  await apply(out, [{ op: 'setCell', address: 'D9', value: 'note' }])
  expect(source(out)).toBe(area)
  await apply(out, [
    { op: 'addTableRow', tableName: 'Sales' },
    { op: 'setRange', start: 'A5', values: [['East', 7]] },
  ])
  expect(source(out)).toBe('<worksheetSource name="Sales"/>')
})
