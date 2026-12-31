// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Part names in any letter case, in the CLI
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { beforeAll, describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

async function apply(path: string, ops: unknown[]) {
  const file = join(tempDir(), 'ops.json')
  writeFileSync(file, JSON.stringify(ops))
  return run(['sheet', 'apply', path, '--ops', file, '--json'])
}

/** the file with its entries under other names, their contents as they were */
async function renamed(path: string, name: (entry: string) => string) {
  const zip = await JSZip.loadAsync(readFileSync(path))
  const out = new JSZip()
  for (const [entry, file] of Object.entries(zip.files))
    if (!file.dir) out.file(name(entry), await file.async('nodebuffer'), { createFolders: false })
  const copy = join(tempDir(), 'book.xlsx')
  writeFileSync(copy, await out.generateAsync({ type: 'nodebuffer' }))
  return copy
}

const entries = async (path: string) =>
  Object.keys((await JSZip.loadAsync(readFileSync(path))).files).sort()

/** each part's file name in capitals: `xl/tables/TABLE1.XML` */
const capitals = (entry: string) =>
  /^xl\/(?:tables|drawings|charts|pivotTables|pivotCache|comments|worksheets)/.test(entry)
    ? entry.replace(/[^/]+$/, (name) => name.toUpperCase())
    : entry

/** a table with a filter, a note, a chart and a PivotTable */
let source: string
beforeAll(async () => {
  const dir = tempDir()
  const table = join(dir, 'data.json')
  const rows = [
    ['Region', 'Amount'],
    ['East', 10],
    ['West', 20],
    ['East', 30],
  ]
  writeFileSync(table, JSON.stringify(rows))
  source = join(dir, 'source.xlsx')
  expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', source])).code).toBe(0)
  expect((await apply(source, [{ op: 'addSheet', name: 'Summary' }])).code).toBe(0)
  const made = await apply(source, [
    { op: 'addTable', sheet: 'data', range: 'A1:B4', name: 'Sales' },
    { op: 'setNote', sheet: 'data', address: 'A2', text: 'checked' },
    { op: 'addChart', sheet: 'data', chartType: 'column', dataRange: 'A1:B4', anchorCell: 'E1' },
    {
      op: 'addPivot',
      sourceRange: 'data!A1:B4',
      targetSheet: 'Summary',
      targetCell: 'A3',
      rowFields: 'Region',
      values: [{ field: 'Amount', agg: 'sum' }],
      name: 'ByRegion',
    },
  ])
  expect(made.code, made.stdout).toBe(0)
})

it('a PivotTable stored at the package root guards the sheet it reads', async () => {
  const zip = await JSZip.loadAsync(readFileSync(source))
  const cache = 'xl/pivotCache/pivotCacheDefinition1.xml'
  zip.file('cache.xml', await zip.file(cache)!.async('string'))
  zip.remove(cache)
  for (const file of zip.file(/\.rels$/)) {
    const xml = await file.async('string')
    zip.file(
      file.name,
      xml.replace(/Target="[^"]*pivotCacheDefinition1\.xml"/, 'Target="/cache.xml"'),
    )
  }
  const path = join(tempDir(), 'book.xlsx')
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
  const op = { op: 'subtotal', sheet: 'data', range: 'A1:B4', groupBy: 'A', columns: ['B'] }
  const answer = await apply(path, [{ ...op, function: 'sum' }])
  expect(answer.json().message).toContain('a pivot reads this sheet')
})

describe('a workbook whose deeper parts are stored in other capitals', () => {
  it('reads as the well-spelled one, and the read leaves the file as it was', async () => {
    const odd = await renamed(source, capitals)
    const before = readFileSync(odd)
    const plain = join(tempDir(), 'book.xlsx')
    copyFileSync(source, plain)
    for (const sheet of ['data', 'Summary']) {
      const args = ['--sheet', sheet, '--json', '--formats']
      const read = await run(['sheet', 'read', odd, ...args])
      expect(read.code, read.stdout + read.stderr).toBe(0)
      const expected = await run(['sheet', 'read', plain, ...args])
      const [ours, theirs] = [read, expected].map((r) => ({ ...r.json().detail, fingerprint: '' }))
      expect(ours).toEqual(theirs)
    }
    expect(readFileSync(odd).equals(before)).toBe(true)
  })

  it('an edit reaches the note, the table and the chart it has', async () => {
    const odd = await renamed(source, capitals)
    const edit = await apply(odd, [
      { op: 'insertRows', sheet: 'data', row: 1, count: 1 },
      { op: 'setNote', sheet: 'data', address: 'A4', text: 'second' },
    ])
    expect(edit.code, edit.stdout).toBe(0)
    const names = await entries(odd)
    // every part under the name its relationship gives it, none twice
    expect(names).toEqual(await entries(source))
    const zip = await JSZip.loadAsync(readFileSync(odd))
    const text = async (pattern: RegExp) => zip.file(pattern)[0]!.async('string')
    expect(await text(/tables\/table1\.xml$/i)).toContain('ref="A2:B5"')
    expect(await text(/charts\/chart1\.xml$/i)).toMatch(/\$B\$3:\$B\$5/)
    const notes = await text(/comments\d*\.xml$/i)
    expect(notes).toContain('checked')
    expect(notes).toContain('second')
  })

  it('opens with its workbook part in other capitals too', async () => {
    const odd = await renamed(source, (entry) =>
      capitals(entry).replace('xl/workbook.xml', 'xl/WorkBook.xml'),
    )
    const read = await run(['sheet', 'read', odd, '--sheet', 'data', '--json'])
    expect(read.code, read.stdout).toBe(0)
    expect(read.json().detail.features.notes).toBe(1)
    const edit = await apply(odd, [{ op: 'setCell', sheet: 'data', address: 'A2', value: 'North' }])
    expect(edit.code, edit.stdout).toBe(0)
    expect(await entries(odd)).toEqual(await entries(source))
  })

  it('clean finds and removes its note', async () => {
    const odd = await renamed(source, capitals)
    const found = await run(['inspect', odd, '--json'])
    expect(found.json().detail.categories).toContainEqual(
      expect.objectContaining({ id: 'comments', count: 1 }),
    )
    const cleaned = await run(['clean', odd, '--remove', 'comments', '--json'])
    expect(cleaned.json().detail.removed).toEqual(['comments'])
    const zip = await JSZip.loadAsync(readFileSync(odd))
    for (const file of zip.file(/./)) expect(await file.async('string')).not.toContain('checked')
  })
})
