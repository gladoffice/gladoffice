// SPDX-License-Identifier: Apache-2.0
// The lines of a chart as the file formats them, and line plots drawn over its first plot
// (docs/spec/docs-word-fidelity.md, Charts, Lines and Combined charts).
import { boolFlag, chartSeriesOf, MAX_CHART_SERIES, solidFillHex } from '../chart'
import type { ChartSeries, ThemeColors } from '../types'
import { attrsOf, childrenOf, findChild, findChildren, nameOf, type XNode } from '../xml-utils'

const valOf = (parent: XNode | undefined, tag: string): string | undefined =>
  attrsOf(findChild(parent ?? {}, tag) ?? {})['val']

/** how the line and the markers of a series look, as far as the file says so */
export function seriesLook(ser: XNode, theme?: ThemeColors | null): Partial<ChartSeries> {
  const ln = findChild(findChild(ser, 'c:spPr') ?? {}, 'a:ln')
  const marker = findChild(ser, 'c:marker')
  const color = solidFillHex(ln, theme) ?? solidFillHex(findChild(marker ?? {}, 'c:spPr'), theme)
  const width = ln && findChild(ln, 'a:noFill') ? 0 : Number(attrsOf(ln ?? {})['w']) / 12700
  const symbol = valOf(marker, 'c:symbol')
  const size = Number(valOf(marker, 'c:size'))
  return {
    ...(color ? { color } : {}),
    ...(width >= 0 ? { linePt: width } : {}),
    ...(symbol && symbol !== 'auto' ? { symbol } : {}),
    ...(size > 0 ? { symbolPt: size } : {}),
    ...(boolFlag(ser, 'c:smooth') ? { smooth: true as const } : {}),
  }
}

/** the automatic colour goes by the number of a series in the whole chart */
export function seriesNumber(ser: XNode, place: number): Pick<ChartSeries, 'idx'> {
  const idx = Number(valOf(ser, 'c:idx') ?? place)
  return idx >= 0 && idx !== place ? { idx } : {}
}

/** the value axis at the right of a chart that has one at the left too */
export function rightAxisOf(plotArea: XNode): XNode | undefined {
  const axes = findChildren(plotArea, 'c:valAx')
  const at = (side: string) => axes.find((ax) => valOf(ax, 'c:axPos') === side)
  return at('l') && at('r')
}

/** the line plots over `first`, a chart of columns, lines or areas with `count` series */
export function linesOver(
  plotArea: XNode,
  first: XNode,
  count: number,
  maxPoints: number,
  theme?: ThemeColors | null,
): { lines: ChartSeries[]; firstAtRight: boolean } {
  const right = rightAxisOf(plotArea)
  const atRight = (plot: XNode) =>
    !!right &&
    findChildren(plot, 'c:axId').some((id) => attrsOf(id)['val'] === valOf(right, 'c:axId'))
  const lines: ChartSeries[] = []
  for (const plot of childrenOf(plotArea)) {
    if (plot === first || nameOf(plot) !== 'c:lineChart') continue
    for (const ser of findChildren(plot, 'c:ser')) {
      if (lines.length >= MAX_CHART_SERIES) break
      const read = chartSeriesOf(ser, maxPoints)
      if (!read) continue
      lines.push({
        ...read,
        ...seriesNumber(ser, count + lines.length),
        ...(boolFlag(plot, 'c:marker') ? {} : { symbol: 'none' }),
        ...seriesLook(ser, theme),
        ...(atRight(plot) ? { right: true } : {}),
      })
    }
  }
  return { lines, firstAtRight: atRight(first) }
}
