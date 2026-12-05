// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Conversions: the CLI builds the whole output, the
// removal of formula values included, in memory and writes the destination once, so an
// interrupted apply leaves the old file or the new one.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { tempDir } from './helpers'
import { book, cells } from './xlsx-helpers'

const writes = vi.hoisted(() => [] as string[])
vi.mock('../src/fs', async (original) => {
  const fs = await original<typeof import('../src/fs')>()
  return {
    ...fs,
    writeChecked: async (...args: Parameters<typeof fs.writeChecked>) => {
      writes.push(args[0])
      return fs.writeChecked(...args)
    },
  }
})

it('an apply writes the destination once', async () => {
  const file = await book(tempDir(), [[2, '=A1*2']])
  const { writeWorkbook } = await import('../src/formats/xlsx-write')
  const out = join(tempDir(), 'out.xlsx')
  writes.length = 0
  await writeWorkbook(
    readFileSync(file),
    [{ sheetName: 'table', row: 0, column: 0, writeValue: true, cell: { value: 3 } }],
    out,
  )
  expect(writes.filter((path) => path === out)).toHaveLength(1)
  expect((await cells(out, 'xl/worksheets/sheet1.xml')).get('B1')).toEqual({
    formula: 'A1*2',
    value: null,
  })
})
