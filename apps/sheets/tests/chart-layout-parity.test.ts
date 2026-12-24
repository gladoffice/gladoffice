// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { IUndoRedoService } from '@univerjs/core'
import JSZip from 'jszip'
import { afterEach, describe, expect, it } from 'vitest'
import { applyCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { buildChartXml, type ChartAdd } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import type { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'
import { toSaveChartEdits } from '../src/renderer/edit-journal'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { applyChartEdit, type VisualSyncContext } from '../src/renderer/visual-edit-sync'
import { buildEditFixture } from './fixture-builder'
import { parityWorkbook } from './parity-workbook'

const CHART_PATH = 'xl/charts/chart1.xml'
const books: ReturnType<typeof parityWorkbook>[] = []
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
})

function chartXml(overrides: Partial<ChartAdd> = {}): string {
  return buildChartXml({
    chartType: 'column',
    title: 'Quarterly sales',
    legend: 'bottom',
    series: [
      { name: 'North', categories: ['Q1', 'Q2'], values: [3, 5], valuesRef: 'Data!$B$2:$B$3' },
      { name: 'South', categories: ['Q1', 'Q2'], values: [4, 6], valuesRef: 'Data!$C$2:$C$3' },
    ],
    ...overrides,
  })
}

/** A workbook with one file chart, wired to the production chart edit handler. */
function boot(
  xml: string,
  chart: { isPie: boolean; canLabel: boolean } | null = { isPie: false, canLabel: true },
) {
  const book = parityWorkbook({ 0: { 0: { v: 'kept' } } })
  books.push(book)
  Object.assign(book.state, { file: { visuals: [] } })
  const visualContext: VisualSyncContext = {
    adapterRef: { current: {} as InMemoryWorkbookAdapter },
    univerRef: book.data.univerRef,
    lazyWorkbookRef: book.data.lazyWorkbookRef,
    chartSyncRef: { current: { timer: null, dirty: new Map(), pending: new Map() } },
    setMessage: (message) => book.messages.push(message),
    setPendingEdits() {},
    // Rendering is out of scope: this boundary tests persisted chart data.
    refreshLazyVisuals: () => {},
    refreshDemoVisuals: () => {},
  }
  book.ribbon.lazyWorkbookRef = book.data.lazyWorkbookRef
  book.ribbon.chartEditRef = {
    current: (editKey, edit) => applyChartEdit(visualContext, editKey, edit),
  }
  book.ribbon.selectedVisual = chart
    ? ({ id: 'chart-1', chartPath: CHART_PATH } as WorkbookVisualObject)
    : null
  book.ribbon.selectedChart = chart && { ...chart, seriesCount: 2, categoryCount: 2, series: [] }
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
    return {
      chart: await output.file(CHART_PATH)!.async('string'),
      marker: await output.file('customXml/item1.xml')!.async('string'),
    }
  }
  return { book, save }
}

function undoDepth(book: ReturnType<typeof parityWorkbook>): number {
  const service = book.univer.__getInjector().get(IUndoRedoService) as unknown as {
    _undoStacks: Map<string, unknown[]>
  }
  return service._undoStacks.get(book.workbook.getId())?.length ?? 0
}

const LAYOUTS = [
  [1, 'r', true],
  [2, 't', true],
  [3, 'b', false],
  [4, null, true],
] as const

describe('Quick Layout chart workbook parity', () => {
  it.each(LAYOUTS)(
    'layout %s sets the axis chart legend and labels, preserving title, series and package',
    async (layout, legend, labels) => {
      const { book, save } = boot(chartXml())
      const before = await save()
      handleRibbonCommand(book.ribbon, `chart-layout:${layout}`)
      const after = await save()
      if (legend) expect(after.chart).toContain(`<c:legendPos val="${legend}"/>`)
      else expect(after.chart).not.toContain('<c:legend>')
      if (labels)
        expect(after.chart).toContain('<c:dLbls><c:showLegendKey val="0"/><c:showVal val="1"/>')
      else expect(after.chart).not.toContain('<c:dLbls>')
      expect(after.chart).toContain('Quarterly sales')
      expect(after.chart).toContain('Data!$B$2:$B$3')
      expect(after.chart).toContain('Data!$C$2:$C$3')
      expect(after.chart.match(/<c:ser>/g)).toHaveLength(2)
      expect(after.marker).toBe(before.marker)
      expect(book.sheet.getRange('A1').getValue()).toBe('kept')
    },
  )

  it.each(LAYOUTS)(
    'layout %s uses category and percentage labels on a pie',
    async (layout, _, labels) => {
      const { book, save } = boot(chartXml({ chartType: 'pie' }), { isPie: true, canLabel: true })
      handleRibbonCommand(book.ribbon, `chart-layout:${layout}`)
      const { chart } = await save()
      if (labels) {
        expect(chart).toContain('<c:showCatName val="1"/>')
        expect(chart).toContain('<c:showPercent val="1"/>')
        expect(chart).toContain('<c:showVal val="0"/>')
      } else expect(chart).not.toContain('<c:dLbls>')
    },
  )

  it.each(LAYOUTS)(
    'layout %s changes only the legend when the chart family cannot take labels',
    async (layout, legend) => {
      const labelled = chartXml({ dataLabels: 'value' })
      const { book, save } = boot(labelled, { isPie: false, canLabel: false })
      handleRibbonCommand(book.ribbon, `chart-layout:${layout}`)
      const { chart } = await save()
      const labels = (xml: string) => xml.match(/<c:dLbls>.*?<\/c:dLbls>/s)?.[0]
      expect(labels(chart)).toBe(labels(labelled))
      if (legend) expect(chart).toContain(`<c:legendPos val="${legend}"/>`)
      else expect(chart).not.toContain('<c:legend>')
    },
  )

  it.each(LAYOUTS)(
    'layout %s undoes and redoes the whole chart edit in one native history step',
    async (layout) => {
      const { book, save } = boot(chartXml({ legend: 'left', dataLabels: 'percent' }))
      book.sheet.getRange('B1').setValue('content')
      const depth = undoDepth(book)
      const original = (await save()).chart
      handleRibbonCommand(book.ribbon, `chart-layout:${layout}`)
      const edited = (await save()).chart
      expect(edited).not.toBe(original)
      expect(undoDepth(book)).toBe(depth + 1)
      await book.univerAPI.undo()
      expect(book.state.editJournal.chartEdits.size).toBe(0)
      expect((await save()).chart).toBe(original)
      expect(book.sheet.getRange('B1').getValue()).toBe('content')
      await book.univerAPI.redo()
      expect((await save()).chart).toBe(edited)
    },
  )

  it('changes nothing without a selected chart', async () => {
    const { book, save } = boot(chartXml(), null)
    book.sheet.getRange('B1').setValue('content')
    const depth = undoDepth(book)
    const cells = book.workbook.save().sheets['sheet-1']!.cellData
    const original = (await save()).chart
    for (const [layout] of LAYOUTS) handleRibbonCommand(book.ribbon, `chart-layout:${layout}`)
    expect(book.state.editJournal.chartEdits.size).toBe(0)
    expect(book.workbook.save().sheets['sheet-1']!.cellData).toEqual(cells)
    expect(undoDepth(book)).toBe(depth)
    expect((await save()).chart).toBe(original)
    await book.univerAPI.undo()
    expect(book.sheet.getRange('B1').getValue()).toBeNull()
  })
})
