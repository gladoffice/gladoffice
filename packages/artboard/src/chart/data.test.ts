// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Charts (docs/spec/editors.md, Charts): data edits, undo and the .glad format.
import { beforeEach, describe, expect, it } from 'vitest'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import type { ChartElement } from '../types'
import { REGION_KEY } from '@gladoffice/platform/region'
import { changeChartType, createChart, resizeChartData, sampleChart, switchRowColumn } from './data'
import { categoryText, fillChartData, readCategory } from './data-text'

beforeEach(() => editor.loadDoc(createDocument({ width: 1920, height: 1080 })))

describe('chart data edits are one undo step', () => {
  it('a whole data edit undoes at once', () => {
    const chart = createChart({ type: 'column' })
    editor.addElements([chart])
    const before = editor.doc
    const next = structuredClone(chart.chart)
    resizeChartData(next, 5, 2)
    next.series[0]!.values[4] = 7
    next.categories[4] = 'Q5'
    editor.updateElements([chart.id], (e) => {
      if (e.type === 'chart') e.chart = next
    })
    const now = findElement(editor.page, chart.id) as ChartElement
    expect(now.chart.categories).toHaveLength(5)
    expect(now.chart.series.map((s) => s.values.length)).toEqual([5, 5])
    editor.undo()
    expect(editor.doc).toBe(before)
  })

  it('changing the type keeps the data; pies keep the first series', () => {
    const data = sampleChart('column')
    data.grouping = 'stacked'
    changeChartType(data, 'line')
    expect(data.grouping).toBeUndefined()
    expect(data.series).toHaveLength(3)
    changeChartType(data, 'bar')
    expect(data.grouping).toBe('clustered')
    changeChartType(data, 'pie')
    expect(data.gridlines).toBeUndefined()
    resizeChartData(data, 4, 3)
    expect(data.series).toHaveLength(1)
  })
})

describe('gladoffice keeps charts and drops malformed data', () => {
  it('round-trips a chart and repairs a hostile one', () => {
    const doc = createDocument({ name: 'c', width: 800, height: 600 })
    const chart = createChart({ type: 'doughnut' })
    chart.chart.series[0]!.pointColors = ['#ff0000', null, null, null]
    doc.pages[0].elements.push(chart)
    expect(parseGladOfficeFile(serializeDoc(doc)).pages[0].elements[0]).toEqual(chart)

    const raw = JSON.parse(serializeDoc(doc))
    const c = raw.pages[0].elements[0].chart
    c.series[0].values = ['1', Infinity, 3]
    c.series[0].color = 'url(javascript:alert(1))'
    c.legend = 'sideways'
    c.palette = 'neon'
    c.title = { html: '<b>x</b>' }
    const fixed = (parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements[0] as ChartElement)
      .chart
    expect(fixed.series[0]!.values).toEqual([null, null, 3, null])
    expect(fixed.series[0]!.color).toBeUndefined()
    expect(fixed.legend).toBe('bottom')
    expect(fixed.palette).toBeUndefined()
    expect(fixed.title).toBe('')

    // an unknown chart type is not a chart: the file is refused, as for any bad element
    raw.pages[0].elements[0].chart = { type: 'gantt', categories: [], series: [] }
    expect(() => parseGladOfficeFile(JSON.stringify(raw))).toThrow()
  })
})

describe('combo chart series layout', () => {
  it("gladoffice keeps a combo chart's series layout", () => {
    const doc = createDocument({ name: 'c', width: 800, height: 600 })
    const chart = createChart({ type: 'combo' })
    chart.chart.series[0]!.plot = 'line'
    chart.chart.series[0]!.secondary = false
    chart.chart.series[1]!.plot = 'column'
    chart.chart.series[1]!.secondary = true
    doc.pages[0].elements.push(chart)
    expect(parseGladOfficeFile(serializeDoc(doc)).pages[0].elements[0]).toEqual(chart)

    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].elements[0].chart.series[0].plot = 'pie'
    raw.pages[0].elements[0].chart.series[1].secondary = 'yes'
    const fixed = (parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements[0] as ChartElement)
      .chart
    expect(fixed.series[0]!.plot).toBeUndefined()
    expect(fixed.series[0]!.secondary).toBe(false)
    expect(fixed.series[1]!.plot).toBe('column')
    expect(fixed.series[1]!.secondary).toBeUndefined()
  })
})

describe('chart style fields', () => {
  it('gladoffice keeps chart style fields and drops malformed ones', () => {
    const doc = createDocument({ name: 'c', width: 800, height: 600 })
    const chart = createChart({ type: 'line' })
    Object.assign(chart.chart, {
      lineWidth: 4.5,
      barRadius: 0.25,
      gridColor: '#cccccc',
      fontSize: 24,
      marker: 'diamond',
    })
    doc.pages[0].elements.push(chart)
    expect(parseGladOfficeFile(serializeDoc(doc)).pages[0].elements[0]).toEqual(chart)

    const raw = JSON.parse(serializeDoc(doc))
    Object.assign(raw.pages[0].elements[0].chart, {
      lineWidth: 400,
      barRadius: 0.9,
      gridColor: 'url(javascript:alert(1))',
      fontSize: '24px',
      marker: 'star',
    })
    const fixed = (parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements[0] as ChartElement)
      .chart as unknown as Record<string, unknown>
    for (const key of ['lineWidth', 'barRadius', 'gridColor', 'fontSize', 'marker'])
      expect(fixed[key], key).toBeUndefined()
  })
})

it('adds a series to an Office chart of 1,500 categories, and turns it, with nothing cut', () => {
  const data = sampleChart('line')
  data.categories = Array.from({ length: 1500 }, (_, i) => `day ${i + 1}`)
  data.series = [{ name: 'Price', values: data.categories.map((_, i) => i) }]
  resizeChartData(data, 1500, 2)
  expect(data.categories.at(-1)).toBe('day 1500')
  expect(data.series.map((s) => s.values.length)).toEqual([1500, 1500])
  switchRowColumn(data)
  expect(data.series).toHaveLength(1500)
})

describe('switch row and column', () => {
  it('transposes the data; series colours go with the old series', () => {
    const data = sampleChart('column')
    switchRowColumn(data)
    expect(data.categories).toEqual(['Series 1', 'Series 2', 'Series 3'])
    expect(data.series.map((s) => s.name)).toEqual([
      'Category 1',
      'Category 2',
      'Category 3',
      'Category 4',
    ])
    expect(data.series[0]!.values).toEqual([4.3, 2.4, 2])
    switchRowColumn(data)
    expect(data).toEqual(sampleChart('column'))
  })
})

describe('paste data', () => {
  it('Paste data fills the chart grid from TSV and from an HTML table', async () => {
    const { tableFromClipboard } = await import('../slides/paste-table')
    const grid = (html: string, text: string) =>
      tableFromClipboard(html, text)!.map((row) => row.map((c) => c.text))

    const chart = sampleChart('column')
    chart.series[0]!.color = '#123456'
    expect(
      fillChartData(chart, grid('', '\tNorth\tSouth\nJan\t1.5\t2\nFeb\t12,500\t\nMar\t980\tx\n')),
    ).toBe(1)
    expect(chart.categories).toEqual(['Jan', 'Feb', 'Mar'])
    expect(chart.series.map((s) => s.name)).toEqual(['North', 'South'])
    expect(chart.series.map((s) => s.values)).toEqual([
      [1.5, 12500, 980],
      [2, null, null],
    ])
    expect(chart.series[0]!.color).toBe('#123456')

    const html =
      '<table><tr><td></td><td>Sales</td><td>Cost</td><td>Profit</td></tr>' +
      '<tr><td>2025</td><td>10</td><td>6</td><td>4</td></tr></table>'
    expect(fillChartData(chart, grid(html, ''))).toBe(0)
    expect(chart.categories).toEqual(['2025'])
    expect(chart.series.map((s) => [s.name, s.values])).toEqual([
      ['Sales', [10]],
      ['Cost', [6]],
      ['Profit', [4]],
    ])

    // a pie keeps one series; a single row or column fills nothing
    const pie = sampleChart('pie')
    expect(fillChartData(pie, grid(html, ''))).toBe(0)
    expect(pie.series).toHaveLength(1)
    expect(fillChartData(pie, [['a', 'b']])).toBeNull()
  })

  it('Paste data reads the numbers as the Region writes them', () => {
    localStorage.setItem(REGION_KEY, 'DE')
    try {
      const chart = sampleChart('scatter')
      const rows = [
        ['', 'Y'],
        ['1,5', '1.234,50'],
        ['2', '€ 5'],
        ['3', '1.5'],
        ['4', ''],
        ['1.5', '5'],
        ['', '6'],
      ]
      // an x that is no number is left empty and counted as a y is
      expect(fillChartData(chart, rows)).toBe(2)
      expect(chart.categories).toEqual(['1.5', '2', '3', '4', '', ''])
      expect(chart.series[0]!.values).toEqual([1234.5, 5, null, null, 5, 6])
      expect(categoryText(chart, '1.5')).toBe('1,5')
      // only a scatter chart's categories are numbers
      const column = sampleChart('column')
      expect([readCategory(column, '1,5'), categoryText(column, '1.5')]).toEqual(['1,5', '1.5'])
    } finally {
      localStorage.removeItem(REGION_KEY)
    }
  })
})
