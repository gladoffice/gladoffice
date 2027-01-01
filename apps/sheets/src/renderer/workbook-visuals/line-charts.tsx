// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { useContext } from 'react'
import {
  type ChartTextBox,
  type ChartAxisText,
  valueAxisLayout,
  AXIS_LABEL_PT,
  axisSideReservePt,
  AXIS_TITLE_PT,
  bottomAxisLayout,
  CHAR_EM,
  chartTextStyle,
  chartTextUnit,
} from '../chart-text-scale'
import { ErrorBars, errorValues } from './error-bars'
import { seriesColor } from './install'
import {
  type ChartSeries,
  type ChartAxisTitles,
  type ChartDataLabels,
  type ChartGrouping,
  type ChartMetadata,
  type ChartElementProps,
  valueLabelEm,
  AxisTitleTexts,
} from './chart-visual'
import {
  type ChartValueAxis,
  axisBounds,
  lineSegments,
  visibleCategoryGroups,
  categoryTicksWrap,
  VerticalAxis,
  SecondaryAxisLabels,
  lineStroke,
  smoothLinePath,
  AUTO_MARKER_SYMBOLS,
  MarkerGlyph,
  TrendLine,
  CategoryTick,
  categoryTickStride,
  CategoryGroupBand,
  linePoints,
  niceAxisMaximum,
} from './chart-parts'
import { ChartDates1904, formatAxisValue, formatCategory } from './chart-numbers'
import { truncateLabel } from './scatter-pie'

interface LineAreaChartProps extends ChartElementProps {
  readonly seriesList: readonly ChartSeries[]
  readonly axisTitles?: ChartAxisTitles
  readonly dataLabels?: ChartDataLabels
  readonly grouping?: ChartGrouping
  readonly gridlines?: boolean | undefined
  readonly valueAxis?: ChartValueAxis
  readonly categoryFormat?: string | undefined
  readonly categoryHidden?: boolean | undefined
  readonly textBox?: ChartTextBox | undefined
  readonly categoryAxis?: ChartAxisText | undefined
  readonly plotAreaFill?: string | undefined
}

function lineChartLayout(
  { categoryAxis, valueAxis, textBox, axisTitles }: LineAreaChartProps,
  primary: ChartSeries,
  categories: string[],
  bounds: ReturnType<typeof axisBounds>,
  isPercent: boolean,
  shiftBottomTitle: boolean,
  date1904: boolean,
) {
  const numberFormat = isPercent ? '0%' : (valueAxis?.numFmt ?? primary.numberFormat)
  const layoutFor = (viewBoxHeight: number): { unit: number; extra: number } =>
    valueAxisLayout(
      textBox,
      viewBoxHeight,
      valueLabelEm(
        bounds.ticks,
        valueAxis?.displayUnit,
        numberFormat,
        valueAxis?.hidden === true,
        date1904,
      ),
      valueAxis?.labelSize ?? AXIS_LABEL_PT,
      axisSideReservePt(
        axisTitles?.value,
        valueAxis?.displayUnitLabel,
        valueAxis?.titleSize ?? AXIS_TITLE_PT,
        valueAxis?.labelSize ?? AXIS_LABEL_PT,
      ),
    )
  const catPt = categoryAxis?.labelSize ?? AXIS_LABEL_PT
  const slotWidth = 500 / Math.max(1, primary.values.length - 1)
  const baseUnit = layoutFor(320).unit
  const bottom = bottomAxisLayout(
    categoryTicksWrap(categories, primary.values.length, slotWidth, CHAR_EM * catPt * baseUnit),
    Boolean(axisTitles?.category),
    shiftBottomTitle,
    catPt * baseUnit,
    (categoryAxis?.titleSize ?? AXIS_TITLE_PT) * baseUnit,
  )
  const { unit, extra } = layoutFor(bottom.viewBoxHeight)
  return { bottom, unit, extra, catFont: catPt * unit, numberFormat }
}

function LineChartFrame({
  chart: { categoryAxis, valueAxis, gridlines, plotAreaFill, onElement },
  layout: { unit, extra, bottom, numberFormat },
  bounds,
  isPercent,
  children,
}: {
  chart: LineAreaChartProps
  layout: ReturnType<typeof lineChartLayout>
  bounds: ReturnType<typeof axisBounds>
  isPercent: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <svg
      className="chart-svg"
      viewBox={`${-extra} 0 ${600 + extra} ${bottom.viewBoxHeight}`}
      role="img"
      style={chartTextStyle(unit, categoryAxis, valueAxis)}
    >
      {plotAreaFill && <rect x="58" y="40" width="522" height="240" fill={plotAreaFill} />}
      <VerticalAxis
        minimum={bounds.min}
        maximum={bounds.max}
        ticks={isPercent ? undefined : bounds.ticks}
        numberFormat={numberFormat}
        showGridlines={gridlines !== false}
        hideLabels={valueAxis?.hidden === true}
        displayUnit={valueAxis?.displayUnit}
        onSelect={
          onElement
            ? (event) => {
                event.stopPropagation()
                onElement({ kind: 'value-axis' })
              }
            : undefined
        }
      />
      {children}
    </svg>
  )
}

type Bounds = ReturnType<typeof axisBounds>

const plotY = (value: number, { min, max }: Bounds): number =>
  280 - Math.max(0, Math.min(1, (value - min) / (max - min || 1))) * 240

/** Excel's lines from the highest series of a plot to the lowest, and its bars from the first to
 *  the last: white where the value rose, dark where it fell. */
function RangeMarks({
  seriesList,
  count,
  bounds,
  isSkippedBlank,
}: {
  seriesList: readonly ChartSeries[]
  count: number
  bounds: Bounds
  isSkippedBlank: (series: ChartSeries, index: number) => boolean
}): React.JSX.Element {
  const marks = seriesList[0]?.rangeMarks
  const slot = 500 / Math.max(1, count - 1)
  const y = (value: number): number => plotY(value, bounds)
  const barWidth = Math.min(40, slot * 0.4)
  return (
    <g stroke="#404040" strokeWidth="1">
      {Array.from({ length: count }, (_, index) => {
        const values = seriesList.map((series) =>
          isSkippedBlank(series, index) ? undefined : series.values[index],
        )
        const [first, last] = [values[0], values[values.length - 1]]
        const shown = values.filter((value) => value !== undefined)
        const x = 60 + index * slot
        return (
          <g key={index}>
            {marks?.highLow && shown.length > 0 && (
              <line
                className="chart-high-low"
                x1={x}
                x2={x}
                y1={y(Math.max(...shown))}
                y2={y(Math.min(...shown))}
              />
            )}
            {marks?.upDown && first !== undefined && last !== undefined && (
              <rect
                className="chart-up-down"
                x={x - barWidth / 2}
                width={barWidth}
                y={Math.min(y(first), y(last))}
                height={Math.abs(y(first) - y(last))}
                fill={last < first ? '#404040' : '#ffffff'}
              />
            )}
          </g>
        )
      })}
    </g>
  )
}

export function LineChart(
  props: LineAreaChartProps & {
    readonly lineMarkers?: boolean | undefined
    readonly dispBlanksAs?: ChartMetadata['dispBlanksAs']
    readonly rangeMarks?: boolean
    readonly secondaryAxis?: ChartValueAxis
  },
): React.JSX.Element {
  const date1904 = useContext(ChartDates1904)
  const {
    seriesList,
    axisTitles,
    dataLabels,
    grouping,
    valueAxis,
    categoryFormat,
    categoryHidden = false,
    lineMarkers,
    dispBlanksAs,
    secondaryAxis,
    onElement,
    selectedEl,
  } = props
  const labelled = seriesList[0]
  if (!labelled) return <></>
  // the series may have unequal lengths, and the longest has all the categories
  const primary = seriesList.reduce((longest, series) =>
    series.values.length > longest.values.length ? series : longest,
  )
  const isStacked =
    (grouping === 'stacked' || grouping === 'percentStacked') && seriesList.length > 1
  const isPercent = grouping === 'percentStacked' && seriesList.length > 1
  // Running per-category totals; each line rides on the ones below it
  // (negatives clamp to 0, matching AreaChart).
  const stackTotals = isStacked
    ? seriesList.reduce<number[][]>((totals, series) => {
        const previous = totals[totals.length - 1] ?? primary.values.map(() => 0)
        totals.push(previous.map((base, index) => base + Math.max(0, series.values[index] ?? 0)))
        return totals
      }, [])
    : []
  const percentTotals = isPercent
    ? primary.values.map(
        (_, index) =>
          seriesList.reduce((sum, series) => sum + Math.max(0, series.values[index] ?? 0), 0) || 1,
      )
    : []
  const displayValues = (seriesIndex: number): number[] => {
    if (!isStacked) return [...(seriesList[seriesIndex]?.values ?? [])]
    const totals = stackTotals[seriesIndex] ?? []
    return isPercent ? totals.map((value, index) => value / (percentTotals[index] ?? 1)) : totals
  }
  const isSecondary = (series: ChartSeries): boolean =>
    secondaryAxis !== undefined && !isStacked && series.onSecondaryAxis === true
  const plotted = (series: ChartSeries): number[] => [...series.values, ...errorValues([series])]
  const primaryValues = seriesList.flatMap((series) => (isSecondary(series) ? [] : plotted(series)))
  const bounds = isPercent
    ? { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] }
    : axisBounds(
        isStacked
          ? Math.max(...(stackTotals[stackTotals.length - 1] ?? [0]), 0)
          : Math.max(...primaryValues, 0),
        isStacked ? undefined : valueAxis,
        // Stack totals clamp negatives to 0; only the plain branch goes below.
        isStacked ? 0 : Math.min(...primaryValues),
      )
  const secondarySeries = seriesList.filter(isSecondary)
  const secondaryValues = secondarySeries.flatMap(plotted)
  const secondaryBounds = secondarySeries.length
    ? axisBounds(Math.max(...secondaryValues, 0), secondaryAxis, Math.min(...secondaryValues))
    : bounds
  const boundsOf = (series: ChartSeries): Bounds => (isSecondary(series) ? secondaryBounds : bounds)
  const categories = primary.categories.map((value) =>
    formatCategory(value, categoryFormat, date1904),
  )
  const count = Math.max(1, primary.values.length - 1)
  const plotX = (index: number): number => 60 + (index / count) * 500
  // Stacked lines keep the 0 fillers (a blank contributes nothing to the
  // stack); only flat lines honor gap/span.
  const seriesSegments = (series: ChartSeries): number[][] =>
    lineSegments(series.values.length, isStacked ? undefined : series.blanks, dispBlanksAs)
  const isSkippedBlank = (series: ChartSeries, index: number): boolean =>
    !isStacked &&
    (dispBlanksAs === 'gap' || dispBlanksAs === 'span') &&
    (series.blanks?.includes(index) ?? false)
  const categoryGroups = visibleCategoryGroups(
    categoryHidden ? undefined : primary.categoryGroups,
    primary.values.length,
  )
  // The group band occupies y 284-314; a bottom axis title moves below it
  // on an extended canvas instead of overprinting.
  const shiftBottomTitle = categoryGroups.length > 0 && Boolean(axisTitles?.category)
  const layout = lineChartLayout(
    props,
    primary,
    categories,
    bounds,
    isPercent,
    shiftBottomTitle,
    date1904,
  )
  const { unit, extra, catFont, bottom } = layout
  const markedPlots =
    props.rangeMarks && !isStacked
      ? new Set(seriesList.flatMap((series) => series.rangeMarks?.plot ?? []))
      : []
  return (
    <LineChartFrame chart={props} layout={layout} bounds={bounds} isPercent={isPercent}>
      {[...markedPlots].map((plot) => {
        const marked = seriesList.filter((series) => series.rangeMarks?.plot === plot)
        return (
          <RangeMarks
            key={plot}
            seriesList={marked}
            count={primary.values.length}
            bounds={boundsOf(marked[0]!)}
            isSkippedBlank={isSkippedBlank}
          />
        )
      })}
      {!isStacked &&
        seriesList.map((series, seriesIndex) => (
          <ErrorBars
            key={`error-${seriesIndex}`}
            series={series}
            across={plotX}
            along={(value) => plotY(value, boundsOf(series))}
          />
        ))}
      {seriesList.map((series, seriesIndex) => {
        const stroke = lineStroke(series, seriesIndex)
        if (stroke === null) return null
        const width = series.lineWidth ?? 3
        const values = displayValues(seriesIndex)
        const pointAt = (index: number): string =>
          `${plotX(index)},${plotY(values[index] ?? 0, boundsOf(series))}`
        const PlotLine = series.smooth ? 'path' : 'polyline'
        return seriesSegments(series).map((segment, segmentIndex) => (
          <PlotLine
            key={`${seriesIndex}-${segmentIndex}`}
            {...(series.smooth
              ? { d: smoothLinePath(segment.map(pointAt)) }
              : { points: segment.map(pointAt).join(' ') })}
            fill="none"
            stroke={stroke}
            strokeWidth={
              selectedEl?.kind === 'series' && selectedEl.seriesIndex === seriesIndex
                ? Math.max(5, width + 2)
                : width
            }
            onClick={
              onElement
                ? (event) => {
                    event.stopPropagation()
                    onElement({ kind: 'series', seriesIndex })
                  }
                : undefined
            }
          />
        ))
      })}
      {seriesList.map((series, seriesIndex) => {
        // Plot flag on or explicit symbol; a series-level "none" always wins.
        if (series.marker === 'none') return null
        if (lineMarkers !== true && series.marker === undefined) return null
        const symbol =
          series.marker !== undefined && series.marker !== 'auto'
            ? series.marker
            : (AUTO_MARKER_SYMBOLS[seriesIndex % AUTO_MARKER_SYMBOLS.length] ?? 'circle')
        const values = displayValues(seriesIndex)
        // Markers match the polyline stroke; an explicit noFill line keeps
        // its markers in the series color.
        const color = lineStroke(series, seriesIndex) ?? seriesColor(series, seriesIndex)
        return (
          <g key={`markers-${seriesIndex}`}>
            {values.map((value, index) =>
              isSkippedBlank(series, index) ? null : (
                <MarkerGlyph
                  key={index}
                  x={plotX(index)}
                  y={plotY(value, boundsOf(series))}
                  symbol={symbol}
                  color={color}
                />
              ),
            )}
          </g>
        )
      })}
      {seriesList.map((series, seriesIndex) =>
        series.trendline === 'linear' ? (
          <TrendLine
            key={`trend-${seriesIndex}`}
            values={displayValues(seriesIndex)}
            minimum={boundsOf(series).min}
            maximum={boundsOf(series).max}
            color={seriesColor(series, seriesIndex)}
            xFor={plotX}
          />
        ) : null,
      )}
      {secondarySeries.length > 0 && (
        <SecondaryAxisLabels
          axis={secondaryAxis}
          bounds={secondaryBounds}
          numberFormat={secondarySeries[0]?.numberFormat}
        />
      )}
      {!categoryHidden &&
        primary.values.map((_, index) => (
          <CategoryTick
            key={index}
            x={plotX(index)}
            label={categories[index] ?? String(index + 1)}
            slotWidth={500 / Math.max(1, count)}
            stride={categoryTickStride(
              categories,
              primary.values.length,
              500 / Math.max(1, count),
              CHAR_EM * catFont,
            )}
            index={index}
            fontUnits={catFont}
            onClick={
              onElement
                ? (event) => {
                    event.stopPropagation()
                    onElement({ kind: 'category-axis' })
                  }
                : undefined
            }
          />
        ))}
      {dataLabels === 'value' &&
        displayValues(0).map((displayed, index) =>
          isSkippedBlank(labelled, index) ? null : (
            <text
              key={`label-${index}`}
              x={plotX(index)}
              y={plotY(displayed, boundsOf(labelled)) - 8}
              textAnchor="middle"
              className="data-label"
            >
              {formatAxisValue(labelled.values[index] ?? 0, labelled.numberFormat, date1904)}
            </text>
          ),
        )}
      <CategoryGroupBand
        spans={categoryGroups.map((group) => {
          // Group edges fall midway between the last point of one group
          // and the first point of the next (plot edges at the ends).
          return {
            label: group.label,
            xStart: group.start === 0 ? 60 : (plotX(group.start - 1) + plotX(group.start)) / 2,
            xEnd:
              group.end >= primary.values.length
                ? 560
                : (plotX(group.end - 1) + plotX(group.end)) / 2,
          }
        })}
        charUnits={CHAR_EM * catFont}
        onClick={
          onElement
            ? (event) => {
                event.stopPropagation()
                onElement({ kind: 'category-axis' })
              }
            : undefined
        }
      />
      <AxisTitleTexts
        bottom={axisTitles?.category}
        left={axisTitles?.value}
        bottomY={bottom.bottomY}
        leftEdge={-extra}
        leftUnits={valueAxis?.displayUnitLabel}
        titleFont={(valueAxis?.titleSize ?? AXIS_TITLE_PT) * unit}
        labelFont={(valueAxis?.labelSize ?? AXIS_LABEL_PT) * unit}
      />
    </LineChartFrame>
  )
}

export function AreaChart(props: LineAreaChartProps): React.JSX.Element {
  const date1904 = useContext(ChartDates1904)
  const {
    seriesList,
    axisTitles,
    dataLabels,
    grouping,
    valueAxis,
    categoryFormat,
    categoryHidden = false,
    onElement,
    selectedEl,
  } = props
  const primary = seriesList[0]
  if (!primary) return <></>
  const categories = primary.categories.map((value) =>
    formatCategory(value, categoryFormat, date1904),
  )
  const count = Math.max(1, primary.values.length - 1)
  const isStacked =
    (grouping === 'stacked' || grouping === 'percentStacked') && seriesList.length > 1
  const isPercent = grouping === 'percentStacked' && seriesList.length > 1
  // Cumulative per-category boundaries: series N fills between the running
  // total below it and the one including it.
  const stackBounds = isStacked
    ? seriesList.reduce<number[][]>((bounds, series) => {
        const previous = bounds[bounds.length - 1] ?? primary.values.map(() => 0)
        bounds.push(previous.map((base, index) => base + Math.max(0, series.values[index] ?? 0)))
        return bounds
      }, [])
    : []
  const percentTotals = isPercent
    ? primary.values.map(
        (_, index) =>
          seriesList.reduce((sum, series) => sum + Math.max(0, series.values[index] ?? 0), 0) || 1,
      )
    : []
  const bounds = isPercent
    ? { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] }
    : axisBounds(
        isStacked
          ? Math.max(...(stackBounds[stackBounds.length - 1] ?? [0]), 0)
          : Math.max(...seriesList.flatMap((series) => [...series.values]), 0),
        isStacked ? undefined : valueAxis,
        // Stack bounds clamp negatives to 0; only the plain branch goes below.
        isStacked ? 0 : Math.min(...seriesList.flatMap((series) => [...series.values])),
      )
  const axisSpan = bounds.max - bounds.min
  const stackY = (raw: number, index: number): number =>
    280 - (isPercent ? raw / (percentTotals[index] ?? 1) : raw / (bounds.max || 1)) * 240
  const selectSeries = onElement
    ? (event: React.MouseEvent, seriesIndex: number): void => {
        event.stopPropagation()
        onElement({ kind: 'series', seriesIndex })
      }
    : undefined
  const layout = lineChartLayout(props, primary, categories, bounds, isPercent, false, date1904)
  const { unit, extra, catFont, bottom } = layout
  return (
    <LineChartFrame chart={props} layout={layout} bounds={bounds} isPercent={isPercent}>
      {seriesList.map((series, seriesIndex) => {
        const isSel = selectedEl?.kind === 'series' && selectedEl.seriesIndex === seriesIndex
        if (isStacked) {
          const upper = stackBounds[seriesIndex] ?? []
          const lower =
            seriesIndex === 0 ? upper.map(() => 0) : (stackBounds[seriesIndex - 1] ?? [])
          const xFor = (index: number): number => 60 + (index / count) * 500
          const upperPoints = upper.map((value, index) => `${xFor(index)},${stackY(value, index)}`)
          const lowerPoints = lower
            .map((value, index) => `${xFor(index)},${stackY(value, index)}`)
            .reverse()
          return (
            <g
              key={seriesIndex}
              onClick={selectSeries ? (event) => selectSeries(event, seriesIndex) : undefined}
            >
              <polygon
                points={[...upperPoints, ...lowerPoints].join(' ')}
                fill={seriesColor(series, seriesIndex)}
                opacity="0.75"
              />
              <polyline
                points={upperPoints.join(' ')}
                fill="none"
                stroke={isSel ? '#107C41' : seriesColor(series, seriesIndex)}
                strokeWidth={isSel ? '3.5' : '2'}
              />
            </g>
          )
        }
        const points = linePoints(series.values, bounds.max, bounds.min)
        const lastX = 60 + (Math.max(0, series.values.length - 1) / count) * 500
        return (
          <g
            key={seriesIndex}
            onClick={selectSeries ? (event) => selectSeries(event, seriesIndex) : undefined}
          >
            <polygon
              points={`60,280 ${points} ${lastX},280`}
              fill={seriesColor(series, seriesIndex)}
              opacity="0.35"
            />
            <polyline
              points={points}
              fill="none"
              stroke={isSel ? '#107C41' : seriesColor(series, seriesIndex)}
              strokeWidth={isSel ? '4' : '2.5'}
            />
          </g>
        )
      })}
      {!categoryHidden &&
        primary.values.map((_, index) => (
          <CategoryTick
            key={index}
            x={60 + (index / count) * 500}
            label={categories[index] ?? String(index + 1)}
            slotWidth={500 / Math.max(1, count)}
            stride={categoryTickStride(
              categories,
              primary.values.length,
              500 / Math.max(1, count),
              CHAR_EM * catFont,
            )}
            index={index}
            fontUnits={catFont}
          />
        ))}
      {dataLabels === 'value' &&
        primary.values.map((value, index) => (
          <text
            key={`label-${index}`}
            x={60 + (index / count) * 500}
            y={272 - Math.max(0, Math.min(1, (value - bounds.min) / axisSpan)) * 240}
            textAnchor="middle"
            className="data-label"
          >
            {formatAxisValue(value, primary.numberFormat, date1904)}
          </text>
        ))}
      <AxisTitleTexts
        bottom={axisTitles?.category}
        left={axisTitles?.value}
        bottomY={bottom.bottomY}
        leftEdge={-extra}
        leftUnits={valueAxis?.displayUnitLabel}
        titleFont={(valueAxis?.titleSize ?? AXIS_TITLE_PT) * unit}
        labelFont={(valueAxis?.labelSize ?? AXIS_LABEL_PT) * unit}
      />
    </LineChartFrame>
  )
}

/// Spider chart: one spoke per category, rings at quarter steps, one closed
/// polygon per series.
export function RadarChart({
  seriesList,
  dataLabels,
  categoryFormat,
  textBox,
  categoryAxis,
  valueAxis,
  onElement,
  selectedEl,
}: {
  readonly seriesList: readonly ChartSeries[]
  readonly dataLabels?: ChartDataLabels
  readonly categoryFormat?: string | undefined
  readonly textBox?: ChartTextBox | undefined
  readonly categoryAxis?: ChartAxisText | undefined
  readonly valueAxis?: ChartValueAxis
} & ChartElementProps): React.JSX.Element {
  const date1904 = useContext(ChartDates1904)
  const primary = seriesList[0]
  if (!primary) return <></>
  const categories = primary.categories.map((value) =>
    formatCategory(value, categoryFormat, date1904),
  )
  const count = Math.min(Math.max(primary.values.length, 3), 12)
  const cx = 300
  const cy = 168
  const r = 118
  const maximum = niceAxisMaximum(
    Math.max(...seriesList.flatMap((series) => [...series.values]), 0),
  )
  const vertex = (index: number, radius: number): [number, number] => {
    const theta = (index / count) * 2 * Math.PI
    return [cx + Math.sin(theta) * radius, cy - Math.cos(theta) * radius]
  }
  const ringPoints = (fraction: number): string =>
    Array.from({ length: count }, (_, index) => vertex(index, r * fraction).join(',')).join(' ')
  const seriesPoints = (series: ChartSeries): string =>
    Array.from({ length: count }, (_, index) => {
      const value = Math.max(0, series.values[index] ?? 0)
      return vertex(index, Math.min(1, value / maximum) * r).join(',')
    }).join(' ')
  return (
    <svg
      className="chart-svg"
      viewBox="0 0 600 320"
      role="img"
      style={chartTextStyle(chartTextUnit(textBox, 600, 320), categoryAxis, valueAxis)}
    >
      {[0.25, 0.5, 0.75, 1].map((fraction) => (
        <polygon key={fraction} points={ringPoints(fraction)} fill="none" stroke="#e3e3e3" />
      ))}
      {Array.from({ length: count }, (_, index) => {
        const [x, y] = vertex(index, r)
        const [lx, ly] = vertex(index, r * 1.12)
        return (
          <g key={index}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke="#e3e3e3" />
            <text
              x={lx}
              y={ly + 3}
              textAnchor={Math.abs(lx - cx) < 8 ? 'middle' : lx > cx ? 'start' : 'end'}
              onClick={
                onElement
                  ? (event) => {
                      event.stopPropagation()
                      onElement({ kind: 'category-axis' })
                    }
                  : undefined
              }
            >
              {truncateLabel(categories[index] ?? String(index + 1), 8)}
            </text>
          </g>
        )
      })}
      {seriesList.map((series, seriesIndex) => {
        const isSel = selectedEl?.kind === 'series' && selectedEl.seriesIndex === seriesIndex
        return (
          <polygon
            key={seriesIndex}
            points={seriesPoints(series)}
            fill={seriesColor(series, seriesIndex)}
            fillOpacity="0.18"
            stroke={isSel ? '#107C41' : (lineStroke(series, seriesIndex) ?? 'none')}
            strokeWidth={
              isSel ? Math.max(4, (series.lineWidth ?? 2.5) + 1.5) : (series.lineWidth ?? 2.5)
            }
            onClick={
              onElement
                ? (event) => {
                    event.stopPropagation()
                    onElement({ kind: 'series', seriesIndex })
                  }
                : undefined
            }
          />
        )
      })}
      {dataLabels === 'value' &&
        Array.from({ length: count }, (_, index) => {
          const value = primary.values[index] ?? 0
          const [x, y] = vertex(index, Math.min(1, Math.max(0, value) / maximum) * r + 10)
          return (
            <text key={index} x={x} y={y} textAnchor="middle" className="data-label">
              {formatAxisValue(value, primary.numberFormat, date1904)}
            </text>
          )
        })}
    </svg>
  )
}
