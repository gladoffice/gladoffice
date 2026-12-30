// SPDX-License-Identifier: Apache-2.0
// Cell positions outside the sheet's own part, after a save that moved rows or columns
// (docs/spec/editors/spreadsheet.md, What moves with rows and columns).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseRange } from '../src/domain/cell-address'
import { applyCellEditsToXlsx } from '../src/gateway/xlsx-gateway'
import type { StructuralOp } from '../src/gateway/xlsx-structure'

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const CHART_EX = 'http://schemas.microsoft.com/office/2014/relationships/chartEx'

const rels = (...targets: (readonly [type: string, target: string])[]) =>
  `<Relationships xmlns="${PACKAGE}/relationships">` +
  targets
    .map(
      ([type, to], n) =>
        `<Relationship Id="rId${n + 1}" Type="${type.includes(':') ? type : `${OFFICE}/${type}`}" Target="${to}"/>`,
    )
    .join('') +
  '</Relationships>'

const sheet = (rows: string, rest = '') =>
  `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheetData>${rows}</sheetData>${rest}</worksheet>`

const note = (ref: string, bold: boolean) =>
  `<comment ref="${ref}" authorId="0"><text><r><rPr>${bold ? '<b/>' : '<i/>'}<sz val="9"/></rPr><t>same</t></r></text></comment>`
const box = (id: number, row: number, more = '') =>
  `<v:shape id="_x0000_s${id}">${more}<x:ClientData ObjectType="Note"><x:Anchor>1, 15, ${row}, 2, 4, 15, ${row + 4}, 2</x:Anchor>` +
  `<x:Row>${row}</x:Row><x:Column>0</x:Column></x:ClientData></v:shape>`

const PARTS: Record<string, string> = {
  '[Content_Types].xml':
    `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    '<Default Extension="xml" ContentType="application/xml"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  '_rels/.rels': rels(['officeDocument', 'xl/workbook.xml']),
  'xl/workbook.xml':
    `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Report" sheetId="2" r:id="rId2"/></sheets>` +
    '<definedNames><definedName name="gone">Data!$A$5</definedName><definedName name="part">Data!$A$4:$A$9</definedName></definedNames><oleSize ref="C5:E7"/></workbook>',
  'xl/_rels/workbook.xml.rels': rels(
    ['worksheet', 'worksheets/sheet1.xml'],
    ['worksheet', 'worksheets/sheet2.xml'],
    ['connections', 'connections.xml'],
  ),
  'xl/connections.xml': `<connections xmlns="${MAIN}"><connection id="1" name="Query" type="1"><dbPr connection="DSN=x"/><parameters count="1"><parameter name="p" parameterType="cell" cell="Data!$A$5"/></parameters></connection></connections>`,
  'xl/worksheets/sheet1.xml': sheet(
    '<row r="5"><c r="A5"><v>1</v></c><c r="E5"><v>42</v></c></row><row r="6"><c r="A6"><v>2</v></c>' +
      '<c r="B6"><f t="dataTable" ref="B6:B7" dt2D="0" dtr="0" r1="A5"/><v>3</v></c></row>' +
      '<row r="7"><c r="B7"><v>4</v></c><c r="E7"><v>1</v></c></row><row r="8"><c r="E8"><v>2</v></c></row>',
    '<drawing r:id="rId1"/><legacyDrawing r:id="rId2"/>',
  ),
  'xl/worksheets/_rels/sheet1.xml.rels': rels(
    ['drawing', '../drawings/drawing1.xml'],
    ['vmlDrawing', '../drawings/vmlDrawing1.vml'],
    ['comments', '../comments1.xml'],
    ['ctrlProp', '../ctrlProps/ctrlProp1.xml'],
    ['pivotTable', '../pivotTables/pivotTable1.xml'],
    ['tableSingleCells', '../tables/cells.xml'],
    [
      'http://schemas.microsoft.com/office/2019/04/relationships/namedSheetView',
      '../views/view.xml',
    ],
  ),
  'xl/worksheets/sheet2.xml': sheet(
    '<row r="1"><c r="A1"><f>SUM(Data!A5:A6)</f><v>3</v></c></row>',
    '<drawing r:id="rId1"/>',
  ),
  'xl/worksheets/_rels/sheet2.xml.rels': rels(['drawing', '../drawings/drawing2.xml']),
  'xl/drawings/drawing1.xml':
    '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"><xdr:absoluteAnchor><xdr:pos x="0" y="0"/><xdr:ext cx="9" cy="9"/>' +
    '<xdr:grpSp><xdr:sp macro="" textlink="$A$5"/></xdr:grpSp><xdr:clientData/></xdr:absoluteAnchor></xdr:wsDr>',
  'xl/drawings/drawing2.xml':
    '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"><xdr:absoluteAnchor><xdr:pos x="0" y="0"/><xdr:ext cx="9" cy="9"/>' +
    '<xdr:sp macro="" textlink="Data!$A$5"/><xdr:sp macro="" textlink="$A$5"/><xdr:clientData/></xdr:absoluteAnchor></xdr:wsDr>',
  'xl/drawings/_rels/drawing2.xml.rels': rels(
    ['chart', '../charts/chart1.xml'],
    [CHART_EX, '../charts/chartEx1.xml'],
  ),
  'xl/charts/chart1.xml':
    '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:c15="http://schemas.microsoft.com/office/drawing/2012/chart">' +
    '<c:f>Data!$A$5:$A$6</c:f><c15:sqref>Data!$A$5:$A$9</c15:sqref></c:chartSpace>',
  'xl/charts/chartEx1.xml':
    '<cx:chartSpace xmlns:cx="http://schemas.microsoft.com/office/drawing/2014/chartex"><cx:f>Data!$A$5:$A$6</cx:f></cx:chartSpace>',
  'xl/tables/cells.xml': `<singleXmlCells xmlns="${MAIN}"><singleXmlCell id="1" r="E5" connectionId="0"><xmlCellPr id="1"><xmlPr mapId="1" xpath="/A" xmlDataType="string"/></xmlCellPr></singleXmlCell></singleXmlCells>`,
  'xl/views/view.xml':
    '<namedSheetViews xmlns="http://schemas.microsoft.com/office/spreadsheetml/2019/namedsheetviews"><namedSheetView name="First"><nsvFilter ref="C5:E7">' +
    '<columnFilter colId="2"><filter colId="2"/></columnFilter><sortRules><sortRule colId="2"><sortCondition ref="E5:E7"/></sortRule></sortRules>' +
    '</nsvFilter></namedSheetView></namedSheetViews>',
  'xl/ctrlProps/ctrlProp1.xml':
    '<formControlPr xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" objectType="Drop" fmlaLink="$C$5" fmlaRange="Report!$A$5:$A$6"/>',
  'xl/pivotTables/pivotTable1.xml': `<pivotTableDefinition xmlns="${MAIN}" name="P" cacheId="1"><location ref="E10:G14" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/><pageFields count="2"><pageField fld="0"/><pageField fld="1"/></pageFields></pivotTableDefinition>`,
  'xl/comments1.xml': `<comments xmlns="${MAIN}"><authors><author>Ann</author></authors><commentList>${note('A5', true)}${note('A6', false)}</commentList></comments>`,
  'xl/drawings/vmlDrawing1.vml': `<xml xmlns:v="urn:v" xmlns:x="urn:x" xmlns:o="urn:o">${box(1025, 4)}${box(1026, 5, '<v:fill o:relid="rId1" type="frame"/>')}</xml>`,
}

async function save(ops: StructuralOp[], notes?: { row: number; text: string }[]) {
  const zip = new JSZip()
  for (const [path, text] of Object.entries(PARTS)) zip.file(path, text)
  const states = notes?.map((one) => ({ ...one, column: 0, author: 'Ann' }))
  const saved = await applyCellEditsToXlsx(
    await zip.generateAsync({ type: 'nodebuffer' }),
    [],
    [{ sheetName: 'Data', ops }],
    [],
    undefined,
    [],
    [],
    [],
    [],
    [],
    null,
    [],
    states ? [{ sheetName: 'Data', notes: states }] : [],
  )
  const out = await JSZip.loadAsync(saved.buffer)
  return (path: string) => out.file(path)!.async('string')
}

const insert: StructuralOp = { kind: 'insert-rows', index: 0, count: 2 }

it('XML cells, a named view and the embedded area follow rows, columns and a block', async () => {
  const part = await save([
    insert,
    { kind: 'insert-cols', index: 3, count: 1 },
    {
      kind: 'move-range',
      from: { startRow: 6, endRow: 8, startColumn: 2, endColumn: 5 },
      to: { startRow: 9, endRow: 11, startColumn: 3, endColumn: 6 },
    },
  ])
  expect(await part('xl/tables/cells.xml')).toContain('r="G10"')
  const view = await part('xl/views/view.xml')
  expect(view).toContain('<nsvFilter ref="D10:G12">')
  expect(view).toContain('<columnFilter colId="3"><filter colId="3"/>')
  expect(view).toContain('<sortRule colId="3"><sortCondition ref="G10:G12"/>')
  expect(await part('xl/workbook.xml')).toContain('<oleSize ref="D10:G12"/>')
})

it('a mapped cell cut to another sheet keeps its mapping', async () => {
  const part = await save([
    { kind: 'move-range', toSheet: 'Report', from: parseRange('E5'), to: parseRange('B3') },
  ])
  expect(await part('xl/worksheets/sheet2.xml')).toContain('<c r="B3"><v>42</v></c>')
  expect(await part('xl/worksheets/_rels/sheet1.xml.rels')).not.toContain('tableSingleCells')
  expect(await part('xl/worksheets/_rels/sheet2.xml.rels')).toContain('tableSingleCells')
  expect(await part('xl/tables/cells.xml')).toBe(PARTS['xl/tables/cells.xml']!.replace('E5', 'B3'))
})

it('deleting the last mapped cell drops its part and leaves the named view', async () => {
  const part = await save([{ kind: 'remove-rows', index: 4, count: 1 }])
  expect(await part('xl/worksheets/_rels/sheet1.xml.rels')).not.toContain('tableSingleCells')
  expect(await part('xl/views/view.xml')).toContain(
    '<namedSheetView name="First"></namedSheetView>',
  )
  expect(await part('xl/workbook.xml')).toContain('<oleSize ref="C5:E6"/>')
})

describe('positions outside the sheet part follow the rows', () => {
  it('in linked text boxes, whose own sheet is the one they stand on', async () => {
    const part = await save([insert])
    expect(await part('xl/drawings/drawing1.xml')).toContain('textlink="$A$7"')
    const other = await part('xl/drawings/drawing2.xml')
    expect(other).toContain('textlink="Data!$A$7"')
    expect(other).toContain('textlink="$A$5"')
  })

  it('in charts of both kinds and in the ranges of a filtered chart', async () => {
    const part = await save([insert])
    expect(await part('xl/charts/chart1.xml')).toContain(
      '<c:f>Data!$A$7:$A$8</c:f><c15:sqref>Data!$A$7:$A$11</c15:sqref>',
    )
    expect(await part('xl/charts/chartEx1.xml')).toContain('<cx:f>Data!$A$7:$A$8</cx:f>')
  })

  it('in the cells of a form control, and leaves those of another sheet', async () => {
    const control = await (await save([insert]))('xl/ctrlProps/ctrlProp1.xml')
    expect(control).toContain('fmlaLink="$C$7" fmlaRange="Report!$A$5:$A$6"')
  })

  it('in the cell a query reads its parameter from', async () => {
    const connections = await (await save([insert]))('xl/connections.xml')
    expect(connections).toContain('cell="Data!$A$7"')
  })

  it('in the place of a pivot table, which keeps its size', async () => {
    const table = 'xl/pivotTables/pivotTable1.xml'
    const columns: StructuralOp = { kind: 'insert-cols', index: 2, count: 1 }
    expect(await (await save([columns]))(table)).toContain('ref="F10:H14"')
    await expect(save([{ ...columns, index: 5 }])).rejects.toThrow(/PivotTable/)
  })

  it('Inserting above moves both filters and deleting the gap fails', async () => {
    const part = await save([insert])
    expect(await part('xl/pivotTables/pivotTable1.xml')).toContain('ref="E12:G16"')
    const sheet = await part('xl/worksheets/sheet1.xml')
    expect(sheet).toContain('r="E9"')
    expect(sheet).toContain('r="E10"')
    await expect(save([insert, { kind: 'remove-rows', index: 10, count: 1 }])).rejects.toThrow(
      /PivotTable/,
    )
  })

  it('in the input cell of a data table, which is marked when it is deleted', async () => {
    const path = 'xl/worksheets/sheet1.xml'
    expect(await (await save([insert]))(path)).toMatch(/<f [^>]*ref="B8:B9"[^>]*r1="A7"/)
    const deleted = await (await save([{ kind: 'remove-rows', index: 4, count: 1 }]))(path)
    expect(deleted).toMatch(/<f [^>]*ref="B5:B6"[^>]*del1="1"/)
  })

  it('and a name, formula or text box whose cell is deleted reads #REF!', async () => {
    const part = await save([{ kind: 'remove-rows', index: 4, count: 1 }])
    const book = await part('xl/workbook.xml')
    expect(book).toContain('<definedName name="gone">Data!#REF!</definedName>')
    expect(book).toContain('<definedName name="part">Data!$A$4:$A$8</definedName>')
    expect(await part('xl/worksheets/sheet2.xml')).toContain('<f>SUM(Data!A5:A5)</f>')
    expect(await part('xl/drawings/drawing1.xml')).toContain('textlink="#REF!"')
  })
})

describe('notes with the same words', () => {
  const comments = 'xl/comments1.xml'
  const boxes = 'xl/drawings/vmlDrawing1.vml'

  it.each([
    ['in a save that says nothing of notes', undefined],
    ['in a save with the notes of the editor', [{ row: 4, text: 'same' }]],
  ])('keep each its own look when the first is deleted, %s', async (_, notes) => {
    const part = await save([{ kind: 'remove-rows', index: 4, count: 1 }], notes)
    expect(await part(comments)).toContain(note('A5', false))
    expect(await part(boxes)).toContain('_x0000_s1026"><v:fill')
    expect(await part(boxes)).not.toContain('_x0000_s1025')
  })

  it('stay behind when their cells go to another sheet', async () => {
    const from = { startRow: 4, endRow: 5, startColumn: 0, endColumn: 0 }
    const block = { kind: 'move-range', from, to: from } as const
    const part = await save([{ ...block, toSheet: 'Report' }])
    expect(await part(comments)).toBe(PARTS[comments])
    expect(await part(boxes)).toBe(PARTS[boxes])
    expect(await part('xl/worksheets/sheet2.xml')).toContain('<c r="A5"><v>1</v></c>')
  })

  it('a note edited and moved in one save keeps its box and picture', async () => {
    const part = await save([insert], [{ row: 7, text: 'edited' }])
    expect(await part(comments)).toMatch(/ref="A8"[\s\S]*edited/)
    expect(await part(boxes)).toMatch(/<v:fill o:relid="rId1"[\s\S]*<x:Row>7<\/x:Row>/)
  })

  it('a moved note keeps its picture when another one is written', async () => {
    const part = await save(
      [insert],
      [
        { row: 7, text: 'same' },
        { row: 9, text: 'new' },
      ],
    )
    const [first] = (await part(boxes)).match(/<v:shape\b[\s\S]*?<\/v:shape>/g)!
    expect(first).toContain('<x:Row>7</x:Row>')
    expect(first).toContain('<v:fill o:relid="rId1" type="frame"/>')
  })
})
