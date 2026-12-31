// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, A workbook part in UTF-16
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { decryptDocx } from '@gladoffice/docs-core/docx-crypto'
import { ensureDom } from '../src/dom'
import { run, tempDir } from './helpers'
import { book, part } from './xlsx-helpers'

// the password of docs-core's encrypted fixtures
const PASSWORD = 'GladOffice pässwörd 1'
const ENCRYPTED = new URL('../../docs-core/tests/fixtures/encrypted/agile.docx', import.meta.url)

/** a workbook whose workbook part is UTF-16, and its bytes */
async function utf16Book() {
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
  return { path, stored }
}

it('a workbook whose workbook part is UTF-16 is read, edited in place and read again', async () => {
  const { path, stored } = await utf16Book()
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

it('an encrypted one is read with its password', async () => {
  const { path, stored } = await utf16Book()
  await ensureDom()
  const locked = readFileSync(ENCRYPTED)
  const { encrypt } = await decryptDocx(new Uint8Array(locked), PASSWORD)
  writeFileSync(path, await encrypt(new Uint8Array(stored)))
  const read = await run(['sheet', 'read', path, '--password', PASSWORD, '--json'])
  expect(read.code, read.stderr).toBe(0)
  expect(read.stdout).toContain('Tea')
})
