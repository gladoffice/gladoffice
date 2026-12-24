// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// docs/spec/sheets-agent.md, A file's own tables, shapes and visuals.
import { describe, expect, it } from 'vitest'
import type { MutablePackage } from '../src/gateway/xlsx-drawing-add'
import { TableEditError } from '../src/gateway/xlsx-table-edit'
import { applyTableGrowth } from '../src/glad/table-growth'

const SHEET = 'xl/worksheets/sheet1.xml'
const TABLE = 'xl/tables/table1.xml'

function workbook(formula = 'SUM(B2:B3)'): Map<string, string> {
  return new Map([
    [
      SHEET,
      '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheetData><row r="4"><c r="B4"><f>${formula}</f></c></row></sheetData>` +
        '<tableParts count="1"><tablePart r:id="rId3"/></tableParts></worksheet>',
    ],
    [
      'xl/worksheets/_rels/sheet1.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table1.xml"/>' +
        '</Relationships>',
    ],
    [
      TABLE,
      '<table id="1" name="Sales" displayName="Sales" ref="A1:B3"><autoFilter ref="A1:B3"/>' +
        '<tableColumns count="2"><tableColumn id="1" name="Region"/><tableColumn id="2" name="Q1"/></tableColumns></table>',
    ],
    [
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>',
    ],
    ['xl/workbook.xml', '<workbook><sheets/></workbook>'],
  ])
}

const sheetPath = () => Promise.resolve(SHEET)

function fakePackage(entries: Map<string, string>): MutablePackage {
  return {
    paths: () => Promise.resolve([...entries.keys()]),
    has: (path) => Promise.resolve(entries.has(path)),
    readText: (path) => Promise.resolve(entries.get(path) ?? ''),
    write: (path, content) => void entries.set(path, content),
    add: (path, content) => void entries.set(path, content),
    addBinary: () => undefined,
    remove: (path) => void entries.delete(path),
  }
}

describe('table edits', () => {
  it('appends rows and named columns to a table', async () => {
    const entries = workbook()
    const touched = new Set<string>()
    await applyTableGrowth(
      fakePackage(entries),
      [{ sheetName: 'Sheet1', name: 'sales', appendRows: 2, appendColumns: ['Q2'] }],
      sheetPath,
      touched,
    )
    const xml = entries.get(TABLE)!
    expect(xml).toContain('ref="A1:C5"><autoFilter ref="A1:C5"/>')
    expect(xml).toContain('<tableColumns count="3">')
    expect(xml).toContain('<tableColumn id="3" name="Q2"/></tableColumns>')
    expect([...touched]).toEqual([TABLE])
    await expect(
      applyTableGrowth(
        fakePackage(entries),
        [{ sheetName: 'Sheet1', name: 'Sales', appendColumns: ['region'] }],
        sheetPath,
        touched,
      ),
    ).rejects.toThrow(TableEditError)
  })

  it('keeps replacement patterns in a new column name as text', async () => {
    const entries = workbook()
    await applyTableGrowth(
      fakePackage(entries),
      [{ sheetName: 'Sheet1', name: 'Sales', appendColumns: ["Revenue $'000", 'A$&B'] }],
      sheetPath,
      new Set(),
    )
    expect(entries.get(TABLE)).toContain(
      `<tableColumn id="3" name="Revenue $'000"/><tableColumn id="4" name="A$&amp;B"/></tableColumns></table>`,
    )
  })

  it('grows a table over columns and rows inserted before it', async () => {
    const entries = workbook()
    entries.set(
      TABLE,
      entries
        .get(TABLE)!
        .replace(/A1:B3/g, 'C2:D4')
        .replace(
          '<autoFilter ref="C2:D4"/>',
          '<autoFilter ref="C2:D4"><filterColumn colId="1"/></autoFilter>',
        ),
    )
    await applyTableGrowth(
      fakePackage(entries),
      [{ sheetName: 'Sheet1', name: 'Sales', prependRows: 1, prependColumns: ['Code', 'Kind'] }],
      sheetPath,
      new Set(),
    )
    const xml = entries.get(TABLE)!
    expect(xml).toContain('ref="A1:D4"><autoFilter ref="A1:D4"><filterColumn colId="3"/>')
    expect(xml).toContain(
      '<tableColumns count="4"><tableColumn id="3" name="Code"/><tableColumn id="4" name="Kind"/><tableColumn id="1" name="Region"/>',
    )
  })

  it('removes a table and keeps its cells', async () => {
    const entries = workbook()
    await applyTableGrowth(
      fakePackage(entries),
      [{ sheetName: 'Sheet1', name: 'Sales', remove: true }],
      sheetPath,
      new Set(),
    )
    expect(entries.has(TABLE)).toBe(false)
    expect(entries.get(SHEET)).not.toContain('tablePart')
    expect(entries.get(SHEET)).toContain('<f>SUM(B2:B3)</f>')
    expect(entries.get('xl/worksheets/_rels/sheet1.xml.rels')).not.toContain('rId3')
    expect(entries.get('[Content_Types].xml')).not.toContain('table1.xml')

    // a structured reference to the table refuses the removal
    const read = workbook('SUM(Sales[Q1])')
    await expect(
      applyTableGrowth(
        fakePackage(read),
        [{ sheetName: 'Sheet1', name: 'Sales', remove: true }],
        sheetPath,
        new Set(),
      ),
    ).rejects.toThrow('reads table "Sales"')
    expect(read.has(TABLE)).toBe(true)
  })

  it('refuses to remove a table that any formula or defined name names', async () => {
    const remove = [{ sheetName: 'Sheet1', name: 'Sales', remove: true as const }]
    for (const formula of ['ROWS(Sales)', 'COUNTA(sales[#All])', 'SUM(SALES[Q1])', 'Sales']) {
      await expect(
        applyTableGrowth(fakePackage(workbook(formula)), remove, sheetPath, new Set()),
      ).rejects.toThrow('reads table "Sales"')
    }
    const named = workbook()
    named.set(
      'xl/workbook.xml',
      '<workbook><definedNames><definedName name="Total">ROWS(Sales)</definedName></definedNames></workbook>',
    )
    await expect(
      applyTableGrowth(fakePackage(named), remove, sheetPath, new Set()),
    ).rejects.toThrow('reads table "Sales"')
    // a string literal, a sheet name or a longer name is no use of the table
    for (const formula of ['LEN("Sales")', "Sales!A1+'Sales'!A2", 'ROWS(Sales2)+SalesTax']) {
      const entries = workbook(formula)
      await applyTableGrowth(fakePackage(entries), remove, sheetPath, new Set())
      expect(entries.has(TABLE)).toBe(false)
    }
  })
})
