// SPDX-License-Identifier: Apache-2.0
// Data labels through a change of a chart's type or stacking (docs/spec/editors/spreadsheet.md,
// Labels of a changed chart).
import { describe, expect, it } from 'vitest'

import { applyChartEdit } from '../src/gateway/xlsx-chart'

const labels = (shown: 0 | 1, place = '') =>
  `<c:dLbls>${place && `<c:dLblPos val="${place}"/>`}<c:showLegendKey val="0"/><c:showVal val="${shown}"/>` +
  '<c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>'
const series = (index: number, own = '') =>
  `<c:ser><c:idx val="${index}"/><c:order val="${index}"/><c:dPt><c:idx val="0"/><c:extLst/></c:dPt>${own}` +
  '<c:cat><c:strRef><c:f>S!$A$2:$A$3</c:f></c:strRef></c:cat>' +
  `<c:val><c:numRef><c:f>S!$B$${index + 2}:$C$${index + 2}</c:f></c:numRef></c:val></c:ser>`
const IDS = '<c:axId val="1"/><c:axId val="2"/>'
const AXES =
  '<c:catAx><c:axId val="1"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx>' +
  '<c:valAx><c:axId val="2"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx>'
const chart = (plots: string) =>
  `<c:chartSpace><c:chart><c:plotArea><c:layout/>${plots}${AXES}</c:plotArea></c:chart></c:chartSpace>`
const bars = (body: string) =>
  `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${body}${IDS}</c:barChart>`
const line = (body: string) =>
  `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${body}${IDS}</c:lineChart>`
const places = (xml: string) => [...xml.matchAll(/<c:dLblPos val="([^"]*)"/g)].map((m) => m[1])

describe('the labels of a changed chart', () => {
  it('a combo that becomes one plot keeps the labels of the plot that showed them', () => {
    const combo = chart(bars(series(0) + labels(0)) + line(series(1) + labels(1)))
    const [first, second] = applyChartEdit(combo, { chartPath: 'c', chartType: 'line' }).match(
      /<c:ser>[\s\S]*?<\/c:ser>/g,
    )!
    expect(first).toContain(`</c:dPt>${labels(0)}<c:cat>`)
    expect(second).toContain(`</c:dPt>${labels(1)}<c:cat>`)
  })

  it('a combo whose plots agree keeps one setting for the whole chart', () => {
    const combo = chart(bars(series(0) + labels(1)) + line(series(1) + labels(1)))
    const xml = applyChartEdit(combo, { chartPath: 'c', chartType: 'line' })
    expect(xml.match(/<c:dLbls>/g)).toHaveLength(1)
    expect(xml).toContain(`</c:ser>${labels(1)}`)
  })

  it.each([
    ['line', 'outEnd', []],
    ['line', 'ctr', ['ctr']],
    ['area', 'ctr', []],
    ['pie', 'inBase', []],
    ['pie', 'outEnd', ['outEnd']],
    ['doughnut', 'outEnd', []],
  ] as const)('a column chart that becomes %s: the place %s of its series', (type, place, kept) => {
    const xml = applyChartEdit(chart(bars(series(0, labels(1, place)))), {
      chartPath: 'c',
      chartType: type,
    })
    expect(xml).toContain('<c:showVal val="1"/>')
    expect(places(xml)).toEqual(kept)
  })

  it('a place written with a space before its end is read too', () => {
    const xml = chart(bars(series(0, labels(1, 'outEnd').replace('outEnd"/>', 'outEnd" />'))))
    expect(places(applyChartEdit(xml, { chartPath: 'c', chartType: 'doughnut' }))).toEqual([])
  })

  it('stacked bars have no place outside their end, and other edits leave the places alone', () => {
    const xml = chart(bars(series(0, labels(1, 'outEnd')) + series(1, labels(1, 'inEnd'))))
    expect(places(applyChartEdit(xml, { chartPath: 'c', grouping: 'stacked' }))).toEqual(['inEnd'])
    expect(places(applyChartEdit(xml, { chartPath: 'c', legend: 'none' }))).toEqual([
      'outEnd',
      'inEnd',
    ])
  })
})

it('moving a legend keeps its styling and hidden entries', () => {
  const details = '<c:legendEntry><c:idx val="1"/><c:delete val="1"/></c:legendEntry>'
  const style =
    '<c:overlay val="1"/><c:spPr><a:noFill/></c:spPr><c:txPr><a:bodyPr/><a:p><a:pPr><a:defRPr sz="1400"/></a:pPr></a:p></c:txPr>'
  const layout = '<c:layout><c:manualLayout><c:x val="0.2"/></c:manualLayout></c:layout>'
  const xml = chart(bars(series(0) + series(1))).replace(
    '</c:chart>',
    `<c:legend><c:legendPos val="r"/>${details}${layout}${style}</c:legend></c:chart>`,
  )
  expect(applyChartEdit(xml, { chartPath: 'xl/charts/chart1.xml', legend: 'left' })).toBe(
    xml.replace('legendPos val="r"', 'legendPos val="l"').replace(layout, ''),
  )
})
