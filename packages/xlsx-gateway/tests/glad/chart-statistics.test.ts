// SPDX-License-Identifier: Apache-2.0
// Error bars in a chart part (docs/spec/sheets-agent.md, Chart axes)
import { expect, it } from 'vitest'
import { applyChartStateEdit } from '../../src/domain/chart-visual'
import { applyChartEdit } from '../../src/gateway/xlsx-chart'
import { buildChartXml, type ChartAdd } from '../../src/gateway/xlsx-drawing-add'
import { statisticsProblem, withStatistics } from '../../src/glad/chart-statistics'

const chart = (chartType: ChartAdd['chartType'], more = {}): ChartAdd => ({
  chartType,
  title: 'T',
  series: [
    { name: 'A', categories: ['x', 'y'], values: [1, 2], ...more },
    { name: 'B', categories: ['x', 'y'], values: [3, 4] },
  ],
})
const edit = (
  xml: string,
  errorBars: NonNullable<Parameters<typeof applyChartEdit>[1]['errorBars']>,
) => applyChartEdit(xml, { chartPath: 'xl/charts/chart1.xml', errorBars })

it('error bars go before the series data, past labels with an extension of their own', () => {
  const xml = buildChartXml(chart('line')).replace(
    '<c:cat>',
    '<c:dLbls><c:showVal val="1"/><c:extLst><c:ext uri="{1}"/></c:extLst></c:dLbls><c:cat>',
  )
  const made = edit(xml, { 0: { type: 'percentage', value: 10, direction: 'plus' } })
  expect(made).toContain(
    '</c:extLst></c:dLbls><c:errBars><c:errDir val="y"/><c:errBarType val="plus"/><c:errValType val="percentage"/><c:noEndCap val="0"/><c:val val="10"/></c:errBars><c:cat>',
  )
  // in place of the ones before, and gone without a trace
  expect(edit(made, { 0: { type: 'standardError' } }).match(/<c:errBars>/g)).toHaveLength(1)
  expect(edit(made, { 0: 'none' })).toBe(xml)
  expect(() => edit(buildChartXml(chart('pie')), { 0: { type: 'standardError' } })).toThrow(
    /pieChart/,
  )
  expect(() => edit(xml, { 5: { type: 'standardError' } })).toThrow(/no series 5/)
})

it('a new chart is saved with the error bars its series have', () => {
  const errorBars = [
    {
      axis: 'y',
      side: 'both',
      kind: 'cust',
      plus: [1, 2],
      plusRef: "'A&B'!$C$1:$C$2",
      endCap: false,
    },
  ]
  const made = chart('column', { errorBars })
  expect(withStatistics(buildChartXml(made), made.series)).toContain(
    '<c:errBars><c:errBarType val="both"/><c:errValType val="cust"/><c:noEndCap val="1"/><c:plus><c:numRef><c:f>&#39;A&amp;B&#39;!$C$1:$C$2</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="2"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt></c:numCache></c:numRef></c:plus></c:errBars><c:cat>',
  )
})

it('the chart on screen takes the error bars of an edit, and a pie chart has none', () => {
  const state = {
    title: '',
    chartTypes: ['barChart'],
    series: [{ name: 'A', categories: ['x'], values: [1] }],
  }
  const made = applyChartStateEdit(state, { errorBars: { 0: { type: 'fixedValue', value: 2 } } })
  expect(made.seriesFixed).toBe(true)
  expect(made.series[0]!.errorBars).toEqual([
    { axis: 'y', side: 'both', kind: 'fixedVal', value: 2, endCap: true },
  ])
  expect(applyChartStateEdit(made, { chartType: 'pie' }).series[0]!.errorBars).toBeUndefined()
  const xml = edit(buildChartXml(chart('column')), { 0: { type: 'standardError' } })
  const pie = applyChartEdit(xml, { chartPath: 'xl/charts/chart1.xml', chartType: 'pie' })
  expect(pie).not.toContain('errBars')
  const wanted = { errorBars: { 1: {} } }
  expect(statisticsProblem(['pieChart'], 2, wanted)).toMatch(/column, bar, line and scatter/)
  expect(statisticsProblem(['barChart'], 1, wanted)).toMatch(/no series 1/)
  expect(statisticsProblem(['barChart'], 2, wanted)).toBeNull()
})
