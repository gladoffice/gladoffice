// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { fileURLToPath } from 'node:url'

import {
  formatPiePercent,
  lineSegments,
  LineChart,
  ScatterChart,
} from '../src/renderer/WorkbookVisuals'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'
import { XlsxTestEngine } from './xlsx-wasm-engine'

async function fixtureChart(title: string) {
  const engine = new XlsxTestEngine()
  try {
    const file = (await engine.open(
      fileURLToPath(
        new URL('../../../fixtures/sheets/20-charts-line-pie-scatter.xlsx', import.meta.url),
      ),
    )) as { visuals: WorkbookVisualObject[] }
    return file.visuals.find((visual) => visual.chart?.title === title)!.chart!
  } finally {
    engine.stop()
  }
}

it('draws the imported Online series as a smooth curve through its markers', async () => {
  const chart = await fixtureChart('Line with markers (Online smoothed)')
  expect(chart.series[0]?.smooth).toBe(true)
  const markup = renderToStaticMarkup(createElement(LineChart, { seriesList: chart.series }))
  const curve = markup.match(/<path d="([^"]+)"[^>]*stroke="#2E75B6"/)
  expect(curve).not.toBeNull()
  const endpoints = [...curve![1]!.matchAll(/[MC]([^C]+)/g)].map((match) => {
    const numbers = match[1]!.trim().split(/[ ,]+/).map(Number)
    return numbers.slice(-2)
  })
  const markers = [...markup.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"[^>]*fill="#2E75B6"/g)].map(
    (match) => [Number(match[1]), Number(match[2])],
  )
  expect(endpoints).toEqual(markers)
  const firstCubic = curve![1]!
    .match(/C([^C]+)/)![1]!
    .trim()
    .split(/[ ,]+/)
    .map(Number)
  const chordSlope = (markers[1]![1]! - markers[0]![1]!) / (markers[1]![0]! - markers[0]![0]!)
  expect((firstCubic[3]! - firstCubic[1]!) / (firstCubic[2]! - firstCubic[0]!)).not.toBeCloseTo(
    chordSlope,
    4,
  )
  expect(markers).toHaveLength(12)
  expect(markup.match(/<polyline /g)).toHaveLength(2)
})

it('keeps smooth line gaps separate and bridges them only for span', () => {
  const series = {
    name: 'Online',
    categories: ['A', 'B', 'C', 'D', 'E'],
    values: [1, 3, 0, 2, 1],
    blanks: [2],
    smooth: true,
  }
  for (const [dispBlanksAs, count] of [
    ['gap', 2],
    ['span', 1],
  ] as const) {
    const markup = renderToStaticMarkup(
      createElement(LineChart, { seriesList: [series], dispBlanksAs }),
    )
    expect(markup.match(/<path /g)).toHaveLength(count)
    expect(markup).not.toMatch(/NaN|Infinity/)
  }
})

it('draws the scatter linear trendline with Excel equation and R squared', async () => {
  const chart = await fixtureChart('Scatter with linear trendline')
  // the native import test covers what the file says of its trendline
  const trendlines = [{ kind: 'linear', equation: true, rSquared: true }]
  const series = { ...chart.series[0]!, trendlines }
  const markup = renderToStaticMarkup(
    createElement(ScatterChart, {
      seriesList: [series],
      scatterStyle: chart.scatterStyle,
      xAxis: { min: 10, max: 90, majorGridlines: false },
      valueAxis: { min: 0, max: 70 },
    }),
  )
  expect(markup).toContain('y = 0.7266x + 4.0516')
  expect(markup).toContain('R² = 0.9351')
  const line = markup.match(/<polyline points="79.5,([\d.]+) [^"]* 450,([\d.]+)"/)
  expect(line).not.toBeNull()
  expect(Number(line![1])).toBeCloseTo(233.7226, 3)
  expect(Number(line![2])).toBeCloseTo(91.722, 3)
})

it.each([
  [true, false],
  [false, true],
  [false, false],
])('honors equation=%s and R squared=%s on a numeric X fit', (equation, squared) => {
  const markup = renderToStaticMarkup(
    createElement(ScatterChart, {
      seriesList: [
        {
          name: 'Measured',
          categories: ['10', '1', '4', '35'],
          values: [19, 1, 7, 999],
          blanks: [3],
          trendlines: [{ kind: 'linear', equation, rSquared: squared }],
        },
      ],
      xAxis: { min: 0, max: 10, majorGridlines: false },
      valueAxis: { min: 0, max: 20 },
    }),
  )
  const ends = markup.match(/<polyline points="112,([\d.]+) [^"]* 580,([\d.]+)"/)!
  expect([ends[1], ends[2]].map((y) => Math.round(Number(y)))).toEqual([268, 52])
  expect(markup.includes('y = 2x - 1')).toBe(equation)
  expect(markup.includes('R² = 1')).toBe(squared)
})

it('leaves out a scatter point whose x is no number, and counts the points when none is one', () => {
  const xs = (categories: string[]) => {
    const seriesList = [{ name: 'Measured', categories, values: [1, 2, 3] }]
    const xAxis = { min: 0, max: 10, majorGridlines: false }
    const markup = renderToStaticMarkup(createElement(ScatterChart, { seriesList, xAxis }))
    return [...markup.matchAll(/<circle cx="([^"]+)"/g)].map(([, x]) => (Number(x) - 60) / 52)
  }
  expect(xs(['5', 'n/a', '10'])).toEqual([5, 10])
  expect(xs(['a', 'b', 'c'])).toEqual([1, 2, 3])
})

describe('lineSegments', () => {
  it('plots one run when there are no blanks or the mode keeps zeros', () => {
    expect(lineSegments(3, undefined, 'gap')).toEqual([[0, 1, 2]])
    expect(lineSegments(3, [1], undefined)).toEqual([[0, 1, 2]])
    expect(lineSegments(3, [1], 'zero')).toEqual([[0, 1, 2]])
    expect(lineSegments(0, undefined, undefined)).toEqual([])
  })

  it('breaks the line at blank cells for dispBlanksAs=gap', () => {
    expect(lineSegments(6, [2, 3], 'gap')).toEqual([
      [0, 1],
      [4, 5],
    ])
    expect(lineSegments(4, [0, 3], 'gap')).toEqual([[1, 2]])
    expect(lineSegments(2, [0, 1], 'gap')).toEqual([])
  })

  it('bridges blank cells for dispBlanksAs=span', () => {
    expect(lineSegments(6, [2, 3], 'span')).toEqual([[0, 1, 4, 5]])
    expect(lineSegments(2, [0, 1], 'span')).toEqual([])
  })
})

describe('formatPiePercent', () => {
  it('rounds to whole percents by default, matching Excel showPercent (0%)', () => {
    expect(formatPiePercent(0.094, undefined)).toBe('9%')
    expect(formatPiePercent(0.095, undefined)).toBe('10%')
    expect(formatPiePercent(0.004, undefined)).toBe('0%')
    // Value formats on the source cells are not percent formats.
    expect(formatPiePercent(0.094, '#,##0')).toBe('9%')
  })

  it('honors an explicit percent numFmt on the dLbls', () => {
    expect(formatPiePercent(0.094, '0.0%')).toBe('9.4%')
    expect(formatPiePercent(0.094, '0%')).toBe('9%')
  })
})
