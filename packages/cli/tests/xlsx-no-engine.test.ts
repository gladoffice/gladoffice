// SPDX-License-Identifier: Apache-2.0
// A write without the spreadsheet engine caches no formula result, and the file still asks
// Excel to recalculate on open (docs/spec/editors/spreadsheet.md, Formula functions the
// headless engine adds: the CLI promises a recalculation only once the flag is set).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { run, tempDir } from './helpers'
import { book, part } from './xlsx-helpers'

vi.mock('../src/resources', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/resources')>()),
  xlsxWasmPath: () => null,
}))

it('a metadata-only apply without the engine still sets fullCalcOnLoad', async () => {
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
  writeFileSync(ops, JSON.stringify([{ op: 'setDocumentInfo', title: 'Plan' }]))
  const result = await run(['sheet', 'apply', file, '--ops', ops, '--json'])
  expect(result.code, result.stdout).toBe(0)
  expect(result.json().detail.cached_values).toBe(false)
  expect(await part(file, 'xl/workbook.xml')).toMatch(/<calcPr\b[^>]*\bfullCalcOnLoad="1"/)
})
