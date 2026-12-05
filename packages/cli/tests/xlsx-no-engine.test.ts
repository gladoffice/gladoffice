// SPDX-License-Identifier: Apache-2.0
// A write without the spreadsheet engine follows the same values rule: a value-changing batch
// leaves every formula without its stored result and asks Excel to recalculate on open
// (docs/spec/editors/spreadsheet.md, Formula results in the saved file).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { run, tempDir } from './helpers'
import { book, cells, part } from './xlsx-helpers'

vi.mock('../src/resources', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/resources')>()),
  xlsxWasmPath: () => null,
}))

it('a value-changing apply without the engine leaves formulas without values', async () => {
  const dir = tempDir()
  const file = await book(dir, [[1, '=A1+1']])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const workbook = await zip.file('xl/workbook.xml')!.async('string')
  zip.file(
    'xl/workbook.xml',
    workbook
      .replace(/<calcPr\b[^>]*\/>/, '')
      .replace('</sheets>', `</sheets><calcPr fullCalcOnLoad='0'/>`),
  )
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  const ops = join(dir, 'ops.json')
  writeFileSync(ops, JSON.stringify([{ op: 'setCell', sheet: 'table', address: 'A1', value: 5 }]))
  const result = await run(['sheet', 'apply', file, '--ops', ops, '--json'])
  expect(result.code, result.stdout).toBe(0)
  expect(result.json().detail.cached_values).toBe(false)
  expect(await part(file, 'xl/workbook.xml')).toMatch(/<calcPr\b[^>]*\bfullCalcOnLoad="1"/)
  expect((await cells(file, 'xl/worksheets/sheet1.xml')).get('B1')).toEqual({
    formula: 'A1+1',
    value: null,
  })
})
