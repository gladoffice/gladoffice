// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { useContext } from 'react'
import { scatterAxisBounds, valueAxisScale } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { t } from '../i18n/locale'
import {
  type ChartTextBox,
  type ChartAxisText,
  valueAxisLayout,
  AXIS_LABEL_PT,
  axisSideReservePt,
  AXIS_TITLE_PT,
  chartTextStyle,
} from '../chart-text-scale'
import { ErrorBars, errorValues } from './error-bars'
import { along, Trendlines } from './trendlines'
import { seriesColor } from './install'
import {
  type ChartSeries,
  type ChartAxisTitles,
  type ChartDataLabels,
  type ChartElementProps,
  valueLabelEm,
  isSelectedPoint,
  narrowSelection,
  AxisTitleTexts,
  type ChartMetadata,
  pieSliceColor,
} from './chart-visual'
import {
  type ChartValueAxis,
  VerticalAxis,
  type ChartLabelPosition,
  labelTextStyle,
} from './chart-parts'
import {
  ChartDates1904,
  formatAxisValue,
  formatCategory,
  formatLabelValue,
  formatPiePercent,
  formatScatterTick,
} from './chart-numbers'

/** Each point's radius in a plot of 520 × 240: Excel draws the largest bubble of all the series a
 *  quarter as wide as the plot is high, and none for a size of 0 or less. */
function bubbleRadii(seriesList: readonly ChartSeries[]): number[][] | null {
  const all = seriesList.flatMap((series) => series.bubbles?.sizes ?? [])
  if (!seriesList.some((series) => series.bubbles)) return null
  const largest = Math.max(...all, 0)
  return seriesList.map(({ bubbles, values }) => {
    const full = (240 / 4 / 2) * ((bubbles?.scale ?? 100) / 100)
    return values.map((_, index) => {
      const share = Math.max(0, bubbles?.sizes[index] ?? 0) / (largest || 1)
      return full * (bubbles?.byWidth ? share : Math.sqrt(share))
    })
  })
}

export function ScatterChart({
  seriesList,
  axisTitles,
  dataLabels,
  gridlines,
  valueAxis,
  xAxis,
  scatterStyle,
  categoryFormat,
  textBox,
  categoryAxis,
  plotAreaFill,
  onElement,
  selectedEl,
}: {
  readonly seriesList: readonly ChartSeries[]
  readonly axisTitles?: ChartAxisTitles
  readonly dataLabels?: ChartDataLabels
  readonly gridlines?: boolean | undefined
  readonly valueAxis?: ChartValueAxis
  readonly textBox?: ChartTextBox | undefined
  readonly categoryAxis?: ChartAxisText | undefined
  readonly plotAreaFill?: string | undefined
  readonly xAxis?:
    | {
        min?: number | undefined
        max?: number | undefined
        majorUnit?: number | undefined
        numFmt?: string | undefined
        majorGridlines: boolean
        hidden?: boolean | undefined
        displayUnit?: number | undefined
      }
    | undefined
  readonly scatterStyle?: string | undefined
  readonly categoryFormat?: string | undefined
} & ChartElementProps): React.JSX.Element {
  const date1904 = useContext(ChartDates1904)
  const points = seriesList.map((series) => {
    const read = series.values.map((_, index) => Number.parseFloat(series.categories[index] ?? ''))
    // Blank cache slots are 0 fillers, not data — Excel plots no point.
    const blankSet = new Set(series.blanks ?? [])
    // no number at all: the points are counted, as Excel does
    const counted = !read.some(Number.isFinite)
    if (!counted) read.forEach((x, index) => Number.isFinite(x) || blankSet.add(index))
    const xValues = read.map((x, index) => (counted ? index + 1 : x))
    return { series, xValues, blankSet }
  })
  const allX = points.flatMap((entry) =>
    entry.xValues.filter((_, index) => !entry.blankSet.has(index)),
  )
  const allY = [
    ...points.flatMap((entry) =>
      entry.series.values.filter((_, index) => !entry.blankSet.has(index)),
    ),
    ...errorValues(seriesList),
  ]
  if (allY.length === 0) return <></>
  const radii = bubbleRadii(seriesList)
  const placed = points.flatMap(({ series, xValues, blankSet }, at) =>
    series.values.flatMap((y, index) => {
      const radius = radii?.[at]?.[index]
      return radius && !blankSet.has(index) ? [{ x: xValues[index]!, y, radius }] : []
    }),
  )
  const axisBounds = (
    values: readonly number[],
    axis: 'x' | 'y',
    length: number,
    explicit: Parameters<typeof scatterAxisBounds>[1],
  ) => {
    let bounds = scatterAxisBounds(values, explicit)
    // Excel's axes hold the whole of a bubble, which covers more once the axis is longer
    for (let round = 0; round < 3 && placed.length; round += 1) {
      const unit = (bounds.max - bounds.min) / length
      const low = Math.min(0, ...placed.map((bubble) => bubble[axis] - bubble.radius * unit))
      const high = Math.max(0, ...placed.map((bubble) => bubble[axis] + bubble.radius * unit))
      const [first, second] = valueAxisScale(high - low).ticks
      const step = explicit?.majorUnit ?? second! - first!
      bounds = scatterAxisBounds([], {
        min: explicit?.min ?? Math.floor(low / step) * step,
        max: explicit?.max ?? Math.ceil(high / step) * step,
        majorUnit: step,
      })
    }
    return bounds
  }
  const boundsX = axisBounds(allX, 'x', 520, xAxis)
  const boundsY = axisBounds(allY, 'y', 240, valueAxis)
  // lineMarker / smoothMarker / line / smooth connect the points; a series
  // whose spPr line is an explicit noFill stays marker-only.
  const styleWantsLines = scatterStyle !== undefined && scatterStyle !== 'marker'
  const xFormat = xAxis?.numFmt ?? categoryFormat
  const plotX = (value: number): number =>
    60 + Math.max(0, Math.min(1, (value - boundsX.min) / (boundsX.max - boundsX.min))) * 520
  const plotY = (value: number): number =>
    280 - Math.max(0, Math.min(1, (value - boundsY.min) / (boundsY.max - boundsY.min))) * 240
  const yNumberFormat = valueAxis?.numFmt ?? seriesList[0]?.numberFormat
  const { unit, extra } = valueAxisLayout(
    textBox,
    320,
    valueLabelEm(
      boundsY.ticks,
      valueAxis?.displayUnit,
      yNumberFormat,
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
  return (
    <svg
      className="chart-svg"
      viewBox={`${-extra} 0 ${600 + extra} 320`}
      role="img"
      style={chartTextStyle(unit, categoryAxis, valueAxis)}
    >
      {plotAreaFill && <rect x="58" y="40" width="522" height="240" fill={plotAreaFill} />}
      <VerticalAxis
        minimum={boundsY.min}
        maximum={boundsY.max}
        ticks={boundsY.ticks}
        numberFormat={yNumberFormat}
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
      {boundsX.ticks.map((tick, index) => (
        <g key={index}>
          {xAxis?.majorGridlines && (
            <line
              x1={plotX(tick)}
              y1="40"
              x2={plotX(tick)}
              y2="280"
              stroke="#e3e3e3"
              strokeWidth="1"
            />
          )}
          {xAxis?.hidden !== true && (
            <text
              x={plotX(tick)}
              y="296"
              textAnchor="middle"
              className="axis-label"
              onClick={
                onElement
                  ? (event) => {
                      event.stopPropagation()
                      onElement({ kind: 'category-axis' })
                    }
                  : undefined
              }
            >
              {formatScatterTick(
                xAxis?.displayUnit ? tick / xAxis.displayUnit : tick,
                xFormat,
                date1904,
              )}
            </text>
          )}
        </g>
      ))}
      {points.map(({ series, xValues, blankSet }, seriesIndex) => (
        <g key={seriesIndex}>
          <Trendlines
            series={{ ...series, blanks: [...blankSet] }}
            xValues={xValues}
            place={(x, y) => [60 + along(x, boundsX) * 520, 280 - along(y, boundsY) * 240]}
            plot={[60, 40, 580, 280]}
            color="#000000"
          />
          <ErrorBars
            series={{ ...series, blanks: [...blankSet] }}
            xValues={xValues}
            across={(index) => plotX(xValues[index] ?? 0)}
            along={plotY}
            xAlong={plotX}
          />
          {styleWantsLines && series.lineColor !== 'none' && series.values.length > 1 && (
            <polyline
              points={series.values
                .map((value, index) =>
                  blankSet.has(index) ? null : `${plotX(xValues[index] ?? 0)},${plotY(value)}`,
                )
                .filter((point) => point !== null)
                .join(' ')}
              fill="none"
              stroke={
                series.lineColor && series.lineColor !== 'none'
                  ? series.lineColor
                  : seriesColor(series, seriesIndex)
              }
              strokeWidth={series.lineWidth ?? 2}
            />
          )}
          {series.marker !== 'none' &&
            series.values.map((value, index) =>
              blankSet.has(index) ? null : (
                <circle
                  key={index}
                  cx={plotX(xValues[index] ?? 0)}
                  cy={plotY(value)}
                  r={
                    radii
                      ? (radii[seriesIndex]![index] ?? 0)
                      : isSelectedPoint(selectedEl, seriesIndex, index)
                        ? 6
                        : 4
                  }
                  fill={seriesColor(series, seriesIndex)}
                  opacity={radii ? 0.75 : 0.85}
                  {...(isSelectedPoint(selectedEl, seriesIndex, index)
                    ? { stroke: '#107C41', strokeWidth: 2 }
                    : {})}
                  onClick={
                    onElement
                      ? (event) => {
                          event.stopPropagation()
                          onElement(narrowSelection(selectedEl ?? null, seriesIndex, index))
                        }
                      : undefined
                  }
                />
              ),
            )}
          {dataLabels === 'value' &&
            series.values.map((value, index) =>
              blankSet.has(index) ? null : (
                <text
                  key={`label-${index}`}
                  x={plotX(xValues[index] ?? 0)}
                  y={plotY(value) - 8}
                  textAnchor="middle"
                  className="data-label"
                >
                  {formatAxisValue(value, series.numberFormat, date1904)}
                </text>
              ),
            )}
        </g>
      ))}
      <AxisTitleTexts
        bottom={axisTitles?.category}
        left={axisTitles?.value}
        leftEdge={-extra}
        leftUnits={valueAxis?.displayUnitLabel}
        titleFont={(valueAxis?.titleSize ?? AXIS_TITLE_PT) * unit}
        labelFont={(valueAxis?.labelSize ?? AXIS_LABEL_PT) * unit}
      />
    </svg>
  )
}

interface PieSliceLabel {
  key: number
  inside: boolean
  x: number
  y: number
  anchor: 'start' | 'middle' | 'end'
  lines: string[]
  leader?: string
}

/// Label placement: slices big enough hold their label at
/// two-thirds radius; small slices move it outside with a leader line, and
/// outside labels on each side push apart until they no longer overlap.
function pieSliceLabels(
  values: readonly number[],
  categories: readonly string[],
  total: number,
  mode: NonNullable<ChartDataLabels>,
  date1904: boolean,
  geometry: { cx: number; cy: number; r: number; inner: number; offsets: readonly number[] },
  position?: ChartLabelPosition,
  formatCode?: string | undefined,
  /// dLbls' own numFmt only — the source cells' format is not a percent.
  percentFormat?: string | undefined,
): PieSliceLabel[] {
  const { cx, cy, r, inner, offsets } = geometry
  const labels: PieSliceLabel[] = []
  let cursor = 0
  for (const [index, value] of values.entries()) {
    const share = Math.max(0, value) / total
    const mid = (cursor + share / 2) * 2 * Math.PI
    cursor += share
    // Excel labels every visible slice; only slivers too thin to aim a
    // leader line at go unlabeled.
    if (share < 0.005) continue
    const percentText = formatPiePercent(share, percentFormat)
    const valueText = formatLabelValue(value, formatCode, undefined, date1904)
    const lines =
      mode === 'category-value-percent'
        ? [truncateLabel(categories[index] ?? '', 12), valueText, percentText]
        : mode === 'category-percent'
          ? [truncateLabel(categories[index] ?? '', 12), percentText]
          : [mode === 'value' ? valueText : percentText]
    const sin = Math.sin(mid)
    const cos = Math.cos(mid)
    // An exploded slice carries its label out with it.
    const offset = offsets[index] ?? 0
    // An explicit position overrides the best-fit heuristic.
    const inside =
      position === 'outside-end' ? false : position !== undefined ? true : share >= 0.09
    if (inside) {
      const baseRadius =
        inner > 0
          ? (r + inner) / 2
          : position === 'inside-end'
            ? r * 0.8
            : position === 'center'
              ? r * 0.5
              : r * 0.62
      const radius = baseRadius + offset
      labels.push({
        key: index,
        inside: true,
        x: cx + sin * radius,
        y: cy - cos * radius,
        anchor: 'middle',
        lines,
      })
      continue
    }
    const elbowR = r * 1.1 + offset
    const tick = 10
    const rightSide = sin >= 0
    const elbowX = cx + sin * elbowR
    const elbowY = cy - cos * elbowR
    const textX = elbowX + (rightSide ? tick : -tick)
    labels.push({
      key: index,
      inside: false,
      x: textX + (rightSide ? 3 : -3),
      y: elbowY,
      anchor: rightSide ? 'start' : 'end',
      lines,
      leader: `${cx + sin * (r + offset)},${cy - cos * (r + offset)} ${elbowX},${elbowY} ${textX},${elbowY}`,
    })
  }
  // Outside labels: per side, top-down, keep a minimum vertical gap.
  for (const side of ['start', 'end'] as const) {
    const outside = labels
      .filter((label) => !label.inside && label.anchor === side)
      .sort((a, b) => a.y - b.y)
    const gap = 15
    for (let i = 1; i < outside.length; i += 1) {
      const previous = outside[i - 1]
      const current = outside[i]
      if (previous && current && current.y < previous.y + gap) current.y = previous.y + gap
    }
  }
  return labels
}

export function PieChart({
  series,
  isDoughnut,
  legend,
  dataLabels,
  dataLabelPosition,
  dataLabelFormat,
  dataLabelStyle,
  holeSizePct,
  categoryFormat,
  onElement,
  selectedEl,
}: {
  readonly series: ChartSeries
  readonly isDoughnut: boolean
  readonly legend?: ChartMetadata['legend']
  readonly dataLabels?: ChartDataLabels
  readonly dataLabelPosition?: ChartLabelPosition
  readonly dataLabelFormat?: string | undefined
  readonly dataLabelStyle?: ChartMetadata['dataLabelStyle']
  readonly holeSizePct?: number | undefined
  readonly categoryFormat?: string | undefined
} & ChartElementProps): React.JSX.Element {
  const date1904 = useContext(ChartDates1904)
  const { values } = series
  const categories = series.categories.map((value) =>
    formatCategory(value, categoryFormat, date1904),
  )
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0) || 1
  const cx = 210
  const cy = 160
  const r = 100
  // 50 mirrors what buildChartXml writes for new doughnuts, so the render
  // does not jump after the first save.
  const inner = isDoughnut ? (r * Math.min(90, Math.max(10, holeSizePct ?? 50))) / 100 : 0
  const point = (radius: number, theta: number): [number, number] => [
    cx + Math.sin(theta) * radius,
    cy - Math.cos(theta) * radius,
  ]
  // Explosion: per-slice dPt override, else the series-level value; render
  // caps the shift at 40% of the radius so labels stay inside the viewbox.
  const explosionOffset = (index: number): number => {
    const pct =
      series.pointExplosions?.find((entry) => entry.index === index)?.pct ??
      series.explosionPct ??
      0
    return (Math.min(100, Math.max(0, pct)) / 100) * r * 0.4
  }
  const offsets = values.map((_, index) => explosionOffset(index))
  let angle = 0
  const slices = values
    .map((value, index) => {
      const share = Math.max(0, value) / total
      const start = angle
      angle += share * 2 * Math.PI
      return { index, share, start, end: angle, color: pieSliceColor(series, index) }
    })
    .filter((slice) => slice.share > 0.0005)
  const slicePath = (slice: (typeof slices)[number]): string => {
    // A lone full-circle slice has coincident endpoints; nudge the end angle
    // so the arc still spans the whole ring.
    const end = slice.share > 0.9995 ? slice.start + 2 * Math.PI - 0.001 : slice.end
    const large = end - slice.start > Math.PI ? 1 : 0
    const [x1, y1] = point(r, slice.start)
    const [x2, y2] = point(r, end)
    if (inner === 0) {
      return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`
    }
    const [ix1, iy1] = point(inner, slice.start)
    const [ix2, iy2] = point(inner, end)
    return (
      `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}` +
      ` L ${ix2} ${iy2} A ${inner} ${inner} 0 ${large} 0 ${ix1} ${iy1} Z`
    )
  }
  const labels =
    dataLabels !== undefined && dataLabels !== 'none'
      ? pieSliceLabels(
          values,
          categories,
          total,
          dataLabels,
          date1904,
          { cx, cy, r, inner, offsets },
          dataLabelPosition,
          // Labels without their own numFmt inherit the source cells' format.
          dataLabelFormat ?? series.numberFormat,
          dataLabelFormat,
        )
      : []
  return (
    <div className={`pie-layout pie-legend-${legend ?? 'right'}`}>
      <svg className="chart-svg pie-svg" viewBox="0 0 420 320" role="img">
        {slices.map((slice) => {
          const mid = (slice.start + slice.end) / 2
          const offset = offsets[slice.index] ?? 0
          const selected = isSelectedPoint(selectedEl, 0, slice.index)
          return (
            <path
              key={slice.index}
              d={slicePath(slice)}
              transform={
                offset > 0
                  ? `translate(${Math.sin(mid) * offset} ${-Math.cos(mid) * offset})`
                  : undefined
              }
              fill={slice.color}
              stroke={selected ? '#107C41' : '#fff'}
              strokeWidth={selected ? 2.5 : 1.5}
              onClick={
                onElement
                  ? (event) => {
                      event.stopPropagation()
                      onElement({ kind: 'point', seriesIndex: 0, pointIndex: slice.index })
                    }
                  : undefined
              }
            />
          )
        })}
        {labels.map((label) => (
          <g key={label.key}>
            {label.leader && (
              <polyline points={label.leader} fill="none" stroke="#9a9a9a" strokeWidth="1" />
            )}
            <text
              x={label.x}
              y={label.y + (label.lines.length > 1 ? -2 : 3)}
              textAnchor={label.anchor}
              className={label.inside ? 'pie-label-inside' : 'pie-label-outside'}
              style={labelTextStyle(dataLabelStyle)}
            >
              {label.lines.map((line, lineIndex) => (
                <tspan key={lineIndex} x={label.x} dy={lineIndex === 0 ? 0 : 12}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        ))}
      </svg>
      {legend !== 'none' && (
        <div
          className={`chart-legend${selectedEl?.kind === 'legend' ? ' chart-el-selected' : ''}`}
          onClick={
            onElement
              ? (event) => {
                  event.stopPropagation()
                  onElement({ kind: 'legend' })
                }
              : undefined
          }
        >
          {categories.slice(0, 12).map((category, index) => (
            <span key={`${category}-${index}`}>
              <i style={{ background: pieSliceColor(series, index) }} />
              {truncateLabel(category, 12)}
            </span>
          ))}
          {categories.length > 12 && (
            <span>{t('appMoreItems', { count: categories.length - 12 })}</span>
          )}
        </div>
      )}
    </div>
  )
}

export function truncateLabel(value: string, maximumLength = 14): string {
  return value.length > maximumLength ? `${value.slice(0, maximumLength)}…` : value
}
