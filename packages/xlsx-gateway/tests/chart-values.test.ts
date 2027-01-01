// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Chart series: an empty cell is a gap in the chart, not a zero.
import { describe, expect, it } from 'vitest'
import { chartDataFromValues } from '../src/domain/chart-visual'
import { applyChartEdit } from '../src/gateway/xlsx-chart'
import { buildChartXml } from '../src/gateway/xlsx-drawing-add'
import { blanksOf, withCategoryFormat } from '../src/glad/chart-values'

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

it('a bubble chart takes an edit of its values and categories', () => {
  const edited = applyChartEdit(chart('scatter').replaceAll('scatterChart', 'bubbleChart'), {
    chartPath: 'xl/charts/chart1.xml',
    series: [{ index: 0, values: [7, 8], categories: ['5', '6'] }],
  })
  expect(points(edited)).toEqual([
    ['0', '7'],
    ['1', '8'],
  ])
  expect(edited).toMatch(/<c:xVal>.*<c:v>5<\/c:v>.*<\/c:xVal>/s)
  expect(edited).not.toContain('<c:cat>')
})

describe('the categories of a new chart', () => {
  const dates = [
    ['Day', 'Sales'],
    [45351, 4],
    [null, 5],
    [45353, 6],
  ]
  const series = {
    name: 'Sales',
    categories: ['45351', '', '45353'],
    values: [4, 5, 6],
    valuesRef: "'My Data'!$C$2:$C$4",
    categoriesRef: "'My Data'!$B$2:$B$4",
  }
  const formatAt = (row: number, column: number) => (row === 1 && column === 1 ? 'd "&" mmm' : '')

  it('have the format of their first cell when they are numbers', () => {
    const [one] = withCategoryFormat([series], 'B1:C4', dates, formatAt)
    expect(one!.categoryFormat).toBe('d "&" mmm')
    const across = { ...series, categoriesRef: "'My Data'!$C$1:$D$1" }
    const row = [['Day', 1, 2]]
    expect(withCategoryFormat([across], 'B1:D1', row, formatAt)[0]!.categoryFormat).toBe('General')
    expect(withCategoryFormat([across], 'B1:D1', row)[0]!.categoryFormat).toBe('')
  })

  it('have none when one of them is text', () => {
    const text = dates.map((row, at) => (at === 3 ? ['2024', 6] : row))
    expect(withCategoryFormat([series], 'B1:C4', text, formatAt)[0]).toEqual(series)
  })

  it('are saved as numbers with that format, and as text once one is text', () => {
    const saved = (categories: string[], categoryFormat?: string) =>
      buildChartXml({
        chartType: 'column',
        title: 'T',
        series: [{ ...series, categories, categoryFormat }],
      })
    const cat = (xml: string) => /<c:cat>.*<\/c:cat>/s.exec(xml)![0]
    const xml = saved(series.categories, 'd "&" mmm')
    expect(cat(xml)).toBe(
      '<c:cat><c:numRef><c:f>&#39;My Data&#39;!$B$2:$B$4</c:f><c:numCache>' +
        '<c:formatCode>d &quot;&amp;&quot; mmm</c:formatCode><c:ptCount val="3"/>' +
        '<c:pt idx="0"><c:v>45351</c:v></c:pt><c:pt idx="2"><c:v>45353</c:v></c:pt>' +
        '</c:numCache></c:numRef></c:cat>',
    )
    expect(xml).toContain('<c:numFmt formatCode="General" sourceLinked="1"/><c:crossAx')
    expect(cat(saved(series.categories, 'General'))).toContain('>General<')
    // the reader asks the cells
    expect(cat(saved(series.categories, ''))).not.toContain('formatCode')
    expect(cat(saved(['0012', '7'], 'General'))).toContain('<c:v>0012</c:v></c:pt>')
    expect(cat(saved(['0012', '7'], 'General'))).toContain('<c:strRef>')
    expect(cat(saved(['45351', '', 'n/a'], 'd "&" mmm'))).toContain('<c:strRef>')
    expect(cat(saved(series.categories))).toContain('<c:strRef>')
  })

  it.each(['column', 'scatter'] as const)(
    'keep their numbers and format through an edit of a %s chart',
    (chartType) => {
      const one = { ...series, categoryFormat: 'd mmm' }
      const xml = buildChartXml({ chartType, title: 'T', series: [one] })
      const data = (text: string) => /<c:(?:cat|xVal)>(.*)<\/c:(?:cat|xVal)>/s.exec(text)![1]
      const chartPath = 'xl/charts/chart1.xml'
      const categories = ['45351', '', '45360']
      const edited = applyChartEdit(xml, { chartPath, series: [{ index: 0, categories }] })
      expect(data(xml)).toContain('<c:formatCode>d mmm</c:formatCode><c:ptCount val="3"/>')
      expect(data(xml)).not.toContain('idx="1"')
      expect(data(edited)).toBe(data(xml)!.replace('45353', '45360'))
      expect(data(applyChartEdit(xml, { chartPath, seriesSet: [one] }))).toBe(data(xml))
      const text = { index: 0, categories: ['0012', '', '7'] }
      if (chartType === 'column')
        expect(data(applyChartEdit(xml, { chartPath, series: [text] }))).toContain('<c:strRef>')
    },
  )
})
