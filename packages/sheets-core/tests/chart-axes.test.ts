// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Chart axes.
import { describe, expect, it } from 'vitest'
import { chartAxesPatch, ChartAxesError, readChartAxes } from '../src/chart-axes'
import { seriesReplaceable } from '../src/chart-series'

const ser = (index: number) =>
  `<c:ser><c:idx val="${index}"/><c:order val="${index}"/><c:tx><c:v>S${index}</c:v></c:tx>` +
  `<c:cat><c:numRef><c:f>Sheet1!$A$2:$A$4</c:f></c:numRef></c:cat>` +
  `<c:val><c:numRef><c:f>Sheet1!$B$2:$B$4</c:f></c:numRef></c:val><c:smooth val="0"/></c:ser>`

const CHART =
  '<c:chartSpace><c:chart><c:plotArea><c:layout/>' +
  `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${ser(0)}${ser(1)}` +
  '<c:marker val="1"/><c:axId val="10"/><c:axId val="20"/></c:lineChart>' +
  '<c:catAx><c:axId val="10"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>' +
  '<c:axPos val="b"/><c:crossAx val="20"/></c:catAx>' +
  '<c:valAx><c:axId val="20"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>' +
  '<c:axPos val="l"/><c:crossAx val="10"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>' +
  '</c:plotArea></c:chart></c:chartSpace>'

it('a secondary bar keeps its axis and a point label or a trendline blocks replacement', async () => {
  const xml = chartAxesPatch(CHART, { seriesAxis: { '1': 'secondary' } }).replace(
    /<c:lineChart>[^]*?<\/c:lineChart>/g,
    (group) => (group.includes(ser(1)) ? group.replaceAll('lineChart', 'barChart') : group),
  )
  const chartTypes = ['lineChart', 'barChart']
  const series = chartTypes.map((plot) => ({
    plot,
    name: '',
    categories: [],
    values: [],
    color: '#AB1122',
    lineColor: '#125ABC',
  }))
  const chart = { title: '', chartTypes, series }
  const read = (part: string) =>
    readChartAxes([{ chartPath: 'chart.xml', chart }], async () => [
      { bytes: new TextEncoder().encode(part) },
    ])
  await read(xml)
  expect(chart.series).toMatchObject([
    { secondaryAxis: false, color: '#AB1122' },
    { secondaryAxis: true },
  ])
  expect(seriesReplaceable(chart)).toBe(true)
  await read(xml.replace('<c:cat>', '<c:dLbls><c:dLbl><c:idx val="1"/></c:dLbl></c:dLbls><c:cat>'))
  expect(seriesReplaceable(chart)).toBe(false)
  await read(chartAxesPatch(xml, { trendlines: { '0': 'linear' } }))
  expect(seriesReplaceable(chart)).toBe(false)
})

describe('chart axes writers', () => {
  it('the major unit sits after crossBetween and null removes it', () => {
    const set = chartAxesPatch(CHART, { valueAxis: { majorUnit: 25 } })
    expect(set).toContain('<c:crossBetween val="between"/><c:majorUnit val="25"/></c:valAx>')
    expect(chartAxesPatch(set, { valueAxis: { majorUnit: null } })).toBe(CHART)
    expect(() => chartAxesPatch(CHART, { valueAxis: { majorUnit: 0 } })).toThrow(ChartAxesError)
  })

  it('a series moves to a secondary axis of its own and back', () => {
    const secondary = chartAxesPatch(CHART, { seriesAxis: { '1': 'secondary' } })
    const groups = [...secondary.matchAll(/<c:lineChart>[\s\S]*?<\/c:lineChart>/g)].map((m) => m[0])
    expect(groups).toHaveLength(2)
    expect(groups[0]).toContain('<c:idx val="0"/>')
    expect(groups[0]).not.toContain('<c:idx val="1"/>')
    expect(groups[1]).toMatch(
      /^<c:lineChart><c:grouping val="standard"\/><c:varyColors val="0"\/><c:ser><c:idx val="1"\/>[\s\S]*<c:marker val="1"\/><c:axId val="900000101"\/><c:axId val="900000102"\/><\/c:lineChart>$/,
    )
    expect(secondary).toContain(
      '<c:valAx><c:axId val="900000102"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="r"/>',
    )
    expect(secondary).toMatch(/<c:catAx><c:axId val="900000101"\/>[\s\S]*?<c:delete val="1"\/>/)
    const back = chartAxesPatch(secondary, { seriesAxis: { '1': 'primary' } })
    expect(back).toBe(CHART)
    // a series name String.replace would expand
    const named = CHART.replace('>S1<', () => ">Cost $'000 $$<")
    const moved = chartAxesPatch(named, { seriesAxis: { '1': 'secondary' } })
    expect(chartAxesPatch(moved, { seriesAxis: { '1': 'primary' } })).toBe(named)
    expect(() =>
      chartAxesPatch(back, { seriesAxis: { '0': 'secondary', '1': 'secondary' } }),
    ).toThrow(/primary axis/)
  })

  it('a scatter chart takes the major unit on its vertical axis and a secondary pair of value axes', () => {
    const valAx = (id: number, cross: number, pos: string) =>
      `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>` +
      `<c:axPos val="${pos}"/><c:crossAx val="${cross}"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`
    const scatter =
      '<c:chartSpace><c:chart><c:plotArea><c:layout/>' +
      `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${ser(0)}${ser(1)}` +
      '<c:axId val="10"/><c:axId val="20"/></c:scatterChart>' +
      valAx(10, 20, 'b') +
      valAx(20, 10, 'l') +
      '</c:plotArea></c:chart></c:chartSpace>'
    const unit = chartAxesPatch(scatter, { valueAxis: { majorUnit: 5 } })
    expect(unit).toContain(valAx(10, 20, 'b'))
    expect(unit).toContain(
      '<c:axPos val="l"/><c:crossAx val="10"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/><c:majorUnit val="5"/></c:valAx>',
    )
    const secondary = chartAxesPatch(scatter, { seriesAxis: { '1': 'secondary' } })
    expect(secondary).not.toContain('<c:catAx>')
    expect(secondary).toMatch(
      /<c:valAx><c:axId val="900000101"\/><c:scaling><c:orientation val="minMax"\/><\/c:scaling><c:delete val="1"\/><c:axPos val="b"\/>[\s\S]*?<c:crossAx val="900000102"\/>[\s\S]*?<\/c:valAx>/,
    )
    expect(chartAxesPatch(secondary, { seriesAxis: { '1': 'primary' } })).toBe(scatter)
  })

  it('a linear trendline goes before the series data and none removes it', () => {
    const withLine = chartAxesPatch(CHART, { trendlines: { '0': 'linear' } })
    expect(withLine).toContain(
      '<c:tx><c:v>S0</c:v></c:tx><c:trendline><c:trendlineType val="linear"/><c:dispRSqr val="0"/><c:dispEq val="0"/></c:trendline><c:cat>',
    )
    expect(chartAxesPatch(withLine, { trendlines: { '0': 'none' } })).toBe(CHART)
    const pie =
      '<c:plotArea><c:pieChart><c:varyColors val="1"/>' + ser(0) + '</c:pieChart></c:plotArea>'
    expect(() => chartAxesPatch(pie, { trendlines: { '0': 'linear' } })).toThrow(/trendline/)
    expect(() => chartAxesPatch(CHART, { trendlines: { '7': 'linear' } })).toThrow(/no series 7/)
  })
})
