// SPDX-License-Identifier: Apache-2.0
// Trendlines (docs/spec/editors/spreadsheet.md); the equations are those Excel 2024 writes for the
// same numbers.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { BarChart } from '../src/renderer/workbook-visuals/bar-chart'
import { LineChart } from '../src/renderer/workbook-visuals/line-charts'
import { trendOf } from '../src/renderer/workbook-visuals/trendlines'

const line = (kind: string, more = {}) => ({ kind, equation: true, rSquared: true, ...more })
const said = (...of: Parameters<typeof trendOf>) => {
  const trend = trendOf(...of)
  return [trend?.equation, trend?.rSquared?.toFixed(4)]
}
const points = (xs: number[], ys: number[]) => xs.map((x, index) => [x, ys[index]!] as const)
const doubles = points([1, 2, 3, 4, 5], [2, 4, 6, 8, 10])

it('a polynomial trendline has the equation Excel writes', () => {
  const measured = points([0, 0.5, 1, 1.5, 2], [0.706463, 1.125683, 1.903057, 2.281616, 4.763662])
  expect(said(line('poly', { order: 2 }), measured)).toEqual([
    'y = 1.0648x² - 0.2756x + 0.8344',
    '0.9546',
  ])
  expect(said(line('poly', { order: 2, intercept: 1.5 }), doubles)).toEqual([
    'y = 0.163x² + 0.9239x + 1.5',
    '0.9898',
  ])
  // Excel shows its own rounding here, -7E-15x² + 2x
  expect(said(line('poly', { order: 2 }), doubles)).toEqual(['y = 2x', '1.0000'])
  // as many unknowns as points, or more
  expect(trendOf(line('poly', { order: 5 }), doubles)).toBeNull()
})

it('a polynomial over dates goes through its points', () => {
  const dates = [44197, 44287, 44378, 44470, 44562]
  const cubic = (x: number) => ((x - 44300) / 100) ** 3
  const trend = trendOf(line('poly', { order: 3 }), points(dates, dates.map(cubic)))!
  expect(trend.rSquared).toBeCloseTo(1, 6)
  expect(trend.points[0]![1]).toBeCloseTo(cubic(44197), 6)
  expect(trend.points.at(-1)![1]).toBeCloseTo(cubic(44562), 6)
})

it('the equation over close dates has the terms that count there, and only those', () => {
  const dates = Array.from({ length: 9 }, (_, day) => 45000 + day)
  const over = (order: number, f: (x: number) => number, more = {}) =>
    said(line('poly', { order, ...more }), points(dates, dates.map(f)))
  const [cubic, fit] = over(3, (x) => (x - 45000) ** 3)
  expect(cubic).toMatch(/^y = x³ - 135000(\.\d+)?x² \+ 6075\d{6}(\.\d+)?x - 9112\d{10}(\.\d+)?$/)
  expect(fit).toBe('1.0000')
  expect(over(3, (x) => 2 * x)).toEqual(['y = 2x', '1.0000'])
  // one digit, too few to calculate with, is what Excel's General format shows too: "4E-06x^6" in
  // https://learn.microsoft.com/en-us/answers/questions/4998613
  expect(over(3, (x) => (x * (x - 45000) ** 2) / 45000, { intercept: 0 })).toEqual([
    'y = 2E-05x³ - 2x² + 45000x',
    '1.0000',
  ])
})

it('a level line explains nothing of values that differ', () => {
  expect(said(line('linear'), points([1, 2, 3], [1, 2, 1]))).toEqual(['y = 1.3333', '0.0000'])
  expect(said(line('linear'), points([1, 2, 3], [0.1, 0.1, 0.1]))).toEqual(['y = 0.1', '1.0000'])
  expect(said(line('linear', { intercept: 0 }), points([1, 2, 3], [5, 5, 5]))[1]).toBe('0.0000')
  expect(said(line('exp'), points([1, 2, 3], [1, 1, 1]))[0]).toBe('y = 1e^(0x)')
})

it('a moving average begins at the point that fills its period', () => {
  const ys = [7.924175, 9.9553, 8.921957, 0.8666, 2.041154]
  const trend = trendOf(line('movingAvg', { period: 3 }), points([0, 0.5, 1, 1.5, 2], ys))!
  expect(trend.points.map(([x, y]) => [x, Number(y.toFixed(3))])).toEqual([
    [1, 8.934],
    [1.5, 6.581],
    [2, 3.943],
  ])
  expect(said(line('movingAvg', { period: 9 }), doubles)).toEqual([undefined, undefined])
})

it('exponential, logarithmic and power trendlines are fitted as Excel fits them', () => {
  const xs = [1, 2, 3, 4]
  const over = (f: (x: number) => number) => points(xs, xs.map(f))
  expect(
    said(
      line('exp'),
      over((x) => 3 * Math.exp(0.5 * x)),
    ),
  ).toEqual(['y = 3e^(0.5x)', '1.0000'])
  expect(
    said(
      line('log'),
      over((x) => 2 * Math.log(x) + 1),
    ),
  ).toEqual(['y = 2ln(x) + 1', '1.0000'])
  expect(
    said(
      line('power'),
      over((x) => 3 * x ** 1.5),
    ),
  ).toEqual(['y = 3x^1.5', '1.0000'])
  expect(trendOf(line('log'), points([0, 1], [1, 2]))).toBeNull()
})

it('a trendline wears the color and the dash of the file and stays in the plot', () => {
  const trendlines = [
    {
      kind: 'linear',
      equation: false,
      rSquared: false,
      color: '#FF0000',
      width: 1,
      dash: 'lgDash',
    },
    { kind: 'linear', equation: false, rSquared: false, forward: 50 },
  ]
  const series = { name: 'A', categories: ['a', 'b', 'c'], values: [2, 4, 6], trendlines }
  for (const markup of [
    renderToStaticMarkup(createElement(LineChart, { seriesList: [series] })),
    renderToStaticMarkup(createElement(BarChart, { seriesList: [series], isHorizontal: false })),
    renderToStaticMarkup(createElement(BarChart, { seriesList: [series], isHorizontal: true })),
  ]) {
    const drawn = markup.split('class="chart-trendline"').slice(1)
    expect(drawn).toHaveLength(2)
    expect(drawn[0]).toMatch(/stroke="#FF0000"[^>]*stroke-dasharray="10.6/)
    const places = [...drawn[1]!.split('/>')[0]!.matchAll(/([\d.]+),([\d.]+)/g)]
    expect(places.every(([, x, y]) => Number(x) <= 581 && Number(y) >= 11)).toBe(true)
  }
})
