// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Fragment } from 'react'
import { numfmt } from '@univerjs/core'
import { valueAxisScale } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { t } from '../i18n/locale'
import { CHAR_EM, type ChartAxisText } from '../chart-text-scale'
import { type SeriesLike, seriesColor } from './install'
import type { ChartMetadata, ChartSeries } from './chart-visual'
import { truncateLabel } from './scatter-pie'

const DATA_TABLE_TOP = 280
const DATA_TABLE_LINE = '#8c8c8c'

type DataTableLayout = ReturnType<typeof dataTableLayout>

/// A data table's rows and geometry (viewBox units): the header row of categories
/// starts at the plot's bottom edge, each series row is headed by its key and name in
/// a column left of the plot.
export function dataTableLayout(
  flags: NonNullable<ChartMetadata['dataTable']>,
  rows: readonly { readonly series: ChartSeries; readonly color: string }[],
  font: number,
) {
  const rowHeight = font * 1.6
  const key = flags.keys ? font * 0.6 : 0
  const nameWidth = Math.max(0, ...rows.map((row) => row.series.name.length)) * CHAR_EM * font
  const labelLeft = 62 - (nameWidth + (key ? key + font * 0.4 : 0) + font * 0.8)
  return {
    flags,
    rows,
    font,
    rowHeight,
    key,
    labelLeft,
    bottom: DATA_TABLE_TOP + rowHeight * (rows.length + 1),
  }
}

export function DataTable({
  layout,
  categories,
  columnLeft,
  columnWidth,
}: {
  readonly layout: DataTableLayout
  readonly categories: readonly string[]
  readonly columnLeft: (index: number) => number
  readonly columnWidth: number
}): React.JSX.Element {
  const { flags, rows, font, rowHeight, key, labelLeft, bottom } = layout
  const top = DATA_TABLE_TOP
  const right = 62 + columnWidth * categories.length
  const baseline = (row: number): number => top + rowHeight * row + rowHeight * 0.5 + font * 0.35
  const line = (x1: number, y1: number, x2: number, y2: number, id: string): React.JSX.Element => (
    <line key={id} x1={x1} y1={y1} x2={x2} y2={y2} stroke={DATA_TABLE_LINE} strokeWidth="0.75" />
  )
  const lines: React.JSX.Element[] = []
  // between rows (the header's top edge is the plot's axis, drawn with the outline)
  if (flags.horzBorder)
    for (let row = 1; row <= rows.length; row++) {
      if (row === rows.length && flags.outline) break
      const y = top + rowHeight * row
      lines.push(line(row === 1 ? labelLeft : 62, y, right, y, `h${row}`))
    }
  // between columns, the row-name column included
  if (flags.vertBorder)
    for (let column = 0; column < categories.length; column++)
      if (column > 0 || !flags.outline)
        lines.push(
          line(62 + columnWidth * column, top, 62 + columnWidth * column, bottom, `v${column}`),
        )
  if (flags.outline) {
    const body = top + rowHeight
    lines.push(
      line(62, top, right, top, 'ot'),
      line(right, top, right, bottom, 'or'),
      line(labelLeft, bottom, right, bottom, 'ob'),
      line(labelLeft, body, labelLeft, bottom, 'ol'),
      line(labelLeft, body, 62, body, 'oh'),
      line(62, top, 62, bottom, 'oc'),
    )
  }
  return (
    <g className="chart-data-table" style={{ fontSize: font }}>
      {lines}
      {categories.map((category, index) => (
        <text
          key={`c${index}`}
          x={columnLeft(index) + columnWidth / 2}
          y={baseline(0)}
          textAnchor="middle"
        >
          {category}
        </text>
      ))}
      {rows.flatMap(({ series, color }, row) => [
        ...(key
          ? [
              <rect
                key={`k${row}`}
                x={labelLeft + font * 0.4}
                y={baseline(row + 1) - font * 0.35 - key / 2}
                width={key}
                height={key}
                fill={color}
              />,
            ]
          : []),
        <text
          key={`n${row}`}
          x={labelLeft + font * 0.4 + (key ? key + font * 0.4 : 0)}
          y={baseline(row + 1)}
        >
          {series.name}
        </text>,
        ...categories.map((_, index) => (
          <text
            key={`v${row}-${index}`}
            x={columnLeft(index) + columnWidth / 2}
            y={baseline(row + 1)}
            textAnchor="middle"
          >
            {series.blanks?.includes(index)
              ? ''
              : formatLabelValue(series.values[index] ?? 0, undefined, series.numberFormat)}
          </text>
        )),
      ])}
    </g>
  )
}

/// Least-squares regression over numeric X, or category indices by default.
export function TrendLine({
  values,
  minimum = 0,
  maximum,
  color,
  xFor,
  xValues,
  showEquation,
  showRSquared,
}: {
  readonly values: readonly number[]
  readonly minimum?: number
  readonly maximum: number
  readonly color: string
  readonly xFor: (index: number) => number
  readonly xValues?: readonly number[]
  readonly showEquation?: boolean | undefined
  readonly showRSquared?: boolean | undefined
}): React.JSX.Element | null {
  const count = values.length
  if (count < 2) return null
  const xs = xValues ?? values.map((_, index) => index)
  const meanX = xs.reduce((sum, x) => sum + x, 0) / count
  const meanY = values.reduce((sum, value) => sum + value, 0) / count
  let numerator = 0
  let denominator = 0
  for (let index = 0; index < count; index += 1) {
    numerator += (xs[index]! - meanX) * ((values[index] ?? 0) - meanY)
    denominator += (xs[index]! - meanX) ** 2
  }
  if (xValues && denominator === 0) return null
  const slope = denominator === 0 ? 0 : numerator / denominator
  const intercept = meanY - slope * meanX
  const firstX = Math.min(...xs)
  const lastX = Math.max(...xs)
  const rSquared =
    numerator ** 2 / (denominator * values.reduce((sum, y) => sum + (y - meanY) ** 2, 0) || 1)
  const digits = (value: number): string => String(Number(value.toFixed(4)))
  const span = maximum - minimum || 1
  const yFor = (index: number): number =>
    280 - Math.max(0, Math.min(1, (intercept + slope * index - minimum) / span)) * 240
  return (
    <>
      <line
        x1={xFor(firstX)}
        y1={yFor(firstX)}
        x2={xFor(lastX)}
        y2={yFor(lastX)}
        stroke={color}
        strokeWidth="2"
        strokeDasharray={xValues ? undefined : '6 4'}
        opacity="0.85"
      />
      {showEquation && (
        <text x={xFor((firstX + lastX) / 2)} y="65" textAnchor="middle" className="data-label">
          {`y = ${digits(slope)}x ${intercept < 0 ? '-' : '+'} ${digits(Math.abs(intercept))}`}
        </text>
      )}
      {showRSquared && (
        <text
          x={xFor((firstX + lastX) / 2)}
          y={showEquation ? 85 : 65}
          textAnchor="middle"
          className="data-label"
        >
          {`R² = ${digits(rSquared)}`}
        </text>
      )}
    </>
  )
}

/// Cubic segments share a tangent at each marker (one blank-separated run).
export function smoothLinePath(points: string[]): string {
  const xy = points.map((point) => point.split(',').map(Number))
  return xy
    .map((point, index) => {
      if (index === 0) return `M${point.join(',')}`
      const start = xy[index - 1]!
      const before = xy[index - 2] ?? start
      const after = xy[index + 1] ?? point
      const c1 = start.map((v, axis) => v + (point[axis]! - before[axis]!) / 6)
      const c2 = point.map((v, axis) => v - (after[axis]! - start[axis]!) / 6)
      return `C${c1.join(',')} ${c2.join(',')} ${point.join(',')}`
    })
    .join(' ')
}

/// Excel's automatic marker cycle when the plot flag is on but the series
/// sets no symbol (diamond, square, triangle, then repeat).
export const AUTO_MARKER_SYMBOLS = ['diamond', 'square', 'triangle'] as const

export function MarkerGlyph({
  x,
  y,
  symbol,
  color,
}: {
  readonly x: number
  readonly y: number
  readonly symbol: string
  readonly color: string
}): React.JSX.Element {
  const r = 4
  if (symbol === 'diamond') {
    return (
      <polygon points={`${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`} fill={color} />
    )
  }
  if (symbol === 'square') {
    return <rect x={x - r} y={y - r} width={2 * r} height={2 * r} fill={color} />
  }
  if (symbol === 'triangle') {
    return <polygon points={`${x},${y - r} ${x + r},${y + r} ${x - r},${y + r}`} fill={color} />
  }
  return <circle cx={x} cy={y} r={r} fill={color} />
}

/// Series line stroke: an explicit spPr/a:ln color wins over the fill/accent
/// default; null for an explicit noFill line.
export function lineStroke(
  series: SeriesLike & { readonly lineColor?: string | undefined },
  index: number,
): string | null {
  if (series.lineColor === 'none') return null
  return series.lineColor ?? seriesColor(series, index)
}

/// Index runs a line plots as one stroke. Blank cells (c:dispBlanksAs)
/// break the line on 'gap', are bridged on 'span', and plot their 0 filler
/// on 'zero' — the OOXML default when the element is absent.
export function lineSegments(
  count: number,
  blanks: readonly number[] | undefined,
  mode: string | undefined,
): number[][] {
  const indices = Array.from({ length: count }, (_, index) => index)
  if ((mode !== 'gap' && mode !== 'span') || blanks === undefined || blanks.length === 0) {
    return count > 0 ? [indices] : []
  }
  const blankSet = new Set(blanks)
  if (mode === 'span') {
    const kept = indices.filter((index) => !blankSet.has(index))
    return kept.length > 0 ? [kept] : []
  }
  const segments: number[][] = []
  let current: number[] = []
  for (const index of indices) {
    if (blankSet.has(index)) {
      if (current.length > 0) segments.push(current)
      current = []
    } else {
      current.push(index)
    }
  }
  if (current.length > 0) segments.push(current)
  return segments
}

/// Whether the legend mirrors stroke colors: only when a line-drawing
/// component wins the render cascade (pie → radar → scatter → area → line →
/// bar) — a chart that also carries an areaChart/scatterChart paints fills.
export function legendUsesLineSwatches(types: readonly string[]): boolean {
  if (types.includes('pieChart') || types.includes('doughnutChart')) return false
  const noBar = !types.includes('barChart')
  if (types.includes('radarChart') && noBar) return true
  if (types.includes('scatterChart')) return false
  if (types.includes('areaChart') && noBar) return false
  return types.includes('lineChart') && noBar
}

/// Bar+line combo: series whose plot group is lineChart draw as lines.
/// Untagged series (AI-built charts, older snapshots) keep the legacy rule of
/// the last series being the line.
export function comboLineIndices(
  seriesList: readonly { readonly plot?: string | undefined }[],
): Set<number> {
  if (seriesList.every((series) => series.plot === undefined)) {
    return new Set(seriesList.length > 1 ? [seriesList.length - 1] : [])
  }
  return new Set(
    seriesList.flatMap((series, index) => (series.plot === 'lineChart' ? [index] : [])),
  )
}

export function comboBarIndices(
  seriesList: readonly unknown[],
  lineIndices: ReadonlySet<number>,
): number[] {
  return seriesList.flatMap((_, index) => (lineIndices.has(index) ? [] : [index]))
}

/// Excel often caches the category list on the first plot group only, so a
/// line-first combo must not read categories from the first bar series.
export function comboCategorySeries<
  T extends { readonly categories: readonly unknown[]; readonly values: readonly unknown[] },
>(seriesList: readonly T[]): T | undefined {
  return (
    seriesList.find((series) => series.categories.length > 0) ??
    seriesList.reduce<T | undefined>(
      (best, series) => (best && best.values.length >= series.values.length ? best : series),
      undefined,
    )
  )
}

/// Legend swatch color: line-family charts mirror the drawn stroke (an
/// explicit noFill line keeps the series color); everything else keeps the
/// fill resolution.
export function legendSwatchColor(
  series: SeriesLike & { readonly lineColor?: string | undefined },
  index: number,
  lineSwatches: boolean,
): string {
  if (!lineSwatches) return seriesColor(series, index)
  return lineStroke(series, index) ?? seriesColor(series, index)
}

export function linePoints(values: readonly number[], maximum: number, minimum = 0): string {
  const count = Math.max(1, values.length - 1)
  const span = maximum - minimum || 1
  return values
    .map(
      (value, index) =>
        `${60 + (index / count) * 500},${280 - Math.max(0, Math.min(1, (value - minimum) / span)) * 240}`,
    )
    .join(' ')
}

/// 5-tick nice ceiling so the top gridline sits at or above the data maximum.
export function niceAxisMaximum(maximum: number): number {
  if (maximum <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(maximum))
  const normalized = maximum / magnitude
  const nice =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10
  return nice * magnitude
}

export type ChartLabelPosition = ChartMetadata['dataLabelPosition']

/// Minimal formatCode support for data labels (percent / thousands / fixed
/// decimals); anything fancier falls back to the axis heuristics.
/// Pie value labels honor the full source number format (currency symbols,
/// accounting padding) the way Excel's sourceLinked labels do.
export function formatPieValue(value: number, formatCode: string | undefined): string {
  if (formatCode && formatCode !== 'General') {
    try {
      return numfmt.format(formatCode, value, { throws: false }).trim()
    } catch {
      // Unparseable format: fall through to the plain rendering.
    }
  }
  return formatLabelValue(value, formatCode, undefined)
}

/// Excel's showPercent default format is "0%" — integer rounding — unless
/// the dLbls carry their own percent numFmt.
export function formatPiePercent(share: number, formatCode: string | undefined): string {
  if (formatCode !== undefined && formatCode.includes('%')) {
    return formatLabelValue(share, formatCode, undefined)
  }
  return `${Math.round(share * 100)}%`
}

/// Explicit c:dLbls/c:txPr font as inline style: the stylesheet's label
/// rules would beat presentation attributes. Size is in points, scaled by
/// the chart's text unit like every other label.
export function labelTextStyle(
  style: ChartMetadata['dataLabelStyle'],
): React.CSSProperties | undefined {
  if (!style) return undefined
  return {
    ...(style.color ? { fill: style.color } : {}),
    ...(style.size ? { fontSize: `calc(${style.size} * var(--chart-pt, 1px))` } : {}),
    ...(style.bold ? { fontWeight: 700 } : {}),
  }
}

export function formatLabelValue(
  value: number,
  formatCode: string | undefined,
  numberFormat: string | undefined,
): string {
  if (!formatCode || formatCode === 'General') return formatAxisValue(value, numberFormat)
  // Full format codes (currency symbols, literals) go through numfmt like
  // the axis; the digit-count shorthand below only backs up codes it rejects.
  try {
    const text = numfmt.format(formatCode, value, { throws: false })
    if (typeof text === 'string' && text.trim() !== '') return text.trim()
  } catch {
    // fall through to the shorthand rendering
  }
  const decimals = /0\.(0+)/.exec(formatCode)?.[1]?.length ?? 0
  if (formatCode.includes('%')) return `${(value * 100).toFixed(decimals)}%`
  const fixed = value.toFixed(decimals)
  if (!formatCode.includes(',')) return fixed
  const [whole, fraction] = fixed.split('.')
  const grouped = Number(whole).toLocaleString('en-US')
  return fraction ? `${grouped}.${fraction}` : grouped
}

/// Corner note when the drawing shows fewer categories than the data has.
export function TruncationNote({
  shown,
  total,
}: {
  readonly shown: number
  readonly total: number
}): React.JSX.Element | null {
  if (total <= shown) return null
  return (
    <text x="580" y="14" textAnchor="end" className="axis-label" opacity="0.75">
      {t('appTruncationNote', { shown, total })}
    </text>
  )
}

/// Approximate glyph width of the small axis font in the 640-unit viewBox.
const AXIS_LABEL_CHAR_UNITS = 5.4

/// Excel wraps a category label at spaces when its slot is narrow ("KW 01"
/// stacks as KW / 01); greedy two-line split, single line when it fits or
/// has no break point.
export function categoryTickLines(
  label: string,
  slotWidth: number,
  charUnits = AXIS_LABEL_CHAR_UNITS,
): readonly string[] {
  const fits = (text: string): boolean => text.length * charUnits <= slotWidth
  if (fits(label) || !label.includes(' ')) return [label]
  const words = label.split(/\s+/)
  let first = words[0] ?? ''
  let index = 1
  while (index < words.length && fits(`${first} ${words[index]}`)) {
    first = `${first} ${words[index]}`
    index += 1
  }
  const rest = words.slice(index).join(' ')
  return rest ? [first, rest] : [first]
}

/// Excel thins overlapping category labels to every n-th instead of
/// overprinting: when even the wrapped label is wider than its slot, only
/// every ceil(width/slot)-th category keeps its label.
export function categoryTickStride(
  labels: readonly string[],
  count: number,
  slotWidth: number,
  charUnits = AXIS_LABEL_CHAR_UNITS,
): number {
  if (!(slotWidth > 0)) return 1
  let widest = 0
  for (let index = 0; index < count; index += 1) {
    for (const line of categoryTickLines(
      labels[index] ?? String(index + 1),
      slotWidth,
      charUnits,
    )) {
      widest = Math.max(widest, Math.min(line.length, 16) * charUnits)
    }
  }
  return Math.max(1, Math.ceil((widest + 2) / slotWidth))
}

/// Whether any drawn category tick needs its second line.
export function categoryTicksWrap(
  labels: readonly string[],
  count: number,
  slotWidth: number,
  charUnits: number,
): boolean {
  const stride = categoryTickStride(labels, count, slotWidth, charUnits)
  for (let index = 0; index < count; index += stride) {
    if (
      categoryTickLines(labels[index] ?? String(index + 1), slotWidth * stride, charUnits).length >
      1
    ) {
      return true
    }
  }
  return false
}

export function CategoryTick({
  x,
  label,
  slotWidth,
  stride,
  index,
  fontUnits = 10,
  onClick,
}: {
  readonly x: number
  readonly label: string
  readonly slotWidth: number
  readonly stride: number
  readonly index: number
  /// Tick font size in viewBox units (glyph budget and line pitch).
  readonly fontUnits?: number
  readonly onClick?: ((event: React.MouseEvent) => void) | undefined
}): React.JSX.Element | null {
  if (index % stride !== 0) return null
  const charUnits = CHAR_EM * fontUnits
  const budget = Math.max(5, Math.min(16, Math.floor((slotWidth * stride) / charUnits)))
  const lines = categoryTickLines(label, slotWidth * stride, charUnits)
  // Two-line ticks start higher; the plot floor is 280, so line one at 292
  // stays below the bars. bottomAxisLayout moves the axis title down when
  // the second line would reach it.
  return (
    <text x={x} y={lines.length === 1 ? 298 : 292} textAnchor="middle" onClick={onClick}>
      {lines.length === 1 ? (
        truncateLabel(lines[0] ?? '', budget)
      ) : (
        <>
          <tspan x={x} dy="0">
            {truncateLabel(lines[0] ?? '', budget)}
          </tspan>
          <tspan x={x} dy={fontUnits * 1.1}>
            {truncateLabel(lines[1] ?? '', budget)}
          </tspan>
        </>
      )}
    </text>
  )
}

/// Clamp parsed outer-level category spans to the drawn category count.
export function visibleCategoryGroups(
  groups: ChartSeries['categoryGroups'],
  visibleCount: number,
): { label: string; start: number; end: number }[] {
  return (groups ?? [])
    .map((group) => ({ ...group, end: Math.min(group.end, visibleCount) }))
    .filter((group) => group.start < group.end && group.start < visibleCount)
}

/// Outer multiLvlStrCache level under the tick labels: each group label
/// centered under its span with separator ticks at the span edges (Excel's
/// grouped category axis).
export function CategoryGroupBand({
  spans,
  charUnits,
  onClick,
}: {
  readonly spans: readonly { label: string; xStart: number; xEnd: number }[]
  /// Glyph advance of the point-sized group label font, in viewBox units.
  readonly charUnits: number
  readonly onClick?: ((event: React.MouseEvent) => void) | undefined
}): React.JSX.Element {
  return (
    <g onClick={onClick}>
      {spans.map((span, index) => (
        <Fragment key={index}>
          <line
            x1={span.xStart}
            y1="284"
            x2={span.xStart}
            y2="314"
            stroke="#d9d9d9"
            strokeWidth="1"
          />
          <line x1={span.xEnd} y1="284" x2={span.xEnd} y2="314" stroke="#d9d9d9" strokeWidth="1" />
          <text x={(span.xStart + span.xEnd) / 2} y="312" textAnchor="middle">
            {truncateLabel(
              span.label,
              Math.max(3, Math.floor((span.xEnd - span.xStart) / charUnits)),
            )}
          </text>
        </Fragment>
      ))}
    </g>
  )
}

export function formatAxisValue(value: number, numberFormat: string | undefined): string {
  if (numberFormat && numberFormat !== 'General' && !numberFormat.includes('%')) {
    try {
      const text = numfmt.format(numberFormat, value, { throws: false })
      if (typeof text === 'string' && text !== '') return text
    } catch {
      // fall through to the plain rendering
    }
  }
  if (numberFormat?.includes('%')) return `${Math.round(value * 100)}%`
  // Excel prints full numbers on value axes (no M/B abbreviation), and the
  // data labels of the same series go through numfmt and print them in full
  // too — abbreviating here made the axis disagree with its own labels.
  const clean = Number(value.toPrecision(12))
  return clean.toLocaleString('en-US', { maximumFractionDigits: 4 })
}

export function VerticalAxis({
  minimum = 0,
  maximum,
  ticks,
  numberFormat,
  showGridlines = true,
  hideLabels = false,
  displayUnit,
  onSelect,
}: {
  readonly minimum?: number
  readonly maximum: number
  readonly ticks?: readonly number[] | undefined
  readonly numberFormat: string | undefined
  readonly showGridlines?: boolean
  /// c:delete on the axis: gridlines survive, the scale labels do not.
  readonly hideLabels?: boolean
  /// c:dispUnits divisor applied to the shown tick values.
  readonly displayUnit?: number | undefined
  readonly onSelect?: ((event: React.MouseEvent) => void) | undefined
}): React.JSX.Element {
  const span = maximum - minimum || 1
  const list =
    ticks && ticks.length >= 2
      ? ticks
      : [0, 0.25, 0.5, 0.75, 1].map((fraction) => minimum + fraction * span)
  return (
    <g onClick={onSelect}>
      {list.map((tick, index) => {
        const y = 280 - ((tick - minimum) / span) * 240
        return (
          <g key={index}>
            {(showGridlines || index === 0) && (
              <line x1="58" y1={y} x2="580" y2={y} stroke="#e3e3e3" strokeWidth="1" />
            )}
            {!hideLabels && (
              <text x="54" y={y + 4} textAnchor="end" className="axis-label">
                {formatAxisValue(displayUnit ? tick / displayUnit : tick, numberFormat)}
              </text>
            )}
          </g>
        )
      })}
    </g>
  )
}

export type ChartValueAxis =
  | ({
      min?: number | undefined
      max?: number | undefined
      majorUnit?: number | undefined
      numFmt?: string | undefined
      hidden?: boolean | undefined
      /// c:axPos side; a horizontal bar's value scale moves to the top on 't'.
      position?: 'l' | 'r' | 't' | 'b' | undefined
      displayUnit?: number | undefined
      displayUnitLabel?: string | undefined
    } & ChartAxisText)
  | undefined

/// Explicit axis bounds/unit win; otherwise an Excel-like auto scale.
/// `dataMin` is the plotted series minimum: stacked charts clamp their
/// segments at 0 and pass 0, but without it a below-zero series scales to
/// 0..1 and every bar draws at full height.
export function axisBounds(
  dataMax: number,
  valueAxis: ChartValueAxis,
  dataMin = 0,
): { min: number; max: number; ticks: number[] } {
  return valueAxisScale(dataMax, valueAxis, dataMin)
}
