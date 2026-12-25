// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Chart series: an empty cell is a gap in the chart, not a zero.
import { describe, expect, it } from 'vitest'
import { chartDataFromValues } from '../src/domain/chart-visual'
import { applyChartEdit } from '../src/gateway/xlsx-chart'
import { buildChartXml } from '../src/gateway/xlsx-drawing-add'
import { blanksOf } from '../src/glad/chart-values'

const chart = (chartType: 'line' | 'scatter') =>
  buildChartXml({
    chartType,
    title: 'T',
    series: [
      {
        name: 'S',
        categories: ['1', '2', '3'],
        values: [4, 0, 6],
        blanks: [1],
        valuesRef: "'Data'!$B$1:$B$3",
      },
    ],
  })
const values = (xml: string) => /<c:(?:val|yVal)>.*<\/c:(?:val|yVal)>/s.exec(xml)![0]
const points = (xml: string) =>
  [...values(xml).matchAll(/<c:pt idx="(\d+)"><c:v>([^<]*)/g)].map((m) => [m[1], m[2]])

describe('a blank cell of a chart', () => {
  it('is told from text, which Excel plots as 0', () => {
    const [series] = chartDataFromValues([
      ['Month', 'Sales'],
      ['Jan', 4],
      ['Feb', null],
      ['Mar', 'none'],
      ['Apr', 6],
    ])!.series
    expect(series).toMatchObject({ values: [4, 0, 0, 6], blanks: [1] })
  })

  it('is a formula error too, but no other text with a number sign', () => {
    const cells = ['#N/A', '#DIV/0!', '#NAME?', '#1', '#NA', 0, '']
    expect(blanksOf(cells)).toEqual({ blanks: [0, 1, 2] })
  })

  it.each(['line', 'scatter'] as const)('has no point in the file of a new %s chart', (type) => {
    expect(values(chart(type))).toContain('<c:ptCount val="3"/>')
    expect(points(chart(type))).toEqual([
      ['0', '4'],
      ['2', '6'],
    ])
  })

  it('has none after an edit of the values or of the whole set', () => {
    const edited = applyChartEdit(chart('line'), {
      chartPath: 'xl/charts/chart1.xml',
      series: [{ index: 0, values: [0, 5, 0], blanks: [0] }],
    })
    expect(points(edited)).toEqual([
      ['1', '5'],
      ['2', '0'],
    ])
    const replaced = applyChartEdit(chart('line'), {
      chartPath: 'xl/charts/chart1.xml',
      seriesSet: [{ name: 'N', values: [0, 5], blanks: [0] }],
    })
    expect(points(replaced)).toEqual([['1', '5']])
  })
})
