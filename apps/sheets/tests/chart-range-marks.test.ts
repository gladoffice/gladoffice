// SPDX-License-Identifier: Apache-2.0
// Stock charts (docs/spec/editors/spreadsheet.md, Stock charts)
import { expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LineChart } from '../src/renderer/workbook-visuals/line-charts'

const days = ['Mon', 'Tue', 'Wed']
const line = { categories: days, lineColor: 'none' }
const series = [
  { ...line, name: 'Open', values: [10, 30, 0], blanks: [2] },
  { ...line, name: 'High', values: [40, 40, 0], blanks: [2] },
  { ...line, name: 'Low', values: [0, 10, 0], blanks: [2] },
  { ...line, name: 'Close', values: [20, 20, 0], blanks: [2], marker: 'dot' },
]
const render = (rangeMarks?: { highLow: boolean; upDown: boolean }) => {
  const markup = renderToStaticMarkup(
    createElement(LineChart, {
      seriesList: series,
      valueAxis: { min: 0, max: 40, majorUnit: 10 },
      dispBlanksAs: 'gap',
      rangeMarks,
    }),
  )
  const all = (name: string) =>
    [...markup.matchAll(new RegExp(`<\\w+ class="${name}"[^>]*>`, 'g'))].map(([tag]) =>
      Object.fromEntries(
        [...tag.matchAll(/(\w+)="([^"]*)"/g)].map(([, key, value]) => [key, value]),
      ),
    )
  return { lines: all('chart-high-low'), bars: all('chart-up-down') }
}

it('a stock chart draws each day from its highest to its lowest value, and its body from open to close', () => {
  const { lines, bars } = render({ highLow: true, upDown: true })
  // the blank day has neither; 240 units are the axis from 0 to 40
  expect(lines.map(({ x1, y1, y2 }) => [x1, y1, y2])).toEqual([
    ['60', '40', '280'],
    ['310', '40', '220'],
  ])
  expect(bars.map(({ y, height, fill }) => [y, height, fill])).toEqual([
    ['160', '60', '#ffffff'],
    ['100', '60', '#404040'],
  ])
})

it('a line chart without them draws neither', () => {
  expect(render()).toEqual({ lines: [], bars: [] })
  expect(render({ highLow: true, upDown: false }).bars).toEqual([])
})
