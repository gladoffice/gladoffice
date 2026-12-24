// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { beforeAll, describe, expect, it } from 'vitest'

import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '../src/gateway/xlsx-gateway'
import { applyChartEdit } from '../src/gateway/xlsx-chart'
import { applyFilterState } from '../src/gateway/xlsx-filter'
import { assertNoSheetConflicts } from '../src/gateway/xlsx-table-add'
import { placeSheetChild, sheetChild, sheetChildren } from '../src/glad/sheet-children'

const VIEW =
  '<customSheetViews><customSheetView guid="{0}"><pane ySplit="1" topLeftCell="A2" state="frozen"/>' +
  '<rowBreaks count="1" manualBreakCount="1"><brk id="9" max="16383" man="1"/></rowBreaks>' +
  '<pageMargins left="1" right="1" top="1" bottom="1" header="0" footer="0"/>' +
  '<printOptions gridLines="1"/><pageSetup orientation="portrait"/>' +
  '<headerFooter><oddHeader>&amp;CView</oddHeader></headerFooter><autoFilter ref="A1:B3"/>' +
  '</customSheetView></customSheetViews>'
const DATA_BAR =
  '<conditionalFormatting sqref="B1:B3"><cfRule type="dataBar" priority="1"><dataBar>' +
  '<cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar><extLst>' +
  '<ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"><x14:id xmlns:x14="x14">{1}</x14:id></ext>' +
  '</extLst></cfRule></conditionalFormatting>'
/** as many files have it: no dimension, a saved view, a data bar with an extension of its own */
const SHEET =
  '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<sheetPr><outlinePr summaryBelow="0"/></sheetPr><sheetData>' +
  [1, 2, 3]
    .map((r) => `<row r="${r}"><c r="A${r}"><v>${r}</v></c><c r="B${r}"><v>${r}</v></c></row>`)
    .join('') +
  `</sheetData><sheetProtection sheet="1"/>${VIEW}${DATA_BAR}</worksheet>`

let book: Buffer
beforeAll(async () => {
  const zip = new JSZip()
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const rels = 'http://schemas.openxmlformats.org/package/2006/relationships'
  zip.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      `<Override PartName="/xl/workbook.xml" ContentType="${type}sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}worksheet+xml"/></Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  )
  zip.file('xl/worksheets/sheet1.xml', SHEET)
  book = await zip.generateAsync({ type: 'nodebuffer' })
})

const sheetName = 'S'
const at = { fromRow: 5, fromColumn: 5, toRow: 8, toColumn: 8 }
const offsets = { fromRowOffset: 0, fromColumnOffset: 0, toRowOffset: 0, toColumnOffset: 0 }
const range = { startRow: 5, startColumn: 0, endRow: 6, endColumn: 0 }
type Plan = Parameters<typeof planCellEditsToXlsx>

/** The sheet after a save, given by the planner's argument places. */
async function saved(edits: Plan[1], rest: Partial<Record<number, unknown>>): Promise<string> {
  const args: unknown[] = [await createBufferEntrySource(book), edits]
  for (const [index, value] of Object.entries(rest)) args[Number(index)] = value
  const plan = await planCellEditsToXlsx(...(args as unknown as Plan))
  const { buffer } = await assembleWithJsZip(book, plan)
  return (await JSZip.loadAsync(buffer)).file('xl/worksheets/sheet1.xml')!.async('text')
}

const cases: readonly [string, string, Plan[1], Partial<Record<number, unknown>>][] = [
  [
    'a typed number',
    'dimension',
    [{ sheetName, row: 0, column: 0, writeValue: true, cell: { value: 5 } }],
    {},
  ],
  [
    'a merge',
    'mergeCells',
    [],
    { 2: [{ sheetName, ops: [{ kind: 'merge-cells', range: { ...range, endColumn: 1 } }] }] },
  ],
  [
    'a filter',
    'autoFilter',
    [],
    {
      5: [
        {
          sheetName,
          filter: { range: { startRow: 0, startColumn: 0, endRow: 2, endColumn: 1 }, columns: [] },
          hiddenRows: [],
          visibilityRange: { startRow: 1, startColumn: 0, endRow: 2, endColumn: 1 },
        },
      ],
    },
  ],
  [
    'a link',
    'hyperlinks',
    [],
    { 6: [{ sheetName, edits: [{ row: 5, column: 0, target: 'https://example.com/' }] }] },
  ],
  [
    'a validation',
    'dataValidations',
    [],
    {
      8: [
        {
          sheetName,
          append: true,
          rules: [
            {
              ranges: [range],
              rule: { type: 'whole', operator: 'between', formula1: '1', formula2: '9' },
            },
          ],
        },
      ],
    },
  ],
  [
    'a shape',
    'drawing',
    [],
    {
      11: [
        {
          sheetName,
          anchor: { ...at, ...offsets },
          shape: { shapeType: 'rect', fillColor: '#FF0000' },
        },
      ],
    },
  ],
  ['a print option', 'printOptions', [], { 12: [{ sheetName, printHeadings: true }] }],
  ['narrow margins', 'pageMargins', [], { 12: [{ sheetName, margins: 'narrow' }] }],
  ['landscape', 'pageSetup', [], { 12: [{ sheetName, orientation: 'landscape' }] }],
  ['a header', 'headerFooter', [], { 12: [{ sheetName, header: { center: 'Own' } }] }],
  ['a page break', 'rowBreaks', [], { 12: [{ sheetName, rowBreaks: [2] }] }],
  [
    'a note',
    'legacyDrawing',
    [],
    { 13: [{ sheetName, notes: [{ row: 5, column: 0, author: 'me', text: 'hi' }] }] },
  ],
  [
    'a table',
    'tableParts',
    [{ sheetName, row: 5, column: 0, writeValue: true, cell: { value: 'h' } }],
    { 14: [{ sheetName, area: range, name: 'T', columnNames: ['h'], bandedRows: true }] },
  ],
  [
    'a sparkline',
    'extLst',
    [],
    { 19: [{ sheetName, type: 'line', cells: [{ cell: 'D1', sourceRef: 'S!A1:B1' }] }] },
  ],
]

describe("the order of a sheet's elements", () => {
  it.each(cases)(
    '%s goes to its place, a data bar and a saved view stay as they are',
    async (_, name, edits, rest) => {
      const xml = await saved(edits, rest)
      expect([...sheetChildren(xml)].filter((child) => child.name === name)).toHaveLength(1)
      expect(xml).toContain(VIEW)
      expect(xml).toContain(DATA_BAR)
    },
  )

  it("a saved view's filter is not the sheet's: a table may stand there", () => {
    expect(sheetChild(SHEET, 'autoFilter')).toBeUndefined()
    expect(sheetChild(SHEET, 'conditionalFormatting')).toBe(DATA_BAR)
    const area = { startRow: 0, endRow: 2, startColumn: 0, endColumn: 1 }
    expect(() => assertNoSheetConflicts({ name: 'T', area }, SHEET)).not.toThrow()
    const own = placeSheetChild(SHEET, 'autoFilter', '<autoFilter ref="A1:B3"/>')
    expect(() => assertNoSheetConflicts({ name: 'T', area }, own)).toThrow('auto-filter')
  })

  it('a new filter goes after the scenarios and before what sorts by it', () => {
    const range = { startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 }
    const state = {
      sheetName,
      filter: { range, columns: [] },
      visibilityRange: range,
      hiddenRows: [],
    }
    const sheet =
      '<worksheet><sheetData/><scenarios><scenario/></scenarios><sortState ref="A2"/></worksheet>'
    expect(applyFilterState(sheet, state)).toContain(
      '</scenarios><autoFilter ref="A1:A2"/><sortState',
    )
  })

  it("a doughnut's hole size goes after its series, whose own extension stays whole", () => {
    const ext = '<c:extLst><c:ext uri="{1}"/></c:extLst>'
    const series = `<c:ser><c:idx val="0"/>${ext}</c:ser>`
    const size = (own: string) =>
      applyChartEdit(
        `<c:chart><c:plotArea><c:doughnutChart>${series}${own}</c:doughnutChart></c:plotArea></c:chart>`,
        { chartPath: 'xl/charts/chart1.xml', holeSizePct: 40 },
      )
    expect(size('')).toContain(`${series}<c:holeSize val="40"/></c:doughnutChart>`)
    expect(size(ext)).toContain(`${series}<c:holeSize val="40"/>${ext}</c:doughnutChart>`)
  })

  it('an element goes before the form controls an AlternateContent holds, and after its like', () => {
    const controls =
      '<mc:AlternateContent><mc:Choice Requires="x14"><controls/></mc:Choice></mc:AlternateContent>'
    const sheet = `<worksheet><sheetData/>${DATA_BAR}${controls}</worksheet>`
    expect(placeSheetChild(sheet, 'drawing', '<drawing/>')).toContain(`<drawing/>${controls}`)
    expect(placeSheetChild(sheet, 'conditionalFormatting', '<conditionalFormatting/>')).toContain(
      `${DATA_BAR}<conditionalFormatting/>`,
    )
    expect(placeSheetChild(sheet, 'tableParts', '<tableParts/>')).toContain(
      `${controls}<tableParts/>`,
    )
  })
})
