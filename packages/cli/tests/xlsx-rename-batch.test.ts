// SPDX-License-Identifier: Apache-2.0
// A batch that renames tabs: sheet identities are never reused, names are unique in any
// letter case, and what the batch carries for the save follows a later rename
// (docs/spec/editors/spreadsheet.md, Engine).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, part } from './xlsx-helpers'

async function apply(out: string, dir: string, ops: unknown[]) {
  const file = join(dir, `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(file, JSON.stringify(ops))
  return run(['sheet', 'apply', out, '--ops', file, '--json'])
}

async function worksheets(out: string): Promise<string[]> {
  const zip = await JSZip.loadAsync(readFileSync(out))
  const names = Object.keys(zip.files).filter((f) => /^xl\/worksheets\/[^/]+\.xml$/.test(f))
  return Promise.all(names.map((f) => zip.file(f)!.async('string')))
}

describe('sheet apply: renames in a batch', () => {
  it('a last tab deleted and recreated under its name starts empty', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a']])
    expect(
      (
        await apply(out, dir, [
          { op: 'addSheet', name: 'Other' },
          { op: 'setCell', sheet: 'Other', address: 'A1', value: 111 },
        ])
      ).code,
    ).toBe(0)
    const r = await apply(out, dir, [
      { op: 'deleteSheet', sheet: 'Other' },
      { op: 'addSheet', name: 'Other' },
      { op: 'renameSheet', sheet: 'table', name: 'First' },
      { op: 'setCell', sheet: 'Other', address: 'B2', value: 222 },
    ])
    expect(r.code).toBe(0)
    const sheets = (await worksheets(out)).join('\n')
    expect(sheets).toContain('<v>222</v>')
    expect(sheets).not.toContain('<v>111</v>')
  })

  it('a tab name that differs from another only in letter case is refused', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a']])
    expect((await apply(out, dir, [{ op: 'addSheet', name: 'Other' }])).code).toBe(0)
    const renamed = await apply(out, dir, [{ op: 'renameSheet', sheet: 'Other', name: 'TABLE' }])
    expect(renamed.code).toBe(1)
    expect(renamed.json().message).toMatch(/already exists/)
    const added = await apply(out, dir, [{ op: 'addSheet', name: 'other' }])
    expect(added.code).toBe(1)
    expect(added.json().message).toMatch(/already exists/)
  })

  it('links, rules, validation and charts made before a rename read the renamed tab', async () => {
    const dir = tempDir()
    const out = await book(dir, [
      ['k', 'v'],
      ['x', 1],
      ['y', 2],
    ])
    expect((await apply(out, dir, [{ op: 'addSheet', name: 'Other' }])).code).toBe(0)
    const r = await apply(out, dir, [
      { op: 'setHyperlink', sheet: 'Other', address: 'A1', target: 'table!B2' },
      {
        op: 'addConditionalFormat',
        sheet: 'Other',
        range: 'A1:A2',
        rule: { kind: 'formula', formula: '=table!$B$2>0', format: { bold: true } },
      },
      {
        op: 'setDataValidation',
        sheet: 'Other',
        range: 'B1:B1',
        validation: { kind: 'formula', formula: '=table!$B$2>0' },
      },
      { op: 'addChart', sheet: 'table', chartType: 'column', dataRange: 'A1:B3' },
      { op: 'renameSheet', sheet: 'table', name: 'Archive' },
      { op: 'addSheet', name: 'table' },
    ])
    expect(r.code).toBe(0)
    const other = await part(out, 'xl/worksheets/sheet2.xml')
    expect(other).toContain('location="Archive!B2"')
    expect(other).toMatch(/<formula>Archive!\$B\$2&gt;0<\/formula>/)
    expect(other).toMatch(/<formula1>Archive!\$B\$2&gt;0<\/formula1>/)
    expect(other).not.toMatch(/table!/)
    const chart = await part(out, 'xl/charts/chart1.xml')
    expect(chart).toMatch(/<c:f>'?Archive'?!\$B\$2:\$B\$3<\/c:f>/)
    expect(chart).not.toMatch(/table'?!/)
  })
})

describe('sheet apply: batch ops bound to sheet identity (Codex r8)', () => {
  it('duplicating a tab recreated in the batch is refused', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a']])
    expect(
      (
        await apply(out, dir, [
          { op: 'addSheet', name: 'Other' },
          { op: 'setCell', sheet: 'Other', address: 'A1', value: 111 },
        ])
      ).code,
    ).toBe(0)
    const r = await apply(out, dir, [
      { op: 'deleteSheet', sheet: 'Other' },
      { op: 'addSheet', name: 'Other' },
      { op: 'duplicateSheet', sheet: 'Other', name: 'Copy' },
    ])
    expect(r.code).toBe(1)
    expect(r.json().message).toMatch(/added in this batch/)
  })

  it('a row insert leaves a reference into another workbook alone', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a'], [1], [2]])
    const r = await apply(out, dir, [
      { op: 'setFormula', sheet: 'table', address: 'C1', formula: '=table!A2+[1]table!B2' },
      { op: 'insertRows', sheet: 'table', row: 1, count: 1 },
    ])
    expect(r.code).toBe(0)
    expect(await part(out, 'xl/worksheets/sheet1.xml')).toContain('<f>table!A3+[1]table!B2</f>')
  })

  it('a pending link follows its tab through a rename and a row insert', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a'], [1]])
    expect((await apply(out, dir, [{ op: 'addSheet', name: 'Summary' }])).code).toBe(0)
    const r = await apply(out, dir, [
      { op: 'setHyperlink', sheet: 'Summary', address: 'B4', target: 'table!A2' },
      { op: 'renameSheet', sheet: 'table', name: 'Archive' },
      { op: 'insertRows', sheet: 'Archive', row: 1, count: 1 },
    ])
    expect(r.code).toBe(0)
    expect(await part(out, 'xl/worksheets/sheet2.xml')).toContain('location="Archive!A3"')

    const gone = await apply(out, dir, [
      { op: 'setHyperlink', sheet: 'Summary', address: 'B5', target: 'Archive!A2' },
      { op: 'deleteSheet', sheet: 'Archive' },
      { op: 'addSheet', name: 'Archive' },
    ])
    expect(gone.code).toBe(1)
    expect(gone.json().message).toMatch(/deleted later in the batch/)
  })
})

describe('sheet apply: ranges and link destinations (Codex r9)', () => {
  it('a range whose two ends name the sheet shrinks as one range', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a']])
    expect((await apply(out, dir, [{ op: 'addSheet', name: 'Other' }])).code).toBe(0)
    const r = await apply(out, dir, [
      { op: 'setFormula', sheet: 'Other', address: 'B4', formula: '=SUM(table!A1:table!A10)' },
      { op: 'deleteRows', sheet: 'table', row: 1, count: 1 },
    ])
    expect(r.code).toBe(0)
    expect(await part(out, 'xl/worksheets/sheet2.xml')).toContain('<f>SUM(table!A1:table!A9)</f>')
  })

  it('a link to a tab made later in the batch binds to that tab', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a']])
    expect((await apply(out, dir, [{ op: 'addSheet', name: 'Other' }])).code).toBe(0)
    const r = await apply(out, dir, [
      { op: 'setHyperlink', sheet: 'Other', address: 'A1', target: 'Forecast!A2' },
      { op: 'addSheet', name: 'Forecast' },
      { op: 'setCell', sheet: 'Forecast', address: 'A2', value: 5 },
      { op: 'renameSheet', sheet: 'Forecast', name: 'Archive' },
      { op: 'addSheet', name: 'Forecast' },
    ])
    expect(r.code).toBe(0)
    expect(await part(out, 'xl/worksheets/sheet2.xml')).toContain('location="Archive!A2"')
  })

  it('a link to whole columns follows a delete like a formula; a name never moves', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a', 'b', 'c']])
    expect((await apply(out, dir, [{ op: 'addSheet', name: 'Other' }])).code).toBe(0)
    const columns = await apply(out, dir, [
      { op: 'setHyperlink', sheet: 'Other', address: 'A1', target: 'table!B:B' },
      { op: 'deleteCols', sheet: 'table', column: 'B', count: 1 },
    ])
    expect(columns.code).toBe(1)
    expect(columns.json().message).toMatch(/deleted later in the batch/)
    const named = await apply(out, dir, [
      { op: 'setHyperlink', sheet: 'Other', address: 'A2', target: 'table!YTD2025' },
      { op: 'setHyperlink', sheet: 'Other', address: 'A3', target: 'table!C:C' },
      { op: 'insertRows', sheet: 'table', row: 1, count: 1 },
      { op: 'insertCols', sheet: 'table', column: 'A', count: 1 },
    ])
    expect(named.code).toBe(0)
    const other = await part(out, 'xl/worksheets/sheet2.xml')
    expect(other).toContain('location="table!YTD2025"')
    expect(other).toContain('location="table!D:D"')
  })
})

describe('sheet apply: spaced ranges and link timing (Codex r10)', () => {
  it('a range with spaces around its colon shrinks as one range', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a']])
    expect((await apply(out, dir, [{ op: 'addSheet', name: 'Other' }])).code).toBe(0)
    const r = await apply(out, dir, [
      { op: 'setFormula', sheet: 'Other', address: 'B4', formula: '=SUM(table!A1 : table!A10)' },
      { op: 'deleteRows', sheet: 'table', row: 1, count: 1 },
    ])
    expect(r.code).toBe(0)
    expect(await part(out, 'xl/worksheets/sheet2.xml')).toContain('<f>SUM(table!A1 : table!A9)</f>')
  })

  it('a link bound when its tab appears moves only with the shifts after that', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a'], [1]])
    expect((await apply(out, dir, [{ op: 'addSheet', name: 'Other' }])).code).toBe(0)
    const r = await apply(out, dir, [
      { op: 'setHyperlink', sheet: 'Other', address: 'A1', target: 'Forecast!A2' },
      { op: 'insertRows', sheet: 'table', row: 1, count: 1 },
      { op: 'renameSheet', sheet: 'table', name: 'Forecast' },
    ])
    expect(r.code).toBe(0)
    expect(await part(out, 'xl/worksheets/sheet2.xml')).toContain('location="Forecast!A2"')
  })

  it('a link to a range written high to low keeps only the cells it covered', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a']])
    expect((await apply(out, dir, [{ op: 'addSheet', name: 'Other' }])).code).toBe(0)
    const r = await apply(out, dir, [
      { op: 'setHyperlink', sheet: 'Other', address: 'A1', target: 'table!A10:A5' },
      { op: 'deleteRows', sheet: 'table', row: 5, count: 1 },
    ])
    expect(r.code).toBe(0)
    expect(await part(out, 'xl/worksheets/sheet2.xml')).toContain('location="table!A5:A9"')
  })
})
