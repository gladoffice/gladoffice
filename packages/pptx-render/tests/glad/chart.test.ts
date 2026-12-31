// SPDX-License-Identifier: Apache-2.0
// What GladOffice draws in charts beside upstream's layout (src/glad/chart*.ts).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addChart, openPptx, type ChartModel } from '@gladoffice/pptx-engine'
import { buildChartNode, buildRenderSlide, HeuristicMetrics, makeViewport } from '../../src/glad'

const vp = makeViewport({ cx: 12192000, cy: 6858000 }, 1280)
const metrics = new HeuristicMetrics()
const box = {
  x: 0,
  y: 0,
  w: 600,
  h: 400,
  rotationDeg: 0,
  flipH: false,
  flipV: false,
  centerX: 300,
  centerY: 200,
}
const draw = (model: ChartModel) => buildChartNode('c', 'c', model, box, vp, metrics)

describe('value axis of horizontal bars', () => {
  it('the label at the right end stays in the frame', () => {
    for (const reversed of [false, true]) {
      const node = draw({
        kind: 'bar',
        barDir: 'bar',
        grouping: 'percentStacked',
        categories: ['A'],
        series: [{ name: 'S', values: [2] }],
        valAxis: { labelSizePt: 18, reversed },
      })!
      const labels = node.labels.filter((l) => l.text.endsWith('%'))
      const style = { fontFamily: 'Calibri', fontSizePx: labels[0]!.fontSizePx }
      const end = Math.max(
        ...labels.map(
          (l) => l.x + metrics.measure(l.text, { ...style, bold: false, italic: false }),
        ),
      )
      expect(end).toBeLessThanOrEqual(box.w)
    }
  })
})

describe('chart legends', () => {
  const bars = (legendPos: 'b' | 'r'): ChartModel => ({
    kind: 'bar',
    barDir: 'bar',
    grouping: 'stacked',
    categories: ['A'],
    series: [
      { name: 'First', values: [2] },
      { name: 'Second', values: [3] },
    ],
    legendPos,
  })

  it('horizontal bars go in series order below the plot, bottom-up beside it', () => {
    const label = (pos: 'b' | 'r', name: string) =>
      draw(bars(pos))!.labels.find((l) => l.text === name)!
    expect(label('b', 'First').x).toBeLessThan(label('b', 'Second').x)
    expect(label('r', 'Second').y).toBeLessThan(label('r', 'First').y)
  })

  it('a row of line samples stays in the middle and its texts keep clear of the keys', () => {
    const node = draw({
      kind: 'scatter',
      scatterStyle: 'lineMarker',
      categories: [],
      series: ['One', 'Two', 'Three'].map((name, i) => ({
        name,
        xValues: [1, 2, 3],
        values: [i, i + 1, i + 2],
        markerSymbol: 'diamond',
      })),
      legendPos: 'b',
    })!
    expect(node.swatches).toHaveLength(3)
    let end = 0
    for (const [i, key] of node.swatches.entries()) {
      const label = node.labels.find((l) => l.text === ['One', 'Two', 'Three'][i])!
      expect(key.line).toBeDefined()
      expect(key.marker?.symbol).toBe('diamond')
      expect(key.x).toBeGreaterThan(end)
      expect(label.x).toBeCloseTo(key.x + key.w + 4)
      end = label.x
    }
    expect(node.markers).toHaveLength(9)
    expect(node.markers.every((m) => m.symbol === 'diamond')).toBe(true)
  })
})

describe('a legend beside the plot', () => {
  const data = (kind: ChartModel['kind'], more: Partial<ChartModel> = {}): ChartModel => ({
    kind,
    categories: ['A', 'B', 'C'],
    series: ['Revenue of the north', 'Costs'].map((name, i) => ({
      name,
      values: [1, 2 + i, 3],
      ...(kind === 'scatter' ? { xValues: [1, 2, 3] } : {}),
    })),
    ...more,
  })
  const combo = data('bar')
  combo.series[1]!.plotKind = 'line'

  it.each([
    ['line', data('line')],
    ['column', data('bar')],
    ['column and line', combo],
    ['area', data('area')],
    ['scatter', data('scatter', { scatterStyle: 'lineMarker' })],
    ['radar', data('radar')],
  ])('of a %s chart ends inside the frame', (_name, model) => {
    // upstream lays a scatter and a radar chart out for a legend at the right only
    const sides = ['scatter', 'radar'].includes(model.kind)
      ? (['r'] as const)
      : (['r', 'tr', 'l'] as const)
    for (const legendPos of sides) {
      const node = draw({ ...model, legendPos })!
      for (const { name } of model.series) {
        const label = node.labels.find((l) => l.text === name)!
        const width = metrics.measure(name!, {
          fontFamily: '',
          fontSizePx: label.fontSizePx,
          bold: !!label.bold,
          italic: false,
        })
        expect(label.x + width).toBeLessThanOrEqual(box.w)
        expect(label.x).toBeGreaterThanOrEqual(0)
      }
    }
  })
})

describe('scatter charts', () => {
  const scatter = (more: Partial<ChartModel['series'][number]> = {}): ChartModel => ({
    kind: 'scatter',
    scatterStyle: 'marker',
    categories: [],
    series: [{ name: 'S', xValues: [1, 2, 3, 4], values: [1, 3, 2, 4], ...more }],
  })

  it('a trendline is the least-squares line; the points stay markers only', () => {
    const node = draw(scatter({ linearTrendline: { color: '#ff0000', widthPt: 3 } }))!
    expect(node.markers).toHaveLength(4)
    expect(node.polylines).toHaveLength(1)
    const [line] = node.polylines
    expect(line!.color).toBe('#ff0000')
    // y = 0.5 + 0.8 x: its ends stand over the first and the last point
    expect(line!.points[0]).toBeCloseTo(node.markers[0]!.x)
    expect(line!.points[2]).toBeCloseTo(node.markers[3]!.x)
    const unit = (node.markers[0]!.y - node.markers[3]!.y) / 3
    expect(line!.points[1]).toBeCloseTo(node.markers[0]!.y - 0.3 * unit)
    expect(line!.points[3]).toBeCloseTo(node.markers[3]!.y + 0.3 * unit)
  })

  it('a series keeps its own marker colour and size, and its own line width', () => {
    const plain = draw({ ...scatter(), scatterStyle: 'lineMarker' })!
    const own = draw({
      ...scatter({ markerColor: '#00ff00', markerSizePt: 12, lineWidthPt: 6 }),
      scatterStyle: 'lineMarker',
    })!
    expect(own.markers[0]!.color).toBe('#00ff00')
    expect(own.markers[0]!.r).toBeGreaterThan(plain.markers[0]!.r)
    expect(own.polylines[0]!.widthPx).toBeGreaterThan(plain.polylines[0]!.widthPx)
    expect(own.polylines[0]!.color).toBe(plain.polylines[0]!.color)
  })
})

describe('pies and doughnuts', () => {
  it('a doughnut with an empty ring draws its other rings, each with its own labels', () => {
    const rings = (...values: (number | null)[][]): ChartModel => ({
      kind: 'pie',
      holePct: 50,
      categories: ['x', 'y'],
      series: values.map((v) => ({ values: v })),
      dataLabels: true,
    })
    expect(draw(rings([0, 0], [null, null]))).toBeNull()
    // the areas to click are left out of a pie whose slices moved
    expect(draw(rings([1, 3], [0, null]))).toEqual({ ...draw(rings([1, 3])), picks: undefined })
    expect(draw(rings([0, 0], [1, 3], [2, 2]))).toEqual(draw(rings([1, 3], [2, 2])))

    const node = draw(rings([1, 3], [2, 2]))!
    expect(node.labels.map((l) => l.text)).toEqual(['1', '3', '2', '2'])
    node.wedges!.forEach((w, i) => {
      const label = node.labels[i]!
      const width = metrics.measure(label.text, {
        fontFamily: '',
        fontSizePx: label.fontSizePx,
        bold: false,
        italic: false,
      })
      const r = Math.hypot(label.x + width / 2 - w.cx, label.y + label.fontSizePx * 0.55 - w.cy)
      expect(r).toBeCloseTo((w.innerR + w.outerR) / 2, 5)
    })
    expect(node.wedges![2]!.innerR).toBeCloseTo(node.wedges![0]!.outerR, 5)
  })

  it('labels outside the slices shrink the pie, stay below the title and inside the chart', () => {
    const pie: ChartModel = {
      kind: 'pie',
      title: 'Share',
      categories: ['North', 'East', 'South', 'West'],
      series: [{ values: [4, 3, 2, 1], pointExplosionPct: [2] }],
      dataLabels: true,
      dataLabelCatName: true,
      defaultTextPt: 18,
    }
    const inside = draw(pie)!
    const node = draw({ ...pie, pieLabelPos: 'outEnd' })!
    expect(node.wedges![0]!.outerR).toBeLessThan(inside.wedges![0]!.outerR)
    // the slice pulled out keeps its share of the smaller radius
    const [a, b] = node.wedges!
    expect(Math.hypot(a!.cx - b!.cx, a!.cy - b!.cy)).toBeCloseTo(a!.outerR * 0.04)
    const title = node.labels.find((l) => l.text === 'Share')!
    const labels = node.labels.filter((l) => l !== title)
    expect(labels.length).toBeGreaterThanOrEqual(4)
    for (const l of labels) {
      expect(l.color).not.toBe('#FFFFFF')
      expect(l.y).toBeGreaterThan(title.y + title.fontSizePx)
      expect(l.y + l.fontSizePx).toBeLessThan(box.h)
      expect(l.x).toBeGreaterThan(0)
    }
  })
})

it('a chart that cannot be drawn becomes a placeholder, the slide stays', async () => {
  const deck = new URL(
    '../../../pptx-engine/tests/fixtures/01_standard_business.pptx',
    import.meta.url,
  )
  const opened = await openPptx(new Uint8Array(readFileSync(deck)))
  addChart(opened, 0, {
    kind: 'bar',
    categories: ['Q1'],
    series: [{ name: 'Rev', values: [3] }],
    offset: { x: 914400, y: 914400, cx: 4572000, cy: 2743200 },
  })
  const slide = opened.deck.slides[0]!
  const chart = slide.elements.find((e) => e.type === 'chart') as { chart: { series: unknown } }
  chart.chart.series = null
  const rs = buildRenderSlide(slide, opened.deck.size, { fitWidthPx: 1280 })
  expect(rs.nodes).toHaveLength(slide.elements.length)
  expect(rs.nodes.filter((n) => n.type === 'placeholder-chip')).toHaveLength(1)
})
