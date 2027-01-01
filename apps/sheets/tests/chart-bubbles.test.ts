// SPDX-License-Identifier: Apache-2.0
// Bubble charts (docs/spec/editors/spreadsheet.md); sizes and axes as in Excel 2024's picture of the
// same numbers.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { cacheLessRefs } from '../src/renderer/chart-sync-pending'
import { ScatterChart } from '../src/renderer/workbook-visuals/scatter-pie'

const bubbles = (sizes: number[], more = {}) => ({ sizes, scale: 100, byWidth: false, ...more })
const draw = (seriesList: Parameters<typeof ScatterChart>[0]['seriesList']) =>
  renderToStaticMarkup(createElement(ScatterChart, { seriesList }))
const circles = (markup: string) =>
  [...markup.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)].map((found) =>
    found.slice(1).map((value) => Math.round(Number(value) * 10) / 10),
  )

it('the largest bubble of all series is a quarter of the plot, the others by their area', () => {
  const names = ['X', 'Y', 'Size']
  const markup = draw([
    { name: 'A', categories: names, values: [0.7, 2.7, 10], bubbles: bubbles([1.8, 3.2, 4]) },
    { name: 'B', categories: names, values: [2.6, 0.8, 8], bubbles: bubbles([1, 1, 1]) },
  ])
  expect(circles(markup).map(([, , radius]) => radius)).toEqual([20.1, 26.8, 30, 15, 15, 15])
  // the lowest bubble reaches below 0, and so does the axis, in Excel's steps
  const labels = [...markup.matchAll(/>(-?[\d.]+)</g)].map((found) => found[1])
  expect(labels).toEqual(expect.arrayContaining(['-2', '0', '2', '4', '6', '8', '10', '12', '0.5']))
  expect(circles(markup).every(([, y, r]) => y! - r! >= 39.9 && y! + r! <= 280.1)).toBe(true)
})

it('the scale of the chart, sizes as widths and sizes of no bubble are kept', () => {
  const one = (more: object, sizes = [4, 1, 0, -3]) =>
    circles(
      draw([
        {
          name: 'A',
          categories: ['1', '2', '3', '4'],
          values: [1, 2, 3, 4],
          bubbles: bubbles(sizes, more),
        },
      ]),
    ).map(([, , radius]) => radius)
  expect(one({ scale: 50 })).toEqual([15, 7.5, 0, 0])
  expect(one({ byWidth: true })).toEqual([30, 7.5, 0, 0])
})

it('points without x values are counted, and the sizes follow their cells', () => {
  const series = { name: 'A', categories: [], values: [5, 5] }
  const [first, second] = circles(draw([{ ...series, bubbles: bubbles([1, 1]) }]))
  expect(first![0]).toBeGreaterThan(60)
  expect(second![0]).toBeGreaterThan(first![0]!)
  const sized = { ...series, bubbles: { sizesRef: 'Sheet1!$C$1:$C$2' } }
  expect(cacheLessRefs(sized, () => true)).toEqual(['Sheet1!$C$1:$C$2'])
})
