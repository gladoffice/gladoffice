// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part E: `sheet check` lists what the Sheets editor's Check
// Accessibility finds, and `setAltText` settles it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg=='

interface Issue {
  code: string
  accessibility?: true
  path: string
  ids?: string[]
}

it('sheet check lists pictures, charts and sheet names, and setAltText settles them', async () => {
  const dir = tempDir()
  const [data, book, ops] = ['sales.json', 'sales.xlsx', 'ops.json'].map((f) => join(dir, f))
  writeFileSync(join(dir, 'lake.png'), Buffer.from(PNG, 'base64'))
  writeFileSync(
    data!,
    JSON.stringify([
      ['region', 'q1'],
      ['North', 120],
      ['South', 80],
    ]),
  )
  const ok = async (...args: string[]) => {
    const res = await run([...args, '--json'])
    expect(res.code, res.stdout + res.stderr).toBe(0)
    return res.json().detail
  }
  const apply = (list: unknown[]) => {
    writeFileSync(ops!, JSON.stringify(list))
    return ok('sheet', 'apply', book!, '--ops', ops!)
  }
  const issues = async (): Promise<Issue[]> =>
    ((await ok('sheet', 'check', book!)).issues as Issue[]).filter((i) => i.accessibility)
  await ok('create', '--type', 'xlsx', '--from', data!, '--out', book!)
  await apply([{ op: 'addSheet', name: 'Sheet2' }])
  await apply([
    { op: 'addChart', chartType: 'column', dataRange: 'A1:B3', title: 'Sales' },
    { op: 'addImage', path: join(dir, 'lake.png'), anchorCell: 'E20' },
  ])
  const found = await issues()
  expect(found.map((i) => i.code).sort()).toEqual([
    'missing_alt_text',
    'missing_alt_text',
    'sheet_name',
  ])
  const [first, second] = found.filter((i) => i.ids).map((i) => i.ids![0])
  await apply([
    { op: 'setAltText', visualId: first, text: 'Sales by "region"' },
    { op: 'setAltText', visualId: second, decorative: true },
  ])
  expect((await issues()).map((i) => i.code)).toEqual(['sheet_name'])
  const drawing = strFromU8(unzipSync(readFileSync(book!))['xl/drawings/drawing1.xml']!)
  expect(drawing).toContain('descr="Sales by &quot;region&quot;"')
  expect(drawing).toContain('adec:decorative')
  // a text ends the decorative mark
  await apply([{ op: 'setAltText', visualId: second, text: 'A lake' }])
  expect(strFromU8(unzipSync(readFileSync(book!))['xl/drawings/drawing1.xml']!)).not.toContain(
    'adec:decorative',
  )
  const both = [{ op: 'setAltText', visualId: second, text: 'A lake', decorative: true }]
  writeFileSync(ops!, JSON.stringify(both))
  const refused = await run(['sheet', 'apply', book!, '--ops', ops!, '--json'])
  expect(refused.code).not.toBe(0)
  expect(refused.json().message).toMatch(/not both/)
})
