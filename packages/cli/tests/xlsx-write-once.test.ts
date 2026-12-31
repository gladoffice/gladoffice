// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Conversions: the CLI builds the whole output, the
// removal of formula values included, in memory and writes the destination once, so an
// interrupted command leaves the old file or the new one; this holds for every command that
// writes a workbook, not only for writeWorkbook.
import { readFileSync, writeFileSync } from 'node:fs'
import { readCentralDirectory } from '@gladoffice/zip-gate'
import JSZip from 'jszip'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import * as limits from '../src/limits'
import { run, tempDir } from './helpers'
import { book, cells, part } from './xlsx-helpers'

const writes = vi.hoisted(() => [] as string[])
vi.mock('../src/fs', async (original) => {
  const fs = await original<typeof import('../src/fs')>()
  return {
    ...fs,
    writeChecked: async (...args: Parameters<typeof fs.writeChecked>) => {
      writes.push(args[0])
      return fs.writeChecked(...args)
    },
    writeOutput: (...args: Parameters<typeof fs.writeOutput>) => {
      writes.push(args[0])
      return fs.writeOutput(...args)
    },
  }
})

const writesTo = (path: string) => writes.filter((written) => written === path).length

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
  expect(writesTo(out)).toBe(1)
  expect((await cells(out, 'xl/worksheets/sheet1.xml')).get('B1')).toEqual({
    formula: 'A1*2',
    value: null,
  })
})

it('sheet apply with a cell and document properties writes the destination once', async () => {
  const file = await book(tempDir(), [[2, '=A1*2']])
  const ops = join(tempDir(), 'ops.json')
  writeFileSync(
    ops,
    JSON.stringify([
      { op: 'setCell', sheet: 'table', address: 'A1', value: 3 },
      { op: 'setDocumentInfo', title: 'Plan' },
    ]),
  )
  writes.length = 0
  const result = await run(['sheet', 'apply', file, '--ops', ops, '--json'])
  expect(result.code, result.stdout).toBe(0)
  expect(writesTo(file)).toBe(1)
  expect(await part(file, 'docProps/core.xml')).toContain('Plan')
  expect((await cells(file, 'xl/worksheets/sheet1.xml')).get('A1')).toEqual({ value: 3 })
})

it('create --header writes the destination once', async () => {
  const dir = tempDir()
  const table = join(dir, 'table.json')
  writeFileSync(
    table,
    JSON.stringify([
      ['item', 'qty'],
      ['Apple', 3],
    ]),
  )
  const out = join(dir, 'made.xlsx')
  writes.length = 0
  const result = await run(['create', '--type', 'xlsx', '--from', table, '--out', out, '--header'])
  expect(result.code, result.stdout + result.stderr).toBe(0)
  expect(writesTo(out)).toBe(1)
})

it("a write keeps an untouched part's stored bytes", async () => {
  const dir = tempDir()
  const file = await book(dir, [[2, '=A1*2']])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const name = 'xl/theme/theme1.xml'
  zip.file(name, '<theme/>', { compression: 'STORE', date: new Date(2001, 2, 4) })
  writeFileSync(
    file,
    await zip.generateAsync({ type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE' }),
  )
  const stored = () => {
    const bytes = readFileSync(file)
    const entry = readCentralDirectory(bytes).find((e) => e.name === name)!
    return {
      data: bytes.subarray(entry.dataStart, entry.dataStart + entry.csize),
      time: entry.header.slice(12, 16),
    }
  }
  const before = stored()
  const ops = join(dir, 'ops.json')
  writeFileSync(ops, JSON.stringify([{ op: 'setCell', address: 'A1', value: 7 }]))
  const result = await run(['sheet', 'apply', file, '--ops', ops])
  expect(result.code, result.stdout + result.stderr).toBe(0)
  expect((await cells(file, 'xl/worksheets/sheet1.xml')).get('A1')).toEqual({ value: 7 })
  expect(stored()).toEqual(before)
})

it('a write inflates each part at most once', async () => {
  const file = await book(tempDir(), [[2, '=A1*2']])
  const source = readFileSync(file)
  const { writeWorkbook } = await import('../src/formats/xlsx-write')
  const reads = vi.spyOn(limits, 'readPartBytes')
  try {
    await writeWorkbook(
      source,
      [{ sheetName: 'table', row: 0, column: 0, writeValue: true, cell: { value: 3 } }],
      file,
    )
    const parts = reads.mock.calls
      .filter(([bytes]) => bytes === source)
      .map(([, entry]) => entry.name)
    expect(parts).toContain('xl/worksheets/sheet1.xml')
    expect(new Set(parts).size).toBe(parts.length)
  } finally {
    reads.mockRestore()
  }
})
