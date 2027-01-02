// SPDX-License-Identifier: Apache-2.0
// Error bars (docs/spec/editors/spreadsheet.md, Error bars). The numbers are those of Excel 2024's
// pictures of the corpus: series 2, 4, 6, 8, 10.
import { expect, it } from 'vitest'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ShownErrorBars } from '@gladoffice/xlsx-gateway/glad/chart-statistics'
import { mapSeriesRefs } from '../src/renderer/edit-journal-structure'
import { cacheLessRefs } from '../src/renderer/chart-sync-pending'
import { BarChart } from '../src/renderer/workbook-visuals/bar-chart'
import { errorEnds } from '../src/renderer/workbook-visuals/error-bars'
import { AreaChart, LineChart, RadarChart } from '../src/renderer/workbook-visuals/line-charts'
import { ScatterChart } from '../src/renderer/workbook-visuals/scatter-pie'

type Series = ComponentProps<typeof LineChart>['seriesList'][number]

const bars = (more: Partial<ShownErrorBars>): ShownErrorBars => ({
  axis: 'y',
  side: 'both',
  kind: 'fixedVal',
  endCap: true,
  ...more,
})
const values = [2, 4, 6, 8, 10]
const series = (more: Partial<ShownErrorBars>): Series => ({
  name: 'S',
  values,
  categories: ['1', '2', '3', '4', '5'],
  errorBars: [bars(more)],
})
const ends = (more: Partial<ShownErrorBars>, blanks?: number[]) =>
  errorEnds(bars(more), values, blanks).map(
    (end) => end && [end.low, end.high].map((n) => Number(n.toFixed(2))),
  )
const lines = (markup: string) =>
  [...markup.matchAll(/<line class="chart-error-bar"[^>]*>/g)].map(([tag]) =>
    ['x1', 'x2', 'y1', 'y2'].map((key) => Number(new RegExp(`${key}="([^"]*)"`).exec(tag)![1])),
  )

it('error bars are as long as Excel draws them', () => {
  expect(ends({ kind: 'stdErr' })[0]).toEqual([0.59, 3.41])
  expect(ends({ kind: 'percentage', value: 5, side: 'plus' })[4]).toEqual([10, 10.5])
  expect(ends({ value: 2, side: 'minus' }, [1])).toEqual([[0, 2], null, [4, 6], [6, 8], [8, 10]])
})

it('standard deviations stand on the mean, and one amount is every point’s', () => {
  expect(new Set(ends({ kind: 'stdDev', value: 1 }).map(String))).toEqual(new Set(['2.84,9.16']))
  expect(ends({ kind: 'cust', plus: [1], minus: [2, 4, 6] })).toEqual([
    [0, 3],
    [0, 5],
    [0, 7],
    [8, 9],
    [10, 11],
  ])
})

it('scatter and bar charts draw error bars along their value axis', () => {
  const valueAxis = { min: 0, max: 20 }
  const list = [series({ value: 2 })]
  const bar = (isHorizontal: boolean) =>
    lines(
      renderToStaticMarkup(createElement(BarChart, { seriesList: list, isHorizontal, valueAxis })),
    )
  const [up] = bar(false)
  expect(up![0]).toBe(up![1])
  expect([up![2], up![3]].sort()).toEqual([232, 280])
  const [across] = bar(true)
  expect(across![2]).toBe(across![3])
  expect(across![0]).not.toBe(across![1])
  const scatter = (axis: string) =>
    lines(
      renderToStaticMarkup(
        createElement(ScatterChart, {
          seriesList: [series({ axis, value: 1 })],
          valueAxis,
          xAxis: { min: 0, max: 10, majorGridlines: false },
        }),
      ),
    )
  expect(scatter('x')[0]).toEqual([60, 164, 256, 256])
  expect(scatter('y')[0]).toEqual([112, 112, 268, 244])
})

it('a long series is drawn with its error bars, trendline and bubbles', () => {
  const values = Array.from({ length: 70_000 }, (_, index) => index % 7)
  const long: Series = {
    ...series({ value: 1 }),
    values,
    categories: [],
    trendlines: [{ kind: 'linear', equation: false, rSquared: false }],
  }
  // its one list reaches a call's limit, about 125,000 arguments in Node, only when it is longer
  const many = Array.from({ length: 200_000 }, (_, index) => 1 + (index % 7))
  const sizes: Series = {
    ...series({}),
    errorBars: undefined,
    values: many,
    categories: [],
    bubbles: { sizes: many, scale: 100, byWidth: false },
  }
  const shown = { seriesList: [long], isHorizontal: false }
  const secondaryAxis = { min: 0, max: 20 }
  for (const [chart, props] of [
    [BarChart, shown],
    [BarChart, { ...shown, lineSeriesList: [long] }],
    [BarChart, { ...shown, lineSeriesList: [long], secondaryAxis }],
    [ScatterChart, { seriesList: [sizes] }],
    [RadarChart, { seriesList: [long, long] }],
  ] as [Parameters<typeof createElement>[0], object][])
    expect(renderToStaticMarkup(createElement(chart, props)).length).toBeGreaterThan(100)
  for (const grouping of ['standard', 'stacked'] as const)
    for (const chart of [LineChart, AreaChart])
      expect(
        renderToStaticMarkup(createElement(chart, { seriesList: [long, long], grouping })).length,
      ).toBeGreaterThan(100)
})

it('the axis reaches over the error bars', () => {
  const markup = renderToStaticMarkup(
    createElement(LineChart, { seriesList: [series({ value: 7, side: 'plus' })] }),
  )
  const labels = [...markup.matchAll(/class="axis-label">([^<]*)</g)].map(([, text]) =>
    Number(text),
  )
  expect(Math.max(...labels)).toBeGreaterThanOrEqual(17)
})

it('amounts from cells move with their cells', () => {
  const entry = series({ kind: 'cust', plus: [1], plusRef: 'S!$C$1', minusRef: 'S!$D$1' })
  const moved = mapSeriesRefs('c', (ref) => ref?.replace('$1', '$2'))(entry, 0)
  expect(moved.errorBars![0]).toMatchObject({ plusRef: 'S!$C$2', minusRef: 'S!$D$2' })
  expect(cacheLessRefs(entry, (ref) => ref === 'S!$D$1')).toEqual(['S!$D$1'])
})
