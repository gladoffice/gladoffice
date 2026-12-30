// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Chart Design tab through the real dispatcher (handleRibbonCommand) and the
// production chart edit handler (applyChartEdit): each command's edit lands in the
// journal and in the chart part the save writes. chart-layout:* has its own file
// (chart-layout-parity.test.ts); this one covers the other Chart Design commands.
import JSZip from 'jszip'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { buildChartXml, type ChartAdd } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import type { ChartSeriesVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'
import { toSaveChartEdits } from '../src/renderer/edit-journal'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import {
  applyChartEdit,
  applyShapeEdit,
  type VisualSyncContext,
} from '../src/renderer/visual-edit-sync'
import { CHART_PALETTES } from '../src/renderer/app-constants'
import { runChromeCommand } from '../src/chrome/commands'
import { EMPTY_SNAPSHOT, type ChromeDialog } from '../src/chrome/types'
import { buildEditFixture } from './fixture-builder'
import { parityWorkbook } from './parity-workbook'

const CHART_PATH = 'xl/charts/chart1.xml'
const books: ReturnType<typeof parityWorkbook>[] = []
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
})

const SERIES: ChartAdd['series'] = [
  { name: 'North', categories: ['Q1', 'Q2'], values: [3, 5], valuesRef: 'Data!$B$2:$B$3' },
  { name: 'South', categories: ['Q1', 'Q2'], values: [4, 6], valuesRef: 'Data!$C$2:$C$3' },
]

function chartXml(overrides: Partial<ChartAdd> = {}): string {
  return buildChartXml({
    chartType: 'column',
    title: 'Quarterly sales',
    legend: 'bottom',
    series: SERIES,
    ...overrides,
  })
}

interface ChartSelection {
  isPie: boolean
  canLabel: boolean
  seriesCount?: number
  categoryCount?: number
  series?: ChartSeriesVisualState[]
}

/** A workbook with one file chart, wired to the production chart and shape edit handlers. */
function boot(xml: string, chart: ChartSelection | null = { isPie: false, canLabel: true }) {
  const book = parityWorkbook({ 0: { 0: { v: 'kept' } } })
  books.push(book)
  const visual = {
    id: 'chart-1',
    sheetId: 'sheet-1',
    kind: 'chart',
    chartPath: CHART_PATH,
    drawingPath: 'xl/drawings/drawing1.xml',
    drawingIndex: 0,
  } as WorkbookVisualObject
  Object.assign(book.state, { file: { visuals: [visual] } })
  const visualContext: VisualSyncContext = {
    adapterRef: { current: {} as InMemoryWorkbookAdapter },
    univerRef: book.data.univerRef,
    lazyWorkbookRef: book.data.lazyWorkbookRef,
    chartSyncRef: { current: { timer: null, dirty: new Map() } },
    setMessage: (message) => book.messages.push(message),
    setPendingEdits() {},
    refreshLazyVisuals: () => {},
    refreshDemoVisuals: () => {},
  }
  book.ribbon.lazyWorkbookRef = book.data.lazyWorkbookRef
  book.ribbon.chartEditRef = {
    current: (editKey, edit) => applyChartEdit(visualContext, editKey, edit),
  }
  book.ribbon.shapeEditRef = {
    current: (visualId, changes) => void applyShapeEdit(visualContext, visualId, changes),
  }
  book.ribbon.selectedVisual = chart ? visual : null
  book.ribbon.selectedChart = chart && {
    isPie: chart.isPie,
    canLabel: chart.canLabel,
    seriesCount: chart.seriesCount ?? 2,
    categoryCount: chart.categoryCount ?? 2,
    series: chart.series ?? [],
  }
  const save = async () => {
    const zip = await JSZip.loadAsync(await buildEditFixture())
    zip.file(CHART_PATH, xml)
    const original = await zip.generateAsync({ type: 'nodebuffer' })
    const saved = await applyCellEditsToXlsx(
      original,
      [],
      [],
      toSaveChartEdits(book.state.editJournal),
    )
    const output = await JSZip.loadAsync(saved.buffer)
    return await output.file(CHART_PATH)!.async('string')
  }
  const pending = () => book.state.editJournal.chartEdits.get(CHART_PATH)
  return { book, save, pending }
}

const run = (book: ReturnType<typeof parityWorkbook>, command: string) =>
  handleRibbonCommand(book.ribbon, command)

describe('Chart Design › Change Chart Type', () => {
  it.each([
    ['bar', '<c:barDir val="bar"/>'],
    ['line', '<c:lineChart>'],
    ['area', '<c:areaChart>'],
    ['pie', '<c:pieChart>'],
    ['doughnut', '<c:doughnutChart>'],
  ] as const)('chart-type-%s rewrites the plot in the saved chart', async (type, marker) => {
    const { book, save } = boot(chartXml())
    run(book, `chart-type-${type}`)
    const chart = await save()
    expect(chart).toContain(marker)
    expect(chart).toContain('Data!$B$2:$B$3')
    expect(chart).toContain('Quarterly sales')
  })

  it('chart-type-column turns a bar chart back into columns', async () => {
    const { book, save } = boot(chartXml({ chartType: 'bar' }))
    run(book, 'chart-type-column')
    expect(await save()).toContain('<c:barDir val="col"/>')
  })

  it('an unknown chart type and a missing chart selection change nothing', async () => {
    const { book, pending } = boot(chartXml())
    run(book, 'chart-type-funnel')
    expect(pending()).toBeUndefined()
    const none = boot(chartXml(), null)
    run(none.book, 'chart-type-bar')
    expect(none.pending()).toBeUndefined()
  })
})

describe('Chart Design › Legend', () => {
  it.each([
    ['right', 'r'],
    ['left', 'l'],
    ['top', 't'],
    ['bottom', 'b'],
  ] as const)('chart-legend:%s places the legend', async (place, pos) => {
    const { book, save } = boot(chartXml({ legend: place === 'bottom' ? 'right' : 'bottom' }))
    run(book, `chart-legend:${place}`)
    expect(await save()).toContain(`<c:legendPos val="${pos}"/>`)
  })

  it('chart-legend:none removes the legend', async () => {
    const { book, save } = boot(chartXml())
    run(book, 'chart-legend:none')
    expect(await save()).not.toContain('<c:legend>')
  })

  it('Undo after chart-legend restores the saved legend and Redo places it again', async () => {
    const { book, save } = boot(chartXml({ legend: 'bottom' }))
    run(book, 'chart-legend:top')
    expect(await save()).toContain('<c:legendPos val="t"/>')
    await book.univerAPI.undo()
    const undone = await save()
    expect(undone).toContain('<c:legendPos val="b"/>')
    expect(undone).not.toContain('<c:legendPos val="t"/>')
    await book.univerAPI.redo()
    expect(await save()).toContain('<c:legendPos val="t"/>')
  })
})

describe('Chart Design › Data Labels', () => {
  it('chart-labels:value shows the values', async () => {
    const { book, save } = boot(chartXml())
    run(book, 'chart-labels:value')
    expect(await save()).toContain('<c:showVal val="1"/>')
  })

  it('chart-labels:none removes the labels', async () => {
    const { book, save } = boot(chartXml({ dataLabels: 'value' }))
    run(book, 'chart-labels:none')
    expect(await save()).not.toContain('<c:dLbls>')
  })

  it('chart-labels:category-percent shows category and percentage on a pie', async () => {
    const { book, save } = boot(chartXml({ chartType: 'pie' }), { isPie: true, canLabel: true })
    run(book, 'chart-labels:category-percent')
    const chart = await save()
    expect(chart).toContain('<c:showCatName val="1"/>')
    expect(chart).toContain('<c:showPercent val="1"/>')
  })

  it('chart-labels:percent shows the percentage', async () => {
    const { book, save } = boot(chartXml({ chartType: 'pie' }), { isPie: true, canLabel: true })
    run(book, 'chart-labels:percent')
    expect(await save()).toContain('<c:showPercent val="1"/>')
  })

  it('a chart family that cannot take labels gets no label edit', () => {
    const { book, pending } = boot(chartXml(), { isPie: false, canLabel: false })
    run(book, 'chart-labels:value')
    expect(pending()).toBeUndefined()
  })
})

describe('Chart Design › Grouping', () => {
  it.each([
    ['stacked', 'clustered'],
    ['percentStacked', 'clustered'],
    ['clustered', 'stacked'],
  ] as const)('chart-grouping:%s rewrites the bar grouping', async (grouping, from) => {
    const { book, save } = boot(chartXml({ grouping: from }))
    run(book, `chart-grouping:${grouping}`)
    const chart = await save()
    expect(chart).toContain(`<c:grouping val="${grouping}"/>`)
    expect(chart).not.toContain(`<c:grouping val="${from}"/>`)
  })
})

describe('Chart Design › Change Colors', () => {
  const hex = (color: string) => color.slice(1).toUpperCase()

  it.each(Object.keys(CHART_PALETTES))(
    'chart-colors:%s colours each series from the palette',
    async (name) => {
      const { book, save, pending } = boot(chartXml())
      run(book, `chart-colors:${name}`)
      const palette = CHART_PALETTES[name]!
      expect(pending()?.seriesColors).toEqual({ '0': palette[0], '1': palette[1] })
      const chart = (await save()).toUpperCase()
      const series = chart.split('<C:SER>').slice(1)
      expect(series).toHaveLength(2)
      expect(series[0]).toContain(`<A:SRGBCLR VAL="${hex(palette[0]!)}"`)
      expect(series[1]).toContain(`<A:SRGBCLR VAL="${hex(palette[1]!)}"`)
    },
  )

  it('chart-colors on a pie colours each slice instead of each series', async () => {
    const { book, save, pending } = boot(chartXml({ chartType: 'pie', series: [SERIES[0]!] }), {
      isPie: true,
      canLabel: true,
      seriesCount: 1,
      categoryCount: 2,
    })
    run(book, 'chart-colors:warm')
    const warm = CHART_PALETTES.warm!
    expect(pending()?.pointColors).toEqual({ '0': { '0': warm[0], '1': warm[1] } })
    const chart = (await save()).toUpperCase()
    expect(chart.match(/<C:DPT>/g)).toHaveLength(2)
    expect(chart).toContain(`<A:SRGBCLR VAL="${hex(warm[1]!)}"`)
  })

  it('an unknown palette, or a chart with no series, changes nothing', () => {
    const { book, pending } = boot(chartXml())
    run(book, 'chart-colors:neon')
    expect(pending()).toBeUndefined()
    const empty = boot(chartXml(), { isPie: false, canLabel: true, seriesCount: 0 })
    run(empty.book, 'chart-colors:office')
    expect(empty.pending()).toBeUndefined()
  })
})

describe('Chart Design › Switch Row/Column', () => {
  const series: ChartSeriesVisualState[] = [
    { name: 'North', categories: ['Q1', 'Q2'], values: [3, 5] },
    { name: 'South', categories: ['Q1', 'Q2'], values: [4, 6] },
  ]

  it('chart-switch-row-col turns categories into series in the saved chart', async () => {
    const { book, save, pending } = boot(chartXml(), {
      isPie: false,
      canLabel: true,
      series,
    })
    run(book, 'chart-switch-row-col')
    await vi.waitFor(() =>
      expect(pending()?.seriesSet).toEqual([
        { name: 'Q1', values: [3, 4], categories: ['North', 'South'] },
        { name: 'Q2', values: [5, 6], categories: ['North', 'South'] },
      ]),
    )
    const chart = await save()
    expect(chart).toContain('Q1')
    expect(chart).toContain('North')
    expect(chart.match(/<c:ser>/g)).toHaveLength(2)
  })

  it('a chart without categories reports that it cannot switch', () => {
    const { book, pending } = boot(chartXml(), {
      isPie: false,
      canLabel: true,
      series: [{ name: 'Only', categories: [], values: [1] }],
    })
    run(book, 'chart-switch-row-col')
    expect(pending()).toBeUndefined()
    expect(book.messages.at(-1)).toMatch(/categor/i)
  })
})

describe('Chart Design › Delete Chart', () => {
  it('chart-delete removes the selected file chart, drops its pending edits and undoes', async () => {
    const { book, pending } = boot(chartXml())
    run(book, 'chart-legend:top')
    expect(pending()).toBeDefined()
    run(book, 'chart-delete')
    expect(book.state.editJournal.visualEdits.get('chart-1')).toMatchObject({
      remove: true,
      drawingPath: 'xl/drawings/drawing1.xml',
      drawingIndex: 0,
    })
    expect(pending()).toBeUndefined()
    await book.univerAPI.undo()
    expect(book.state.editJournal.visualEdits.get('chart-1')?.remove ?? false).toBe(false)
    expect(pending()?.legend).toBe('top')
  })

  it('chart-delete without a selected chart does nothing', () => {
    const { book } = boot(chartXml(), null)
    run(book, 'chart-delete')
    expect(book.state.editJournal.visualEdits.size).toBe(0)
  })
})

describe('Chart Design › Chart Elements (title and axis titles)', () => {
  const host = (selectedChart: boolean) => {
    const dialogs: ChromeDialog[] = []
    const commands: string[] = []
    const result = {
      dialogs,
      commands,
      host: {
        snapshot: {
          ...EMPTY_SNAPSHOT,
          selectedChart: selectedChart ? ({ isPie: false } as never) : null,
        },
        actions: {
          pivotEditSeed: () => null,
          refreshPivot: () => null,
          command: (command: string) => void commands.push(command),
          runAiPreset: () => {},
        },
        t: ((key: string) => key) as never,
        openDialog: (dialog: ChromeDialog) => void dialogs.push(dialog),
      },
    }
    return result
  }

  it.each([
    ['chart-element-title', 'title'],
    ['chart-element-axis-cat', 'axis-category'],
    ['chart-element-axis-val', 'axis-value'],
  ] as const)('%s opens the chart text dialog for %s', (command, target) => {
    const h = host(true)
    expect(runChromeCommand(command, h.host)).toBe(true)
    expect(h.dialogs).toEqual([{ kind: 'chart-text', target }])
  })

  it('without a selected chart the chart element commands open nothing', () => {
    const h = host(false)
    for (const command of ['chart-element-title', 'chart-element-axis-cat'])
      expect(runChromeCommand(command, h.host)).toBe(true)
    expect(h.dialogs).toEqual([])
  })

  it('the chart text dialog result writes the title and axis titles', async () => {
    const { book, save } = boot(chartXml({ title: 'Old' }))
    run(book, 'chart-title:Sales 2026')
    run(book, 'chart-axis-cat:Quarter')
    run(book, 'chart-axis-val:Units')
    const chart = await save()
    expect(chart).toContain('Sales 2026')
    expect(chart).toContain('Quarter')
    expect(chart).toContain('Units')
    expect(chart).not.toContain('>Old<')
  })

  it('the chart text dialog with an empty axis title removes it from the saved chart', async () => {
    const { book, save } = boot(chartXml({ axisTitles: { category: 'Period', value: 'Units' } }))
    expect(await save()).toContain('Period')
    run(book, 'chart-axis-cat:')
    run(book, 'chart-axis-val:')
    const chart = await save()
    expect(chart).not.toContain('Period')
    expect(chart).not.toContain('Units')
    expect(chart).toContain('Quarterly sales')
  })
})
