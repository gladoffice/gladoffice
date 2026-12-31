// SPDX-License-Identifier: Apache-2.0
/// Chart-part writers GladOffice adds outside the upstream engine (docs/spec/sheets-agent.md,
/// Chart axes): the value axis's major unit, a series on the secondary axis and a linear
/// trendline. `chartAxesPatch` runs after the engine's own chart edit (`xlsx-chart.ts`
/// `setChartPartPatch`), on the chart part's XML (DrawingML chart, `c:` prefix).
import {
  isComboChartTypes,
  type ChartVisualState,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { orderedSeries, prefixChart } from '@gladoffice/xlsx-gateway/glad/chart-values'
import { decodeXmlText } from '@gladoffice/xlsx-gateway/gateway/xlsx-escapes'

export class ChartAxesError extends Error {}

/// The part of a chart edit these writers read (a WorkbookChartEdit carries the same fields).
export interface ChartAxesEdit {
  readonly valueAxis?: { readonly majorUnit?: number | null | undefined } | undefined
  /// series index → the value axis it plots on
  readonly seriesAxis?: Readonly<Record<string, 'primary' | 'secondary'>> | undefined
  /// series index → its trendline ('none' removes it)
  readonly trendlines?: Readonly<Record<string, 'linear' | 'none'>> | undefined
}

export function chartAxesPatch(chartXml: string, edit: ChartAxesEdit): string {
  let xml = chartXml
  if (edit.valueAxis?.majorUnit !== undefined) xml = setMajorUnit(xml, edit.valueAxis.majorUnit)
  for (const [index, axis] of Object.entries(edit.seriesAxis ?? {})) {
    xml = setSeriesAxis(xml, Number(index), axis)
  }
  for (const [index, kind] of Object.entries(edit.trendlines ?? {})) {
    xml = setTrendline(xml, Number(index), kind)
  }
  return xml
}

const VAL_AX = /<c:valAx>([\s\S]*?)<\/c:valAx>/
/// Plot groups that take axes and series of their own.
const AXIS_GROUPS = ['barChart', 'lineChart', 'areaChart', 'scatterChart', 'radarChart']
/// Plot groups whose series Excel allows a trendline on.
const TRENDLINE_GROUPS = new Set(['barChart', 'lineChart', 'scatterChart', 'bubbleChart'])

/// CT_ValAx order: … crossBetween, majorUnit, minorUnit, dispUnits, extLst. Null removes it
/// (automatic). Applies to the first vertical value axis: a scatter chart's first valAx is
/// its horizontal X axis. A horizontal bar chart has only one, at the bottom.
export function setMajorUnit(chartXml: string, unit: number | null): string {
  if (unit !== null && !(Number.isFinite(unit) && unit > 0)) {
    throw new ChartAxesError('The major unit must be a positive number.')
  }
  const axes = [...chartXml.matchAll(new RegExp(VAL_AX.source, 'g'))]
  const match = axes.find((axis) => /<c:axPos val="[lr]"\/>/.test(axis[1]!)) ?? axes[0]
  if (!match) throw new ChartAxesError('Chart has no value axis.')
  let inner = match[1]!.replace(/<c:majorUnit val="[^"]*"\/>/, '')
  if (unit !== null) {
    const element = `<c:majorUnit val="${unit}"/>`
    const after = /<c:crossBetween val="[^"]*"\/>/.exec(inner)
    const before = /<c:minorUnit\b|<c:dispUnits\b|<c:extLst\b/.exec(inner)
    inner = after
      ? inner.slice(0, after.index + after[0].length) +
        element +
        inner.slice(after.index + after[0].length)
      : before
        ? inner.slice(0, before.index) + element + inner.slice(before.index)
        : inner + element
  }
  return (
    chartXml.slice(0, match.index) +
    `<c:valAx>${inner}</c:valAx>` +
    chartXml.slice(match.index + match[0].length)
  )
}

interface Group {
  readonly name: string
  readonly start: number
  readonly end: number
  readonly xml: string
  readonly axIds: string[]
}

function plotGroups(chartXml: string): Group[] {
  const groups: Group[] = []
  const pattern = /<c:(\w+Chart)>([\s\S]*?)<\/c:\1>/g
  for (const match of chartXml.matchAll(pattern)) {
    if (match[1] === 'plotArea') continue
    groups.push({
      name: match[1]!,
      start: match.index,
      end: match.index + match[0].length,
      xml: match[0],
      axIds: [...match[2]!.matchAll(/<c:axId val="([^"]*)"\/>/g)].map((m) => m[1]!),
    })
  }
  return groups
}

export async function readChartAxes(
  visuals: { chartPath?: string | undefined; chart?: ChartVisualState | undefined }[],
  read: (paths: string[]) => Promise<{ bytes: Uint8Array }[]>,
) {
  const charts = visuals.filter((v) => v.chartPath && v.chart)
  if (!charts.length) return
  const parts = await read(charts.map((v) => v.chartPath!))
  for (const [i, { bytes }] of parts.entries()) {
    const chart = charts[i]!.chart!
    const xml = prefixChart(new TextDecoder().decode(bytes))
    const plots = plotGroups(xml)
    const series = orderedSeries(xml)
    // [Book.xlsx]Sheet!Name
    const pivot = /<c:pivotSource>\s*<c:name>(?:\[[^\]]*\])?([^<]*)/.exec(xml)
    if (pivot) chart.pivotSource = decodeXmlText(pivot[1]!)
    chart.seriesFixed = /<c:(?:errBars|trendline|dLbl|serAx)\b/.test(xml)
    if (series.length !== chart.series.length) {
      chart.seriesFixed = true
      continue
    }
    // Both scatter axes are valAx. The title controls use category for X and value for Y.
    if (chart.chartTypes[0] === 'scatterChart')
      chart.axisTitles = { category: chart.xAxis?.title, value: chart.yAxis?.title }
    chart.series = series.map(({ position, xml }) => {
      const entry = chart.series[position]!
      if (
        entry.lineColor &&
        entry.lineColor !== 'none' &&
        (entry.plot === 'lineChart' || entry.plot === 'scatterChart' || entry.plot === 'radarChart')
      )
        entry.color ??= entry.lineColor
      const ref = /<c:tx><c:strRef><c:f>([^<]+)<\/c:f>/.exec(xml)
      if (ref) entry.nameRef = decodeXmlText(ref[1]!)
      return entry
    })
    if (plots.length === 1 && chart.chartTypes.length === 1) continue
    const axes = [...xml.matchAll(new RegExp(VAL_AX.source, 'g'))]
    const right =
      axes.length === 2 &&
      axes.find(([axis]) => /<c:(?:axPos val="r"|crosses val="max")/.test(axis))
    const id = right && /<c:axId val="(\d+)"/.exec(right[0])?.[1]
    chart.seriesFixed ||=
      !isComboChartTypes(plots.map((p) => p.name)) || axes.length !== (id ? 2 : 1)
    const secondary = plots.filter((plot) => id && plot.axIds.includes(id))
    series.forEach(({ start }, index) => {
      chart.series[index]!.secondaryAxis = secondary.some((p) => p.start < start && start < p.end)
    })
  }
}

function findSeries(chartXml: string, index: number): { group: Group; ser: string } {
  const ser = orderedSeries(chartXml)[index]
  if (!ser) throw new ChartAxesError(`Chart has no series ${index}.`)
  const group = plotGroups(chartXml).find((p) => p.start < ser.start && ser.start < p.end)!
  return { group, ser: ser.xml }
}

function replaceAt(xml: string, start: number, end: number, replacement: string): string {
  return xml.slice(0, start) + replacement + xml.slice(end)
}

/// Moves series `index` to the secondary value axis (a group of its own type with its own
/// hidden category axis and a value axis on the right) or back to the primary one.
export function setSeriesAxis(
  chartXml: string,
  index: number,
  axis: 'primary' | 'secondary',
): string {
  const groups = plotGroups(chartXml)
  const primaryIds = groups[0]?.axIds.join(' ')
  const { group, ser } = findSeries(chartXml, index)
  if (!AXIS_GROUPS.includes(group.name)) {
    throw new ChartAxesError(`A ${group.name} series has no value axis to move.`)
  }
  const onPrimary = group.axIds.join(' ') === primaryIds
  if ((axis === 'primary') === onPrimary) return chartXml
  const without = group.xml.replace(ser, '')
  const emptied = !without.includes('<c:ser>')
  if (axis === 'secondary') {
    if (emptied) throw new ChartAxesError('A chart needs a series on its primary axis.')
    const used = [...chartXml.matchAll(/<c:axId val="(\d+)"\/>/g)].map((m) => Number(m[1]))
    const catId = String(Math.max(900000100, ...used) + 1)
    const valId = String(Number(catId) + 1)
    const shell = without
      .replace(/<c:ser>[\s\S]*?<\/c:ser>/g, '')
      .replace(/<c:axId val="[^"]*"\/>/g, '')
    const insertAt = shell.lastIndexOf(`</c:${group.name}>`)
    const firstChild = /<c:(?:grouping|barDir|scatterStyle|radarStyle)\b[^>]*\/>/g
    let seriesAt = 0
    for (const found of shell.matchAll(firstChild)) seriesAt = found.index + found[0].length
    const varyColors = /<c:varyColors val="[^"]*"\/>/.exec(shell)
    if (varyColors) seriesAt = Math.max(seriesAt, varyColors.index + varyColors[0].length)
    const secondary =
      shell.slice(0, seriesAt) +
      ser +
      shell.slice(seriesAt, insertAt) +
      `<c:axId val="${catId}"/><c:axId val="${valId}"/>` +
      shell.slice(insertAt)
    let xml = replaceAt(chartXml, group.start, group.end, without + secondary)
    const hidden =
      `<c:axId val="${catId}"/><c:scaling><c:orientation val="minMax"/></c:scaling>` +
      `<c:delete val="1"/><c:axPos val="b"/>`
    const ticks = `<c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>`
    // a scatter group plots on two value axes; Excel repairs one with a category axis
    const axes =
      (group.name === 'scatterChart'
        ? `<c:valAx>${hidden}<c:numFmt formatCode="General" sourceLinked="1"/>${ticks}` +
          `<c:crossAx val="${valId}"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`
        : `<c:catAx>${hidden}${ticks}<c:crossAx val="${valId}"/><c:crosses val="autoZero"/>` +
          `<c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`) +
      `<c:valAx><c:axId val="${valId}"/><c:scaling><c:orientation val="minMax"/></c:scaling>` +
      `<c:delete val="0"/><c:axPos val="r"/><c:numFmt formatCode="General" sourceLinked="1"/>` +
      `<c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>` +
      `<c:crossAx val="${catId}"/><c:crosses val="max"/><c:crossBetween val="between"/></c:valAx>`
    const lastAxis = Math.max(
      xml.lastIndexOf('</c:valAx>'),
      xml.lastIndexOf('</c:catAx>'),
      xml.lastIndexOf('</c:dateAx>'),
    )
    if (lastAxis < 0) throw new ChartAxesError('Chart has no axes.')
    const at = xml.indexOf('>', lastAxis) + 1
    xml = xml.slice(0, at) + axes + xml.slice(at)
    return xml
  }
  // back to primary: into the first group of the same type on the primary axes
  const home = groups.find(
    (candidate) => candidate.name === group.name && candidate.axIds.join(' ') === primaryIds,
  )
  if (!home) throw new ChartAxesError(`The primary axis has no ${group.name} to take the series.`)
  let xml = chartXml
  const at = home.xml.lastIndexOf('</c:ser>') + '</c:ser>'.length
  const homeXml = replaceAt(home.xml, at, at, ser)
  // replace the later group first so the earlier offsets stay valid
  if (group.start > home.start) {
    xml = replaceAt(xml, group.start, group.end, emptied ? '' : without)
    xml = replaceAt(xml, home.start, home.end, homeXml)
  } else {
    xml = replaceAt(xml, home.start, home.end, homeXml)
    xml = replaceAt(xml, group.start, group.end, emptied ? '' : without)
  }
  if (emptied) {
    for (const id of group.axIds) {
      xml = xml.replace(
        new RegExp(`<c:(catAx|valAx|dateAx)><c:axId val="${id}"/>[\\s\\S]*?</c:\\1>`),
        '',
      )
    }
  }
  return xml
}

/// A linear trendline on series `index` ('none' removes every trendline of the series).
/// CT_*Ser order puts trendline after dLbls and before errBars, cat/val or xVal/yVal.
export function setTrendline(chartXml: string, index: number, kind: 'linear' | 'none'): string {
  const { group, ser } = findSeries(chartXml, index)
  if (kind === 'linear' && !TRENDLINE_GROUPS.has(group.name)) {
    throw new ChartAxesError(`A ${group.name} series cannot have a trendline.`)
  }
  let next = ser.replace(/<c:trendline>[\s\S]*?<\/c:trendline>/g, '')
  if (kind === 'linear') {
    const trendline =
      '<c:trendline><c:trendlineType val="linear"/><c:dispRSqr val="0"/><c:dispEq val="0"/></c:trendline>'
    const before =
      /<c:errBars\b|<c:cat\b|<c:val\b|<c:xVal\b|<c:yVal\b|<c:smooth\b|<c:extLst\b|<\/c:ser>/.exec(
        next,
      )!
    next = next.slice(0, before.index) + trendline + next.slice(before.index)
  }
  const at = chartXml.indexOf(ser, group.start)
  return replaceAt(chartXml, at, at + ser.length, next)
}
