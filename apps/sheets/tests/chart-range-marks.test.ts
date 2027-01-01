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

const render = (
  seriesList: Series[],
  rangeMarks = true,
  secondaryAxis?: ComponentProps<typeof LineChart>['secondaryAxis'],
) => {
  const markup = renderToStaticMarkup(
    createElement(LineChart, {
      seriesList,
      valueAxis: { min: 0, max: 40, majorUnit: 10 },
      dispBlanksAs: 'gap',
      rangeMarks,
      secondaryAxis,
    }),
  )
  const texts = (pattern: RegExp) => [...markup.matchAll(pattern)].map(([, text]) => text)
  const all = (name: string) =>
    [...markup.matchAll(new RegExp(`<\\w+ class="${name}"[^>]*>`, 'g'))].map(([tag]) =>
      Object.fromEntries(
        [...tag.matchAll(/(\w+)="([^"]*)"/g)].map(([, key, value]) => [key, value]),
      ),
    )
  return {
    lines: all('chart-high-low'),
    bars: all('chart-up-down'),
    strokes: texts(/<polyline points="([^"]*)"/g),
    labels: texts(/class="axis-label">([^<]*)</g),
  }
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
  expect(render(plain)).toMatchObject(none)
  expect(render([open, close], false)).toMatchObject(none)
})

it('the lines and the marks of a plot on the second axis are measured by that axis', () => {
  const second = { onSecondaryAxis: true, lineColor: '#ff0000' }
  const from = line('From', [200, 200, 200], second)
  const to = line('To', [800, 800, 800], second)
  const first = line('First', [10, 20, 30], { rangeMarks: undefined })
  const { lines, bars, strokes, labels } = render([first, from, to], true, {
    min: 0,
    max: 1000,
    majorUnit: 500,
  })
  expect(lines.map(({ y1, y2 }) => [y1, y2])[0]).toEqual(['88', '232'])
  expect(bars.map(({ y, height }) => [y, height])[0]).toEqual(['88', '144'])
  expect(strokes).toEqual(['60,232 310,232 560,232', '60,88 310,88 560,88'])
  expect(labels).toEqual(expect.arrayContaining(['40', '500', '1,000']))
  // a chart without a second axis has one scale
  expect(render([first, from, to]).strokes[0]).toBe('60,40 310,40 560,40')
})

it('a day the first series has no value for keeps its line', () => {
  const days = { blanks: undefined }
  const { lines, bars } = render([
    line('Open', [10, 30], { categories: ['Mon', 'Tue'] }),
    { ...high, ...days },
    { ...low, ...days },
    { ...close, ...days },
  ])
  expect(lines.map(({ x1 }) => x1)).toEqual(['60', '310', '560'])
  expect(bars).toHaveLength(2)
})
