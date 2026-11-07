// SPDX-License-Identifier: Apache-2.0
// A chart's data table (c:dTable) under a column chart (docs/spec/editors.md, chart sheets).
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { BarChart } from '../src/renderer/WorkbookVisuals'

const months = ['Jan', 'Feb', 'Mar']
const series = [
  { name: 'Online', categories: months, values: [91, 157, 165], color: '#4472C4' },
  { name: 'Retail', categories: months, values: [110, 72, 78], color: '#C0504D' },
  { name: 'Wholesale', categories: months, values: [87, 55, 67], color: '#9BBB59' },
]
const all = { horzBorder: true, vertBorder: true, outline: true, keys: true }
const render = (dataTable?: typeof all, grouping: 'stacked' | 'clustered' = 'stacked') =>
  renderToStaticMarkup(
    createElement(BarChart, { seriesList: series, isHorizontal: false, grouping, dataTable }),
  )
const table = (markup: string) =>
  /<g class="chart-data-table"[^>]*>([\s\S]*?)<\/g>/.exec(markup)?.[1] ?? ''
const texts = (markup: string) => [...markup.matchAll(/<text[^>]*>([^<]*)</g)].map((m) => m[1])
const height = (markup: string) => Number(/viewBox="[^"]* [^"]* [^"]* ([\d.]+)"/.exec(markup)?.[1])

describe('chart data table', () => {
  it('a column chart draws its data table under the plot', () => {
    const plain = render()
    const markup = render(all)
    const cells = texts(table(markup))
    // the categories head the table and replace the axis labels
    expect(cells.slice(0, 3)).toEqual(months)
    expect(texts(markup).filter((t) => t === 'Jan')).toHaveLength(1)
    // stacked columns: the top series first, each row its name then its values
    expect(cells.slice(3)).toEqual([
      'Wholesale',
      '87',
      '55',
      '67',
      'Retail',
      '110',
      '72',
      '78',
      'Online',
      '91',
      '157',
      '165',
    ])
    // the legend keys in the series colours
    const t = table(markup)
    expect(t).toContain('fill="#9BBB59"')
    expect(t).toContain('fill="#4472C4"')
    // the table takes room below the plot
    expect(height(markup)).toBeGreaterThan(height(plain))
    expect(table(plain)).toBe('')
    // clustered columns keep the series order
    expect(texts(table(render(all, 'clustered'))).slice(3, 4)).toEqual(['Online'])
  })

  it('the data table draws only the borders and keys the file asks for', () => {
    const none = table(
      render({ horzBorder: false, vertBorder: false, outline: false, keys: false }),
    )
    expect(none).not.toContain('<line')
    expect(none).not.toContain('<rect')
    const lines = (m: string) => [
      ...m.matchAll(/<line x1="([\d.-]+)" y1="([\d.-]+)" x2="([\d.-]+)" y2="([\d.-]+)"/g),
    ]
    const vertical = (m: string) => lines(m).filter((l) => l[1] === l[3]).length
    const horizontal = (m: string) => lines(m).filter((l) => l[2] === l[4]).length
    const v = table(render({ horzBorder: false, vertBorder: true, outline: false, keys: false }))
    expect(vertical(v)).toBeGreaterThan(0)
    expect(horizontal(v)).toBe(0)
    const h = table(render({ horzBorder: true, vertBorder: false, outline: false, keys: false }))
    expect(horizontal(h)).toBeGreaterThan(0)
    expect(vertical(h)).toBe(0)
  })
})
