// SPDX-License-Identifier: Apache-2.0
// Trendlines of a chart's series, as Excel draws them (docs/spec/editors/spreadsheet.md, Trendlines)
import type { ShownTrendline } from '@gladoffice/xlsx-gateway/glad/chart-statistics'
import { largest, smallest, withRegionMarks } from './chart-numbers'
import { LINE_DASH_PATTERNS } from './chart-parts'
import type { ChartSeries } from './chart-visual'

type Point = readonly [number, number]
interface Trend {
  readonly points: readonly Point[]
  readonly equation?: string
  readonly rSquared?: number
}

const SAMPLES = 100

/** What is less than this part of the whole is what rounding left of nothing. */
const NOTHING = 1e-10

/** The factors of the columns that fit best (least squares); null where the points do not say. */
function leastSquares(columns: readonly number[][], vs: readonly number[]): number[] | null {
  const product = (a: readonly number[], b: readonly number[]) =>
    a.reduce((sum, one, index) => sum + one * b[index]!, 0)
  const rows = columns.map((row) => [
    ...columns.map((column) => product(row, column)),
    product(row, vs),
  ])
  for (let at = 0; at < rows.length; at += 1) {
    const best = rows.slice(at).reduce((a, b) => (Math.abs(b[at]!) > Math.abs(a[at]!) ? b : a))
    if (Math.abs(best[at]!) < 1e-12) return null
    rows[rows.indexOf(best)] = rows[at]!
    rows[at] = best
    for (const row of rows) {
      if (row === best) continue
      const factor = row[at]! / best[at]!
      for (let column = at; column < row.length; column += 1) row[column]! -= factor * best[column]!
    }
  }
  return rows.map((row, at) => row.at(-1)! / row[at]!)
}

const number = (value: number): string =>
  withRegionMarks(
    value === 0 || Math.abs(value) >= 1e-4
      ? String(Number(value.toFixed(4)))
      : value
          .toExponential(0)
          .replace(/e-(\d+)/, (_, power: string) => `E-${power.padStart(2, '0')}`),
  )

/** `factors` of x⁰, x¹, …, the highest power first, as Excel writes them, without those that add
 *  nothing to values of this `size` as far out as `reach`. */
function terms(factors: readonly number[], variable: string, reach: number, size: number): string {
  const text = factors
    .map((factor, power) => {
      if (Math.abs(factor) * reach ** power <= size * NOTHING) return ''
      const amount = number(Math.abs(factor))
      const powered = power === 0 ? '' : `${variable}${power === 1 ? '' : '⁰¹²³⁴⁵⁶'[power]}`
      return `${factor < 0 ? '-' : '+'} ${amount === '1' && powered ? '' : amount}${powered}`
    })
    .filter(Boolean)
    .reverse()
    .join(' ')
  return text.replace(/^\+ /, '').replace(/^- /, '-') || '0'
}

/** The line of these points; null where Excel draws none. */
export function trendOf(line: ShownTrendline, all: readonly Point[]): Trend | null {
  const { kind, intercept } = line
  if (kind === 'movingAvg') {
    const period = line.period ?? 2
    const points = all.slice(period - 1).map(([x], index): Point => {
      const held = all.slice(index, index + period)
      return [x, held.reduce((sum, [, y]) => sum + y, 0) / period]
    })
    return points.length ? { points } : null
  }
  const [logX, logY] = [kind === 'log' || kind === 'power', kind === 'exp' || kind === 'power']
  if (all.length < 2 || all.some(([x, y]) => (logX && x <= 0) || (logY && y <= 0))) return null
  const us = all.map(([x]) => (logX ? Math.log(x) : x))
  const vs = all.map(([, y]) => (logY ? Math.log(y) : y))
  const order = kind === 'poly' ? (line.order ?? 2) : 1
  const fixed = intercept === undefined || logX ? undefined : logY ? Math.log(intercept) : intercept
  const mean = (list: readonly number[]) => list.reduce((sum, one) => sum + one, 0) / list.length
  // dates as x are large and close together: without this the high powers lose their digits
  const centre = mean(us)
  const scale = largest(us.map((u) => Math.abs(u - centre))) || 1
  const reach = largest(us.map(Math.abs)) || 1
  const size = largest(vs.map(Math.abs))
  // with a fixed intercept the line is that plus u times a polynomial of one power less
  const lead = (u: number) => (fixed === undefined ? 1 : u / reach)
  const powers = Array.from({ length: fixed === undefined ? order + 1 : order }, (_, at) => at)
  const factors = leastSquares(
    powers.map((power) => us.map((u) => lead(u) * ((u - centre) / scale) ** power)),
    vs.map((v) => v - (fixed ?? 0)),
  )?.map((factor) => (Math.abs(factor) <= size * NOTHING ? 0 : factor))
  if (!factors) return null
  const at = (u: number) =>
    (fixed ?? 0) +
    lead(u) * factors.reduceRight((sum, factor) => (sum * (u - centre)) / scale + factor, 0)
  const back = (v: number) => (logY ? Math.exp(v) : v)
  const estimates = us.map(at)
  const [meanV, meanE] = [mean(vs), mean(estimates)]
  const spread = (a: readonly number[], am: number, b: readonly number[], bm: number) =>
    a.reduce((sum, one, index) => sum + (one - am) * (b[index]! - bm), 0)
  const [spreadV, spreadE] = [
    spread(vs, meanV, vs, meanV),
    spread(estimates, meanE, estimates, meanE),
  ]
  const level = Math.min(spreadV, spreadE) <= all.length * (size * NOTHING) ** 2
  const exact = vs.every((v, index) => Math.abs(v - estimates[index]!) <= size * NOTHING)
  // the same polynomial in x itself
  const expanded = factors.reduceRight<number[]>(
    (sum, factor) =>
      powers.map(
        (power) =>
          ((sum[power - 1] ?? 0) - centre * (sum[power] ?? 0)) / scale + (power ? 0 : factor),
      ),
    [],
  )
  const plain =
    fixed === undefined ? expanded : [fixed, ...expanded.map((factor) => factor / reach)]
  const xs = all.map(([x]) => x)
  const from = smallest(xs) - (line.backward ?? 0)
  const step = (largest(xs) + (line.forward ?? 0) - from) / SAMPLES
  return {
    points: Array.from({ length: SAMPLES + 1 }, (_, index): Point => {
      const x = from + step * index
      return [x, back(at(logX ? Math.log(x) : x))]
    }).filter((point) => point.every(Number.isFinite)),
    equation: logY
      ? `y = ${number(Math.exp(plain[0]!))}${logX ? `x^${number(plain[1]!)}` : `e^(${number(plain[1]!)}x)`}`
      : `y = ${terms(plain, logX ? 'ln(x)' : 'x', reach, size)}`,
    rSquared: level
      ? Number(exact)
      : spread(vs, meanV, estimates, meanE) ** 2 / (spreadV * spreadE),
  }
}

/** How far along an axis a value is; what lies outside it is not moved to its end. */
export const along = (value: number, axis: { readonly min: number; readonly max: number }) =>
  (value - axis.min) / (axis.max - axis.min || 1)

export function Trendlines({
  series,
  xValues,
  count = series.values.length,
  place,
  plot,
  color,
}: {
  readonly series: ChartSeries
  /** a scatter chart's; without them the categories are counted from 1, as Excel does */
  readonly xValues?: readonly number[]
  readonly count?: number
  readonly place: (x: number, y: number) => Point
  /** left, top, right and bottom of the plot, where a line ends */
  readonly plot: readonly [number, number, number, number]
  readonly color: string
}): React.JSX.Element | null {
  if (!series.trendlines?.length) return null
  const points = series.values
    .slice(0, count)
    .map((y, index): Point => [xValues?.[index] ?? index + 1, y])
    .filter((_, index) => !series.blanks?.includes(index))
  const [left, top, right, bottom] = plot
  const inside = ([x, y]: Point) =>
    x >= left - 0.01 && x <= right + 0.01 && y >= top - 0.01 && y <= bottom + 0.01
  return (
    <>
      {series.trendlines.map((line, which) => {
        const trend = trendOf(line, points)
        const shown = trend?.points.map(([x, y]) => place(x, y)).filter(inside) ?? []
        if (!trend || shown.length === 0) return null
        const width = ((line.width ?? 1.5) * 4) / 3
        const [endX, endY] = shown.at(-1)!
        const texts = [
          line.equation ? trend.equation : undefined,
          line.rSquared && trend.rSquared !== undefined
            ? `R² = ${number(trend.rSquared)}`
            : undefined,
        ].filter((text) => text !== undefined)
        return (
          <g key={which} className="chart-trendline" pointerEvents="none">
            <polyline
              points={shown.map(([x, y]) => `${x},${y}`).join(' ')}
              fill="none"
              stroke={line.color ?? color}
              strokeWidth={width}
              strokeDasharray={LINE_DASH_PATTERNS[line.dash ?? '']
                ?.map((unit) => unit * width)
                .join(' ')}
            />
            {texts.map((text, index) => (
              <text
                key={index}
                x={endX}
                y={
                  Math.max(top + 12 + texts.length * 15, endY) -
                  10 -
                  (texts.length - 1 - index) * 15
                }
                textAnchor="end"
                className="data-label"
              >
                {text}
              </text>
            ))}
          </g>
        )
      })}
    </>
  )
}
