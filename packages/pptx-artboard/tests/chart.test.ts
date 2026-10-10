// SPDX-License-Identifier: Apache-2.0
// Editable charts (docs/spec/editors.md, Charts).
import { describe, expect, it } from 'vitest'
import {
  createChart,
  createDocument,
  sampleChart,
  type ChartElement,
} from '@gladoffice/artboard/model'
import { openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx } from '../src/index'
import { chartModel, chartToSvg } from '../src/chart'

describe('a chart element draws through the PowerPoint chart layout', () => {
  it('a column chart has its bars, labels, legend and gridlines', () => {
    const data = { ...sampleChart('column'), title: 'Quarterly sales' }
    const model = chartModel(data)
    expect(model).toMatchObject({
      kind: 'bar',
      barDir: 'col',
      grouping: 'clustered',
      legendPos: 'b',
    })
    expect(model.series.map((s) => s.name)).toEqual(['Series 1', 'Series 2', 'Series 3'])
    const svg = chartToSvg(data, 960, 540)
    expect(svg.startsWith('<svg')).toBe(true)
    // 3 series × 4 categories
    expect(svg.match(/<rect /g)!.length).toBeGreaterThanOrEqual(12)
    for (const text of ['Quarterly sales', 'Category 1', 'Series 3']) expect(svg).toContain(text)
    // the office palette's first colour
    expect(svg.toLowerCase()).toContain('#4472c4')
  })

  it('a doughnut draws one wedge per category with a hole', () => {
    const data = sampleChart('doughnut')
    expect(chartModel(data)).toMatchObject({ kind: 'pie', holePct: 50 })
    const svg = chartToSvg(data, 600, 600)
    expect(svg.match(/<path d="M/g)!.length).toBe(4)
  })

  it('stacked and percent groupings, blanks, colours and a palette', () => {
    const data = sampleChart('bar')
    data.grouping = 'percent'
    data.series[0]!.values[1] = null
    data.series[1]!.color = '#00ff00'
    data.palette = 'mono'
    const model = chartModel(data)
    expect(model).toMatchObject({ barDir: 'bar', grouping: 'percentStacked', overlapPct: 100 })
    expect(model.series[0]!.values[1]).toBeNull()
    expect(model.series[1]!.color).toBe('#00FF00')
    expect(chartToSvg(data, 800, 450).toLowerCase()).toContain('#262626')
  })
})

describe('pptx charts import and export as charts', () => {
  it('a chart exports as a real chart part and comes back with its data', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Charts' })
    const column = createChart({ type: 'column', x: 100, y: 100, width: 960, height: 540 })
    column.chart.title = 'Quarterly sales'
    column.chart.grouping = 'stacked'
    column.chart.dataLabels = true
    column.chart.axisTitles = { value: 'Units' }
    column.chart.series[1]!.color = '#00aa00'
    column.chart.series[0]!.values[2] = null
    const pie = createChart({ type: 'doughnut', x: 1100, y: 100, width: 600, height: 600 })
    pie.chart.series[0]!.pointColors = ['#ff0000', null, null, null]
    doc.pages[0]!.elements.push(column, pie)
    const { bytes, notice } = await exportPptx(doc)
    expect(notice).toEqual([])
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const opened = await openPptx(bytes)
    expect(opened.deck.slides[0]!.elements.map((e) => e.type)).toEqual(['chart', 'chart'])

    const { doc: back, report } = await importPptx(bytes)
    expect(report.compat).toEqual([])
    const [c, d] = back.pages[0]!.elements as ChartElement[]
    expect(c!.type).toBe('chart')
    expect(c!.chart).toMatchObject({
      type: 'column',
      grouping: 'stacked',
      title: 'Quarterly sales',
      legend: 'bottom',
      dataLabels: true,
      gridlines: true,
      axisTitles: { value: 'Units' },
      categories: ['Category 1', 'Category 2', 'Category 3', 'Category 4'],
    })
    expect(c!.chart.series.map((s) => s.values)).toEqual([
      [4.3, 2.5, null, 4.5],
      [2.4, 4.4, 1.8, 2.8],
      [2, 2, 3, 5],
    ])
    expect(c!.chart.series[1]!.color).toBe('#00aa00')
    expect(d!.chart.type).toBe('doughnut')
    expect(d!.chart.series[0]!.pointColors?.[0]).toBe('#ff0000')
  })
})
