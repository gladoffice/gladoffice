// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { cell, PIVOT, planOf } from './deleted-content-kit'

import {
  createBufferEntrySource,
  planCellEditsToXlsx,
  type MutationPlan,
  type PivotRefreshUpdate,
  type SheetPivotAddition,
} from '../src/gateway/xlsx-gateway'

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`

const PACKAGE_RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

const WORKBOOK = `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets>
</workbook>`

const WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

const STYLES = `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders>
  <cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="1"><xf/></cellXfs>
</styleSheet>`

const WORKSHEET = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="inlineStr"><is><t>Region</t></is></c>
      <c r="B1" t="inlineStr"><is><t>Product</t></is></c>
      <c r="C1" t="inlineStr"><is><t>Amount</t></is></c>
    </row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>East</t></is></c><c r="B2" t="inlineStr"><is><t>A</t></is></c><c r="C2"><v>100</v></c></row>
    <row r="3"><c r="A3" t="inlineStr"><is><t>West</t></is></c><c r="B3" t="inlineStr"><is><t>B</t></is></c><c r="C3"><v>50</v></c></row>
    <row r="4"><c r="A4" t="inlineStr"><is><t>East</t></is></c><c r="B4" t="inlineStr"><is><t>B</t></is></c><c r="C4"><v>50</v></c></row>
  </sheetData>
</worksheet>`

async function fixture(worksheet = WORKSHEET): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', CONTENT_TYPES)
  zip.file('_rels/.rels', PACKAGE_RELS)
  zip.file('xl/workbook.xml', WORKBOOK)
  zip.file('xl/_rels/workbook.xml.rels', WORKBOOK_RELS)
  zip.file('xl/styles.xml', STYLES)
  zip.file('xl/worksheets/sheet1.xml', worksheet)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

async function materialize(buf: Buffer, plan: MutationPlan): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buf)
  for (const path of plan.removedEntries) zip.remove(path)
  for (const [path, xml] of plan.replaced) zip.file(path, xml)
  for (const [path, xml] of plan.added) zip.file(path, xml)
  for (const [path, bytes] of plan.addedBinary) zip.file(path, bytes)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

// Two value fields: the writer emits `<i i="1">` in <colItems>, so the guard
// must also accept the i attribute the builders themselves write.
const VALUES = [
  { fieldIndex: 2, agg: 'sum' },
  { fieldIndex: 2, agg: 'count' },
] as const

const SOURCE_AREA = { startRow: 0, startColumn: 0, endRow: 3, endColumn: 2 }
const LOCATION = { startRow: 0, startColumn: 5, endRow: 3, endColumn: 7 }

const ADDITION: SheetPivotAddition = {
  sheetName: 'Data',
  sourceSheetName: 'Data',
  sourceArea: SOURCE_AREA,
  location: LOCATION,
  name: 'PivotData',
  fieldNames: ['Region', 'Product', 'Amount'],
  rowFieldIndices: [0],
  rowItems: ['East', 'West'],
  values: [...VALUES],
}

function relayout(cachePath: string, rowField: number, rowItems: string[]): PivotRefreshUpdate {
  return {
    cachePath,
    sheetName: 'Data',
    newOutputRef: 'F1:H4',
    relayout: {
      sourceSheetName: 'Data',
      sourceArea: SOURCE_AREA,
      location: LOCATION,
      name: 'placeholder',
      fieldNames: ['Region', 'Product', 'Amount'],
      rowFieldIndices: [rowField],
      rowItems,
      values: [...VALUES],
    },
  }
}

function planRelayout(buf: Buffer, update: PivotRefreshUpdate): Promise<MutationPlan> {
  return planOf(buf, { refreshed: [update.cachePath], updates: [update] })
}

it('Growth checks shifted cells before writing totals and keeps custom formats', async () => {
  const sheetName = 'Pivot'
  const cachePath = 'xl/pivotCache/pivotCacheDefinition1.xml'
  const update = { sheetName, cachePath, newOutputRef: 'A3:E10' }
  const refreshed = [cachePath]
  // The note in A12 moves into the new total row.
  await expect(
    planOf(PIVOT, {
      ops: [{ sheetName, ops: [{ kind: 'remove-rows', index: 9, count: 2 }] }],
      refreshed,
      updates: [update],
    }),
  ).rejects.toThrow('A10:E10 conflicts')

  const { replaced } = await planOf(PIVOT, {
    ops: [
      {
        sheetName,
        ops: [
          { kind: 'insert-rows', index: 0, count: 1 },
          { kind: 'insert-cols', index: 0, count: 1 },
        ],
      },
    ],
    refreshed,
    updates: [{ ...update, newOutputRef: 'B4:F11' }],
    edits: [{ ...cell(sheetName, 10, 5, 184400), style: { numberFormat: '0.0000' } }],
  })
  expect(replaced.get('xl/pivotTables/pivotTable1.xml')).toContain('ref="B4:F11"')
  expect(replaced.get('xl/worksheets/sheet2.xml')).toMatch(/<c r="F11"[^>]*><v>184400<\/v>/)
  expect(replaced.get('xl/styles.xml')).toContain('formatCode="0.0000"')
})

it('an unrelated edit leaves the PivotTable and its cache untouched', async () => {
  const plan = await planOf(PIVOT, { edits: [cell('Pivot', 0, 7, 'sales')] })
  expect(plan.touchedEntries.filter((path) => path.startsWith('xl/pivot'))).toEqual([])
})

describe('relayout round trip over a pivot the gateway built', () => {
  it('accepts a second layout edit after the first save set refreshOnLoad', async () => {
    const initial = await fixture()
    const addPlan = await planCellEditsToXlsx(
      await createBufferEntrySource(initial),
      [],
      [],
      [],
      undefined,
      [],
      [],
      [],
      [],
      [],
      null,
      [],
      [],
      [],
      [],
      [ADDITION],
    )
    const cachePath = [...addPlan.added.keys()].find((path) =>
      /^xl\/pivotCache\/pivotCacheDefinition[^/]*\.xml$/.test(path),
    )
    expect(cachePath).toBeDefined()
    const withPivot = await materialize(initial, addPlan)

    // First layout edit: rows switch from Region to Product; the same save
    // flags the cache with refreshOnLoad="1".
    const items = ['A', 'B'.repeat(300)]
    const firstPlan = await planRelayout(withPivot, relayout(cachePath!, 1, items))
    const firstCache = firstPlan.replaced.get(cachePath!)!
    expect(firstCache).toContain('refreshOnLoad="1"')
    expect(firstCache).toContain('longText="1"')
    const tablePath = [...firstPlan.replaced.keys()].find((path) =>
      /^xl\/pivotTables\//.test(path),
    )!
    expect(firstPlan.replaced.get(tablePath)).toContain('<i i="1">')
    const afterFirst = await materialize(withPivot, firstPlan)

    // Second layout edit after "reopen": the parts carry only content the
    // gateway wrote itself, so the fail-closed guard must let it through.
    const secondPlan = await planRelayout(afterFirst, relayout(cachePath!, 0, ['East', 'West']))
    expect(secondPlan.replaced.get(tablePath)).toContain(
      '<rowFields count="1"><field x="0"/></rowFields>',
    )
    expect(secondPlan.replaced.get(cachePath!)).toContain('refreshOnLoad="1"')
  })

  // docs/spec/editors/spreadsheet.md, Limits
  it('items over 255 characters stay whole and apart, and the cache says it holds long text', async () => {
    const [a, b] = ['a', 'b'].map((end) => `${'x'.repeat(255)}${end}`) as [string, string]
    const long = WORKSHEET.replaceAll('East', a).replaceAll('West', b)
    const plan = await planAdd(await fixture(long), { ...ADDITION, rowItems: [a, b] })
    const cache = [...plan.added].filter(([path]) => path.startsWith('xl/pivotCache/pivotCache'))
    const [definition, records] = ['Definition', 'Records'].map(
      (part) => cache.find(([path]) => path.includes(part))![1],
    )
    expect(definition).toContain(
      `<sharedItems count="2" longText="1"><s v="${a}"/><s v="${b}"/></sharedItems>`,
    )
    expect([...records!.matchAll(/<r>(<[^>]*>)/g)].map(([, item]) => item)).toEqual([
      '<x v="0"/>',
      '<x v="1"/>',
      '<x v="0"/>',
    ])
  })

  // docs/spec/sheets-agent.md, Pivot number format
  it('keeps a custom data-field number format through a layout edit', async () => {
    const values = [{ fieldIndex: 2, agg: 'sum', numFmt: '#,##0.0 "kr"' }] as const
    const initial = await fixture()
    const addPlan = await planAdd(initial, ADDITION)
    const cachePath = [...addPlan.added.keys()].find((path) =>
      /^xl\/pivotCache\/pivotCacheDefinition[^/]*\.xml$/.test(path),
    )!
    const withPivot = await materialize(initial, addPlan)
    const update = relayout(cachePath, 1, ['A', 'B'])
    const plan = await planOf(withPivot, {
      refreshed: [cachePath],
      updates: [{ ...update, relayout: { ...update.relayout!, values: [...values] } }],
      edits: [{ ...cell('Data', 3, 6, 200), style: { numberFormat: '0.0000' } }],
    })
    const tablePath = [...plan.replaced.keys()].find((path) =>
      /^xl\/pivotTables\/[^/]+\.xml$/.test(path),
    )!
    expect(plan.replaced.get(tablePath)).toMatch(/<dataField\b[^>]*?numFmtId="164"/)
    const styles = plan.replaced.get('xl/styles.xml')
    expect(styles).toContain('numFmtId="164" formatCode="#,##0.0 &quot;kr&quot;"')
    expect(styles).toContain('numFmtId="165" formatCode="0.0000"')
  })

  it('refuses a layout edit over a header caption typed in Excel', async () => {
    const initial = await fixture()
    const addPlan = await planAdd(initial, ADDITION)
    const cachePath = [...addPlan.added.keys()].find((path) =>
      /^xl\/pivotCache\/pivotCacheDefinition[^/]*\.xml$/.test(path),
    )!
    const zip = await JSZip.loadAsync(await materialize(initial, addPlan))
    const tablePath = Object.keys(zip.files).find((path) =>
      /^xl\/pivotTables\/[^/]+\.xml$/.test(path),
    )!
    const table = await zip.file(tablePath)!.async('string')
    zip.file(tablePath, table.replace('rowHeaderCaption="Region"', 'rowHeaderCaption="Areas"'))
    const edited = await zip.generateAsync({ type: 'nodebuffer' })
    await expect(planRelayout(edited, relayout(cachePath, 1, ['A', 'B']))).rejects.toThrow(
      /rowHeaderCaption of its own/,
    )
  })

  it('refuses a header caption that names a field other than its axis field', async () => {
    const initial = await fixture()
    const addPlan = await planAdd(initial, ADDITION)
    const cachePath = [...addPlan.added.keys()].find((path) =>
      /^xl\/pivotCache\/pivotCacheDefinition[^/]*\.xml$/.test(path),
    )!
    const zip = await JSZip.loadAsync(await materialize(initial, addPlan))
    const tablePath = Object.keys(zip.files).find((path) =>
      /^xl\/pivotTables\/[^/]+\.xml$/.test(path),
    )!
    const table = await zip.file(tablePath)!.async('string')
    zip.file(tablePath, table.replace('rowHeaderCaption="Region"', 'rowHeaderCaption="Product"'))
    const edited = await zip.generateAsync({ type: 'nodebuffer' })
    await expect(planRelayout(edited, relayout(cachePath, 1, ['A', 'B']))).rejects.toThrow(
      /rowHeaderCaption of its own/,
    )
  })

  it('accepts the header caption GladOffice wrote after a source header is renamed', async () => {
    const initial = await fixture()
    const addPlan = await planAdd(initial, ADDITION)
    const cachePath = [...addPlan.added.keys()].find((path) =>
      /^xl\/pivotCache\/pivotCacheDefinition[^/]*\.xml$/.test(path),
    )!
    const withPivot = await materialize(initial, addPlan)
    const update = relayout(cachePath, 1, ['A', 'B'])
    const plan = await planRelayout(withPivot, {
      ...update,
      relayout: { ...update.relayout!, fieldNames: ['Area', 'Product', 'Amount'] },
    })
    expect([...plan.replaced.keys()].some((path) => /^xl\/pivotTables\//.test(path))).toBe(true)
  })

  it('reuses a <numFmt> styles.xml already has for the same format code', async () => {
    const zip = await JSZip.loadAsync(await fixture())
    zip.file(
      'xl/styles.xml',
      STYLES.replace(
        '<fonts',
        '<numFmts count="1"><numFmt numFmtId="170" formatCode="0.0 &quot;kr&quot;"/></numFmts><fonts',
      ),
    )
    const initial = await zip.generateAsync({ type: 'nodebuffer' })
    const plan = await planAdd(initial, {
      ...ADDITION,
      values: [{ fieldIndex: 2, agg: 'sum', numFmt: '0.0 "kr"' }],
    })
    const tablePath = [...plan.added.keys()].find((path) =>
      /^xl\/pivotTables\/[^/]+\.xml$/.test(path),
    )!
    expect(plan.added.get(tablePath)).toMatch(/<dataField\b[^>]*?numFmtId="170"/)
    expect(plan.replaced.get('xl/styles.xml') ?? '').not.toMatch(/numFmtId="171"/)
  })
})

async function planAdd(buf: Buffer, addition: SheetPivotAddition): Promise<MutationPlan> {
  return planCellEditsToXlsx(
    await createBufferEntrySource(buf),
    [],
    [],
    [],
    undefined,
    [],
    [],
    [],
    [],
    [],
    null,
    [],
    [],
    [],
    [],
    [addition],
  )
}
