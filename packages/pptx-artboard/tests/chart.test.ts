// SPDX-License-Identifier: Apache-2.0
// Editable charts (docs/spec/editors.md, Charts).
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  applyChartStyle,
  createChart,
  createDocument,
  sampleChart,
  type ChartElement,
} from '@gladoffice/artboard/model'
import { openPptx, parseChartExXml, parseChartXml } from '@gladoffice/pptx-engine'
import { buildChartNode, HeuristicMetrics } from '@gladoffice/pptx-render'
import { chartSvg } from '../src/chart-svg'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'
import { chartModel, chartRepresentable, chartToSvg } from '../src/chart'

it('a scatter point without a readable x is drawn neither on screen nor in the .pptx', async () => {
  const doc = createDocument({ name: 'Chart', width: 1920, height: 1080 })
  const el = createChart({ type: 'scatter' })
  el.chart.categories = ['2', '', '3', 'Jan', ' ']
  el.chart.series = [{ name: 'Y', values: [10, 20, 30, 40, 50] }]
  const points = (chart: typeof el.chart) =>
    buildChartNode(
      'c',
      'c',
      chartModel(chart),
      {
        x: 0,
        y: 0,
        w: 900,
        h: 600,
        centerX: 450,
        centerY: 300,
        rotationDeg: 0,
        flipH: false,
        flipV: false,
      },
      { widthPx: 900, heightPx: 600, scale: 1.5 },
      new HeuristicMetrics(),
    )?.markers.length
  expect(points(el.chart)).toBe(2)

  doc.pages[0]!.elements.push(el)
  const { bytes } = await exportPptx(doc)
  const xml = strFromU8(unzipSync(bytes)['ppt/charts/chart1.xml']!)
  const y = xml.match(/<c:yVal>.*?<\/c:yVal>/s)![0]
  expect([...y.matchAll(/<c:pt idx="(\d)"><c:v>(\d+)/g)].map((m) => [m[1], m[2]])).toEqual([
    ['0', '10'],
    ['2', '30'],
  ])
  // the data sheet keeps the values
  expect(el.chart.series[0]!.values).toEqual([10, 20, 30, 40, 50])
})

it('a scatter chart with no readable x counts its points 1 to n, on screen and in the .pptx', async () => {
  // columns switched to Scatter keep their texts; a new sheet may have no x at all
  for (const categories of [
    ['Category 1', 'Jan', 'x'],
    ['', '', ' '],
  ]) {
    const doc = createDocument({ name: 'Chart', width: 1920, height: 1080 })
    const el = createChart({ type: 'scatter' })
    el.chart.categories = categories
    el.chart.series = [{ name: 'Y', values: [10, 20, 30] }]
    const drawn = (chart: typeof el.chart) => chartToSvg(chart, 900, 600, new HeuristicMetrics())
    expect(drawn(el.chart)).toBe(drawn({ ...el.chart, categories: ['1', '2', '3'] }))

    doc.pages[0]!.elements.push(el)
    const { bytes } = await exportPptx(doc)
    const xml = strFromU8(unzipSync(bytes)['ppt/charts/chart1.xml']!)
    const cache = (tag: string) =>
      [...xml.match(new RegExp(`<c:${tag}>.*?</c:${tag}>`, 's'))![0].matchAll(/<c:v>(\d+)/g)].map(
        (m) => m[1],
      )
    expect([cache('xVal'), cache('yVal')]).toEqual([
      ['1', '2', '3'],
      ['10', '20', '30'],
    ])
  }
})

describe('Office chart fidelity', () => {
  const bytes = new Uint8Array(
    readFileSync(new URL('../../../fixtures/slides/05-charts.pptx', import.meta.url)),
  )
  const parts = unzipSync(bytes)
  let imported: Awaited<ReturnType<typeof importPptx>>
  beforeAll(async () => {
    imported = await importPptx(bytes)
  })
  const xml = (i: number) => strFromU8(parts[`ppt/charts/chart${i}.xml`]!)
  const model = (i: number) => parseChartXml(xml(i))!
  const svg = (page: number, title: string) => {
    const el = imported.doc.pages[page]!.elements.find((e) =>
      e.type === 'chart'
        ? e.chart.title === title
        : e.type === 'image' &&
          Buffer.from(e.src.split(',')[1]!, 'base64').toString().includes(title),
    )!
    expect(el, title).toBeDefined()
    if (el.type === 'chart')
      return chartToSvg(el.chart, el.width, el.height, new HeuristicMetrics())
    if (el.type === 'image') return Buffer.from(el.src.split(',')[1]!, 'base64').toString()
    throw new Error('Expected chart or chart picture')
  }
  const node = (i: number) =>
    buildChartNode(
      'c',
      'c',
      model(i),
      {
        x: 0,
        y: 0,
        w: 900,
        h: 600,
        centerX: 450,
        centerY: 300,
        rotationDeg: 0,
        flipH: false,
        flipV: false,
      },
      { widthPx: 900, heightPx: 600, scale: 1.5 },
      new HeuristicMetrics(),
    )!

  it('Office scatter keeps each series x values, markers and linear trendline', () => {
    const s = svg(3, 'Route length vs. time')
    expect(s).toContain('>150</text>')
    // the points plus one legend marker each
    expect(s.match(/<circle /g)).toHaveLength(9)
    expect(s.match(/<polygon /g)).toHaveLength(8)
    expect(s).toContain('r="8"') // c:size=8 pt at the Slides scale
    expect(s).toContain('#0B7A75')
    expect(s).toContain('#E07A1F')
    const n = node(7)
    // noFill series: only the trendline connects points
    expect(n.polylines).toHaveLength(1)
    expect(n.polylines[0]!.dash).toBeDefined()
    const [x1, y1, x2, y2] = n.polylines[0]!.points
    const urban = n.markers.slice(0, 8)
    // Least-squares endpoints for Office's (12,31)..(45,92) data.
    expect(x1).toBeCloseTo(urban[0]!.x)
    expect(x2).toBeCloseTo(urban[7]!.x)
    const rural = n.markers.slice(8)
    // Rural points use 35..110 km, independently of the urban 12..45 km cache.
    const x = (v: number) => urban[0]!.x + ((v - 12) * (urban[7]!.x - urban[0]!.x)) / 33
    expect(rural[0]!.x).toBeCloseTo(x(35))
    expect(rural[6]!.x).toBeCloseTo(x(110))
    const y = (v: number) => urban[0]!.y + ((v - 31) * (urban[7]!.y - urban[0]!.y)) / 61
    expect(y1).toBeCloseTo(y(31.150494222469717))
    expect(y2).toBeCloseTo(y(93.82430739245441))
  })

  it('Office scatter lists its trendline in the legend, after the series', () => {
    expect(svg(3, 'Route length vs. time')).toContain('>Linear (Urban routes)</text>')
    const n = node(7)
    const texts = n.labels.map((l) => l.text)
    const at = (t: string) => texts.indexOf(t)
    expect(at('Urban routes')).toBeLessThan(at('Rural routes'))
    expect(at('Rural routes')).toBeLessThan(at('Linear (Urban routes)'))
    // the entry's sample is the trendline's own dashed line, inside the chart
    const sample = n.swatches[2]!
    expect(sample.line!.dash).toBeDefined()
    expect(sample.line!.dash).toEqual(n.polylines[0]!.dash)
    const label = n.labels[at('Linear (Urban routes)')]!
    expect(label.x).toBeGreaterThan(sample.x + sample.w)
    expect(label.y).toBeLessThan(600)
    // marker-only series show their marker colours
    expect(n.swatches.map((s) => s.color.toUpperCase())).toEqual(['#0B7A75', '#E07A1F', '#0B7A75'])
    // a named trendline shows its own name
    const named = parseChartXml(
      xml(7).replace(
        '<c:trendlineType val="linear"/>',
        '<c:name>Fit</c:name><c:trendlineType val="linear"/>',
      ),
    )!
    expect(
      buildChartNode(
        'c',
        'c',
        named,
        n.box,
        { widthPx: 900, heightPx: 600, scale: 1.5 },
        new HeuristicMetrics(),
      )!.labels.some((l) => l.text === 'Fit'),
    ).toBe(true)
  })

  it('Office horizontal bars list the legend in series order above or below, bottom-up beside', () => {
    const order = (labels: { text: string; x: number; y: number }[]) =>
      labels
        .filter((l) => ['On time', 'Late', 'Lost'].includes(l.text))
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((l) => l.text)
    expect(order(node(2).labels)).toEqual(['On time', 'Late', 'Lost'])
    const s = svg(0, 'Delivery outcome by mode (100 % stacked bar)')
    const xs = ['On time', 'Late', 'Lost'].map((t) => s.indexOf(`>${t}</text>`))
    expect(xs.every((i) => i > 0)).toBe(true)
    expect(xs).toEqual([...xs].sort((a, b) => a - b))
    const side = parseChartXml(xml(2).replace('<c:legendPos val="t"/>', '<c:legendPos val="r"/>'))!
    const n = buildChartNode(
      'c',
      'c',
      side,
      node(2).box,
      { widthPx: 900, heightPx: 600, scale: 1.5 },
      new HeuristicMetrics(),
    )!
    expect(order(n.labels)).toEqual(['Lost', 'Late', 'On time'])
  })

  it('Office doughnut keeps two rings and a 45 percent hole', () => {
    expect(svg(2, 'Fleet mix: 2025 (inner) and 2026 (outer)').match(/<path d="M/g)).toHaveLength(6)
    const wedges = node(6).wedges!
    expect(wedges).toHaveLength(6)
    expect(wedges[0]!.innerR / wedges[3]!.outerR).toBeCloseTo(0.45)
    expect(wedges[0]!.outerR).toBeCloseTo(wedges[3]!.innerR)
    ;[43.2, 72, 244.8, 86.4, 93.6, 180].forEach((angle, i) =>
      expect(wedges[i]!.sweepDeg).toBeCloseTo(angle),
    )
  })

  it('Office pie labels keep categories, percent format and the authored separator', () => {
    expect(svg(2, 'Revenue by sector')).toContain('Retail, 38%')
    const m = parseChartXml(
      xml(5).replace('<c:dLblPos', '<c:separator>; </c:separator><c:dLblPos'),
    )!
    const n = buildChartNode(
      'c',
      'c',
      m,
      node(5).box,
      { widthPx: 900, heightPx: 600, scale: 1.5 },
      new HeuristicMetrics(),
    )!
    expect(chartSvg(n)).toContain('Retail; 38%')
  })

  it('Office pie labels sit outside the slices', () => {
    const n = node(5)
    expect(model(5).pieLabelPos).toBe('outEnd')
    const w = n.wedges![0]!
    const texts = n.labels.filter((l) => /%/.test(l.text) || /,$/.test(l.text))
    expect(texts.length).toBeGreaterThanOrEqual(5)
    const metrics = new HeuristicMetrics()
    for (const l of texts) {
      // the label box's nearest point to the centre lies outside the pie
      const lw = metrics.measure(l.text, {
        fontFamily: 'Calibri',
        fontSizePx: l.fontSizePx,
        bold: false,
        italic: false,
      })
      const nx = Math.min(Math.max(w.cx, l.x), l.x + lw)
      const ny = Math.min(Math.max(w.cy, l.y), l.y + l.fontSizePx * 1.2)
      expect(Math.hypot(nx - w.cx, ny - w.cy), l.text).toBeGreaterThan(w.outerR)
      expect(l.color.toUpperCase()).not.toBe('#FFFFFF')
    }
    // a label wider than a fifth of the chart breaks at its space (PowerPoint: "Industrial,", "15%")
    const narrow = buildChartNode(
      'c',
      'c',
      model(5),
      { ...n.box, w: 450, h: 300, centerX: 225, centerY: 150 },
      { widthPx: 450, heightPx: 300, scale: 0.75 },
      new HeuristicMetrics(),
    )!
    const t = narrow.labels.map((l) => l.text)
    expect(t).toContain('Industrial,')
    expect(t).toContain('15%')
    expect(t).toContain('Other, 6%')
    const a = narrow.labels.find((l) => l.text === 'Industrial,')!
    const b = narrow.labels.find((l) => l.text === '15%')!
    expect(b.y).toBeGreaterThan(a.y)
    // a pie with outside labels stays a picture: the editable model draws them inside
    expect(chartRepresentable({ ...model(5), dataLabelCatName: false })).toBe(false)
    // the inside default is unchanged
    const inside = parseChartXml(xml(5).replace('<c:dLblPos val="outEnd"/>', ''))!
    const ni = buildChartNode(
      'c',
      'c',
      inside,
      n.box,
      { widthPx: 900, heightPx: 600, scale: 1.5 },
      new HeuristicMetrics(),
    )!
    expect(ni.labels.find((l) => l.text === 'Retail, 38%')!.color.toUpperCase()).toBe('#FFFFFF')
  })

  it('Office best-fit pie labels go outside only when they do not fit', () => {
    const m = parseChartXml(xml(5).replace('val="outEnd"', 'val="bestFit"'))!
    const at = (w: number, h: number) =>
      buildChartNode(
        'c',
        'c',
        m,
        { ...node(5).box, w, h, centerX: w / 2, centerY: h / 2 },
        { widthPx: w, heightPx: h, scale: 1.5 },
        new HeuristicMetrics(),
      )!
    const pieLabels = (n: ReturnType<typeof at>) => n.labels.filter((l) => /\d%$/.test(l.text))
    // a large pie holds every label inside its slice, in white
    const big = at(1800, 1200)
    expect(pieLabels(big)).toHaveLength(5)
    for (const l of pieLabels(big)) expect(l.color.toUpperCase(), l.text).toBe('#FFFFFF')
    const w = big.wedges![0]!
    const l = big.labels.find((x) => x.text === 'Other, 6%')!
    expect(Math.hypot(l.x - w.cx, l.y - w.cy)).toBeLessThan(w.outerR)
    // a small one cannot: the 6 % slice's label goes outside, in the text colour
    expect(
      at(900, 600)
        .labels.find((x) => x.text === 'Other, 6%')!
        .color.toUpperCase(),
    ).not.toBe('#FFFFFF')
  })

  it('Office legends show line samples and marker shapes', () => {
    const key = (n: ReturnType<typeof node>, label: string) => {
      const l = n.labels.find((x) => x.text === label)!
      // the entry's key ends just before its text, on the same row
      return n.swatches.find(
        (s) => Math.abs(s.x + s.w + 4 - l.x) < 1 && Math.abs(s.y - l.y) < l.fontSizePx,
      )!
    }
    // line chart: each series a sample of its line with its own marker
    const line = node(3)
    const k25 = key(line, '2025')
    expect(k25.line).toBeDefined()
    expect(k25.line!.dash).toBeDefined()
    expect(k25.marker?.symbol).toBe('square')
    expect(key(line, '2026').marker?.symbol).toBe('circle')
    expect(k25.w).toBeGreaterThan(k25.h)
    // scatter drawn as markers only: the marker shapes, no line
    const sc = node(7)
    expect(key(sc, 'Urban routes').line).toBeUndefined()
    expect(key(sc, 'Urban routes').marker?.symbol).toBe('circle')
    expect(key(sc, 'Rural routes').marker?.symbol).toBe('triangle')
    // combo: the columns keep the square, the line shows its line and marker
    const combo = node(8)
    expect(key(combo, 'Revenue (€ m)').line).toBeUndefined()
    expect(key(combo, 'Revenue (€ m)').marker).toBeUndefined()
    expect(key(combo, 'Margin %').line).toBeDefined()
    expect(key(combo, 'Margin %').marker?.symbol).toBe('circle')
    // drawn: the line chart's legend has a sample line and a square marker for 2025
    const s = chartSvg(line)
    const at = (v: number) => String(Math.round(v * 100) / 100)
    expect(s).toMatch(
      new RegExp(`<line x1="${at(k25.x)}" y1="${at(k25.y + k25.h / 2)}"[^>]*stroke-dasharray`),
    )
    expect(chartSvg(sc).match(/<polygon /g)).toHaveLength(8)
  })

  it('Office combo keeps the secondary percent axis', () => {
    expect(model(8).valAxis2).toMatchObject({ numFmt: '0"%"', max: 12 })
    expect(svg(3, 'Revenue (columns) and margin (line, right axis)')).toContain('>12%</text>')
    expect(node(8).labels.some((l) => l.text === '12%')).toBe(true)
    const m = model(8)
    m.valAxis2 = { ...m.valAxis2, max: 0.12, numFmt: '0%' }
    m.series[1]!.values = m.series[1]!.values.map((v) => v! / 100)
    const n = buildChartNode(
      'c',
      'c',
      m,
      node(8).box,
      { widthPx: 900, heightPx: 600, scale: 1.5 },
      new HeuristicMetrics(),
    )!
    expect(chartSvg(n)).toContain('>12%</text>')
  })

  it('Office line markers and fixed column maximum survive import', () => {
    expect(svg(1, 'Monthly volume (k parcels), 2026 to date')).toContain('<circle ')
    expect(svg(0, 'Parcels per region (thousands)')).toContain('>2,000</text>')
  })
})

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
    // labels at the chart's text size (10 pt = 20 px), not shrunk away
    const sizes = [...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1]))
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(18)
  })

  it('text and colours from the document cannot add markup to the chart SVG', () => {
    // the editor shows this SVG through {@html} (docs/spec/architecture.md, Trusted Types)
    const hostile = '<img src=x onerror=alert(1)>'
    const base = sampleChart('column')
    const data = {
      ...base,
      title: hostile,
      categories: [hostile, ...base.categories.slice(1)],
      series: base.series.map((s, i) =>
        i ? s : { ...s, name: `"${hostile}`, color: `red"/>${hostile}` },
      ),
    }
    const svg = chartToSvg(data, 960, 540)
    expect(svg).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(svg).not.toContain('<img')
    expect(svg).not.toContain('red"')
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

  it('an imported chart whose data is edited is saved onto the original with the new numbers', async () => {
    const made = createDocument({ width: 1920, height: 1080, name: 'Charts' })
    made.pages[0]!.elements.push(
      createChart({ type: 'line', x: 100, y: 100, width: 960, height: 540 }),
    )
    const bytes = (await exportPptx(made)).bytes
    const { doc, source } = await importPptx(bytes)
    const base = { bytes, source, snapshot: structuredClone(doc) }
    const chart = doc.pages[0]!.elements[0] as ChartElement
    chart.chart.categories.push('Q5')
    chart.chart.series.forEach((s, i) => s.values.push(i ? 1 : 9))
    chart.chart.series[1]!.values[0] = 7.25
    const saved = await savePptxOnto(doc, base)
    const zip = unzipSync(saved.bytes)
    const part = Object.keys(zip).find((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n))!
    const xml = strFromU8(zip[part]!)
    expect(xml).toContain('<c:lineChart>')
    expect(xml).toContain('<c:v>Q5</c:v>')
    expect(xml).toContain('<c:v>9</c:v>')
    expect(xml).toContain('<c:v>7.25</c:v>')
    const back = (await importPptx(saved.bytes)).doc.pages[0]!.elements[0] as ChartElement
    expect(back.chart.categories.at(-1)).toBe('Q5')
    expect(back.chart.series.map((s) => s.values)).toEqual([
      [4.3, 2.5, 3.5, 4.5, 9],
      [7.25, 4.4, 1.8, 2.8, 1],
      [2, 2, 3, 5, 1],
    ])
  })

  it('an imported chart keeps the look of its file until its own look changes', async () => {
    const made = createDocument({ width: 1920, height: 1080, name: 'Charts' })
    const column = createChart({ type: 'column', x: 100, y: 100, width: 960, height: 540 })
    made.pages[0]!.elements.push(column)
    column.chart.title = 'Sales'
    const zip = unzipSync((await exportPptx(made)).bytes)
    const part = Object.keys(zip).find((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n))!
    const xml = strFromU8(zip[part]!)
      .replace('<a:r><a:t>Sales', '<a:r><a:rPr sz="1862" b="0"/><a:t>Sales')
      .replace('<c:axId', '<c:gapWidth val="20"/><c:axId')
      .replace(/(<c:valAx>[\s\S]*?<c:delete val=)"0"/, '$1"1"')
    zip[part] = strToU8(xml)
    const { doc } = await importPptx(zipSync(zip))
    const el = doc.pages[0]!.elements[0] as ChartElement
    const svg = (look = true) =>
      chartToSvg(el.chart, 960, 540, new HeuristicMetrics(), look ? el.extensions : undefined)
    const width = (s: string) => Number(/<rect [^>]*width="([\d.]+)"[^>]*series-0/.exec(s)![1])
    expect(svg()).toMatch(/font-size="37.24"(?![^>]*font-weight)[^>]*>Sales</)
    expect(width(svg())).toBeGreaterThan(width(svg(false)) * 1.4)
    // the value axis is deleted: no tick labels
    expect(svg()).not.toMatch(/>5<\/text>/)
    // a chart that names no font is in the theme's body font
    expect(el.chart.fontFamily).toBe(doc.theme!.fonts.minor)
    // new data in the same look
    el.chart.series[0]!.values[0] = 40
    expect(svg()).toContain('font-size="37.24"')
    // a save writes a chart with another look anew, and so it is drawn
    el.chart.legend = 'right'
    expect(svg()).toBe(svg(false))
  })
})

describe('combo and 3-D charts', () => {
  it('a combo puts its last series on a secondary line; 3-D columns and pies come back', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Charts' })
    const combo = createChart({ type: 'combo', x: 0, y: 0, width: 900, height: 500 })
    const column3D = createChart({ type: 'column', x: 960, y: 0, width: 900, height: 500 })
    column3D.chart.threeD = true
    const pie3D = createChart({ type: 'pie', x: 0, y: 540, width: 600, height: 500 })
    pie3D.chart.threeD = true
    doc.pages[0]!.elements.push(combo, column3D, pie3D)

    const model = chartModel(combo.chart)
    expect(model.series.at(-1)).toMatchObject({ plotKind: 'line', secondaryAxis: true })
    expect(model.valAxis2).toBeDefined()
    expect(chartModel(column3D.chart)).toMatchObject({ pseudo3D: true, barDir: 'col' })
    // its line, in its data space (Chart focus)
    expect(chartToSvg(combo.chart, 900, 500)).toMatch(/<path [^>]*data-motion-part="series-2"/)

    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const { doc: back, report } = await importPptx(bytes)
    expect(report.compat).toEqual([])
    const [c, b, p] = back.pages[0]!.elements as ChartElement[]
    expect(c!.chart.type).toBe('combo')
    expect(c!.chart.series).toHaveLength(3)
    expect(b!.chart).toMatchObject({ type: 'column', threeD: true })
    expect(p!.chart).toMatchObject({ type: 'pie', threeD: true })
  })
})

describe('chartex charts draw through the same layout', () => {
  const funnel = `<?xml version="1.0"?><cx:chartSpace xmlns:cx="cx" xmlns:a="a" xmlns:r="r">
<cx:chartData><cx:data id="0">
<cx:strDim type="cat"><cx:f>S!A</cx:f><cx:lvl ptCount="3"><cx:pt idx="0">Leads</cx:pt><cx:pt idx="1">Calls</cx:pt><cx:pt idx="2">Deals</cx:pt></cx:lvl></cx:strDim>
<cx:numDim type="val"><cx:f>S!B</cx:f><cx:lvl ptCount="3"><cx:pt idx="0">200</cx:pt><cx:pt idx="1">100</cx:pt><cx:pt idx="2">50</cx:pt></cx:lvl></cx:numDim>
</cx:data></cx:chartData>
<cx:chart><cx:plotArea><cx:plotAreaRegion><cx:series layoutId="funnel"><cx:dataId val="0"/></cx:series></cx:plotAreaRegion>
<cx:axis id="1"><cx:catScaling gapWidth="0.06"/></cx:axis></cx:plotArea></cx:chart></cx:chartSpace>`

  it('a funnel is drawn with its bars and labels (as a picture: not editable)', () => {
    const model = parseChartExXml(funnel)!
    expect(chartRepresentable(model)).toBe(false)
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
    const node = buildChartNode(
      'c',
      'c',
      model,
      box,
      { widthPx: 600, heightPx: 400, scale: 1 / 6350 },
      new HeuristicMetrics(),
    )!
    const svg = chartSvg(node)
    expect(svg).toContain('Calls')
    expect((svg.match(/<(rect|path|polygon)/g) ?? []).length).toBeGreaterThanOrEqual(3)
  })
})

describe('chart styles', () => {
  it('a dark style keeps its background and text colour through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Styles' })
    const chart = createChart({ type: 'column' })
    applyChartStyle(chart.chart, 5)
    expect(chart.chart).toMatchObject({ background: '#404040', color: '#ffffff', style: 5 })
    expect(chart.chart.gridlines).toBeUndefined()
    doc.pages[0]!.elements.push(chart)
    expect(chartToSvg(chart.chart, 960, 540).toLowerCase()).toContain('#404040')
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as ChartElement
    expect(back.chart).toMatchObject({ background: '#404040', color: '#ffffff' })
  })
})

describe('combo charts with any layout', () => {
  it('columns and lines on either axis round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Combos' })
    const combo = createChart({ type: 'combo', x: 0, y: 0, width: 900, height: 500 })
    combo.chart.series[0]!.plot = 'column'
    combo.chart.series[1]!.plot = 'line'
    combo.chart.series[2]!.plot = 'line'
    combo.chart.series[2]!.secondary = true
    doc.pages[0]!.elements.push(combo)
    expect(
      chartModel(combo.chart).series.map((s) => [s.plotKind ?? 'bar', !!s.secondaryAxis]),
    ).toEqual([
      ['bar', false],
      ['line', false],
      ['line', true],
    ])
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const { doc: back, report } = await importPptx(bytes)
    expect(report.compat).toEqual([])
    const c = back.pages[0]!.elements[0] as ChartElement
    expect(c.chart.type).toBe('combo')
    expect(c.chart.series.map((s) => [s.plot, !!s.secondary])).toEqual([
      ['column', false],
      ['line', false],
      ['line', true],
    ])
  })
})

describe('chart style fields', () => {
  it('chart style fields draw line widths, markers, rounded bars, grid colour and text size', () => {
    const line = { ...sampleChart('line'), lineWidth: 7, marker: 'square' as const }
    const plain = chartToSvg(sampleChart('line'), 960, 540)
    const styled = chartToSvg(line, 960, 540)
    expect(plain).toContain('<circle')
    expect(styled).not.toContain('<circle')
    expect(styled.match(/<path [^>]*stroke-width="7"/g)).toHaveLength(3)
    // 3 series × 4 points, drawn as squares or diamonds, and each series' legend marker
    const count = (svg: string, tag: string) => svg.split(`<${tag} `).length - 1
    expect(count(styled, 'rect') - count(plain, 'rect')).toBe(15)
    expect(count(chartToSvg({ ...line, marker: 'diamond' }, 960, 540), 'polygon')).toBe(15)
    const none = chartToSvg({ ...line, marker: 'none' }, 960, 540)
    expect(count(none, 'circle') + count(none, 'rect') - count(plain, 'rect')).toBe(0)
    // scatter and radar take the width too
    for (const type of ['scatter', 'radar'] as const)
      expect(chartToSvg({ ...sampleChart(type), lineWidth: 7 }, 960, 540), type).toMatch(
        /stroke-width="7"/,
      )

    const column = { ...sampleChart('column'), barRadius: 0.5, gridColor: '#ff00aa' }
    const bars = chartToSvg(column, 960, 540)
    expect(bars).toMatch(/<rect [^>]*rx="[\d.]+"/)
    expect(bars.toLowerCase()).toContain('stroke="#ff00aa"')
    // no gridlines: no grid colour
    expect(chartToSvg({ ...column, gridlines: false }, 960, 540).toLowerCase()).not.toContain(
      '#ff00aa',
    )
    // 3-D columns keep square corners
    expect(chartToSvg({ ...column, threeD: true }, 960, 540)).not.toMatch(/ rx="/)

    const sizes = (svg: string) => [...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => +m[1]!)
    const titled = { ...sampleChart('column'), title: 'Sales' }
    expect(Math.max(...sizes(chartToSvg(titled, 960, 540)))).toBe(24)
    const big = sizes(chartToSvg({ ...titled, fontSize: 30 }, 960, 540))
    expect(Math.max(...big)).toBe(36)
    expect(big).toContain(30)
  })

  it('chart style fields round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Styled charts' })
    const line = createChart({ type: 'line', x: 0, y: 0, width: 900, height: 500 })
    Object.assign(line.chart, {
      lineWidth: 5,
      marker: 'diamond',
      gridColor: '#aabbcc',
      fontSize: 28,
    })
    const column = createChart({ type: 'column', x: 960, y: 0, width: 900, height: 500 })
    Object.assign(column.chart, { barRadius: 0.3, fontSize: 16 })
    const scatter = createChart({ type: 'scatter', x: 0, y: 540, width: 600, height: 500 })
    scatter.chart.marker = 'none'
    const radar = createChart({ type: 'radar', x: 640, y: 540, width: 600, height: 500 })
    radar.chart.marker = 'square'
    radar.chart.lineWidth = 2
    const combo = createChart({ type: 'combo', x: 1280, y: 540, width: 600, height: 500 })
    combo.chart.lineWidth = 6
    const plainLine = createChart({ type: 'line', x: 0, y: 0, width: 300, height: 200 })
    doc.pages[0]!.elements.push(line, column, scatter, radar, combo, plainLine)

    const { bytes, notice } = await exportPptx(doc)
    expect(notice).toEqual([])
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const { doc: back, report } = await importPptx(bytes)
    expect(report.compat).toEqual([])
    const [l, c, s, r, k, p] = back.pages[0]!.elements as ChartElement[]
    expect(l!.chart).toMatchObject({
      type: 'line',
      lineWidth: 5,
      marker: 'diamond',
      gridColor: '#aabbcc',
      fontSize: 28,
    })
    expect(c!.chart).toMatchObject({ type: 'column', fontSize: 16 })
    expect(c!.chart.barRadius).toBeUndefined()
    expect(s!.chart).toMatchObject({ type: 'scatter', marker: 'none' })
    expect(r!.chart).toMatchObject({ type: 'radar', marker: 'square', lineWidth: 2 })
    expect(k!.chart).toMatchObject({ type: 'combo', lineWidth: 6 })
    // a chart without the fields comes back without them
    for (const key of ['lineWidth', 'marker', 'gridColor', 'fontSize', 'barRadius'] as const)
      expect(p!.chart[key], key).toBeUndefined()
  })
})

describe('chart animations (docs/spec/motion.md, 9.10)', () => {
  it('the chart SVG groups its marks by category', () => {
    const column = chartToSvg(sampleChart('column'), 960, 540)
    // three series' bars in each of the four categories, rising from their baseline
    for (const i of [0, 1, 2, 3]) {
      const groups = [
        ...column.matchAll(new RegExp(`<g data-para-index="${i}" style="([^"]*)">(.*?)</g>`, 'g')),
      ]
      expect(groups.length, `category ${i}`).toBeGreaterThan(0)
      expect(groups[0]![1]).toBe('transform-box:fill-box;transform-origin:50% 100%')
      expect(groups.map((g) => g[2]!.match(/<rect /g)!.length).reduce((a, b) => a + b)).toBe(3)
    }
    // a line's lines are the rest, its points belong to their categories
    const line = chartToSvg(sampleChart('line'), 960, 540)
    expect(line).toMatch(/<g data-para-index="4"><g transform="matrix\([^)]*\)"><path /)
    expect(line).toMatch(/<g data-para-index="0" style="[^"]*50% 50%"><circle/)
    // a pie's wedges are the rest
    expect(chartToSvg(sampleChart('pie'), 600, 600)).toMatch(/<g data-para-index="4"><path/)
    // horizontal bars grow from the left
    expect(chartToSvg(sampleChart('bar'), 960, 540)).toContain('transform-origin:0% 50%')
  })

  // docs/spec/motion/build-batches.md, Chart focus
  it('the chart SVG tags each mark with its series', () => {
    const data = sampleChart('column')
    // the same colour for two series and a point colour do not confuse it
    data.series[1]!.color = data.series[0]!.color = '#336699'
    data.series[2]!.pointColors = ['#ff0000', null, null, null]
    const svg = chartToSvg(data, 960, 540)
    for (const k of [0, 1, 2])
      expect(svg.match(new RegExp(`<rect [^>]*data-motion-part="series-${k}"`, 'g'))).toHaveLength(
        4,
      )
    // stacked bars, a combo's columns and line, a line's points and lines
    const stacked = chartToSvg({ ...sampleChart('column'), grouping: 'stacked' }, 960, 540)
    expect(stacked.match(/data-motion-part="series-2"/g)).toHaveLength(4)
    const combo = chartToSvg(sampleChart('combo'), 960, 540)
    expect(combo).toMatch(/<path [^>]*data-motion-part="series-2"/)
    expect(combo.match(/<rect [^>]*data-motion-part="series-0"/g)).toHaveLength(4)
    const line = chartToSvg(sampleChart('line'), 960, 540)
    expect(line.match(/<circle [^>]*data-motion-part="series-1"/g)).toHaveLength(4)
    expect(line.match(/<path [^>]*data-motion-part="series-1"/g)).toHaveLength(1)
    // one series and pies are not tagged
    const one = sampleChart('column')
    one.series = one.series.slice(0, 1)
    expect(chartToSvg(one, 960, 540)).not.toContain('series-')
    expect(chartToSvg(sampleChart('pie'), 600, 600)).not.toContain('series-')
  })

  it('the chart SVG draws one hidden band for the focus', () => {
    const band = (svg: string) => [
      ...svg.matchAll(
        /<rect data-motion-part="band" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"([^>]*)\/>/g,
      ),
    ]
    const column = chartToSvg(sampleChart('column'), 960, 540)
    const [b] = band(column)
    expect(band(column)).toHaveLength(1)
    // hidden, faint, before the bars, in the rest's group
    expect(b![5]).toContain('opacity="0"')
    expect(b![5]).toContain('fill-opacity="0.075"')
    expect(b![5]).toContain('transform-box:fill-box')
    expect(column.indexOf('data-motion-part="band"')).toBeLessThan(
      column.indexOf('data-para-index="0"'),
    )
    expect(column).toMatch(/<g data-para-index="4"><rect data-motion-part="band"/)
    // one slot of four: a quarter of the bars' extent, starting at the first bar
    const bars = [...column.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)"[^>]*series-/g)]
    const lo = Math.min(...bars.map((m) => +m[1]!))
    const hi = Math.max(...bars.map((m) => +m[1]! + +m[2]!))
    expect(+b![1]!).toBeCloseTo(lo, 1)
    expect(+b![3]!).toBeCloseTo((hi - lo) / 4, 1)
    // over the plot's height, not the legend's
    expect(+b![2]!).toBeGreaterThan(0)
    expect(+b![2]! + +b![4]!).toBeLessThan(540 - 40)
    // a line's slot is centred on its first point; bars have a row at the bottom
    const line = chartToSvg(sampleChart('line'), 960, 540)
    const cx = Math.min(...[...line.matchAll(/<circle cx="([\d.]+)"/g)].map((m) => +m[1]!))
    const [l] = band(line)
    expect(+l![1]! + +l![3]! / 2).toBeCloseTo(cx, 0)
    const [row] = band(chartToSvg(sampleChart('bar'), 960, 540))
    expect(+row![4]!).toBeLessThan(540 / 4)
    expect(band(chartToSvg(sampleChart('pie'), 600, 600))).toHaveLength(0)
  })

  it('the chart SVG draws a full line series in its data space', () => {
    const data = sampleChart('line')
    const svg = chartToSvg(data, 960, 540)
    const m =
      /<g transform="matrix\(([-\d.e]+) 0 0 ([-\d.e]+) ([-\d.e]+) ([-\d.e]+)\)"><path d="([^"]*)"[^>]*data-motion-part="series-0"/.exec(
        svg,
      )!
    expect(m).not.toBeNull()
    const [bx, by, ax, ay] = [m[1], m[2], m[3], m[4]].map(Number) as [
      number,
      number,
      number,
      number,
    ]
    const v = data.series[0]!.values as number[]
    // there and back in data space, closed
    expect(m[5]).toBe('M' + [0, 1, 2, 3, 2, 1, 0].map((i) => `${i} ${v[i]}`).join('L') + 'Z')
    // the map puts each value on its point
    const circles = [...svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)"[^>]*series-0"/g)]
    circles.forEach((c, i) => {
      expect(ax + bx * i).toBeCloseTo(+c[1]!, 0)
      expect(ay + by * v[i]!).toBeCloseTo(+c[2]!, 0)
    })
    expect(svg).toContain('vector-effect="non-scaling-stroke"')
    // a gap in the values: a polyline as before
    data.series[1]!.values[2] = null
    expect(chartToSvg(data, 960, 540)).toMatch(/<polyline [^>]*data-motion-part="series-1"/)
  })
})
