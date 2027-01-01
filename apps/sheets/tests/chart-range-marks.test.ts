// SPDX-License-Identifier: Apache-2.0
// Stock charts (docs/spec/editors/spreadsheet.md, Stock charts)
import { expect, it } from 'vitest'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LineChart } from '../src/renderer/workbook-visuals/line-charts'

type Series = ComponentProps<typeof LineChart>['seriesList'][number]

const marks = { highLow: true, upDown: true, plot: 1 }
const line = (name: string, values: number[], more: Partial<Series> = {}): Series => ({
  name,
  values,
  categories: ['Mon', 'Tue', 'Wed'],
  lineColor: 'none',
  rangeMarks: marks,
  ...more,
})
const blanks = [2]
const open = line('Open', [10, 30, 0], { blanks })
const high = line('High', [40, 40, 0], { blanks })
const low = line('Low', [0, 10, 0], { blanks })
const close = line('Close', [20, 20, 0], { blanks, marker: 'dot' })

const render = (seriesList: Series[], rangeMarks = true) => {
  const markup = renderToStaticMarkup(
    createElement(LineChart, {
      seriesList,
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
  const { lines, bars } = render([open, high, low, close])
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

it('a day without its opening price has no body', () => {
  const { lines, bars } = render([{ ...open, blanks: [0, 2] }, high, low, close])
  expect(lines).toHaveLength(2)
  expect(bars.map(({ y }) => y)).toEqual(['100'])
})

it('the marks of one plot pass over the series of another', () => {
  const other = line('Other', [40, 40, 40], { rangeMarks: undefined })
  const { lines } = render([low, close, other])
  expect(lines.map(({ y1, y2 }) => [y1, y2])).toEqual([
    ['160', '280'],
    ['160', '220'],
  ])
})

it('a line chart without them draws neither, nor one whose type was changed', () => {
  const none = { lines: [], bars: [] }
  const plain = [open, close].map((series) => ({ ...series, rangeMarks: undefined }))
  expect(render(plain)).toEqual(none)
  expect(render([open, close], false)).toEqual(none)
})
