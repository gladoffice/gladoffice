// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseChartPartXml, parseDocx, type ChartDisplay } from '@gladoffice/docx-engine'
import { beforeAll, describe, expect, it } from 'vitest'
import { chartTitleRowPx, renderChartSpec } from '@gladoffice/docs-core/editor/protected-render'
import { drawChartSvg } from '@gladoffice/docs-core/editor/protected-render/chart-svg'

function draw(chart: ChartDisplay): HTMLElement {
  const dom = document.createElement('div')
  const canvas = document.createElement('div')
  canvas.className = 'doc-chart-canvas'
  dom.appendChild(canvas)
  drawChartSvg(dom, chart)
  return dom
}

describe('Word chart fixture', () => {
  let charts: ChartDisplay[]
  beforeAll(async () => {
    const parsed = await parseDocx(
      readFileSync(join(__dirname, '../../../fixtures/docs/30-charts.docx')),
    )
    charts = parsed.blocks.flatMap((b) => (b.chartDisplay ? [b.chartDisplay] : []))
  })

  it('Docs opens 30-charts with every outEnd pie label outside its slice like Word', () => {
    const chart = charts.find((c) => c.kind === 'pie')!
    const dom = draw(chart)
    const slices = [...dom.querySelectorAll('path')]
    const labels = [...dom.querySelectorAll('.doc-chart-axis-label')].filter((label) =>
      /^\d/.test(label.textContent ?? ''),
    )
    expect(labels).toHaveLength(5)
    // Word's PDF puts all five values beyond the pie edge, including the large slices.
    labels.forEach((label, i) => {
      const path = slices[i].getAttribute('d')!.split(' ')
      const cx = Number(path[1])
      const cy = Number(path[2])
      const radius = Number(path[7])
      const x = Number(label.getAttribute('x'))
      const y = Number(label.getAttribute('y'))
      expect(Math.hypot(x - cx, y - cy)).toBeGreaterThan(radius)
    })
  })

  it("Docs opens 30-charts with Word's automatic 0 to 70 column axis", () => {
    const chart = charts.find((c) => c.kind === 'bar')!
    expect(Math.max(...chart.series.flatMap((s) => s.values).filter((v) => v !== null))).toBe(58.2)
    const dom = draw(chart)
    const ticks = [...dom.querySelectorAll('.doc-chart-axis-label[text-anchor="end"]')]
      .map((label) => label.textContent)
      .filter((text) => /^\d+$/.test(text ?? ''))
    expect(ticks).toEqual(['0', '10', '20', '30', '40', '50', '60', '70'])
    const gridY = [...dom.querySelectorAll('.doc-chart-grid')].map((line) =>
      Number(line.getAttribute('y1')),
    )
    const tallestBar = Math.max(
      ...[...dom.querySelectorAll('rect')].map((rect) => Number(rect.getAttribute('height'))),
    )
    expect(tallestBar / (gridY[0] - gridY.at(-1)!)).toBeCloseTo(58.2 / 70)
  })
})

describe('chart svg drawing', () => {
  it('skips scatter points with a null cached x and keeps labels on their own points', () => {
    const dom = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'scatter',
      markers: true,
      categories: ['Alpha', 'Beta', 'Gamma'],
      series: [{ name: 'S1', values: [10, 20, 30], xValues: [1, null, 3] }],
    })
    // the Beta point (null x) is dropped, not plotted at index 2 (series 0 marks points with diamonds)
    const markers = [...dom.querySelectorAll('polygon')]
    expect(markers.length).toBe(3) // and the one in the legend
    const labels = [...dom.querySelectorAll('.doc-chart-axis-label')].map((t) => t.textContent)
    expect(labels).toContain('Alpha')
    expect(labels).toContain('Gamma')
    expect(labels).not.toContain('Beta')
    // Gamma anchors to the x=3 point (plot right edge), not to the second survivor slot
    const gamma = [...dom.querySelectorAll('.doc-chart-axis-label')].find(
      (t) => t.textContent === 'Gamma',
    )!
    const alpha = [...dom.querySelectorAll('.doc-chart-axis-label')].find(
      (t) => t.textContent === 'Alpha',
    )!
    const markerX = (p: Element) => Number(p.getAttribute('points')!.split(' ')[0].split(',')[0])
    expect(Number(gamma.getAttribute('x'))).toBeCloseTo(markerX(markers[1]), 3)
    expect(Number(alpha.getAttribute('x'))).toBeCloseTo(markerX(markers[0]), 3)
  })

  it('stacks percentStacked area charts and normalizes the axis to 0-100%', () => {
    const dom = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'area',
      grouping: 'percentStacked',
      categories: ['A', 'B'],
      series: [
        { name: 'S1', values: [1, 3] },
        { name: 'S2', values: [3, 1] },
      ],
    })
    const labels = [...dom.querySelectorAll('.doc-chart-axis-label')].map((t) => t.textContent)
    expect(labels).toContain('100%')
    expect(labels).toContain('0%')
    const polygons = [...dom.querySelectorAll('polygon')]
    expect(polygons.length).toBe(2)
    // the top series' upper edge sits on the 100% line at both categories
    const ys = polygons[1]
      .getAttribute('points')!
      .split(' ')
      .slice(0, 2)
      .map((p) => Number(p.split(',')[1]))
    expect(ys[0]).toBeCloseTo(ys[1], 3)
    const hundred = [...dom.querySelectorAll('.doc-chart-axis-label')].find(
      (t) => t.textContent === '100%',
    )!
    expect(ys[0]).toBeCloseTo(Number(hundred.getAttribute('y')) - 4, 3)
  })

  it('stacks plain stacked area charts cumulatively', () => {
    const dom = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'area',
      grouping: 'stacked',
      categories: ['A', 'B'],
      series: [
        { name: 'S1', values: [2, 2] },
        { name: 'S2', values: [2, 2] },
      ],
    })
    // axis labels carry no % suffix and reach the stacked total (4) or above
    const labels = [...dom.querySelectorAll('.doc-chart-axis-label')].map((t) => t.textContent)
    expect(labels.some((l) => l?.includes('%'))).toBe(false)
    expect(labels).toContain('4')
    expect(dom.querySelectorAll('polygon').length).toBe(2)
  })

  it('draws doughnut slices as rings and stacks the right legend vertically', () => {
    const dom = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'pie',
      holePct: 50,
      legendPos: 'r',
      categories: ['JSC', 'MX', 'ETC'],
      series: [{ values: [67, 32, 1] }],
    })
    const paths = [...dom.querySelectorAll('path')]
    expect(paths.length).toBe(3)
    // each slice carries a counter-sweep inner arc (the hole edge)
    for (const p of paths) {
      expect(p.getAttribute('d')).toMatch(/A [\d.e-]+ [\d.e-]+ 0 \d 0 /)
    }
    const legendTexts = [...dom.querySelectorAll('text')].filter((t) =>
      ['JSC', 'MX', 'ETC'].includes(t.textContent ?? ''),
    )
    expect(legendTexts.length).toBe(3)
    const xs = legendTexts.map((t) => Number(t.getAttribute('x')))
    const ys = legendTexts.map((t) => Number(t.getAttribute('y')))
    // one column on the right half, entries flowing downward
    expect(new Set(xs).size).toBe(1)
    expect(xs[0]).toBeGreaterThan(560 / 2)
    expect(ys[1]).toBeGreaterThan(ys[0])
    expect(ys[2]).toBeGreaterThan(ys[1])
    // the pie centers left of the legend gutter
    const svg = dom.querySelector('svg')!
    expect(svg.querySelectorAll('rect').length).toBe(3)
  })

  it('keeps solid pies and bottom legends unchanged without holePct/legendPos', () => {
    const dom = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'pie',
      categories: ['A', 'B'],
      series: [{ values: [3, 1] }],
    })
    const paths = [...dom.querySelectorAll('path')]
    expect(paths.length).toBe(2)
    for (const p of paths) expect(p.getAttribute('d')!.startsWith('M 280 ')).toBe(true)
    const legendTexts = [...dom.querySelectorAll('text')].filter((t) =>
      ['A', 'B'].includes(t.textContent ?? ''),
    )
    // bottom row: same y, different x
    expect(new Set(legendTexts.map((t) => t.getAttribute('y'))).size).toBe(1)
    expect(new Set(legendTexts.map((t) => t.getAttribute('x'))).size).toBe(2)
  })

  it('draws radar charts as rings, spokes and closed series outlines', () => {
    const dom = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'radar',
      radarStyle: 'standard',
      categories: ['A', 'B', 'C', 'D', 'E'],
      series: [
        { name: 'S1', values: [1, 2, 3, 4, 5] },
        { name: 'S2', values: [5, 4, 3, 2, 1] },
      ],
    })
    expect(dom.querySelectorAll('polyline').length).toBe(0)
    const polygons = [...dom.querySelectorAll('polygon')]
    const series = polygons.filter(
      (p) => p.getAttribute('fill') === 'none' && !p.classList.contains('doc-chart-grid'),
    )
    expect(series.length).toBe(2)
    for (const p of series) expect(p.getAttribute('points')!.split(' ').length).toBe(5)
    // value rings are polygons, one spoke per category
    expect(polygons.filter((p) => p.classList.contains('doc-chart-grid')).length).toBeGreaterThan(1)
    expect(dom.querySelectorAll('line.doc-chart-grid').length).toBe(5)
    const labels = [...dom.querySelectorAll('.doc-chart-axis-label')].map((t) => t.textContent)
    for (const c of ['A', 'B', 'C', 'D', 'E']) expect(labels).toContain(c)
  })

  it('fills filled-style radar series opaquely', () => {
    const dom = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'radar',
      radarStyle: 'filled',
      categories: ['A', 'B', 'C'],
      series: [{ name: 'S1', values: [1, 2, 3], color: 'C0504D' }],
    })
    const filled = [...dom.querySelectorAll('polygon')].filter(
      (p) => p.getAttribute('fill') === '#C0504D',
    )
    expect(filled.length).toBe(1)
    expect(filled[0].getAttribute('fill-opacity')).toBeNull()
  })

  it('explodes pie slices away from the center and labels them with percentages', () => {
    const base = {
      partPath: 'word/charts/chart1.xml',
      kind: 'pie' as const,
      categories: ['A', 'B', 'C'],
      series: [{ values: [1, 1, 2] }],
    }
    const solid = draw(base)
    const exploded = draw({ ...base, explosionPct: 25, dataLabels: { pct: true } })
    const apex = (dom: HTMLElement) =>
      [...dom.querySelectorAll('path')].map((p) =>
        p.getAttribute('d')!.split(' ').slice(1, 3).join(','),
      )
    // every slice starts from its own shifted center
    expect(new Set(apex(solid)).size).toBe(1)
    expect(new Set(apex(exploded)).size).toBe(3)
    const texts = [...exploded.querySelectorAll('text')].map((t) => t.textContent)
    expect(texts).toContain('25%')
    expect(texts).toContain('50%')
    expect([...solid.querySelectorAll('text')].map((t) => t.textContent)).not.toContain('50%')
  })

  it('a tilted pie is flat and has a side under its lower rim', () => {
    const pie: ChartDisplay = {
      partPath: 'word/charts/chart1.xml',
      kind: 'pie',
      noLegend: true,
      categories: ['A', 'B', 'C', 'D'],
      series: [{ values: [1, 1, 1, 1] }],
      tilt: 30,
    }
    const arcs = (dom: HTMLElement) =>
      [...dom.querySelectorAll('path:not(.doc-chart-side)')].map((p) =>
        p.getAttribute('d')!.split(/[ ,]+/).filter(Number).map(Number),
      )
    const dom = draw(pie)
    // the two slices at the back have no side, and are drawn first
    expect(dom.querySelectorAll('.doc-chart-side')).toHaveLength(2)
    expect(dom.querySelector('path')!.classList.contains('doc-chart-side')).toBe(false)
    const [[, , , , rx, ry]] = arcs(dom) as [number[]]
    expect(ry! / rx!).toBeCloseTo(0.5)
    expect(draw({ ...pie, explosionPct: 20 }).querySelectorAll('.doc-chart-side')).toHaveLength(10)
    expect(draw({ ...pie, tilt: undefined }).querySelector('.doc-chart-side')).toBeNull()
    // turned a quarter, the first slice starts on the right
    const [[cx, cy, x, y]] = arcs(draw({ ...pie, tilt: undefined, sliceStart: 90 })) as [number[]]
    expect(x! - cx!).toBeGreaterThan(50)
    expect(y).toBeCloseTo(cy!)
  })

  it('stacks stacked line series on the running total', () => {
    const dom = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'line',
      grouping: 'stacked',
      categories: ['A', 'B'],
      series: [
        { name: 'S1', values: [2, 2] },
        { name: 'S2', values: [2, 2] },
      ],
    })
    const ys = [...dom.querySelectorAll('polyline')].map((l) =>
      l
        .getAttribute('points')!
        .split(' ')
        .map((p) => Number(p.split(',')[1])),
    )
    expect(ys.length).toBe(2)
    // the second series sits above the first by the same value step
    expect(ys[1][0]).toBeLessThan(ys[0][0])
    const labels = [...dom.querySelectorAll('.doc-chart-axis-label')].map((t) => t.textContent)
    expect(labels).toContain('4')
  })

  it('draws the data table under the plot and drops the axis category labels', () => {
    const dom = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'bar',
      noLegend: true,
      categories: ['apple', 'pear'],
      series: [
        { name: 'S1', values: [4.6, 3.9] },
        { name: 'S2', values: [2.4, 2.2] },
      ],
      dataTable: { keys: true, horz: true, vert: true, outline: true, line: '404040' },
    })
    const texts = [...dom.querySelectorAll('text')].map((t) => t.textContent)
    expect(texts.filter((t) => t === 'apple').length).toBe(1)
    expect(texts).toContain('4.6')
    expect(texts).toContain('2.2')
    const borders = [...dom.querySelectorAll('line')].filter(
      (l) => l.getAttribute('stroke') === '#404040',
    )
    expect(borders.length).toBeGreaterThan(4)
    // two key swatches, no legend row
    expect(dom.querySelectorAll('rect[width^="7.3"]').length).toBe(2)
  })

  it('draws axis lines, titles and a top legend with line keys', () => {
    const dom = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'line',
      markers: true,
      legendPos: 't',
      xAxis: { line: '404040' },
      yAxis: { line: '404040', title: 'Axis Title' },
      categories: ['A', 'B'],
      series: [
        { name: 'S1', values: [1, 2] },
        { name: 'S2', values: [2, 1] },
      ],
    })
    const axisLines = [...dom.querySelectorAll('line')].filter(
      (l) => l.getAttribute('stroke') === '#404040',
    )
    expect(axisLines.length).toBe(2)
    const title = dom.querySelector('.doc-chart-axis-title')!
    expect(title.textContent).toBe('Axis Title')
    expect(title.getAttribute('transform')).toMatch(/^rotate\(-90/)
    const legend = [...dom.querySelectorAll('text')].filter(
      (t) => t.textContent === 'S1' || t.textContent === 'S2',
    )
    expect(new Set(legend.map((t) => t.getAttribute('y'))).size).toBe(1)
    // line series keys are line segments, not swatches; markers use the shape cycle
    // (the square of S2 on its two points and in its key)
    expect(dom.querySelectorAll('rect').length).toBe(3)
    expect(dom.querySelectorAll('polygon').length).toBeGreaterThan(0)
  })

  it('lists stacked series top-first in a side legend and hides absent legends', () => {
    const base = {
      partPath: 'word/charts/chart1.xml',
      kind: 'bar' as const,
      grouping: 'stacked' as const,
      categories: ['A'],
      series: [
        { name: 'S1', values: [1] },
        { name: 'S2', values: [1] },
      ],
    }
    const side = draw({ ...base, legendPos: 'r' })
    const names = [...side.querySelectorAll('text')]
      .filter((t) => t.textContent === 'S1' || t.textContent === 'S2')
      .sort((a, b) => Number(a.getAttribute('y')) - Number(b.getAttribute('y')))
      .map((t) => t.textContent)
    expect(names).toEqual(['S2', 'S1'])
    const none = draw({ ...base, noLegend: true })
    expect([...none.querySelectorAll('text')].map((t) => t.textContent)).not.toContain('S1')
  })

  it('breaks radar outlines at gaps and pulls filled outlines to the center', () => {
    const base = {
      partPath: 'word/charts/chart1.xml',
      kind: 'radar' as const,
      categories: ['A', 'B', 'C', 'D'],
      series: [{ name: 'S1', values: [1, null, 3, 4] }],
    }
    const open = draw({ ...base, radarStyle: 'standard' })
    expect(open.querySelectorAll('polygon:not(.doc-chart-grid)').length).toBe(0)
    const run = open.querySelector('polyline')!
    expect(run.getAttribute('points')!.split(' ').length).toBe(3)
    const filled = draw({ ...base, radarStyle: 'filled' })
    const poly = filled.querySelector('polygon:not(.doc-chart-grid)')!
    expect(poly.getAttribute('points')!.split(' ').length).toBe(4)
  })

  it('uses the marker shape cycle on scatter points and skips tables on horizontal bars', () => {
    const scatter = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'scatter',
      markers: true,
      categories: [],
      series: [{ name: 'S1', values: [1, 2], xValues: [1, 2], line: true }],
    })
    expect(scatter.querySelectorAll('circle').length).toBe(0)
    expect(scatter.querySelectorAll('polygon').length).toBe(3) // 2 points + legend key
    const bars = draw({
      partPath: 'word/charts/chart1.xml',
      kind: 'bar',
      horizontal: true,
      categories: ['A', 'B'],
      series: [{ name: 'S1', values: [1, 2] }],
      dataTable: { keys: true, horz: true, vert: true, outline: true, line: '404040' },
    })
    expect(
      [...bars.querySelectorAll('line')].some((l) => l.getAttribute('stroke') === '#404040'),
    ).toBe(false)
  })
})

describe('chart text sizes, value labels and legend rows', () => {
  const bar: ChartDisplay = {
    partPath: 'word/charts/chart2.xml',
    kind: 'bar',
    title: 'Revenue',
    titleFontPt: 18,
    noLegend: true,
    widthPx: 576,
    heightPx: 288,
    categories: ['Base', 'A', 'B', 'C'],
    series: [{ name: 'Revenue', values: [1997, 2213, 2501, 2717] }],
    dataLabels: { val: true, fontPt: 12, color: '000000', numFmt: '#,##0' },
    xAxis: { fontPt: 12, color: '000000', line: '888888' },
    yAxis: { fontPt: 12, color: '000000', line: '888888', gridLine: '888888' },
  }

  it('draws c:showVal bar labels above the bars in the c:numFmt with the label size and color', () => {
    const dom = draw(bar)
    const texts = [...dom.querySelectorAll('text')]
    const label = texts.find((t) => t.textContent === '2,717')!
    expect(label).toBeDefined()
    expect(label.getAttribute('style')).toBe('font-size:16px;fill:#000000')
    const rects = [...dom.querySelectorAll('rect')]
    const top = Math.min(...rects.map((r) => Number(r.getAttribute('y'))))
    expect(Number(label.getAttribute('y'))).toBeLessThan(top)
    expect(texts.every((t) => t.textContent !== '2717')).toBe(true)
  })

  it('sizes and colors axis labels from c:txPr and strokes gridlines with the authored color', () => {
    const dom = draw(bar)
    const cat = [...dom.querySelectorAll('text')].find((t) => t.textContent === 'Base')!
    expect(cat.getAttribute('style')).toBe('font-size:16px;fill:#000000')
    const grid = dom.querySelectorAll('.doc-chart-grid')
    expect(grid.length).toBeGreaterThan(0)
    expect(grid[0].getAttribute('style')).toBe('stroke:#888888')
  })

  it('draws no gridlines when the parsed value axis has no c:majorGridlines', () => {
    const dom = draw({ ...bar, yAxis: { line: '888888' } })
    expect(dom.querySelectorAll('.doc-chart-grid').length).toBe(0)
    // models without a parsed axis keep the default grid
    const legacy = draw({ ...bar, xAxis: undefined, yAxis: undefined })
    expect(legacy.querySelectorAll('.doc-chart-grid').length).toBeGreaterThan(0)
  })

  it('budgets the title row from the title size, wrapping long titles', () => {
    expect(chartTitleRowPx({ ...bar, title: undefined })).toBe(0)
    // Word's own title size is 18pt, and its plot starts 42pt below the chart's top edge
    expect(chartTitleRowPx({ ...bar, titleFontPt: undefined })).toBe(chartTitleRowPx(bar))
    expect(chartTitleRowPx(bar)).toBe(41)
    const oneLine = chartTitleRowPx(bar)
    const long = {
      ...bar,
      title: String.fromCodePoint(
        0x5e74,
        0x9593,
        0x58f2,
        0x4e0a,
        0x69cb,
        0x6210,
        0x5185,
        0x8a33,
      ).repeat(3),
    }
    expect(chartTitleRowPx(long)).toBeGreaterThan(oneLine * 1.6)
    const spec = renderChartSpec(bar)
    expect(JSON.stringify(spec)).toContain(`font-size:18pt;height:${oneLine}px`)
    // title row + plot still fill heightPx
    const svg = draw(bar).querySelector('svg')!
    expect(Number(svg.style.height.replace('px', ''))).toBe(288 - oneLine)
  })

  it('wraps an overflowing bottom legend into centered rows', () => {
    const pie: ChartDisplay = {
      partPath: 'word/charts/chart1.xml',
      kind: 'pie',
      holePct: 50,
      legendPos: 'b',
      widthPx: 400,
      heightPx: 240,
      categories: [
        'Pyrolysis oil ($972k)',
        'Tipping fee ($720k)',
        'Carbon ($226k)',
        'Steel ($77k)',
      ],
      series: [{ values: [972, 720, 226, 77] }],
    }
    const dom = draw(pie)
    const entries = pie.categories.map((c) =>
      [...dom.querySelectorAll('text')].find((t) => t.textContent === c)!,
    )
    const rows = new Set(entries.map((t) => t.getAttribute('y')))
    expect(rows.size).toBe(2)
    expect(entries.every((t) => t.getAttribute('text-anchor') === null)).toBe(true)
    const wide = draw({ ...pie, widthPx: 660 })
    const wideRows = new Set(
      pie.categories.map((c) =>
        [...wide.querySelectorAll('text')].find((t) => t.textContent === c)!.getAttribute('y'),
      ),
    )
    expect(wideRows.size).toBe(1)
  })
})

describe('chart geometry of Word', () => {
  // p5w-value-before.docx in Word's PDF: chart 575 x 335 px, 9pt labels, 14pt title
  const word: ChartDisplay = {
    partPath: 'word/charts/chart1.xml',
    kind: 'bar',
    title: 'Chart Title',
    titleFontPt: 14,
    titleRegular: true,
    legendPos: 'b',
    legendFontPt: 9,
    widthPx: 575,
    heightPx: 335,
    gapWidth: 219,
    overlap: -27,
    categories: ['Category 1', 'Category 2', 'Category 3', 'Category 4'],
    series: [
      { name: 'Series 1', values: [4.3, 2.5, 3.5, 4.5] },
      { name: 'Series 2', values: [2.4, 4.4, 1.8, 2.8] },
      { name: 'Series 3', values: [2, 2, 3, 5] },
    ],
    xAxis: { fontPt: 9 },
    yAxis: { fontPt: 9, gridLine: 'd9d9d9' },
  }

  it('places the plot and the bars where Word does', () => {
    const dom = draw(word)
    const grid = [...dom.querySelectorAll('.doc-chart-grid')].map((l) =>
      Number(l.getAttribute('y1')),
    )
    const row = chartTitleRowPx(word)
    expect(Math.abs(Math.min(...grid) + row - 49.3)).toBeLessThan(1)
    expect(Math.abs(Math.max(...grid) + row - 274.1)).toBeLessThan(1)
    const slot =
      (Number(dom.querySelector('.doc-chart-grid')!.getAttribute('x2')) -
        Number(dom.querySelector('.doc-chart-grid')!.getAttribute('x1'))) /
      4
    const bars = [...dom.querySelectorAll('rect')].filter(
      (r) => Number(r.getAttribute('height')) > 20,
    )
    const x = (i: number) => Number(bars[i].getAttribute('x'))
    expect(Number(bars[0].getAttribute('width')) / slot).toBeCloseTo(1 / 5.73, 3)
    expect((x(4) - x(0)) / slot).toBeCloseTo(1.27 / 5.73, 3)
  })

  describe('axes', () => {
    const axes = {
      xAxis: { line: '868686', ticks: 'out' },
      yAxis: { line: '868686', ticks: 'out' },
    }
    const chart = (extra: Partial<ChartDisplay>, ...values: (number | null)[][]): ChartDisplay => ({
      partPath: 'word/charts/chart1.xml',
      kind: 'line',
      noLegend: true,
      widthPx: 576,
      heightPx: 336,
      categories: values[0]!.map((_, i) => `Q${i + 1}`),
      series: values.map((v) => ({ values: v })),
      ...(axes as Pick<ChartDisplay, 'xAxis' | 'yAxis'>),
      ...extra,
    })
    const scale = (dom: HTMLElement, anchor = 'end') =>
      [...dom.querySelectorAll(`.doc-chart-axis-label[text-anchor="${anchor}"]`)].map((l) =>
        parseFloat(l.textContent!),
      )
    /** the first two values and the last of the value axis */
    const ends = (values: number[]) => [values[0], values[1], values.at(-1)]

    it('a value axis has the steps of Word', () => {
      // CU005, testAreaChartLoad, stacked-column, UpDownBars, tdf130380, bar-chart-labels
      expect(ends(scale(draw(chart({}, [320, 310, 180, 330]))))).toEqual([0, 50, 350])
      expect(ends(scale(draw(chart({ kind: 'area' }, [32, 28, 12]))))).toEqual([0, 5, 35])
      const stacked = { kind: 'bar', grouping: 'stacked' } as const
      expect(ends(scale(draw(chart(stacked, [4.3, 6], [8, 2]))))).toEqual([0, 2, 14])
      const percent = { grouping: 'percentStacked' } as const
      expect(ends(scale(draw(chart(percent, [1, 2], [3, 1]))))).toEqual([0, 10, 100])
      expect(ends(scale(draw(chart({ kind: 'area' }, [5, 6]))))).toEqual([4.4, 4.6, 6.2])
      const across = { ...percent, kind: 'bar', horizontal: true, widthPx: 440 } as const
      expect(ends(scale(draw(chart(across, [1, 2], [3, 1])), 'middle'))).toEqual([0, 20, 100])
      // chart-Line: a low chart has fewer
      const low = { heightPx: 201, grouping: 'stacked' } as const
      expect(ends(scale(draw(chart(low, [4.3, 6.3], [8, 8]))))).toEqual([0, 5, 20])
      expect(ends(scale(draw(chart({}, [-0.5, 4.4]))))).toEqual([-1, 0, 5])
      expect(scale(draw(chart({}, [null, null]))).every(Number.isFinite)).toBe(true)
    })

    it('bars with a depth stand before the back wall', () => {
      // 3d-bar-label: the axis ends at the highest bar
      const depth = { x: 0.5, y: 0.25, gap: 1 }
      const bars = { kind: 'bar', yAxis: { gridLine: 'd9d9d9' } } as const
      const num = (el: Element, name: string) => Number(el.getAttribute(name))
      for (const horizontal of [false, true]) {
        const dom = draw(chart({ ...bars, depth, horizontal }, [2, 5]))
        const values = scale(dom, horizontal ? 'middle' : 'end').filter(Number.isFinite)
        expect(ends(values)).toEqual([0, horizontal ? 0.5 : 1, 5])
        const [bar] = dom.querySelectorAll('rect')
        const deep = num(bar, horizontal ? 'height' : 'width')
        const [slant, wall] = dom.querySelectorAll('.doc-chart-grid')
        // the floor is a bar and its gap deep
        expect(num(slant, 'x2') - num(slant, 'x1')).toBeCloseTo(deep)
        expect(num(slant, 'y1') - num(slant, 'y2')).toBeCloseTo(deep / 2)
        expect(num(wall, 'x1')).toBeCloseTo(num(slant, 'x2'))
        // a top and a side for each bar, darker than its front
        const faces = [...dom.querySelectorAll('polygon')]
        expect(faces).toHaveLength(4)
        expect(new Set(faces.map((f) => f.getAttribute('fill'))).size).toBe(2)
        expect(faces[0].getAttribute('fill')).not.toBe(bar.getAttribute('fill'))
      }
      expect(draw(chart(bars, [2, 5])).querySelector('polygon')).toBeNull()
    })

    it('a value axis keeps the ends and the step the file gives', () => {
      const given = (yAxis: object, ...values: number[]) =>
        scale(draw(chart({ yAxis: { ...axes.yAxis, ...yAxis } } as Partial<ChartDisplay>, values)))
      expect(given({ min: 0, max: 900, step: 300 }, 133, 816)).toEqual([0, 300, 600, 900])
      expect(given({ max: -50 }, -69.8, -52)).toEqual([-75, -70, -65, -60, -55, -50])
      // a step that would draw thousands of lines, and ends the wrong way round, are left out
      expect(given({ step: 0.001 }, 320)).toHaveLength(8)
      expect(ends(given({ min: 500 }, 320))).toEqual([0, 50, 350])
      const points = chart({ kind: 'scatter', yAxis: { max: 10 } }, [5, 20])
      points.series[0]!.xValues = [1, 2]
      points.categories = []
      expect(draw(points).querySelectorAll('polygon')).toHaveLength(1)
      // an end inside the values cuts them off there; it is not given up for theirs
      expect(ends(given({ max: 10 }, 12, 18))).toEqual([0, 1, 10])
      expect(ends(given({ min: -10 }, -12, -18))).toEqual([-10, -9, 0])
    })

    it('a line to a value beyond the axis is cut at the edge of the plot, without a marker', () => {
      const yAxis = { min: 0, max: 10 }
      const markers = (dom: Element) => dom.querySelectorAll('circle').length
      const line = chart({ kind: 'line', markers: true, yAxis }, [5, 15, 5])
      line.series[0]!.symbol = 'circle'
      const xy = chart({ kind: 'scatter', markers: true, yAxis }, [5, 15, 5])
      Object.assign(xy.series[0]!, { xValues: [1, 2, 3], line: true, symbol: 'circle' })
      xy.categories = []
      for (const dom of [draw(line), draw(xy)]) {
        expect(markers(dom)).toBe(2)
        const drawn = dom.querySelector('svg svg polyline')!
        const ys = drawn
          .getAttribute('points')!
          .split(' ')
          .map((p) => Number(p.split(',')[1]))
        const top = Number(drawn.parentElement!.getAttribute('y'))
        // 15 is as far above the edge as 5 is below it
        expect(top - ys[1]!).toBeCloseTo(ys[0]! - top)
      }
      // nothing is cut where every value is on the axis
      expect(draw(chart({ kind: 'line', yAxis }, [5, 10])).querySelector('svg svg')).toBeNull()
    })

    it('a line over columns keeps the points beyond the last column', () => {
      const dataTable = { keys: false, horz: true, vert: true, outline: true }
      const dom = draw({
        ...chart({ kind: 'bar', dataTable }, [1, 2]),
        categories: [],
        lines: [{ name: 'Rate', values: [3, 1, 2] }],
      })
      expect(dom.querySelector('polyline')!.getAttribute('points')!.split(' ')).toHaveLength(3)
      const texts = [...dom.querySelectorAll('text')].map((l) => l.textContent)
      expect(texts.slice(texts.lastIndexOf('Rate') + 1).slice(0, 3)).toEqual(['3', '1', '2'])
    })

    it('a plot with its own layout stands where the file says', () => {
      const plotBox = { x: 0.25, y: 0.1, w: 0.5, h: 0.6 }
      const lined = chart({ plotBox, yAxis: { gridLine: 'd9d9d9' } }, [3, 4])
      const area = draw(lined).querySelectorAll('.doc-chart-grid')
      const ys = [...area].map((l) => Number(l.getAttribute('y1')))
      expect(Number(area[0]!.getAttribute('x1'))).toBeCloseTo(144)
      expect(Number(area[0]!.getAttribute('x2'))).toBeCloseTo(432)
      expect(Math.min(...ys)).toBeCloseTo(33.6)
      expect(Math.max(...ys)).toBeCloseTo(235.2)
      const pie = draw(chart({ kind: 'pie', plotBox }, [1, 1])).querySelector('path')!
      const [, cx, cy, , , , , radius] = pie.getAttribute('d')!.split(' ').map(Number)
      expect([cx, cy, radius].map((n) => Math.round(n! * 10) / 10)).toEqual([288, 134.4, 100.8])
    })

    it('a legend and a title with their own layout stand where the file says', () => {
      const keys = (legendBox: ChartDisplay['legendBox']) => {
        const dom = draw(chart({ kind: 'bar', noLegend: undefined, legendBox }, [1], [1], [1]))
        return [...dom.querySelectorAll('rect')].slice(-3).map((r) => {
          const [x, y, h] = ['x', 'y', 'height'].map((a) => Number(r.getAttribute(a)))
          return [x!, y! + h! / 2] as const
        })
      }
      // tdf129095: one row, the free width shared out; tdf115630: one column over the height
      const row = keys({ x: 0, y: 0.8, w: 1, h: 0.1 })
      expect(row[1]![0] - row[0]![0]).toBeCloseTo(row[2]![0] - row[1]![0])
      expect(row[0]![0]).toBeGreaterThan(40)
      expect(new Set(row.map(([, y]) => y)).size).toBe(1)
      expect(Math.abs(row[0]![1] - 0.85 * 336)).toBeLessThan(2)
      const column = keys({ x: 0.7, y: 0.25, w: 0.12, h: 0.5 })
      expect(new Set(column.map(([x]) => x)).size).toBe(1)
      expect(column[1]![1] - column[0]![1]).toBeCloseTo(56)
      expect(JSON.stringify(renderChartSpec({ ...word, titleX: 0.2 }))).toContain(
        'margin-left:115px',
      )
    })

    it('a line has the width, the bows and the markers of the file', () => {
      const look = { linePt: 1.5, symbol: 'circle', symbolPt: 7.5 }
      const dom = draw({
        ...chart({ markers: true }, [1, 2, 3], [3, 2, 1]),
        series: [
          { values: [1, 2, 3], ...look },
          { values: [3, 2, 1], symbol: 'none', smooth: true },
        ],
      })
      expect(dom.querySelector('polyline')!.getAttribute('stroke-width')).toBe('2')
      expect([...dom.querySelectorAll('circle')].map((c) => c.getAttribute('r'))).toEqual(
        Array(3).fill('5'),
      )
      const smooth = dom.querySelector('path')!
      expect(smooth.getAttribute('stroke-width')).toBe('3')
      expect(smooth.getAttribute('d')!.match(/C/g)).toHaveLength(2)
      expect(dom.querySelectorAll('rect')).toHaveLength(0)
    })

    it('lines over columns are measured on the axis at the right', () => {
      const dom = draw({
        ...chart({ kind: 'bar' }, [1, 2]),
        noLegend: false,
        rightAxis: { ticks: 'out', line: '868686' },
        lines: [{ name: 'Rate', values: [40, 80], right: true, symbol: 'none' }],
      })
      expect(ends(scale(dom))).toEqual([0, 0.5, 2.5])
      expect(ends(scale(dom, 'start').filter((v) => !Number.isNaN(v)))).toEqual([0, 10, 90])
      const ys = dom
        .querySelector('polyline')!
        .getAttribute('points')!
        .split(' ')
        .map((p) => Number(p.split(',')[1]))
      const ticks = [...dom.querySelectorAll('.doc-chart-tick')].map((l) =>
        Number(l.getAttribute('y1')),
      )
      const [top, foot] = [Math.min(...ticks), Math.max(...ticks)]
      expect((foot - ys[1]!) / (foot - top)).toBeCloseTo(80 / 90, 1)
      expect([...dom.querySelectorAll('text')].map((l) => l.textContent)).toContain('Rate')
    })

    it('tick marks stand on the axis lines, between the categories', () => {
      const ticks = (c: ChartDisplay) =>
        [...draw(c).querySelectorAll('.doc-chart-tick')].map((l) =>
          ['x1', 'y1', 'x2', 'y2'].map((a) => Number(l.getAttribute(a))),
        )
      const both = ticks(chart({ kind: 'bar' }, [3, 4, 5, 6]))
      const down = both.filter(([x1, , x2]) => x1 === x2)
      // five places around four categories, 0 to 7 on the other axis
      expect([down.length, both.length]).toEqual([5, 13])
      expect(down.every(([, y1, , y2]) => Math.abs(y1! - y2! - 4.23) < 0.01)).toBe(true)
      const yAxis = { line: '868686', ticks: 'cross' } as const
      const cross = ticks(chart({ xAxis: {}, yAxis }, [3, 4]))
      expect(cross.every(([x1, , x2]) => Math.abs(x2! - x1! - 8.45) < 0.01)).toBe(true)
      expect(ticks(chart({ xAxis: { line: '868686' }, yAxis: { ticks: 'out' } }, [3]))).toEqual([])
    })

    it('an area with its categories on the edges fills the plot', () => {
      const dom = draw(chart({ kind: 'area', midCat: true }, [32, 28, 12]))
      const grid = dom.querySelector('.doc-chart-tick')!.parentElement!
      const area = grid.querySelector('polygon')!
      const xs = area
        .getAttribute('points')!
        .split(' ')
        .map((p) => Number(p.split(',')[0]))
      const marks = [...dom.querySelectorAll('.doc-chart-tick')]
        .filter((l) => l.getAttribute('x1') === l.getAttribute('x2'))
        .map((l) => Number(l.getAttribute('x1')))
      expect(marks).toHaveLength(3)
      expect([Math.min(...xs), Math.max(...xs)]).toEqual([marks[0], marks[2]])
      expect(area.getAttribute('fill-opacity')).toBeNull()
      expect(dom.querySelector('polyline')).toBeNull()
    })
  })

  it('draws a title regular only when the file says so', () => {
    expect(JSON.stringify(renderChartSpec(word))).toContain('font-weight:400')
    expect(JSON.stringify(renderChartSpec({ ...word, titleRegular: undefined }))).not.toContain(
      'font-weight',
    )
  })
})

describe('category label wrapping', () => {
  it('wraps overflowing column-chart category labels into slot-width lines', () => {
    const dom = draw({
      partPath: 'word/charts/chart2.xml',
      kind: 'bar',
      noLegend: true,
      widthPx: 480,
      heightPx: 200,
      categories: ['Base case (no credit)', 'Scenario A ($15/t)', 'B'],
      series: [{ values: [1, 2, 3] }],
      xAxis: { fontPt: 12 },
      yAxis: { gridLine: 'D9D9D9' },
    })
    const texts = [...dom.querySelectorAll('text')].map((t) => t.textContent)
    expect(texts).toContain('Base case (no')
    expect(texts).toContain('credit)')
    expect(texts).toContain('B')
    expect(texts).not.toContain('Base case (no credit)')
  })

  it('caps a wrapped category label at three lines', () => {
    const dom = draw({
      partPath: 'word/charts/chart2.xml',
      kind: 'bar',
      noLegend: true,
      widthPx: 240,
      heightPx: 200,
      categories: ['one two three four five six seven eight nine ten eleven twelve', 'B'],
      series: [{ values: [1, 2] }],
      xAxis: { fontPt: 12 },
    })
    const texts = [...dom.querySelectorAll('text')].map((t) => t.textContent ?? '')
    const labelLines = texts.filter((t) => /[a-z]/.test(t) && t !== 'B')
    expect(labelLines.length).toBeLessThanOrEqual(3)
    expect(labelLines.join(' ')).toContain('twelve')
  })
})

// A chart part may declare far more cached points than it carries <c:pt>
// elements, and cachePoints densifies the cache up to the declared count, so
// the display model hands the drawing code arrays a million long. Spreading one
// of those into Math.max/Math.min overflows the call's argument limit (V8
// throws at roughly 200k), which crashed the render from addNodeView.
const declaredPoints = 300_000
const chartSpace = (inner: string) =>
  '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
  `<c:chart><c:plotArea><c:layout/>${inner}</c:plotArea></c:chart></c:chartSpace>`
const wideCache = (tag: 'cat' | 'val' | 'xVal') =>
  `<c:${tag}><c:${tag === 'cat' ? 'strRef' : 'numRef'}><c:f>S!$A$1</c:f><c:${
    tag === 'cat' ? 'strCache' : 'numCache'
  }><c:ptCount val="${declaredPoints}"/>` +
  `<c:pt idx="0"><c:v>${tag === 'cat' ? 'A' : 1}</c:v></c:pt>` +
  `</c:${tag === 'cat' ? 'strCache' : 'numCache'}></c:${
    tag === 'cat' ? 'strRef' : 'numRef'
  }></c:${tag}>`
const wideSer = (extra = '') =>
  '<c:ser><c:idx val="0"/><c:order val="0"/>' +
  '<c:tx><c:strRef><c:f>S!$A$1</c:f><c:strCache><c:ptCount val="1"/>' +
  '<c:pt idx="0"><c:v>S1</c:v></c:pt></c:strCache></c:strRef></c:tx>' +
  `${extra}${wideCache('cat')}${wideCache('val')}</c:ser>`
const narrowX =
  '<c:xVal><c:numRef><c:f>S!$C$1</c:f><c:numCache><c:formatCode>General</c:formatCode>' +
  '<c:ptCount val="3"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt>' +
  '<c:pt idx="2"><c:v>3</c:v></c:pt></c:numCache></c:numRef></c:xVal>'
/** one chart kind per drawing branch, each carrying only a single real point */
const wideKinds: Record<string, string> = {
  'column bar': `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${wideSer()}</c:barChart>`,
  line: `<c:lineChart><c:grouping val="standard"/>${wideSer()}</c:lineChart>`,
  area: `<c:areaChart><c:grouping val="standard"/>${wideSer()}</c:areaChart>`,
  pie: `<c:pieChart>${wideSer()}</c:pieChart>`,
  scatter: `<c:scatterChart>${wideSer(narrowX)}</c:scatterChart>`,
  bubble: `<c:bubbleChart>${wideSer(narrowX)}</c:bubbleChart>`,
}

describe('chart drawing with a huge declared point count', () => {
  it('densifies the caches to the declared count', () => {
    const chart = parseChartPartXml(
      chartSpace(`<c:barChart>${wideSer()}</c:barChart>`),
      'word/charts/chart1.xml',
    )!
    // one <c:pt> in the part, declaredPoints slots in the display model
    expect(chart.categories).toHaveLength(declaredPoints)
    expect(chart.series[0]!.values).toHaveLength(declaredPoints)
  })

  for (const [name, inner] of Object.entries(wideKinds)) {
    it(`renders a ${name} chart without overflowing the call stack`, () => {
      const chart = parseChartPartXml(chartSpace(inner), 'word/charts/chart1.xml')!
      expect(chart.categories).toHaveLength(declaredPoints)
      const dom = document.createElement('div')
      const canvas = document.createElement('div')
      canvas.className = 'doc-chart-canvas'
      dom.appendChild(canvas)
      // a deleted category axis keeps this about the arithmetic: without it the
      // chart also draws one label per declared category
      expect(() => drawChartSvg(dom, { ...chart, xAxis: { deleted: true } })).not.toThrow()
      expect(dom.querySelector('svg')).not.toBeNull()
    })
  }
})
