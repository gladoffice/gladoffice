// SPDX-License-Identifier: Apache-2.0
// Trendlines of a chart's series, as Excel draws them (docs/spec/editors/spreadsheet.md, Trendlines)
import type { ShownTrendline } from '@gladoffice/xlsx-gateway/glad/chart-statistics'
import { withRegionMarks } from './chart-numbers'
import { LINE_DASH_PATTERNS } from './chart-parts'
import type { ChartSeries } from './chart-visual'

type Point = readonly [number, number]
interface Trend {
  readonly points: readonly Point[]
  readonly equation?: string
  readonly rSquared?: number
}

const SAMPLES = 100

/** The factors of the powers that fit best (least squares); null where the points do not say. */
function leastSquares(
  us: readonly number[],
  vs: readonly number[],
  powers: readonly number[],
): number[] | null {
  const rows = powers.map((row) => [
    ...powers.map((column) => us.reduce((sum, u) => sum + u ** (row + column), 0)),
    us.reduce((sum, u, index) => sum + u ** row * vs[index]!, 0),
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
    Math.abs(value) >= 1e-4
      ? String(Number(value.toFixed(4)))
      : value.toExponential(0).replace('e', 'E'),
  )

/** `factors` of x⁰, x¹, …, the highest power first, as Excel writes them. */
function terms(factors: readonly number[], variable: string): string {
  const largest = Math.max(...factors.map(Math.abs))
  const text = factors
    .map((factor, power) => {
      // what rounding left of a zero
      if (Math.abs(factor) < largest * 1e-12) return ''
      const size = number(Math.abs(factor))
      const powered = power === 0 ? '' : `${variable}${power === 1 ? '' : '⁰¹²³⁴⁵⁶'[power]}`
      return `${factor < 0 ? '-' : '+'} ${size === '1' && powered ? '' : size}${powered}`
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
  const centre = fixed === undefined ? mean(us) : 0
  const scale = Math.max(...us.map((u) => Math.abs(u - centre))) || 1
  const powers = Array.from({ length: order + 1 }, (_, power) => power)
  const fitted = leastSquares(
    us.map((u) => (u - centre) / scale),
    vs.map((v) => v - (fixed ?? 0)),
    fixed === undefined ? powers : powers.slice(1),
  )
  if (!fitted) return null
  const factors = fixed === undefined ? fitted : [fixed, ...fitted]
  const at = (u: number) =>
    factors.reduceRight((sum, factor) => (sum * (u - centre)) / scale + factor, 0)
  const back = (v: number) => (logY ? Math.exp(v) : v)
  const estimates = us.map(at)
  const [meanV, meanE] = [mean(vs), mean(estimates)]
  const spread = (a: readonly number[], am: number, b: readonly number[], bm: number) =>
    a.reduce((sum, one, index) => sum + (one - am) * (b[index]! - bm), 0)
  const square = spread(vs, meanV, vs, meanV) * spread(estimates, meanE, estimates, meanE)
  // the same polynomial in x itself
  const plain = factors.reduceRight<number[]>(
    (sum, factor) =>
      powers.map(
        (power) =>
          ((sum[power - 1] ?? 0) - centre * (sum[power] ?? 0)) / scale + (power ? 0 : factor),
      ),
    [],
  )
  const xs = all.map(([x]) => x)
  const from = Math.min(...xs) - (line.backward ?? 0)
  const step = (Math.max(...xs) + (line.forward ?? 0) - from) / SAMPLES
  return {
    points: Array.from({ length: SAMPLES + 1 }, (_, index): Point => {
      const x = from + step * index
      return [x, back(at(logX ? Math.log(x) : x))]
    }).filter((point) => point.every(Number.isFinite)),
    equation: logY
      ? `y = ${number(Math.exp(plain[0]!))}${logX ? `x^${number(plain[1]!)}` : `e^(${number(plain[1]!)}x)`}`
      : `y = ${terms(plain, logX ? 'ln(x)' : 'x')}`,
    rSquared: square ? spread(vs, meanV, estimates, meanE) ** 2 / square : 1,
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
