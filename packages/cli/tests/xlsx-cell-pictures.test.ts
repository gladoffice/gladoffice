// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Drawings in cells: an op that moves values only is refused over
// a cell that shows a picture.
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { afterEach, expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, part } from './xlsx-helpers'

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))

it.each([
  { op: 'sortRange', range: 'A2:B4', byColumn: 'B', order: 'asc' },
  { op: 'removeDuplicates', range: 'A2:B4' },
  { op: 'moveRange', source: 'A2:B4', target: 'D1' },
  { op: 'copyRange', source: 'A2:B4', target: 'D1' },
])('$op is refused over a picture in a cell, also below an inserted row', async (op) => {
  const dir = tempDir()
  dirs.push(dir)
  const path = await book(dir, [
    ['a', 3],
    ['b', 2],
    ['c', 1],
  ])
  const sheet = 'xl/worksheets/sheet1.xml'
  const zip = await JSZip.loadAsync(readFileSync(path))
  const picture = '<c r="A3" t="e" vm="1"><v>#VALUE!</v></c>'
  const xml = (await part(path, sheet)).replace(/<c r="A3"[^>]*>.*?<\/c>/, picture)
  expect(xml).toContain(picture)
  zip.file(sheet, xml)
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
  const file = join(dir, 'ops.json')
  writeFileSync(file, JSON.stringify([{ op: 'insertRows', row: 1, count: 1 }, op]))
  const refused = await run(['sheet', 'apply', path, '--ops', file, '--json'])
  expect(refused.code).not.toBe(0)
  expect(refused.stdout + refused.stderr).toContain('A4 holds a picture')
  expect(await part(path, sheet)).toBe(xml)
  // a formula's #SPILL! has a number too, but its cell makes it again
  const error = picture.replace('<v>', '<f>LEN(B3)</f><v>')
  zip.file(sheet, xml.replace(picture, error))
  writeFileSync(file, JSON.stringify([op]))
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
  const done = await run(['sheet', 'apply', path, '--ops', file, '--json'])
  expect(done.code, done.stdout + done.stderr).toBe(0)
  expect(await part(path, sheet)).toContain('<f>LEN(')
})
