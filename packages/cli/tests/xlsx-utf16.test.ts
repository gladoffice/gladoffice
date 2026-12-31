// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, A workbook part in UTF-16
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, part } from './xlsx-helpers'

it('a workbook whose workbook part is UTF-16 is read, edited in place and read again', async () => {
  const path = await book(tempDir(), [
    ['Item', 'Price'],
    ['Tea', 3],
  ])
  const zip = await JSZip.loadAsync(readFileSync(path))
  const xml = await zip.file('xl/workbook.xml')!.async('string')
  const big = Buffer.from(
    xml.replace(/encoding="[^"]*"/, 'encoding="UTF-16BE"'),
    'utf16le',
  ).swap16()
  zip.file('xl/workbook.xml', big)
  const stored = await zip.generateAsync({ type: 'nodebuffer' })
  writeFileSync(path, stored)

  const read = await run(['sheet', 'read', path, '--json'])
  expect(read.code, read.stderr).toBe(0)
  expect(read.stdout).toContain('Tea')
  // a read leaves the file as it was
  expect(readFileSync(path).equals(stored)).toBe(true)

  const ops = join(tempDir(), 'ops.json')
  writeFileSync(ops, JSON.stringify([{ op: 'setCell', sheet: 'table', address: 'B2', value: 4 }]))
  const edit = await run(['sheet', 'apply', path, '--ops', ops])
  expect(edit.code, edit.stderr).toBe(0)
  expect(await part(path, 'xl/workbook.xml')).toContain('<sheet ')
  expect((await run(['sheet', 'read', path, '--json'])).stdout).toMatch(/\b4\b/)
})
