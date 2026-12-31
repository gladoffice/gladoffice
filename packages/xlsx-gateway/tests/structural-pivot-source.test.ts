// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The cache is linked from the workbook as Excel writes it: caches are found by relationship.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import {
  createBufferEntrySource,
  planCellEditsToXlsx,
  type SheetStructuralOps,
} from '../src/gateway/xlsx-gateway'
import { StructuralShiftError } from '../src/gateway/xlsx-structure'

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/pivotCache/pivotCacheDefinition1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheDefinition+xml"/>
</Types>`

const PACKAGE_RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

const WORKBOOK = `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Report" sheetId="2" r:id="rId2"/><sheet name="Other" sheetId="3" r:id="rId3"/></sheets>
  <pivotCaches><pivotCache cacheId="1" r:id="rId4"/></pivotCaches>
</workbook>`

const WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/pivotCacheDefinition" Target="pivotCache/pivotCacheDefinition1.xml"/>
</Relationships>`

function worksheetXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="A1:B2"/>
  <sheetData>
    <row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c></row>
    <row r="2"><c r="A2"><v>3</v></c><c r="B2"><v>4</v></c></row>
  </sheetData>
</worksheet>`
}

const CACHE_DEFINITION = `<?xml version="1.0" encoding="UTF-8"?>
<pivotCacheDefinition xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cacheSource type="worksheet"><worksheetSource ref="A1:C100" sheet="Data"/></cacheSource>
</pivotCacheDefinition>`

async function fixture(): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', CONTENT_TYPES)
  zip.file('_rels/.rels', PACKAGE_RELS)
  zip.file('xl/workbook.xml', WORKBOOK)
  zip.file('xl/_rels/workbook.xml.rels', WORKBOOK_RELS)
  zip.file('xl/worksheets/sheet1.xml', worksheetXml())
  zip.file('xl/worksheets/sheet2.xml', worksheetXml())
  zip.file('xl/worksheets/sheet3.xml', worksheetXml())
  zip.file('xl/pivotCache/pivotCacheDefinition1.xml', CACHE_DEFINITION)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

async function plan(ops: SheetStructuralOps[]) {
  const source = await createBufferEntrySource(await fixture())
  return planCellEditsToXlsx(source, [], ops)
}

const CACHE = 'xl/pivotCache/pivotCacheDefinition1.xml'
/** the part as the save writes it; undefined: it stays as it is */
const partAfter = async (path: string, ops: SheetStructuralOps[]) =>
  (await plan(ops)).replaced.get(path)

describe('structural edits against a pivot cache source sheet', () => {
  const insert = (index: number, count = 1) => ({ kind: 'insert-rows' as const, index, count })
  const lines = (
    kind: 'remove-rows' | 'insert-cols' | 'remove-cols',
    index: number,
    count = 1,
  ) => ({
    kind,
    index,
    count,
  })
  const sourceAfter = async (...ops: SheetStructuralOps['ops']) =>
    /<worksheetSource[^>]*>/.exec((await partAfter(CACHE, [{ sheetName: 'Data', ops }])) ?? '')?.[0]

  it.each([
    ['above it', [insert(0, 2)], 'A3:C102'],
    ['at its last row', [insert(99)], 'A1:C101'],
    ['above and in it', [insert(0), insert(5)], 'A2:C102'],
    ['in it and taken out', [insert(3), lines('remove-rows', 5, 2)], 'A1:C99'],
    ['nowhere, a column taken out', [lines('remove-cols', 0)], 'A1:B100'],
    ['nowhere, columns put in', [lines('insert-cols', 1, 2)], 'A1:E100'],
  ])('moves the source with rows inserted %s', async (_where, ops, ref) => {
    expect(await sourceAfter(...ops)).toBe(`<worksheetSource ref="${ref}" sheet="Data"/>`)
  })

  it('leaves the cache alone for rows inserted below its source', async () => {
    expect(await sourceAfter(insert(100))).toBeUndefined()
  })

  it.each([
    ['the header row', [insert(0), lines('remove-rows', 1)]],
    ['all rows of data', [lines('remove-rows', 50, 50), lines('remove-rows', 1, 49)]],
    ['dragged rows', [{ kind: 'move-rows' as const, index: 3, count: 1, before: 9 }]],
  ])('refuses to delete or drag %s', async (_what, ops) => {
    await expect(plan([{ sheetName: 'Data', ops }])).rejects.toThrow(StructuralShiftError)
  })

  it('whole lines move the source, not a block moved before them', async () => {
    const from = { startRow: 0, endRow: 99, startColumn: 0, endColumn: 2 }
    const to = { ...from, startRow: 200, endRow: 299 }
    const cut = { kind: 'move-range' as const, from, to }
    expect(await sourceAfter(cut, insert(400))).toBeUndefined()
    expect(await sourceAfter(cut, insert(0))).toContain('ref="A2:C101"')
  })

  it('merged cells there are saved', async () => {
    const range = { startRow: 0, endRow: 0, startColumn: 4, endColumn: 5 }
    expect(await sourceAfter({ kind: 'merge-cells', range })).toBeUndefined()
  })

  it('still saves a structural edit on an unrelated sheet', async () => {
    const mutation = await plan([
      { sheetName: 'Other', ops: [{ kind: 'insert-rows', index: 0, count: 1 }] },
    ])
    expect(mutation).toBeDefined()
  })
})

describe('non-shifting edits against a pivot cache source sheet', () => {
  it('saves a row-size change on the sheet the cache reads from', async () => {
    const mutation = await plan([
      { sheetName: 'Data', ops: [{ kind: 'set-row-size', start: 0, end: 0, size: 30 }] },
    ])
    expect(mutation).toBeDefined()
  })

  it('saves a hidden-rows change on the sheet the cache reads from', async () => {
    const mutation = await plan([
      { sheetName: 'Data', ops: [{ kind: 'set-rows-hidden', start: 1, end: 1, hidden: true }] },
    ])
    expect(mutation).toBeDefined()
  })

  it('still refuses when a shifting op rides along with a non-shifting one', async () => {
    await expect(
      plan([
        {
          sheetName: 'Data',
          ops: [
            { kind: 'set-row-size', start: 0, end: 0, size: 30 },
            { kind: 'move-rows', index: 3, count: 1, before: 9 },
          ],
        },
      ]),
    ).rejects.toThrow(StructuralShiftError)
  })
})
