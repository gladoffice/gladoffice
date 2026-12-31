// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Home and Insert commands on an OPENED file (ribbon-ops-harness.ts): Insert/Delete Cells,
// Insert Chart (every type), PivotChart, Pictures, Format as Table and Import CSV. Each
// test checks the grid or the edit journal the save writes from (toSaveVisualAdds,
// tableAdds), and that Undo takes the edit back.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { UniverSheetsTablePlugin } from '@univerjs/sheets-table'
import '@univerjs/sheets-table/facade'
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import {
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { buildEditFixture } from './fixture-builder'
import { toSaveVisualAdds } from '../src/renderer/edit-journal-visuals'
import { runCellsChoice } from '../src/renderer/insert-delete-cells'
import {
  handleInsertChart,
  insertAiChartVisual,
  handleInsertPivotChart,
  type VisualActionContext,
} from '../src/renderer/visual-actions'
import type { DataToolsContext } from '../src/renderer/data-tools-actions'
import { handleRibbonCommand, type RibbonCommandContext } from '../src/renderer/ribbon-actions'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'
import { workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
const tables: ReturnType<typeof workbookFixture>[] = []
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
  tables.splice(0).forEach((entry) => entry.dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

type Fixture = ReturnType<typeof ribbonOpsFixture>

/** The opened-file fixture with its visual context reporting messages. */
function fixture(): Fixture {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  const visualContext = f.ribbon.visualContext
  f.ribbon.visualContext = () =>
    ({
      ...visualContext(),
      setMessage: (message: string) => f.messages.push(message),
      pivotContext: () => ({
        univerRef: f.refs.univerRef,
        lazyWorkbookRef: f.refs.lazyWorkbookRef,
        setMessage: (message: string) => f.messages.push(message),
        setPendingEdits: () => {},
      }),
    }) as unknown as VisualActionContext
  return f
}

const values = (f: Fixture, a1: string) =>
  f
    .sheet()
    .getRange(a1)
    .getValues()
    .map((row) => row.map((cell) => cell ?? null))
const undo = async (f: Fixture) => {
  await f.runtime.univerAPI.undo()
  await settle()
}
/** A1:B2 = 1..4. */
const grid = (f: Fixture) =>
  f
    .sheet()
    .getRange('A1:B2')
    .setValues([
      [1, 2],
      [3, 4],
    ])

describe('Home › Insert Cells / Delete Cells', () => {
  it('insert-cells on a cell range opens the Insert dialog and changes nothing yet', async () => {
    const f = fixture()
    grid(f)
    f.select('A1')
    await f.run('insert-cells')
    expect(f.dialogs).toEqual([{ kind: 'cells', mode: 'insert' }])
    expect(values(f, 'A1:B2')).toEqual([
      [1, 2],
      [3, 4],
    ])
  })

  it('insert-cells then the dialog’s shift-down choice pushes the cells down, and undoes', async () => {
    const f = fixture()
    grid(f)
    f.select('A1')
    await f.run('insert-cells')
    runCellsChoice(
      f.runtime,
      f.dialogs[0]!.kind === 'cells' ? 'insert' : 'delete',
      'shift-vertical',
    )
    await settle()
    expect(values(f, 'A1:B3')).toEqual([
      [null, 2],
      [1, 4],
      [3, null],
    ])
    await undo(f)
    expect(values(f, 'A1:B2')).toEqual([
      [1, 2],
      [3, 4],
    ])
  })

  it('insert-cells on whole rows inserts the rows at once without a dialog, and undoes', async () => {
    const f = fixture()
    grid(f)
    f.select('A2:J2')
    await f.run('insert-cells')
    expect(f.dialogs).toEqual([])
    expect(values(f, 'A1:B3')).toEqual([
      [1, 2],
      [null, null],
      [3, 4],
    ])
    await undo(f)
    expect(values(f, 'A2:B2')).toEqual([[3, 4]])
  })

  it('delete-cells on a cell range opens the Delete dialog', async () => {
    const f = fixture()
    grid(f)
    f.select('B1')
    await f.run('delete-cells')
    expect(f.dialogs).toEqual([{ kind: 'cells', mode: 'delete' }])
    expect(values(f, 'A1:B2')).toEqual([
      [1, 2],
      [3, 4],
    ])
  })

  it('delete-cells on whole columns removes the columns at once, and undoes', async () => {
    const f = fixture()
    grid(f)
    // column B: the Total sheet's formula reads Data!A1, which a delete of A would orphan
    f.select('B1:B40')
    await f.run('delete-cells')
    expect(f.dialogs).toEqual([])
    expect(values(f, 'A1:B2')).toEqual([
      [1, null],
      [3, null],
    ])
    await undo(f)
    expect(values(f, 'A1:B2')).toEqual([
      [1, 2],
      [3, 4],
    ])
  })
})

describe('Insert › Charts', () => {
  /** A1:C4: a header row, three quarters, two numeric series. */
  const data = (f: Fixture) =>
    f
      .sheet()
      .getRange('A1:C4')
      .setValues([
        ['Quarter', 'North', 'South'],
        ['Q1', 3, 4],
        ['Q2', 5, 6],
        ['Q3', 7, 8],
      ])

  it('a chart of dates has the format of its cells before it is saved', async () => {
    const f = fixture()
    const day = (v: number) => ({ v, s: { n: { pattern: 'd mmm' } } })
    f.sheet()
      .getRange('A1:B4')
      .setValues([
        [{ v: '' }, { v: 'Sales' }],
        [day(45351), { v: 4 }],
        [day(45352), { v: 5 }],
        [day(45353), { v: 6 }],
      ])
    f.select('A1:B4')
    const ctx = f.ribbon.visualContext()
    await handleInsertChart(ctx, 'column')
    await insertAiChartVisual(ctx, ctx.univerRef.current!, f.state, {
      op: 'add_chart',
      sheetId: f.sheet().getSheetId(),
      chartType: 'line',
      dataRange: 'A1:B4',
    })
    const formats = f.state.editJournal.visualAdds.map(
      (visual) => visual.chart!.series[0]!.categoryFormat,
    )
    expect(formats).toEqual(['d mmm', 'd mmm'])
    expect(toSaveVisualAdds(f.state.editJournal)[0]!.chart!.series[0]!.categoryFormat).toBe('d mmm')
  })

  it('a chart read that outlives its workbook adds nothing', async () => {
    const f = fixture()
    data(f)
    f.select('A1:C4')
    const ctx = f.ribbon.visualContext()
    const pending = handleInsertChart(ctx, 'column')
    ctx.lazyWorkbookRef.current = null
    await pending
    expect(f.state.editJournal.visualAdds).toHaveLength(0)
  })

  it.each([
    ['column', ['barChart'], 'col'],
    ['bar', ['barChart'], 'bar'],
    ['line', ['lineChart'], undefined],
    ['area', ['areaChart'], undefined],
    ['pie', ['pieChart'], undefined],
    ['doughnut', ['doughnutChart'], undefined],
    ['radar', ['radarChart'], undefined],
    ['combo', ['barChart', 'lineChart'], 'col'],
  ] as const)(
    'insert-chart:%s adds that chart over the selection to the saved visuals',
    async (kind, chartTypes, barDirection) => {
      const f = fixture()
      data(f)
      f.select('A1:C4')
      await f.run(`insert-chart:${kind}`)
      await vi.waitFor(() => expect(f.state.editJournal.visualAdds).toHaveLength(1))
      const visual = f.state.editJournal.visualAdds[0]!
      expect(visual.chart?.chartTypes).toEqual(chartTypes)
      expect(visual.chart?.barDirection).toBe(barDirection)
      expect(visual.chart?.series.map((series) => series.name)).toEqual(['North', 'South'])
      expect(visual.chart?.series[0]?.categories).toEqual(['Q1', 'Q2', 'Q3'])
      expect(visual.chart?.series[1]?.valuesRef).toMatch(/\$C\$2:\$C\$4/)
      // anchored right of the data
      expect(visual.anchor.fromColumn).toBe(4)
      expect(toSaveVisualAdds(f.state.editJournal)).toHaveLength(1)
    },
  )

  it('insert-chart:scatter reads the X values from the first column', async () => {
    const f = fixture()
    f.sheet()
      .getRange('A1:B4')
      .setValues([
        ['X', 'Y'],
        [1, 10],
        [2, 20],
        [3, 30],
      ])
    f.select('A1:B4')
    await f.run('insert-chart:scatter')
    await vi.waitFor(() => expect(f.state.editJournal.visualAdds).toHaveLength(1))
    const chart = f.state.editJournal.visualAdds[0]!.chart!
    expect(chart.chartTypes).toEqual(['scatterChart'])
    expect(chart.series).toHaveLength(1)
    expect(chart.series[0]!.values).toEqual([10, 20, 30])
  })

  it('an inserted chart undoes, and a selection without numbers inserts nothing', async () => {
    const f = fixture()
    data(f)
    f.select('A1:C4')
    await f.run('insert-chart:line')
    await vi.waitFor(() => expect(f.state.editJournal.visualAdds).toHaveLength(1))
    await undo(f)
    expect(f.state.editJournal.visualAdds).toHaveLength(0)
    f.select('A1:A4')
    await f.run('insert-chart:column')
    expect(f.state.editJournal.visualAdds).toHaveLength(0)
    expect(f.messages.at(-1)).toMatch(/numer/i)
  })
})

describe('Insert › PivotChart', () => {
  const PIVOT_PATH = 'xl/pivotTables/pivotTable1.xml'
  const PIVOT_XML =
    '<pivotTableDefinition name="PivotTable1" cacheId="1">' +
    '<location ref="E1:F5" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/>' +
    '<pivotFields count="2">' +
    '<pivotField axis="axisRow" showAll="0"><items count="4">' +
    '<item x="0"/><item x="1"/><item x="2"/><item t="default"/></items></pivotField>' +
    '<pivotField dataField="1" showAll="0"/>' +
    '</pivotFields>' +
    '<rowFields count="1"><field x="0"/></rowFields>' +
    '<rowItems count="4"><i><x/></i><i><x v="1"/></i><i><x v="2"/></i>' +
    '<i t="grand"><x/></i></rowItems>' +
    '<colItems count="1"><i/></colItems>' +
    '<dataFields count="1"><dataField name="Sum of Sales" fld="1"/></dataFields>' +
    '</pivotTableDefinition>'
  const CACHE_XML =
    '<pivotCacheDefinition>' +
    '<cacheSource type="worksheet"><worksheetSource ref="A1:B7" sheet="Data"/></cacheSource>' +
    '<cacheFields count="2">' +
    '<cacheField name="Region"><sharedItems count="3">' +
    '<s v="East"/><s v="West"/><s v="South"/></sharedItems></cacheField>' +
    '<cacheField name="Sales"><sharedItems containsString="0" containsNumber="1"/></cacheField>' +
    '</cacheFields>' +
    '</pivotCacheDefinition>'

  /** A file pivot whose output E1:F5 sits on the Data sheet. */
  const withPivot = (f: Fixture) => {
    f.sheet()
      .getRange('E1:F5')
      .setValues([
        ['Region', 'Sum of Sales'],
        ['East', 50],
        ['West', 30],
        ['South', 10],
        ['Grand Total', 90],
      ])
    const meta = f.state.file.sheets.find((sheet) => sheet.id === 'data')!
    Object.assign(meta, {
      pivotTables: [{ path: PIVOT_PATH, name: 'PivotTable1', outputRef: 'E1:F5' }],
    })
    f.state.pivotDefinitions.set(PIVOT_PATH, parsePivotDefinition(PIVOT_XML, CACHE_XML) as never)
  }

  it('a PivotChart read that outlives its workbook adds nothing', async () => {
    const f = fixture()
    withPivot(f)
    f.select('E2')
    const ctx = f.ribbon.visualContext()
    const pending = handleInsertPivotChart(ctx, 'column')
    ctx.lazyWorkbookRef.current = null
    await pending
    expect(f.state.editJournal.visualAdds).toHaveLength(0)
  })

  it.each([
    ['column', ['barChart'], 'col'],
    ['bar', ['barChart'], 'bar'],
    ['line', ['lineChart'], undefined],
    ['pie', ['pieChart'], undefined],
    ['doughnut', ['doughnutChart'], undefined],
    ['radar', ['radarChart'], undefined],
  ] as const)(
    'insert-pivot-chart:%s charts the pivot under the cursor without its grand total',
    async (kind, chartTypes, barDirection) => {
      const f = fixture()
      withPivot(f)
      f.select('F3')
      await f.run(`insert-pivot-chart:${kind}`)
      await vi.waitFor(() => expect(f.state.editJournal.visualAdds).toHaveLength(1))
      const visual = f.state.editJournal.visualAdds[0]!
      expect(visual.chart?.chartTypes).toEqual(chartTypes)
      expect(visual.chart?.barDirection).toBe(barDirection)
      expect(visual.chart?.series[0]).toMatchObject({
        name: 'Sum of Sales',
        categories: ['East', 'West', 'South'],
        values: [50, 30, 10],
      })
      expect(visual.chart?.series[0]?.valuesRef).toMatch(/\$F\$2:\$F\$4/)
      // placed in the blank space right of the pivot
      expect(visual.anchor.fromColumn).toBe(7)
      expect(toSaveVisualAdds(f.state.editJournal)).toHaveLength(1)
    },
  )

  it.each([
    ['column', '<c:barDir val="col"/>'],
    ['bar', '<c:barDir val="bar"/>'],
    ['line', '<c:lineChart>'],
    ['pie', '<c:pieChart>'],
    ['doughnut', '<c:doughnutChart>'],
    ['radar', '<c:radarChart>'],
  ] as const)(
    'insert-pivot-chart:%s saves a chart part of that type over the pivot output',
    async (kind, marker) => {
      const f = fixture()
      withPivot(f)
      f.select('F3')
      await f.run(`insert-pivot-chart:${kind}`)
      await vi.waitFor(() => expect(f.state.editJournal.visualAdds).toHaveLength(1))
      // the save maps each journal addition to its sheet name (web/save-plan.ts)
      const additions = toSaveVisualAdds(f.state.editJournal).map((addition) => ({
        sheetName: 'Data',
        anchor: addition.anchor,
        chart: addition.chart,
        shape: addition.shape,
        image: addition.image,
      }))
      const source = await createBufferEntrySource(await buildEditFixture())
      const plan = await planCellEditsToXlsx(
        source,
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
        additions,
      )
      // the edit fixture already ships chart1.xml
      const chartXml = plan.added.get('xl/charts/chart2.xml')!
      expect(chartXml).toContain(marker)
      expect(chartXml).toMatch(/<c:f>'?Data'?!\$F\$2:\$F\$4<\/c:f>/)
      expect(chartXml).toContain('<c:v>East</c:v>')
      expect(chartXml).not.toContain('<c:v>90</c:v>')
    },
  )

  it.each(['column', 'radar'] as const)('an inserted %s PivotChart undoes', async (kind) => {
    const f = fixture()
    withPivot(f)
    f.select('E1')
    await f.run(`insert-pivot-chart:${kind}`)
    await vi.waitFor(() => expect(f.state.editJournal.visualAdds).toHaveLength(1))
    await undo(f)
    expect(f.state.editJournal.visualAdds).toHaveLength(0)
    expect(toSaveVisualAdds(f.state.editJournal)).toEqual([])
  })

  it('insert-pivot-chart outside a pivot says so and inserts nothing', async () => {
    const f = fixture()
    withPivot(f)
    f.select('A10')
    await f.run('insert-pivot-chart:column')
    expect(f.state.editJournal.visualAdds).toHaveLength(0)
    expect(f.messages).toHaveLength(1)
  })

  it('an inserted PivotChart undoes', async () => {
    const f = fixture()
    withPivot(f)
    f.select('E1')
    await f.run('insert-pivot-chart:pie')
    await vi.waitFor(() => expect(f.state.editJournal.visualAdds).toHaveLength(1))
    await undo(f)
    expect(f.state.editJournal.visualAdds).toHaveLength(0)
  })
})

/** Answers the next file picker the command opens with `file`. */
function pickFile(file: File) {
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
    this: HTMLInputElement,
  ) {
    Object.defineProperty(this, 'files', { value: [file] })
    this.onchange?.(new Event('change'))
  })
}

describe('Insert › Pictures', () => {
  it('insert-picture adds the picked picture at the active cell for the save, and undoes', async () => {
    // jsdom does not decode images: report a 96 x 48 picture once its source is set
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 96
        naturalHeight = 48
        onload: (() => void) | null = null
        set src(_: string) {
          setTimeout(() => this.onload?.(), 0)
        }
      },
    )
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
    pickFile(new File([bytes], 'logo.png', { type: 'image/png' }))
    const f = fixture()
    f.select('C3')
    await f.run('insert-picture')
    await vi.waitFor(() => expect(f.state.editJournal.visualAdds).toHaveLength(1))
    const saved = toSaveVisualAdds(f.state.editJournal)
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({
      sheetId: 'data',
      anchor: { fromRow: 2, fromColumn: 2 },
      image: { mediaType: 'image/png', base64: Buffer.from(bytes).toString('base64') },
    })
    await undo(f)
    expect(toSaveVisualAdds(f.state.editJournal)).toEqual([])
  })

  it('insert-picture refuses a file that is not a picture', async () => {
    pickFile(new File(['hello'], 'notes.txt', { type: 'text/plain' }))
    const f = fixture()
    f.select('A1')
    await f.run('insert-picture')
    expect(f.state.editJournal.visualAdds).toHaveLength(0)
    expect(f.messages).toHaveLength(1)
  })
})

describe('Home › Format as Table', () => {
  /** An opened file with Univer's filter and table plugins, as the App loads them. */
  const tableFixture = () => {
    const f = workbookFixture(true, false, undefined, (univer) => {
      univer.registerPlugin(UniverSheetsFilterPlugin)
      univer.registerPlugin(UniverSheetsTablePlugin)
    })
    const messages: string[] = []
    const data = {
      univerRef: f.refs.univerRef,
      lazyWorkbookRef: f.refs.lazyWorkbookRef,
      setMessage: (message: string) => void messages.push(message),
      setPendingEdits: () => {},
    } as unknown as DataToolsContext
    const ribbon = {
      univerRef: f.refs.univerRef,
      lazyWorkbookRef: f.refs.lazyWorkbookRef,
      setMessage: data.setMessage,
      dataToolsContext: () => data,
    } as unknown as RibbonCommandContext
    tables.push(f)
    return { f, ribbon, messages, sheet: f.workbook.getSheetBySheetId('data')! }
  }

  it('format-as-table turns the region around the cell into a TableStyleMedium2 table for the save', () => {
    const { f, ribbon, messages, sheet } = tableFixture()
    sheet.getRange('A1:B3').setValues([
      ['Name', 'Score'],
      ['Ada', 9],
      ['Alan', 8],
    ])
    f.workbook.setActiveSheet(sheet)
    sheet.setActiveRange(sheet.getRange('B2'))
    handleRibbonCommand(ribbon, 'format-as-table')
    expect(f.state.editJournal.tableAdds).toHaveLength(1)
    expect(f.state.editJournal.tableAdds[0]).toMatchObject({
      sheetId: 'data',
      area: { startRow: 0, startColumn: 0, endRow: 2, endColumn: 1 },
      columnNames: ['Name', 'Score'],
      style: 'TableStyleMedium2',
    })
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatch(/table/i)
  })

  it('format-as-table over the sheet auto-filter is refused and adds no table', () => {
    const { f, ribbon, messages, sheet } = tableFixture()
    sheet.getRange('A1:B3').setValues([
      ['Name', 'Score'],
      ['Ada', 9],
      ['Alan', 8],
    ])
    sheet.getRange('A1:B3').createFilter()
    sheet.setActiveRange(sheet.getRange('A1:B3'))
    handleRibbonCommand(ribbon, 'format-as-table')
    expect(f.state.editJournal.tableAdds).toHaveLength(0)
    expect(messages).toHaveLength(1)
  })
})

describe('Data › From Text/CSV', () => {
  it('import-csv writes the picked file at the active cell, numbers as numbers, and undoes', async () => {
    pickFile(new File(['name,score\nAda,9\nAlan,8.5\n'], 'scores.csv', { type: 'text/csv' }))
    const f = fixture()
    f.select('B2')
    // the ribbon button asks the delimiter first; Automatic runs the delimiter rule
    await f.run('import-csv')
    expect(f.dialogs).toEqual([{ kind: 'csv-delimiter', reopen: false }])
    await f.run('import-csv:')
    await vi.waitFor(() =>
      expect(values(f, 'B2:C4')).toEqual([
        ['name', 'score'],
        ['Ada', 9],
        ['Alan', 8.5],
      ]),
    )
    expect(f.messages.at(-1)).toMatch(/3/)
    await undo(f)
    expect(values(f, 'B2:C4')).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ])
  })

  // spreadsheet.md, CSV delimiter
  it('From Text/CSV takes the chosen delimiter', async () => {
    pickFile(new File(['a,b;c\nd,e;f\n'], 'mixed.csv', { type: 'text/csv' }))
    const f = fixture()
    f.select('A1')
    await f.run('import-csv:;')
    await vi.waitFor(() =>
      expect(values(f, 'A1:B2')).toEqual([
        ['a,b', 'c'],
        ['d,e', 'f'],
      ]),
    )
    // and the chosen decimal (spreadsheet.md, CSV decimal separator)
    pickFile(new File(['1,5;2\n'], 'prices.csv', { type: 'text/csv' }))
    await f.run('import-csv:;:,')
    await vi.waitFor(() => expect(values(f, 'A1:B1')).toEqual([[1.5, 2]]))
  })

  it('import-csv of an empty file says so and writes nothing', async () => {
    pickFile(new File([''], 'empty.csv', { type: 'text/csv' }))
    const f = fixture()
    f.select('B2')
    await f.run('import-csv:')
    await vi.waitFor(() => expect(f.messages).toHaveLength(1))
    expect(values(f, 'B2:B3')).toEqual([[null], [null]])
  })
})
