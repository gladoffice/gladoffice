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
