// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 8 (Room): what stands around a plot gives way to it.
import { Editor } from '@tiptap/core'
import type { ChartDisplay } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { chartTextPx } from '@gladoffice/docs-core/editor/protected-render/chart'
import { drawChartSvg } from '@gladoffice/docs-core/editor/protected-render/chart-svg'
import { expect, it } from 'vitest'

const chartOf = (more: Partial<ChartDisplay>): ChartDisplay => ({
  partPath: 'word/charts/chart1.xml',
  kind: 'bar',
  categories: ['A', 'B'],
  series: [{ name: 'S', values: [1, 3] }],
  ...more,
})

function draw(more: Partial<ChartDisplay>): SVGSVGElement {
  const dom = document.createElement('div')
  dom.innerHTML = '<div class="doc-chart-canvas"></div>'
  drawChartSvg(dom, chartOf(more))
  return dom.querySelector('svg')!
}

const num = (el: Element, name: string) => Number(el.getAttribute(name))
const textsOf = (svg: Element) => [...svg.querySelectorAll('text')].map((text) => text.textContent)

/** no text is drawn outside the chart, and the plot keeps its share of it */
function expectRoom(more: Partial<ChartDisplay>): SVGSVGElement {
  const svg = draw(more)
  const [, , width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number) as number[]
  expect(height).toBeGreaterThan(0)
  for (const text of svg.querySelectorAll('text')) {
    const size = /font-size:([\d.]+)px/.exec(text.getAttribute('style') ?? '')
    const long = chartTextPx(text.textContent!, size ? Number(size[1]) : 40 / 3)
    const anchor = text.getAttribute('text-anchor')
    const x = num(text, 'x') - (anchor === 'end' ? long : anchor === 'middle' ? long / 2 : 0)
    expect(x, text.textContent!).toBeGreaterThanOrEqual(-0.5)
    expect(x + long, text.textContent!).toBeLessThanOrEqual(width! + 0.5)
    expect(num(text, 'y'), text.textContent!).toBeGreaterThan(0)
    expect(num(text, 'y'), text.textContent!).toBeLessThanOrEqual(height!)
  }
  const grid = [...svg.querySelectorAll('.doc-chart-grid')].map((line) => num(line, 'y1'))
  if (grid.length)
    expect(Math.max(...grid) - Math.min(...grid)).toBeGreaterThanOrEqual(
      (more.heightPx ?? 240) / 4 - 0.5,
    )
  return svg
}

it('a small chart keeps its plot: the legend and the lines of the title give way', () => {
  const small = expectRoom({ widthPx: 300, heightPx: 110, title: 'Sales', legendPos: 'b' })
  expect(textsOf(small)).not.toContain('S')
  expectRoom({ widthPx: 120, heightPx: 120, title: 'Quarterly sales by region' })
  expectRoom({ widthPx: 120, heightPx: 80, title: 'Quarterly sales by region', legendPos: 'b' })
  const large = expectRoom({ widthPx: 300, heightPx: 240, title: 'Sales', legendPos: 'b' })
  expect(textsOf(large)).toContain('S')
})

it('a data table of six series finds room in a low chart: its first row is the category labels', () => {
  const series = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'].map((name) => ({ name, values: [1, 3] }))
  const dataTable = { keys: true, horz: true, vert: true, outline: true, font: { fontPt: 8 } }
  const svg = expectRoom({ widthPx: 449, heightPx: 213, noLegend: true, series, dataTable })
  expect(textsOf(svg)).toContain('S6')
  expect(textsOf(svg).filter((text) => text === 'A')).toHaveLength(1)
})

it('the names of a data table are cut to the room beside the plot', () => {
  const dataTable = { keys: true, horz: true, vert: true, outline: true }
  const series = [{ name: 'North America retail sales', values: [1, 3] }]
  const svg = expectRoom({ widthPx: 300, noLegend: true, dataTable, series })
  expect(textsOf(svg).some((text) => /^North.*…$/.test(text!))).toBe(true)
})

it('a long side legend draws its entries closer together, inside the chart', () => {
  const rows = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ name: `Row ${i}`, values: [1, 3] }))
  const box = { widthPx: 400, heightPx: 240, legendPos: 'r' } as const
  expect(textsOf(expectRoom({ ...box, series: rows(10) }))).toContain('Row 9')
  expectRoom({ ...box, series: rows(40) })
})

it('a pie leaves room for the labels outside it', () => {
  const svg = expectRoom({
    kind: 'pie',
    widthPx: 180,
    heightPx: 240,
    noLegend: true,
    series: [{ values: [1, 1] }],
    dataLabels: { pct: true, position: 'outEnd' },
  })
  expect(textsOf(svg)).toEqual(['50%', '50%'])
})

it('a chart resized in one direction keeps its other size', () => {
  const chart = chartOf({ widthPx: 300, heightPx: 110, title: 'Sales' })
  const resized = (dx: number, dy: number) => {
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [{ type: 'docProtected', attrs: { kind: 'chart', chartDisplay: chart } }],
      },
    })
    const block = editor.view.dom.querySelector<HTMLElement>('.doc-protected-chart')!
    drawChartSvg(block, chart)
    const mouse = (type: string, clientX: number, clientY: number) =>
      new MouseEvent(type, { bubbles: true, clientX, clientY })
    block.querySelector('.box-resize-handle')!.dispatchEvent(mouse('mousedown', 0, 0))
    window.dispatchEvent(mouse('mousemove', dx, dy))
    window.dispatchEvent(mouse('mouseup', dx, dy))
    const { widthPx, heightPx } = editor.state.doc.firstChild!.attrs.chartDisplay as ChartDisplay
    editor.destroy()
    return [widthPx, heightPx]
  }
  expect(resized(40, 0)).toEqual([340, 110])
  expect(resized(0, 60)).toEqual([300, 170])
})
