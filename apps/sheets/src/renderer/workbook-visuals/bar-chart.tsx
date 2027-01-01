// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Fragment, useContext } from 'react'
import { valueAxisScale } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import {
  type ChartTextBox,
  type ChartAxisText,
  chartTextUnit,
  AXIS_LABEL_PT,
  CHAR_EM,
  chartTextStyle,
  AXIS_TITLE_PT,
  valueAxisLayout,
  axisSideReservePt,
  bottomAxisLayout,
} from '../chart-text-scale'
import { ErrorBars, errorValues } from './error-bars'
import { seriesColor } from './install'
import {
  type ChartSeries,
  type ChartMetadata,
  type ChartAxisTitles,
  type ChartDataLabels,
  type ChartGrouping,
  type ChartElementProps,
  narrowSelection,
  isSelectedPoint,
  type PointLabel,
  AxisTitleTexts,
  valueLabelEm,
} from './chart-visual'
import {
  type ChartLabelPosition,
  type ChartValueAxis,
  axisBounds,
  visibleCategoryGroups,
  categoryTickLines,
  labelTextStyle,
  TruncationNote,
  lineStroke,
  AUTO_MARKER_SYMBOLS,
  lineSegments,
  categoryTicksWrap,
  dataTableLayout,
  categoryTickStride,
  VerticalAxis,
  SecondaryAxisLabels,
  CategoryTick,
  MarkerGlyph,
  CategoryGroupBand,
  DataTable,
} from './chart-parts'
import {
  ChartDates1904,
  formatAxisValue,
  formatCategory,
  formatLabelValue,
  largest,
  smallest,
} from './chart-numbers'
import { truncateLabel } from './scatter-pie'
import { along, Trendlines } from './trendlines'

export function BarChart({
  seriesList,
  seriesIndices,
  categorySeries,
  lineSeriesList = [],
  isHorizontal,
  axisTitles,
  dataLabels,
  dataLabelPosition,
  dataLabelFormat,
  dataLabelStyle,
  grouping,
  gridlines,
  valueAxis,
  secondaryAxis,
  gapWidthPct,
  categoryFormat,
  categoryReversed,
  categoryHidden = false,
  lineMarkers,
  dispBlanksAs,
  textBox,
  categoryAxis,
  plotAreaFill,
  dataTable,
  onElement,
  selectedEl,
}: {
  readonly seriesList: readonly ChartSeries[]
  /// c:dTable: the data table under the plot (column charts).
  readonly dataTable?: ChartMetadata['dataTable']
  /// chart.series index of each seriesList entry (selection targets).
  readonly seriesIndices?: readonly number[] | undefined
  readonly textBox?: ChartTextBox | undefined
  readonly categoryAxis?: ChartAxisText | undefined
  readonly plotAreaFill?: string | undefined
  /// Series whose cached categories label the axis; defaults to seriesList[0].
  readonly categorySeries?: ChartSeries | undefined
  readonly lineSeriesList?: readonly ChartSeries[] | undefined
  readonly isHorizontal: boolean
  /// Plot-level c:lineChart/c:marker flag for the combo lines.
  readonly lineMarkers?: boolean | undefined
  readonly dispBlanksAs?: ChartMetadata['dispBlanksAs']
  /// c:catAx orientation maxMin — categories read top-down (bar) /
  /// right-to-left (column) instead of Excel's minMax default.
  readonly categoryReversed?: boolean | undefined
  readonly categoryHidden?: boolean | undefined
  readonly axisTitles?: ChartAxisTitles
  readonly dataLabels?: ChartDataLabels
  readonly dataLabelPosition?: ChartLabelPosition
  readonly dataLabelFormat?: string | undefined
  readonly dataLabelStyle?: ChartMetadata['dataLabelStyle']
  readonly grouping?: ChartGrouping
  readonly gridlines?: boolean | undefined
  readonly valueAxis?: ChartValueAxis
  readonly secondaryAxis?:
    | {
        min?: number | undefined
        max?: number | undefined
        majorUnit?: number | undefined
        numFmt?: string | undefined
        hidden?: boolean | undefined
        displayUnit?: number | undefined
      }
    | undefined
  readonly gapWidthPct?: number | undefined
  readonly categoryFormat?: string | undefined
} & ChartElementProps): React.JSX.Element {
  const date1904 = useContext(ChartDates1904)
  const primary = categorySeries ?? seriesList[0]
  if (!primary || seriesList.length === 0) return <></>
  const categories = primary.categories.map((value) =>
    formatCategory(value, categoryFormat, date1904),
  )
  // Every series on the shared category axis sizes it, not just the one that
  // carries the labels.
  const pointCount = Math.max(
    primary.values.length,
    ...seriesList.map((series) => series.values.length),
    ...lineSeriesList.map((series) => series.values.length),
  )
  // 20 was too tight for real corpora (38-county bar charts); 48 keeps
  // bars ≥ ~5px in the 600px plot while very wide data still truncates.
  const visibleCount = Math.min(pointCount, 48)
  const chartIndex = (seriesIndex: number): number => seriesIndices?.[seriesIndex] ?? seriesIndex
  const isStacked =
    (grouping === 'stacked' || grouping === 'percentStacked') && seriesList.length > 1
  const isPercent = grouping === 'percentStacked' && seriesList.length > 1
  const categoryTotal = (index: number): number =>
    seriesList.reduce((sum, series) => sum + Math.max(0, series.values[index] ?? 0), 0)
  const barValues = [...seriesList.flatMap((series) => series.values), ...errorValues(seriesList)]
  const barMax = isStacked
    ? Math.max(...Array.from({ length: visibleCount }, (_, index) => categoryTotal(index)), 0)
    : largest(barValues, 0)
  // Stacked segments clamp negatives to 0 (categoryTotal), so only the plain
  // branch can plot below the baseline.
  const barMin = isStacked ? 0 : smallest(barValues)
  // Combo lines without their own value axis share the primary scale.
  const lineValues = [
    ...lineSeriesList.flatMap((series) => series.values),
    ...errorValues(lineSeriesList),
  ]
  const lineOnPrimary = lineSeriesList.length > 0 && secondaryAxis === undefined
  const bounds = isPercent
    ? { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] }
    : axisBounds(
        lineOnPrimary ? largest(lineValues, barMax) : barMax,
        valueAxis,
        lineOnPrimary ? smallest(lineValues, barMin) : barMin,
      )
  const span = bounds.max - bounds.min
  const norm = (value: number): number => Math.max(0, Math.min(1, (value - bounds.min) / span))
  // Stacked segments share the category slot; each value scales against the
  // axis maximum (percentStacked normalizes per category first).
  const segment = (seriesIndex: number, index: number): number => {
    const value = Math.max(0, seriesList[seriesIndex]?.values[index] ?? 0)
    if (!isPercent) return Math.min(1, value / (bounds.max || 1))
    const total = categoryTotal(index)
    return total === 0 ? 0 : value / total
  }
  const axisNumberFormat = isPercent ? '0%' : (valueAxis?.numFmt ?? seriesList[0]?.numberFormat)
  // Excel gap width: the space between category groups, in % of one bar.
  const gap = (gapWidthPct ?? 150) / 100
  const pickBar = onElement
    ? (event: React.MouseEvent, seriesIndex: number, pointIndex: number): void => {
        event.stopPropagation()
        onElement(narrowSelection(selectedEl ?? null, chartIndex(seriesIndex), pointIndex))
      }
    : undefined
  const barStroke = (seriesIndex: number, pointIndex: number): Record<string, string> =>
    isSelectedPoint(selectedEl, chartIndex(seriesIndex), pointIndex)
      ? { stroke: '#107C41', strokeWidth: '2' }
      : {}
  const selectCategoryAxis = onElement
    ? (event: React.MouseEvent): void => {
        event.stopPropagation()
        onElement({ kind: 'category-axis' })
      }
    : undefined
  const selectValueAxis = onElement
    ? (event: React.MouseEvent): void => {
        event.stopPropagation()
        onElement({ kind: 'value-axis' })
      }
    : undefined
  // Excel resolves labels per series (own dLbls, else the plot's), and a
  // per-point showVal/delete overrides both; a layout-only dLbl inherits.
  // Single-series charts with no dLbls at all keep the auto labels.
  const autoLabels =
    !isStacked && dataLabels === undefined && visibleCount <= 12 && seriesList.length === 1
  const pointLabel = (series: ChartSeries, index: number): PointLabel | undefined =>
    series.pointLabels?.find((label) => label.index === index)
  const showsLabel = (series: ChartSeries, index: number): boolean =>
    pointLabel(series, index)?.showVal ??
    (autoLabels || (series.dataLabels ?? dataLabels) === 'value')
  // manualLayout x/y are fractions of the chart space (the 600x320 viewBox).
  const labelOffset = (series: ChartSeries, index: number): { dx: number; dy: number } => {
    const label = pointLabel(series, index)
    return { dx: (label?.offsetX ?? 0) * 600, dy: (label?.offsetY ?? 0) * 320 }
  }
  // Stacked segments start where the previous series' segments end.
  const stackBase = (seriesIndex: number, index: number): number =>
    seriesList.slice(0, seriesIndex).reduce((sum, _, before) => sum + segment(before, index), 0)

  if (isHorizontal) {
    const rowHeight = 270 / visibleCount
    const rowGroups = visibleCategoryGroups(
      categoryHidden ? undefined : primary.categoryGroups,
      visibleCount,
    )
    const unit = chartTextUnit(textBox, 600, 320)
    const catFont = (categoryAxis?.labelSize ?? AXIS_LABEL_PT) * unit
    const charUnits = CHAR_EM * catFont
    // Excel gives the category labels the width they need up to about a
    // third of the chart, wrapping to two lines past that; the plot takes
    // the rest. A rotated category title and the outer tier column (62
    // units) sit left of the labels.
    const labelLeft = (axisTitles?.category ? 26 : 6) + (rowGroups.length > 0 ? 62 : 0)
    const widest = categoryHidden
      ? 0
      : Math.max(0, ...Array.from({ length: visibleCount }, (_, i) => categories[i]?.length ?? 0)) *
        charUnits
    const labelWidth = Math.min(200, Math.max(30, widest + 2))
    const labelRight = labelLeft + labelWidth
    const plotLeft = labelRight + 10
    const plotWidth = 548 - plotLeft
    const canWrap = rowHeight >= 2.3 * catFont
    const rowLabelLines = (index: number): readonly string[] => {
      const label = categories[index] ?? String(index + 1)
      const budget = Math.max(3, Math.floor(labelWidth / charUnits))
      const lines = canWrap ? categoryTickLines(label, labelWidth, charUnits) : [label]
      return lines.map((line) => truncateLabel(line, budget))
    }
    const scaledTick = (tick: number): number =>
      valueAxis?.displayUnit ? tick / valueAxis.displayUnit : tick
    const textStyle = chartTextStyle(unit, categoryAxis, valueAxis)
    const barHeight = Math.max(
      3,
      isStacked ? rowHeight / (1 + gap) : rowHeight / (seriesList.length + gap),
    )
    // The value scale sits along the bottom unless c:axPos puts it on top
    // (Excel's placement for maxMin categories crossing at autoZero); the
    // tick gutter and the value title move with it.
    const valueAxisTop = valueAxis?.position === 't'
    const plotTop = valueAxisTop ? (axisTitles?.value ? 40 : 26) : 12
    const plotBottom = plotTop + 274
    const rowsTop = plotTop + 2
    // Excel draws bar-chart categories bottom-up and series 0 nearest the
    // category axis under the default minMax orientation; maxMin flips both
    // back to top-down reading order.
    const rowSlot = (index: number): number => (categoryReversed ? index : visibleCount - 1 - index)
    const seriesSlot = (seriesIndex: number): number =>
      categoryReversed ? seriesIndex : seriesList.length - 1 - seriesIndex
    const groupTop = (index: number): number =>
      rowsTop +
      rowHeight * rowSlot(index) +
      (rowHeight - barHeight * (isStacked ? 1 : seriesList.length)) / 2
    const plotX = (value: number): number =>
      plotLeft +
      Math.max(0, Math.min(1, (value - bounds.min) / (bounds.max - bounds.min || 1))) * plotWidth
    const labelFor = (
      series: ChartSeries,
      seriesIndex: number,
      index: number,
      y: number,
    ): React.JSX.Element | null => {
      const value = series.values[index] ?? 0
      const { dx, dy } = labelOffset(series, index)
      // Stacked segments center their label (Excel's default); the white
      // fill only helps while the label still sits on its own bar.
      const centered = isStacked || dataLabelPosition === 'center'
      const inside = centered || dataLabelPosition === 'inside-end'
      const width = (isStacked ? segment(seriesIndex, index) : norm(value)) * plotWidth
      const start = plotLeft + (isStacked ? stackBase(seriesIndex, index) * plotWidth : 0)
      const x = centered
        ? start + width / 2
        : dataLabelPosition === 'inside-end'
          ? start - 4 + width
          : start + 6 + width
      return (
        <text
          x={x + dx}
          y={y + dy}
          textAnchor={centered ? 'middle' : dataLabelPosition === 'inside-end' ? 'end' : 'start'}
          className="data-label"
          {...(inside && !isStacked && dx === 0 && dy === 0 ? { fill: '#fff' } : {})}
          style={labelTextStyle(dataLabelStyle)}
        >
          {formatLabelValue(value, dataLabelFormat, series.numberFormat, date1904)}
        </text>
      )
    }
    return (
      <svg className="chart-svg" viewBox="0 0 600 320" role="img" style={textStyle}>
        {plotAreaFill && (
          <rect x={plotLeft} y={plotTop} width={548 - plotLeft} height="274" fill={plotAreaFill} />
        )}
        {bounds.ticks.map((tick, index) => (
          <g key={`vt-${index}`} onClick={selectValueAxis}>
            {gridlines !== false && (
              <line
                x1={plotX(tick)}
                y1={plotTop}
                x2={plotX(tick)}
                y2={plotBottom}
                stroke="#e3e3e3"
                strokeWidth="1"
              />
            )}
            {valueAxis?.hidden !== true && (
              <text
                x={plotX(tick)}
                y={valueAxisTop ? plotTop - 6 : plotBottom + 12}
                textAnchor="middle"
                className="axis-label"
              >
                {formatAxisValue(scaledTick(tick), axisNumberFormat, date1904)}
              </text>
            )}
          </g>
        ))}
        {Array.from({ length: visibleCount }, (_, index) => {
          let cursor = 0
          return (
            <g key={`${categories[index] ?? index}-${index}`}>
              {!categoryHidden && (
                <text
                  x={labelRight}
                  y={
                    rowsTop +
                    rowHeight * (rowSlot(index) + 0.5) +
                    catFont * (rowLabelLines(index).length > 1 ? -0.25 : 0.35)
                  }
                  textAnchor="end"
                  onClick={selectCategoryAxis}
                >
                  {rowLabelLines(index).map((line, lineIndex) => (
                    <tspan key={lineIndex} x={labelRight} dy={lineIndex === 0 ? 0 : catFont * 1.15}>
                      {line}
                    </tspan>
                  ))}
                </text>
              )}
              {seriesList.map((series, seriesIndex) => {
                const share = isStacked
                  ? segment(seriesIndex, index)
                  : norm(series.values[index] ?? bounds.min)
                const x = plotLeft + (isStacked ? cursor * plotWidth : 0)
                if (isStacked) cursor += share
                return (
                  <rect
                    key={seriesIndex}
                    x={x}
                    y={groupTop(index) + (isStacked ? 0 : barHeight * seriesSlot(seriesIndex))}
                    width={share * plotWidth}
                    height={barHeight}
                    fill={
                      series.pointColors?.find((point) => point.index === index)?.color ??
                      seriesColor(series, seriesIndex)
                    }
                    {...barStroke(seriesIndex, index)}
                    onClick={pickBar ? (event) => pickBar(event, seriesIndex, index) : undefined}
                  />
                )
              })}
              {seriesList.map(
                (series, seriesIndex) =>
                  showsLabel(series, index) && (
                    <Fragment key={`lbl-${seriesIndex}`}>
                      {labelFor(
                        series,
                        seriesIndex,
                        index,
                        groupTop(index) +
                          (isStacked ? 0 : barHeight * seriesSlot(seriesIndex)) +
                          barHeight / 2 +
                          3,
                      )}
                    </Fragment>
                  ),
              )}
            </g>
          )
        })}
        {!isStacked &&
          seriesList.map((series, seriesIndex) => (
            <ErrorBars
              key={`error-${seriesIndex}`}
              series={series}
              count={visibleCount}
              across={(index) => groupTop(index) + barHeight * (seriesSlot(seriesIndex) + 0.5)}
              along={plotX}
              horizontal
            />
          ))}
        {!isStacked &&
          seriesList.map((series, seriesIndex) => (
            <Trendlines
              key={`trend-${seriesIndex}`}
              series={series}
              count={visibleCount}
              place={(x, y) => [
                plotLeft + along(y, bounds) * plotWidth,
                groupTop(x - 1) + (barHeight * seriesList.length) / 2,
              ]}
              plot={[plotLeft, rowsTop, plotLeft + plotWidth, rowsTop + rowHeight * visibleCount]}
              color={seriesColor(series, seriesIndex)}
            />
          ))}
        {/* Outer multiLvlStrCache level: a rotated label column left of the
            category labels with separator lines at the group edges. */}
        {rowGroups.map((group, groupIndex) => {
          const first = rowSlot(group.start)
          const last = rowSlot(group.end - 1)
          const yTop = rowsTop + rowHeight * Math.min(first, last)
          const yBottom = rowsTop + rowHeight * (Math.max(first, last) + 1)
          const cy = (yTop + yBottom) / 2
          return (
            <g key={`grp-${groupIndex}`} onClick={selectCategoryAxis}>
              <line
                x1={labelLeft - 62}
                y1={yTop}
                x2={plotLeft}
                y2={yTop}
                stroke="#d9d9d9"
                strokeWidth="1"
              />
              <line
                x1={labelLeft - 62}
                y1={yBottom}
                x2={plotLeft}
                y2={yBottom}
                stroke="#d9d9d9"
                strokeWidth="1"
              />
              <text
                x={labelLeft - 54}
                y={cy}
                transform={`rotate(-90 ${labelLeft - 54} ${cy})`}
                textAnchor="middle"
              >
                {truncateLabel(group.label, Math.max(3, Math.floor((yBottom - yTop) / charUnits)))}
              </text>
            </g>
          )
        })}
        <TruncationNote shown={visibleCount} total={pointCount} />
        <AxisTitleTexts
          bottom={axisTitles?.value}
          left={axisTitles?.category}
          bottomY={valueAxisTop ? 12 : 317}
          bottomUnits={valueAxis?.displayUnitLabel}
          titleFont={(categoryAxis?.titleSize ?? AXIS_TITLE_PT) * unit}
        />
      </svg>
    )
  }

  const columnWidth = 480 / visibleCount
  const barWidth = Math.max(
    2,
    isStacked ? columnWidth / (1 + gap) : columnWidth / (seriesList.length + gap),
  )
  const groupWidth = barWidth * (isStacked ? 1 : seriesList.length)
  // maxMin mirrors the column order (and the series order inside a group).
  const catSlot = (index: number): number => (categoryReversed ? visibleCount - 1 - index : index)
  const seriesSlot = (seriesIndex: number): number =>
    categoryReversed ? seriesList.length - 1 - seriesIndex : seriesIndex
  const groupLeft = (index: number): number =>
    62 + columnWidth * catSlot(index) + (columnWidth - groupWidth) / 2
  // Combo lines ride the secondary value axis when the file has one; a
  // single axis pair means they share the primary scale (Excel never
  // invents a right-hand axis).
  const lineScale =
    lineSeriesList.length > 0
      ? secondaryAxis
        ? valueAxisScale(largest(lineValues, 0), secondaryAxis, smallest(lineValues))
        : bounds
      : undefined
  const lineSpan = lineScale ? lineScale.max - lineScale.min || 1 : 1
  const lineY = (value: number): number =>
    280 - Math.max(0, Math.min(1, (value - (lineScale?.min ?? 0)) / lineSpan)) * 240
  const comboX = (index: number): number => groupLeft(index) + groupWidth / 2
  const comboLines = lineSeriesList.map((series, lineIndex) => {
    // Palette slots continue after the bar series, as Excel cycles accents.
    const paletteIndex = seriesList.length + lineIndex
    const stroke = lineStroke(series, paletteIndex)
    const y = (index: number): number => lineY(series.values[index] ?? 0)
    const symbol =
      series.marker === 'none'
        ? null
        : lineMarkers !== true && series.marker === undefined
          ? null
          : series.marker !== undefined && series.marker !== 'auto'
            ? series.marker
            : (AUTO_MARKER_SYMBOLS[paletteIndex % AUTO_MARKER_SYMBOLS.length] ?? 'circle')
    return {
      stroke,
      width: series.lineWidth ?? 3,
      markerColor: stroke ?? seriesColor(series, paletteIndex),
      segments: lineSegments(
        Math.min(series.values.length, visibleCount),
        series.blanks,
        dispBlanksAs,
      ),
      y,
      symbol,
    }
  })
  const columnGroups = visibleCategoryGroups(
    categoryHidden ? undefined : primary.categoryGroups,
    visibleCount,
  )
  // The group band occupies y 284-314; a bottom axis title moves below it
  // on an extended canvas instead of overprinting.
  const shiftBottomTitle = columnGroups.length > 0 && Boolean(axisTitles?.category)
  const layoutFor = (viewBoxHeight: number): { unit: number; extra: number } =>
    valueAxisLayout(
      textBox,
      viewBoxHeight,
      valueLabelEm(
        bounds.ticks,
        valueAxis?.displayUnit,
        axisNumberFormat,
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
  const bottom = bottomAxisLayout(
    categoryTicksWrap(categories, visibleCount, columnWidth, CHAR_EM * catPt * layoutFor(320).unit),
    Boolean(axisTitles?.category),
    shiftBottomTitle,
    catPt * layoutFor(320).unit,
    (categoryAxis?.titleSize ?? AXIS_TITLE_PT) * layoutFor(320).unit,
  )
  // c:dTable (docs/spec/editors.md, chart sheets): Excel's table of the plotted values
  // under the plot; its header row of categories replaces the axis labels
  const table = dataTable
    ? dataTableLayout(
        dataTable,
        [
          ...(isStacked ? [...seriesList.keys()].reverse() : [...seriesList.keys()]).map(
            (index) => ({
              series: seriesList[index]!,
              color: seriesColor(seriesList[index]!, index),
            }),
          ),
          ...lineSeriesList.map((series, lineIndex) => ({
            series,
            color:
              lineStroke(series, seriesList.length + lineIndex) ??
              seriesColor(series, seriesList.length + lineIndex),
          })),
        ],
        catPt * layoutFor(320).unit,
      )
    : null
  const titleFont0 = (categoryAxis?.titleSize ?? AXIS_TITLE_PT) * layoutFor(320).unit
  const viewBoxHeight = table
    ? Math.ceil(table.bottom + (axisTitles?.category ? titleFont0 * 1.6 : 0) + 6)
    : bottom.viewBoxHeight
  const { unit, extra } = layoutFor(viewBoxHeight)
  const catFont = catPt * unit
  const tickStride = categoryTickStride(categories, visibleCount, columnWidth, CHAR_EM * catFont)
  const textStyle = chartTextStyle(unit, categoryAxis, valueAxis)
  const left = Math.max(extra, table ? 4 - table.labelLeft : 0)
  return (
    <svg
      className="chart-svg"
      viewBox={`${-left} 0 ${600 + left} ${viewBoxHeight}`}
      role="img"
      style={textStyle}
    >
      {plotAreaFill && <rect x="58" y="40" width="522" height="240" fill={plotAreaFill} />}
      <VerticalAxis
        minimum={bounds.min}
        maximum={bounds.max}
        ticks={isPercent ? undefined : bounds.ticks}
        numberFormat={axisNumberFormat}
        showGridlines={gridlines !== false}
        hideLabels={valueAxis?.hidden === true}
        displayUnit={valueAxis?.displayUnit}
        onSelect={selectValueAxis}
      />
      {Array.from({ length: visibleCount }, (_, index) => {
        let cursor = 0
        return (
          <g key={`${categories[index] ?? index}-${index}`}>
            {seriesList.map((series, seriesIndex) => {
              const share = isStacked
                ? segment(seriesIndex, index)
                : norm(series.values[index] ?? bounds.min)
              const height = share * 240
              const y = 280 - (isStacked ? (cursor + share) * 240 : height)
              if (isStacked) cursor += share
              return (
                <rect
                  key={seriesIndex}
                  x={groupLeft(index) + (isStacked ? 0 : barWidth * seriesSlot(seriesIndex))}
                  y={y}
                  width={barWidth}
                  height={height}
                  fill={
                    series.pointColors?.find((point) => point.index === index)?.color ??
                    seriesColor(series, seriesIndex)
                  }
                  {...barStroke(seriesIndex, index)}
                  onClick={pickBar ? (event) => pickBar(event, seriesIndex, index) : undefined}
                />
              )
            })}
            {seriesList.map((series, seriesIndex) => {
              if (!showsLabel(series, index)) return null
              const { dx, dy } = labelOffset(series, index)
              const inside =
                isStacked || dataLabelPosition === 'center' || dataLabelPosition === 'inside-end'
              const share = isStacked
                ? segment(seriesIndex, index)
                : norm(series.values[index] ?? bounds.min)
              const y = isStacked
                ? 283 - (stackBase(seriesIndex, index) + share / 2) * 240
                : dataLabelPosition === 'center'
                  ? 283 - share * 120
                  : dataLabelPosition === 'inside-end'
                    ? 292 - share * 240
                    : 272 - share * 240
              const x =
                groupLeft(index) +
                (isStacked ? 0 : barWidth * seriesSlot(seriesIndex)) +
                barWidth / 2
              return (
                <text
                  key={`lbl-${seriesIndex}`}
                  x={x + dx}
                  y={y + dy}
                  textAnchor="middle"
                  className="data-label"
                  {...(inside && !isStacked && dx === 0 && dy === 0 ? { fill: '#fff' } : {})}
                  style={labelTextStyle(dataLabelStyle)}
                >
                  {formatLabelValue(
                    series.values[index] ?? 0,
                    dataLabelFormat,
                    series.numberFormat,
                    date1904,
                  )}
                </text>
              )
            })}
            {!categoryHidden && !table && (
              <CategoryTick
                x={62 + columnWidth * catSlot(index) + columnWidth / 2}
                label={categories[index] ?? String(index + 1)}
                slotWidth={columnWidth}
                stride={tickStride}
                index={index}
                fontUnits={catFont}
                onClick={selectCategoryAxis}
              />
            )}
          </g>
        )
      })}
      {!isStacked &&
        seriesList.map((series, seriesIndex) => (
          <Trendlines
            key={`trend-${seriesIndex}`}
            series={series}
            count={visibleCount}
            place={(x, y) => [groupLeft(x - 1) + groupWidth / 2, 280 - along(y, bounds) * 240]}
            plot={[62, 40, 62 + columnWidth * visibleCount, 280]}
            color={seriesColor(series, seriesIndex)}
          />
        ))}
      {!isStacked &&
        seriesList.map((series, seriesIndex) => (
          <ErrorBars
            key={`error-${seriesIndex}`}
            series={series}
            count={visibleCount}
            across={(index) => groupLeft(index) + barWidth * (seriesSlot(seriesIndex) + 0.5)}
            along={(value) => 280 - norm(value) * 240}
          />
        ))}
      {comboLines.map(({ stroke, symbol, ...line }, lineIndex) => (
        <g key={`combo-${lineIndex}`}>
          <ErrorBars
            series={lineSeriesList[lineIndex]!}
            count={visibleCount}
            across={comboX}
            along={lineY}
          />
          {stroke !== null &&
            line.segments.map((segment, segmentIndex) => (
              <polyline
                key={segmentIndex}
                points={segment.map((index) => `${comboX(index)},${line.y(index)}`).join(' ')}
                fill="none"
                stroke={stroke}
                strokeWidth={line.width}
              />
            ))}
          {symbol !== null &&
            line.segments
              .flat()
              .map((index) => (
                <MarkerGlyph
                  key={`marker-${index}`}
                  x={comboX(index)}
                  y={line.y(index)}
                  symbol={symbol}
                  color={line.markerColor}
                />
              ))}
        </g>
      ))}
      <CategoryGroupBand
        spans={columnGroups.map((group) => {
          const first = catSlot(group.start)
          const last = catSlot(group.end - 1)
          return {
            label: group.label,
            xStart: 62 + columnWidth * Math.min(first, last),
            xEnd: 62 + columnWidth * (Math.max(first, last) + 1),
          }
        })}
        charUnits={CHAR_EM * catFont}
        onClick={selectCategoryAxis}
      />
      {lineScale && (
        <SecondaryAxisLabels
          axis={secondaryAxis}
          bounds={lineScale}
          numberFormat={lineSeriesList[0]?.numberFormat}
        />
      )}
      {table && (
        <DataTable
          layout={table}
          categories={Array.from(
            { length: visibleCount },
            (_, index) => categories[index] ?? String(index + 1),
          )}
          columnLeft={(index) => 62 + columnWidth * catSlot(index)}
          columnWidth={columnWidth}
        />
      )}
      <TruncationNote shown={visibleCount} total={pointCount} />
      <AxisTitleTexts
        bottom={axisTitles?.category}
        left={axisTitles?.value}
        bottomY={table ? table.bottom + titleFont0 * 1.2 : bottom.bottomY}
        leftEdge={-extra}
        leftUnits={valueAxis?.displayUnitLabel}
        titleFont={(valueAxis?.titleSize ?? AXIS_TITLE_PT) * unit}
        labelFont={(valueAxis?.labelSize ?? AXIS_LABEL_PT) * unit}
      />
    </svg>
  )
}
