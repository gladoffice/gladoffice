// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Dynamic-array marking on save: Excel shows one value of an
// ordinary formula, and all of one marked as a dynamic array.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, part } from './xlsx-helpers'

const FORMULAS: [formula: string, spills: boolean][] = [
  ['=A1:A3*2', true],
  ['=-$A$1:$A$3', true],
  ['=Items[Cost]', true],
  ['={1,2}+1', true],
  ['=ROUND(A1:A3/7,1)', true],
  ['=IF(A1:A3>1,"a:b","")', true],
  ['=A1*2', false],
  ['=SUM(A1:A3)*2', false],
  ['=ROUND(SUM(A1:A3),1)', false],
  ['=VLOOKUP(A1,A1:A3,1,FALSE)', false],
  ['=Items[[#This Row],[Cost]]*2', false],
  ['=Items[[#Totals],[Cost]]', false],
  ['=A:A*2', false],
  ['=A1&"B2:B5"', false],
]

it('a written formula that certainly fills more cells does so in the file, and no other', async () => {
  const dir = tempDir()
  const created = await book(dir, [[1], [2], [3], ...FORMULAS.map(([f]) => [null, f])])
  const applied = await book(tempDir(), [[1], [2], [3]])
  const ops = join(dir, 'ops.json')
  writeFileSync(
    ops,
    JSON.stringify(
      FORMULAS.map(([formula], n) => ({
        op: 'setCell',
        sheet: 'table',
        address: `B${n + 4}`,
        value: formula,
      })),
    ),
  )
  const result = await run(['sheet', 'apply', applied, '--ops', ops, '--json'])
  expect(result.code, result.stdout).toBe(0)
  for (const file of [created, applied]) {
    const xml = await part(file, 'xl/worksheets/sheet1.xml')
    const marked = FORMULAS.map(([f], n) => {
      const cell = new RegExp(`<c r="B${n + 4}"[^>]*><f[^>]*>`).exec(xml)?.[0]
      return [f, cell === `<c r="B${n + 4}" cm="1"><f t="array" ref="B${n + 4}">`]
    })
    expect(marked).toEqual(FORMULAS)
  }
})
